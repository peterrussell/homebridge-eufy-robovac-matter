/**
 * Pure translation from the backend-agnostic `VacuumState` to Matter attribute
 * values (RvcOperationalState, RvcRunMode, PowerSource). Kept free of any
 * Homebridge / matter.js import so it can be unit-tested with plain node.
 */

import type { VacuumState } from './backends/backend';
import { LOW_BATTERY_THRESHOLD, WARNING_BATTERY_THRESHOLD } from './settings';

// --- Matter RVC Run Mode -----------------------------------------------------
export const RUN_MODE_IDLE = 0;
export const RUN_MODE_CLEANING = 1;

// --- Matter RVC Operational State -------------------------------------------
export const OP_STATE_STOPPED = 0;
export const OP_STATE_RUNNING = 1;
export const OP_STATE_PAUSED = 2;
export const OP_STATE_ERROR = 3;
export const OP_STATE_SEEKING_CHARGER = 64;
export const OP_STATE_CHARGING = 65;
export const OP_STATE_DOCKED = 66;

// --- Matter PowerSource BatChargeState --------------------------------------
export const BAT_CHARGE_IS_CHARGING = 1;
export const BAT_CHARGE_IS_AT_FULL = 2;
export const BAT_CHARGE_IS_NOT_CHARGING = 3;

// --- Matter PowerSource BatChargeLevel --------------------------------------
export const BAT_LEVEL_OK = 0;
export const BAT_LEVEL_WARNING = 1;
export const BAT_LEVEL_CRITICAL = 2;

// Matter RVC OperationalState ErrorStateEnum values we emit. Only standard ids
// are allowed here: ids 128-191 are manufacturer-specific and matter.js rejects
// them, and ErrorStateLabel/Details may ONLY be set alongside an id in that
// 128-191 range - so for standard ids we must NOT attach a label.
export const MATTER_ERR_NONE = 0;
export const MATTER_ERR_UNABLE_TO_COMPLETE = 2; // generic fallback (base OperationalState enum)
export const MATTER_ERR_FAILED_TO_FIND_DOCK = 64;
export const MATTER_ERR_STUCK = 65;
export const MATTER_ERR_DUST_BIN_MISSING = 66;
export const MATTER_ERR_DUST_BIN_FULL = 67;
export const MATTER_ERR_WATER_TANK_EMPTY = 68;
export const MATTER_ERR_WATER_TANK_MISSING = 69;
export const MATTER_ERR_MOP_PAD_MISSING = 71;
// Added to the RVC enum in Matter 1.4.
export const MATTER_ERR_LOW_BATTERY = 72;
export const MATTER_ERR_DIRTY_WATER_TANK_FULL = 74;
export const MATTER_ERR_WHEELS_JAMMED = 76;
export const MATTER_ERR_BRUSH_JAMMED = 77;
export const MATTER_ERR_NAV_SENSOR_OBSCURED = 78;

/**
 * Map eufy novel error codes (see EUFY_ERROR_CODES) to the closest standard
 * Matter RVC error state. Anything not listed (unknown codes, and internal
 * faults such as battery / fan / pump abnormal) falls back to the generic
 * "unable to complete operation".
 */
export const EUFY_TO_MATTER_ERROR: Readonly<Record<number, number>> = {
    1: MATTER_ERR_STUCK, // crash buffer stuck
    2: MATTER_ERR_WHEELS_JAMMED, // wheel stuck
    3: MATTER_ERR_BRUSH_JAMMED, // side brush stuck
    4: MATTER_ERR_BRUSH_JAMMED, // rolling brush stuck
    5: MATTER_ERR_STUCK, // host trapped
    6: MATTER_ERR_STUCK, // machine trapped
    7: MATTER_ERR_STUCK, // wheel overhanging
    8: MATTER_ERR_LOW_BATTERY, // power low shutdown
    13: MATTER_ERR_STUCK, // host tilted
    14: MATTER_ERR_DUST_BIN_MISSING, // no dust box
    17: MATTER_ERR_STUCK, // forbidden area detected
    18: MATTER_ERR_NAV_SENSOR_OBSCURED, // laser cover stuck
    19: MATTER_ERR_NAV_SENSOR_OBSCURED, // laser sensor stuck
    20: MATTER_ERR_NAV_SENSOR_OBSCURED, // laser blocked
    21: MATTER_ERR_FAILED_TO_FIND_DOCK, // dock failed
    40: MATTER_ERR_MOP_PAD_MISSING, // mop cloth dislodged
    50: MATTER_ERR_STUCK, // machine on carpet
    51: MATTER_ERR_NAV_SENSOR_OBSCURED, // camera blocked
    52: MATTER_ERR_FAILED_TO_FIND_DOCK, // unable to leave station
    70: MATTER_ERR_DUST_BIN_FULL, // clean dust collector
    72: MATTER_ERR_WATER_TANK_EMPTY, // low water
    73: MATTER_ERR_DIRTY_WATER_TANK_FULL, // dirty tank full
    74: MATTER_ERR_WATER_TANK_EMPTY, // clean water low
    75: MATTER_ERR_WATER_TANK_MISSING, // water tank absent
    102: MATTER_ERR_WHEELS_JAMMED, // wheel module abnormal
    103: MATTER_ERR_BRUSH_JAMMED, // side brush abnormal
    105: MATTER_ERR_BRUSH_JAMMED, // roller brush motor abnormal
};

