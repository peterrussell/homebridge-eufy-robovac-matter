/**
 * Publishes a Eufy RoboVac as a native Matter Robotic Vacuum Cleaner using the
 * Homebridge 2.x `api.matter` API, and translates between the Matter RVC
 * clusters and the backend-agnostic `VacuumState` / commands provided by a
 * `VacuumBackend` (local Tuya or eufy cloud).
 */

import type { API, Logging, MatterAccessory } from 'homebridge';

import { type ServiceAreaDef, type VacuumBackend, type VacuumState } from './backends/backend';
import {
    BAT_CHARGE_IS_NOT_CHARGING,
    BAT_LEVEL_OK,
    MATTER_ERR_NONE,
    OP_STATE_CHARGING,
    OP_STATE_DOCKED,
    OP_STATE_ERROR,
    OP_STATE_PAUSED,
    OP_STATE_RUNNING,
    OP_STATE_SEEKING_CHARGER,
    OP_STATE_STOPPED,
    RUN_MODE_CLEANING,
    RUN_MODE_IDLE,
    activityToMatter,
    operationalStateAttributes,
    powerSourceAttributes,
} from './matter-mapping';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings';

export interface MatterVacuumInfo {
    name: string;
    serial: string;
    model?: string;
}

// --- Matter RVC Run Mode tags --------------------------------------------------
const MODE_TAG_IDLE = 0x4000;
const MODE_TAG_CLEANING = 0x4001;

/** The ServiceArea attributes describing a backend's rooms and maps. */
function serviceAreaAttributes(def: ServiceAreaDef): { supportedAreas: unknown[]; supportedMaps: unknown[] } {
    return {
        supportedAreas: def.areas.map((a) => ({
            areaId: a.areaId,
            mapId: a.mapId,
            areaInfo: { locationInfo: { locationName: a.name, floorNumber: null, areaType: null }, landmarkInfo: null },
        })),
        supportedMaps: def.maps,
    };
}

