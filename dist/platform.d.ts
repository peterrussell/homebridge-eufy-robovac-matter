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
import type { API, DynamicPlatformPlugin, Logging, PlatformAccessory, PlatformConfig } from 'homebridge';
export declare class EufyRobovacMatterPlatform implements DynamicPlatformPlugin {
    private readonly log;
    private readonly config;
    private readonly api;
    private readonly staleAccessories;
    /** One cloud session per eufy account, shared by all of that account's robots. */
    private readonly sessions;
    /** Device IDs already taken by a configured robot (so discovery never hands one out twice). */
    private readonly claimedDeviceIds;
    constructor(log: Logging, config: PlatformConfig, api: API);
    configureAccessory(accessory: PlatformAccessory): void;
    private publishVacuums;
    private sessionFor;
    /**
     * Find the robot for a cloud device configured without a `deviceId`: the
     * account's only novel-protocol robot, or - when there are several - the
     * one whose eufy app name matches the configured name. Returns undefined
     * (after explaining why in the log) when it cannot be decided.
     */
    private discoverDeviceId;
    /** Validate config and construct the appropriate backend for each device. */
    private buildDevices;
    /**
     * Persist seeded default rooms into config.json for the device at `index` that has no
     * `rooms` key yet. Re-reads the file so a concurrent edit is respected, and
     * only ever writes when `rooms` is still absent — so a user who has since
     * set or cleared the list is never overwritten. Best-effort: a failure just
     * means the defaults live in memory for this run and are retried next time.
     */
    private seedDefaultRooms;
}
