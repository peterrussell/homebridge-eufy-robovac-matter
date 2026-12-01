/**
 * Plugin identifiers. PLATFORM_NAME must match the `platform` value in the
 * Homebridge config and the `pluginAlias` in config.schema.json.
 */
export const PLUGIN_NAME = 'homebridge-eufy-clean-robovac-matter';
export const PLATFORM_NAME = 'EufyRobovacMatter';

/** How long a cached status is considered fresh before a new fetch (ms). */
export const CACHING_DURATION_MS = 60_000;
/** How often we actively poll the vacuum for a fresh status (ms). */
export const STATUS_POLL_INTERVAL_MS = 30_000;
/** Cloud polling is gentler to stay well under the eufy/Tuya cloud API limits. */
export const CLOUD_POLL_INTERVAL_MS = 60_000;
/** While the LAN link to a novel robot is up, the cloud is only re-read this often (ms). */
export const CLOUD_RESYNC_INTERVAL_MS = 300_000;
/** After a command sent via the cloud, re-read the state this soon (ms) instead of waiting for the next poll. */
export const CLOUD_POST_COMMAND_REFRESH_MS = 4_000;
/** How long to wait for the robot to acknowledge a LAN command or query (ms). */
export const LOCAL_COMMAND_TIMEOUT_MS = 6_000;
/** LAN reconnect backoff: first retry delay and its ceiling (ms). */
export const LOCAL_RECONNECT_MIN_MS = 5_000;
export const LOCAL_RECONNECT_MAX_MS = 60_000;
/** After a failed eufy login, wait this long before the next attempt; doubles per failure up to the ceiling (ms). */
export const LOGIN_RETRY_MIN_MS = 120_000;
export const LOGIN_RETRY_MAX_MS = 3_600_000;
/** Battery percentage at or below which the battery is reported as low. */
export const LOW_BATTERY_THRESHOLD = 10;
/** Battery percentage at or below which the charge level is reported as "warning". */
export const WARNING_BATTERY_THRESHOLD = 20;