export async function registerEufyMatterVacuum(
    api: API,
    log: Logging,
    info: MatterVacuumInfo,
    backend: VacuumBackend,
): Promise<string | undefined> {
    const matter = api.matter;
    if (!matter || !api.isMatterEnabled()) {
        log.warn(`[${info.name}] Matter is not enabled on this bridge - skipping. Enable Matter for this (child) bridge.`);
        return undefined;
    }

    const uuid = matter.uuid.generate(`${PLUGIN_NAME}:${info.serial}`);

    let lastLoggedError: string | null = null;

    const pushState = (state: VacuumState): void => {
        const { runMode } = activityToMatter(state.activity);
        // Surface the (now label-less) device error in the log, once per change.
        const currentError = state.activity === 'error' ? state.error ?? 'unknown error' : null;
        if (currentError !== lastLoggedError) {
            if (currentError) {
                log.warn(`[${info.name}] device reports error: ${currentError}`);
            } else if (lastLoggedError) {
                log.info(`[${info.name}] device error cleared.`);
            }
            lastLoggedError = currentError;
        }
        // Matter forbids ErrorStateLabel unless the id is manufacturer-specific
        // (128-191), which matter.js rejects anyway - so a device error is sent
        // as a standard error id only, with no label (the human-readable detail
        // is in the log line above). No error sends NoError, which clears it.
        const updates: Array<[string, Record<string, unknown>]> = [
            ['rvcRunMode', { currentMode: runMode }],
            ['rvcOperationalState', operationalStateAttributes(state)],
            ['powerSource', powerSourceAttributes(state)],
        ];
        if (state.cleanMode != null) {
            updates.push(['rvcCleanMode', { currentMode: state.cleanMode }]);
        }
        for (const [cluster, attributes] of updates) {
            matter.updateAccessoryState(uuid, cluster, attributes).catch((error: unknown) => {
                log.debug(`[${info.name}] failed to update Matter cluster ${cluster}:`, error);
            });
        }
    };

    backend.onState(pushState);

    // Leading-edge per-action throttle: if the same command is triggered more
    // than once within this window (e.g. a double-tapped "locate"), only the
    // first reaches the device; the rest are ignored.
    const COMMAND_THROTTLE_MS = 1000;
    const lastCommandAt = new Map<string, number>();

    const execute = async (key: string, description: string, command: () => Promise<void>): Promise<void> => {
        const now = Date.now();
        if (now - (lastCommandAt.get(key) ?? 0) < COMMAND_THROTTLE_MS) {
            log.debug(`[${info.name}] ${description} ignored (repeated within ${COMMAND_THROTTLE_MS}ms)`);
            return;
        }
        lastCommandAt.set(key, now);
        try {
            log.info(`[${info.name}] ${description}`);
            await command();
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            log.error(`[${info.name}] ${description} failed: ${message}`);
            throw new matter.status.Failure(message);
        }
    };

    // Service Area (rooms/zones) is only exposed when the backend provides one.
    const serviceArea = backend.getServiceArea?.() ?? null;

    const accessory: MatterAccessory = {
        UUID: uuid,
        displayName: info.name,
        deviceType: matter.deviceTypes.RoboticVacuumCleaner,
        serialNumber: info.serial,
        manufacturer: 'Eufy',
        model: info.model || 'RoboVac',
        context: { serial: info.serial },
        clusters: {
            rvcRunMode: {
                currentMode: RUN_MODE_IDLE,
                supportedModes: [
                    { label: 'Idle', mode: RUN_MODE_IDLE, modeTags: [{ value: MODE_TAG_IDLE }] },
                    { label: 'Cleaning', mode: RUN_MODE_CLEANING, modeTags: [{ value: MODE_TAG_CLEANING }] },
                ],
            },
            rvcCleanMode: {
                currentMode: 0,
                supportedModes: backend.cleanModes.map((m, mode) => ({ label: m.label, mode, modeTags: m.tags.map((value) => ({ value })) })),
            },
            rvcOperationalState: {
                phaseList: null,
                currentPhase: null,
                operationalState: OP_STATE_DOCKED,
                operationalError: { errorStateId: MATTER_ERR_NONE },
                operationalStateList: [
                    { operationalStateId: OP_STATE_STOPPED },
                    { operationalStateId: OP_STATE_RUNNING },
                    { operationalStateId: OP_STATE_PAUSED },
                    { operationalStateId: OP_STATE_ERROR },
                    { operationalStateId: OP_STATE_SEEKING_CHARGER },
                    { operationalStateId: OP_STATE_CHARGING },
                    { operationalStateId: OP_STATE_DOCKED },
                ],
            },
            powerSource: {
                status: 1,
                order: 0,
                description: 'Battery',
                batPresent: true,
                batQuantity: 1,
                batPercentRemaining: null,
                batChargeLevel: BAT_LEVEL_OK,
                batChargeState: BAT_CHARGE_IS_NOT_CHARGING,
            },
        },
        handlers: {
            rvcRunMode: {
                changeToMode: async (args: { newMode: number }) => {
                    if (args.newMode === RUN_MODE_CLEANING) {
                        await execute('run:clean', 'Start cleaning', () => backend.startCleaning());
                        await matter.updateAccessoryState(uuid, 'rvcRunMode', { currentMode: RUN_MODE_CLEANING });
                        await matter.updateAccessoryState(uuid, 'rvcOperationalState', { operationalState: OP_STATE_RUNNING });
                        return;
                    }
                    if (args.newMode === RUN_MODE_IDLE) {
                        await execute('gohome', 'Return to dock', () => backend.goHome());
                        await matter.updateAccessoryState(uuid, 'rvcRunMode', { currentMode: RUN_MODE_IDLE });
                        await matter.updateAccessoryState(uuid, 'rvcOperationalState', { operationalState: OP_STATE_SEEKING_CHARGER });
                        return;
                    }
                    throw new matter.status.ConstraintError(`Unsupported run mode: ${args.newMode}`);
                },
            },
            rvcCleanMode: {
                changeToMode: async (args: { newMode: number }) => {
                    const mode = backend.cleanModes[args.newMode];
                    if (!mode) {
                        throw new matter.status.ConstraintError(`Unsupported clean mode: ${args.newMode}`);
                    }
                    await execute(`clean:${args.newMode}`, `Set clean mode to ${mode.label}`, () => backend.setCleanMode(args.newMode));
                    await matter.updateAccessoryState(uuid, 'rvcCleanMode', { currentMode: args.newMode });
                },
            },
            identify: {
                // Only acts when the backend supports locating the robot; otherwise a no-op.
                identify: async () => {
                    if (!backend.findRobot) {
                        return;
                    }
                    await execute('identify', 'Locate robot', () => backend.findRobot!());
                },
            },
            rvcOperationalState: {
                pause: async () => {
                    await execute('pause', 'Pause cleaning', () => backend.pause());
                    await matter.updateAccessoryState(uuid, 'rvcOperationalState', { operationalState: OP_STATE_PAUSED });
                },
                resume: async () => {
                    await execute('resume', 'Resume cleaning', () => backend.resume());
                    await matter.updateAccessoryState(uuid, 'rvcRunMode', { currentMode: RUN_MODE_CLEANING });
                    await matter.updateAccessoryState(uuid, 'rvcOperationalState', { operationalState: OP_STATE_RUNNING });
                },
                goHome: async () => {
                    await execute('gohome', 'Return to dock', () => backend.goHome());
                    await matter.updateAccessoryState(uuid, 'rvcRunMode', { currentMode: RUN_MODE_IDLE });
                    await matter.updateAccessoryState(uuid, 'rvcOperationalState', { operationalState: OP_STATE_SEEKING_CHARGER });
                },
            },
        },
    };

    if (serviceArea) {
        (accessory.clusters as Record<string, unknown>).serviceArea = {
            ...serviceAreaAttributes(serviceArea),
            selectedAreas: [],
            currentArea: null,
        };
        (accessory.handlers as Record<string, unknown>).serviceArea = {
            selectAreas: async (args: { newAreas?: number[] }) => {
                const newAreas = args?.newAreas ?? [];
                try {
                    await backend.selectAreas?.(newAreas);
                    await matter.updateAccessoryState(uuid, 'serviceArea', { selectedAreas: newAreas });
                } catch (error: unknown) {
                    throw new matter.status.Failure(error instanceof Error ? error.message : String(error));
                }
            },
        };
    }

    await matter.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
    log.info(`[${info.name}] Published native Matter robot vacuum (serial ${info.serial}, backend: ${backend.kind}).`);

    await backend.start();
    backend.refresh().then(pushState).catch((error: unknown) => {
        log.debug(`[${info.name}] initial state fetch failed:`, error);
    });

    api.on('shutdown', () => {
        backend.stop().catch(() => undefined);
    });

    return uuid;
}