/** Pick a spec-valid Matter RVC error id for a device error (never 0, never 128-191). */
export function matterErrorId(errorCode: number | undefined): number {
    return (errorCode !== undefined && EUFY_TO_MATTER_ERROR[errorCode]) || MATTER_ERR_UNABLE_TO_COMPLETE;
}

export function activityToMatter(activity: VacuumState['activity']): { operationalState: number; runMode: number } {
    switch (activity) {
        case 'cleaning':
            return { operationalState: OP_STATE_RUNNING, runMode: RUN_MODE_CLEANING };
        case 'paused':
            return { operationalState: OP_STATE_PAUSED, runMode: RUN_MODE_CLEANING };
        case 'returning':
            return { operationalState: OP_STATE_SEEKING_CHARGER, runMode: RUN_MODE_IDLE };
        case 'charging':
            return { operationalState: OP_STATE_CHARGING, runMode: RUN_MODE_IDLE };
        case 'docked':
            return { operationalState: OP_STATE_DOCKED, runMode: RUN_MODE_IDLE };
        case 'error':
            return { operationalState: OP_STATE_ERROR, runMode: RUN_MODE_IDLE };
        default:
            return { operationalState: OP_STATE_STOPPED, runMode: RUN_MODE_IDLE };
    }
}

/**
 * The RvcOperationalState attributes for a state. Matter requires the two to
 * agree: OperationalState is Error exactly when OperationalError is not
 * NoError. So a device error always yields state Error with a non-zero id
 * (Apple Home then shows the robot as needing attention), and anything else
 * yields NoError - which is what clears it once the robot stops reporting the
 * error.
 */
export function operationalStateAttributes(state: VacuumState): {
    operationalState: number;
    operationalError: { errorStateId: number };
} {
    const { operationalState } = activityToMatter(state.activity);
    return {
        operationalState,
        operationalError: { errorStateId: state.activity === 'error' ? matterErrorId(state.errorCode) : MATTER_ERR_NONE },
    };
}

/**
 * Matter BatChargeLevel for a battery percentage: Critical at or below
 * LOW_BATTERY_THRESHOLD (10 %), Warning at or below WARNING_BATTERY_THRESHOLD
 * (20 %), otherwise OK. An unknown level (negative / not a number) reports OK
 * rather than raising a false alarm.
 */
export function batteryChargeLevel(batteryLevel: number): number {
    if (!Number.isFinite(batteryLevel) || batteryLevel < 0) {
        return BAT_LEVEL_OK;
    }
    if (batteryLevel <= LOW_BATTERY_THRESHOLD) {
        return BAT_LEVEL_CRITICAL;
    }
    return batteryLevel <= WARNING_BATTERY_THRESHOLD ? BAT_LEVEL_WARNING : BAT_LEVEL_OK;
}

export function powerSourceAttributes(state: VacuumState): {
    batPercentRemaining: number | null;
    batChargeLevel: number;
    batChargeState: number;
} {
    const hasLevel = state.batteryLevel >= 0;
    const level = state.batteryLevel;
    return {
        batPercentRemaining: hasLevel ? level * 2 : null, // Matter encodes 0-200 (double the percent)
        batChargeLevel: batteryChargeLevel(level),
        batChargeState:
            state.activity === 'docked' && hasLevel && level >= 100
                ? BAT_CHARGE_IS_AT_FULL
                : state.charging
                    ? BAT_CHARGE_IS_CHARGING
                    : BAT_CHARGE_IS_NOT_CHARGING,
    };
}
