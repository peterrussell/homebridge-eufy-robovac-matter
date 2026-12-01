/**
 * Homebridge dynamic platform. On launch it publishes one native Matter
 * Robotic Vacuum Cleaner per configured Eufy RoboVac via `api.matter`, choosing
 * a control backend per device:
 *   - local Tuya LAN  (deviceId + localKey)       -> TuyaLocalBackend
 *   - eufy/Tuya cloud (eufy email + password)      -> EufyCloudBackend
 *     (which also drives the robot over the LAN when it can; the robot's
 *     device ID and local key are looked up from the account)
 *
 * The robot vacuums are Matter accessories, not HAP accessories, so there are
 * no cached `PlatformAccessory` objects to restore; `configureAccessory` only
 * cleans up stale HAP accessories from earlier versions.
 */

import { readFileSync, writeFileSync } from 'node:fs';

import type { API, DynamicPlatformPlugin, Logging, PlatformAccessory, PlatformConfig } from 'homebridge';

import type { VacuumBackend } from './backends/backend';
import { TuyaLocalBackend } from './backends/tuya-local-backend';
import { EufyCloudBackend, sessionFilePath } from './backends/eufy-cloud-backend';
import { NOVEL_DPS } from './eufy/constants';
import { EufyCloudSession } from './eufy/eufy-login';
import type { TuyaDeviceRecord } from './eufy/tuya-cloud';
import { registerEufyMatterVacuum } from './matter-vacuum';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings';

interface DeviceEntry {
    name: string;
    serial: string;
    backend: VacuumBackend;
}

type RoomDef = { id: number; name: string };

/**
 * Rooms seeded into a cloud device the first time it is configured (when the
 * config has no `rooms` key at all). They give the user editable placeholders
 * to discover and rename the robot's real map room ids. Once `rooms` exists in
 * the config — even as an empty array, meaning the user deleted them — it is
 * never touched again.
 */
const DEFAULT_ROOMS: RoomDef[] = [
    { id: 1, name: 'Room 1' },
    { id: 2, name: 'Room 2' },
    { id: 3, name: 'Room 3' },
];

/** A "novel"-protocol robot reports its state on the protobuf work-status / mode-control DPs. */
function isNovelRobot(device: TuyaDeviceRecord): boolean {
    const dps = device.dps ?? {};
    return NOVEL_DPS.WORK_STATUS in dps || NOVEL_DPS.PLAY_PAUSE in dps;
}

export class EufyRobovacMatterPlatform implements DynamicPlatformPlugin {
    private readonly staleAccessories: PlatformAccessory[] = [];
    /** One cloud session per eufy account, shared by all of that account's robots. */
    private readonly sessions = new Map<string, EufyCloudSession>();
    /** Device IDs already taken by a configured robot (so discovery never hands one out twice). */
    private readonly claimedDeviceIds = new Set<string>();

    constructor(
        private readonly log: Logging,
        private readonly config: PlatformConfig,
        private readonly api: API,
    ) {
        this.api.on('didFinishLaunching', () => {
            void this.publishVacuums();
        });
    }

    configureAccessory(accessory: PlatformAccessory): void {
        // This platform only exposes Matter devices; remember any leftover HAP
        // accessory so we can remove it after launch.
        this.staleAccessories.push(accessory);
    }

    private async publishVacuums(): Promise<void> {
        if (this.staleAccessories.length > 0) {
            this.log.info(`Removing ${this.staleAccessories.length} stale HAP accessory(ies) from a previous version.`);
            this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, this.staleAccessories);
            this.staleAccessories.length = 0;
        }

        if (!this.api.matter || !this.api.isMatterEnabled()) {
            this.log.warn(
                'Matter is not enabled for this bridge. This plugin only exposes Matter devices, so nothing will be published. '
                + 'Enable Matter for the Homebridge (child) bridge running this plugin, then pair it in your Matter app (Apple Home, Alexa, ...).',
            );
            return;
        }

        const devices = await this.buildDevices();
        if (devices.length === 0) {
            this.log.warn('No devices configured. Add at least one RoboVac to the plugin config.');
            return;
        }

