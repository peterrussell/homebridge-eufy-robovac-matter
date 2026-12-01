/**
 * Pure translation from the backend-agnostic `VacuumState` to Matter attribute
 * values (RvcOperationalState, RvcRunMode, PowerSource). Kept free of any
 * Homebridge / matter.js import so it can be unit-tested with plain node.
 */
import type { VacuumState } from './backends/backend';
export declare const RUN_MODE_IDLE = 0;
export declare const RUN_MODE_CLEANING = 1;
export declare const OP_STATE_STOPPED = 0;
export declare const OP_STATE_RUNNING = 1;
export declare const OP_STATE_PAUSED = 2;
export declare const OP_STATE_ERROR = 3;
export declare const OP_STATE_SEEKING_CHARGER = 64;
export declare const OP_STATE_CHARGING = 65;
export declare const OP_STATE_DOCKED = 66;
export declare const BAT_CHARGE_IS_CHARGING = 1;
export declare const BAT_CHARGE_IS_AT_FULL = 2;
export declare const BAT_CHARGE_IS_NOT_CHARGING = 3;
export declare const BAT_LEVEL_OK = 0;
export declare const BAT_LEVEL_WARNING = 1;
export declare const BAT_LEVEL_CRITICAL = 2;
export declare const MATTER_ERR_NONE = 0;
export declare const MATTER_ERR_UNABLE_TO_COMPLETE = 2;
export declare const MATTER_ERR_FAILED_TO_FIND_DOCK = 64;
export declare const MATTER_ERR_STUCK = 65;
export declare const MATTER_ERR_DUST_BIN_MISSING = 66;
export declare const MATTER_ERR_DUST_BIN_FULL = 67;
export declare const MATTER_ERR_WATER_TANK_EMPTY = 68;
export declare const MATTER_ERR_WATER_TANK_MISSING = 69;
export declare const MATTER_ERR_MOP_PAD_MISSING = 71;
export declare const MATTER_ERR_LOW_BATTERY = 72;
export declare const MATTER_ERR_DIRTY_WATER_TANK_FULL = 74;
export declare const MATTER_ERR_WHEELS_JAMMED = 76;
export declare const MATTER_ERR_BRUSH_JAMMED = 77;
export declare const MATTER_ERR_NAV_SENSOR_OBSCURED = 78;
/**
 * Map eufy novel error codes (see EUFY_ERROR_CODES) to the closest standard
 * Matter RVC error state. Anything not listed (unknown codes, and internal
 * faults such as battery / fan / pump abnormal) falls back to the generic
 * "unable to complete operation".
 */
export declare const EUFY_TO_MATTER_ERROR: Readonly<Record<number, number>>;
/** Pick a spec-valid Matter RVC error id for a device error (never 0, never 128-191). */
export declare function matterErrorId(errorCode: number | undefined): number;
export declare function activityToMatter(activity: VacuumState['activity']): {
    operationalState: number;
    runMode: number;
};
/**
 * The RvcOperationalState attributes for a state. Matter requires the two to
 * agree: OperationalState is Error exactly when OperationalError is not
 * NoError. So a device error always yields state Error with a non-zero id
 * (Apple Home then shows the robot as needing attention), and anything else
 * yields NoError - which is what clears it once the robot stops reporting the
 * error.
 */
export declare function operationalStateAttributes(state: VacuumState): {
    operationalState: number;
    operationalError: {
        errorStateId: number;
    };
};
/**
 * Matter BatChargeLevel for a battery percentage: Critical at or below
 * LOW_BATTERY_THRESHOLD (10 %), Warning at or below WARNING_BATTERY_THRESHOLD
 * (20 %), otherwise OK. An unknown level (negative / not a number) reports OK
 * rather than raising a false alarm.
 */
export declare function batteryChargeLevel(batteryLevel: number): number;
export declare function powerSourceAttributes(state: VacuumState): {
    batPercentRemaining: number | null;
    batChargeLevel: number;
    batChargeState: number;
};