        for (const device of devices) {
            try {
                await registerEufyMatterVacuum(this.api, this.log, { name: device.name, serial: device.serial }, device.backend);
            } catch (error: unknown) {
                const message = error instanceof Error ? error.message : String(error);
                this.log.error(`[${device.name}] Failed to publish Matter vacuum: ${message}`);
            }
        }
    }

    private sessionFor(email: string, password: string): EufyCloudSession {
        const key = `${email}\n${password}`;
        let session = this.sessions.get(key);
        if (!session) {
            session = new EufyCloudSession(email, password, this.log, sessionFilePath(this.api.user.storagePath(), email));
            this.sessions.set(key, session);
        }
        return session;
    }

    /**
     * Find the robot for a cloud device configured without a `deviceId`: the
     * account's only novel-protocol robot, or - when there are several - the
     * one whose eufy app name matches the configured name. Returns undefined
     * (after explaining why in the log) when it cannot be decided.
     */
    private async discoverDeviceId(session: EufyCloudSession, name: string): Promise<string | undefined> {
        let robots: TuyaDeviceRecord[];
        try {
            robots = (await session.call((tuya) => tuya.listDevices())).filter(isNovelRobot);
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            this.log.warn(`Skipping "${name}": could not look up the robot in the eufy account (${message}). It will be retried on the next restart; setting deviceId avoids the lookup.`);
            return undefined;
        }
        const free = robots.filter((r) => !this.claimedDeviceIds.has(r.devId));
        if (free.length === 1) {
            this.log.info(`[${name}] Found robot "${free[0].name ?? 'unnamed'}" in the eufy account (device ID ${free[0].devId}).`);
            return free[0].devId;
        }
        if (free.length === 0) {
            this.log.warn(`Skipping "${name}": no ${robots.length > 0 ? 'unassigned ' : ''}robot found in the eufy account.`);
            return undefined;
        }
        const wanted = name.trim().toLowerCase();
        const byName = free.filter((r) => (r.name ?? '').trim().toLowerCase() === wanted);
        if (byName.length === 1) {
            this.log.info(`[${name}] Matched robot "${byName[0].name}" in the eufy account by name (device ID ${byName[0].devId}).`);
            return byName[0].devId;
        }
        this.log.warn(
            `Skipping "${name}": the eufy account has ${free.length} robots, so set deviceId to pick one: `
            + free.map((r) => `"${r.name ?? 'unnamed'}" = ${r.devId}`).join(', '),
        );
        return undefined;
    }

    /** Validate config and construct the appropriate backend for each device. */
    private async buildDevices(): Promise<DeviceEntry[]> {
        const raw = Array.isArray(this.config.devices) ? this.config.devices : [];
        const devices: DeviceEntry[] = [];

        // Explicit device IDs are claimed first so discovery only ever offers the rest.
        for (const entry of raw as Array<Record<string, unknown>>) {
            if (typeof entry.deviceId === 'string' && entry.deviceId.trim() !== '') {
                this.claimedDeviceIds.add(entry.deviceId.trim());
            }
        }

        for (const [index, entry] of (raw as Array<Record<string, unknown>>).entries()) {
            const name = typeof entry.name === 'string' && entry.name.trim() !== '' ? entry.name.trim() : 'Eufy RoboVac';
            let deviceId = typeof entry.deviceId === 'string' ? entry.deviceId.trim() : '';
            const localKey = typeof entry.localKey === 'string' ? entry.localKey.trim() : '';
            const deviceIp = typeof entry.deviceIp === 'string' && entry.deviceIp.trim() !== '' ? entry.deviceIp.trim() : undefined;
            const protocolVersion = typeof entry.protocolVersion === 'string' && entry.protocolVersion.trim() !== '' ? entry.protocolVersion.trim() : undefined;
            const email = typeof entry.email === 'string' ? entry.email.trim() : '';
            const password = typeof entry.password === 'string' ? entry.password : '';
            const mop = entry.mop === true;
            const localControl = entry.localControl !== false;
            // A missing `rooms` key means this cloud device has never been
            // configured for Service Area, so seed a few editable defaults.
            // A present key (even an empty array) is the user's choice and is
            // left untouched.
            const roomsConfigured = entry.rooms !== undefined;
            let rooms = Array.isArray(entry.rooms)
                ? (entry.rooms as Array<Record<string, unknown>>)
                    .map((r) => ({ id: typeof r.id === 'number' ? r.id : parseInt(String(r.id), 10), name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : `Room ${r.id}` }))
                    .filter((r) => Number.isFinite(r.id))
                : undefined;
            const mapId = typeof entry.mapId === 'number' ? entry.mapId : undefined;
            const requestedBackend = typeof entry.backend === 'string' ? entry.backend.trim().toLowerCase() : 'auto';

            // Decide backend: explicit `backend`, else infer from the fields present.
            const useCloud =
                requestedBackend === 'cloud' || (requestedBackend === 'auto' && !localKey && !!email && !!password);

            if (useCloud) {
                if (!email || !password) {
                    this.log.warn(`Skipping "${name}": cloud backend needs your eufy email and password.`);
                    continue;
                }
                const session = this.sessionFor(email, password);
                if (!deviceId) {
                    const found = await this.discoverDeviceId(session, name);
                    if (!found) {
                        continue;
                    }
                    deviceId = found;
                    this.claimedDeviceIds.add(deviceId);
                }
                // Fresh install: seed editable default rooms and write them back
                // to config.json so they appear in the UI for renaming.
                if (!roomsConfigured) {
                    rooms = DEFAULT_ROOMS.map((r) => ({ ...r }));
                    this.seedDefaultRooms(index, name, rooms);
                }
                devices.push({
                    name,
                    serial: deviceId,
                    backend: new EufyCloudBackend(
                        { name, email, password, deviceId, mop, rooms, mapId, session, localControl, deviceIp, protocolVersion, storagePath: this.api.user.storagePath() },
                        this.log,
                    ),
                });
                continue;
            }

            if (!deviceId || !localKey) {
                this.log.warn(`Skipping "${name}": local backend needs both deviceId and localKey (or configure email/password for cloud).`);
                continue;
            }
            devices.push({
                name,
                serial: deviceId,
                backend: new TuyaLocalBackend({ name, deviceId, localKey, deviceIp, protocolVersion }, this.log),
            });
        }

        return devices;
    }

    /**
     * Persist seeded default rooms into config.json for the device at `index` that has no
     * `rooms` key yet. Re-reads the file so a concurrent edit is respected, and
     * only ever writes when `rooms` is still absent — so a user who has since
     * set or cleared the list is never overwritten. Best-effort: a failure just
     * means the defaults live in memory for this run and are retried next time.
     */
    private seedDefaultRooms(index: number, name: string, rooms: RoomDef[]): void {
        try {
            const configPath = this.api.user.configPath();
            const cfg = JSON.parse(readFileSync(configPath, 'utf8')) as {
                platforms?: Array<Record<string, unknown>>;
            };
            const platforms = Array.isArray(cfg.platforms) ? cfg.platforms : [];
            const block = platforms.find((p) => p && p.platform === PLATFORM_NAME);
            const blockDevices = block && Array.isArray(block.devices) ? (block.devices as Array<Record<string, unknown>>) : null;
            if (!blockDevices) {
                return;
            }
            // The entry is located by position (its deviceId may have been looked
            // up rather than configured); the name check guards against the file
            // having been edited since this run's config was loaded.
            const dev = blockDevices[index];
            const sameEntry = dev && (typeof dev.name !== 'string' || dev.name.trim() === '' || dev.name.trim() === name);
            // Only seed when the key is genuinely absent — never clobber a user's
            // set or deliberately-emptied list.
            if (!dev || !sameEntry || dev.rooms !== undefined) {
                return;
            }
            dev.rooms = rooms;
            writeFileSync(configPath, JSON.stringify(cfg, null, 4), 'utf8');
            this.log.info(`Seeded ${rooms.length} default rooms for "${name}" in config.json — rename them in the plugin settings to match your robot's real rooms.`);
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            this.log.warn(`Could not seed default rooms for "${name}" into config.json: ${message}`);
        }
    }
}
