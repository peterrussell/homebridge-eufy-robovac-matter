"use strict";
/**
 * Pure translation from the backend-agnostic `VacuumState` to Matter attribute
 * values (RvcOperationalState, RvcRunMode, PowerSource). Kept free of any
 * Homebridge / matter.js import so it can be unit-tested with plain node.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.EUFY_TO_MATTER_ERROR = exports.MATTER_ERR_NAV_SENSOR_OBSCURED = exports.MATTER_ERR_BRUSH_JAMMED = exports.MATTER_ERR_WHEELS_JAMMED = exports.MATTER_ERR_DIRTY_WATER_TANK_FULL = exports.MATTER_ERR_LOW_BATTERY = exports.MATTER_ERR_MOP_PAD_MISSING = exports.MATTER_ERR_WATER_TANK_MISSING = exports.MATTER_ERR_WATER_TANK_EMPTY = exports.MATTER_ERR_DUST_BIN_FULL = exports.MATTER_ERR_DUST_BIN_MISSING = exports.MATTER_ERR_STUCK = exports.MATTER_ERR_FAILED_TO_FIND_DOCK = exports.MATTER_ERR_UNABLE_TO_COMPLETE = exports.MATTER_ERR_NONE = exports.BAT_LEVEL_CRITICAL = exports.BAT_LEVEL_WARNING = exports.BAT_LEVEL_OK = exports.BAT_CHARGE_IS_NOT_CHARGING = exports.BAT_CHARGE_IS_AT_FULL = exports.BAT_CHARGE_IS_CHARGING = exports.OP_STATE_DOCKED = exports.OP_STATE_CHARGING = exports.OP_STATE_SEEKING_CHARGER = exports.OP_STATE_ERROR = exports.OP_STATE_PAUSED = exports.OP_STATE_RUNNING = exports.OP_STATE_STOPPED = exports.RUN_MODE_CLEANING = exports.RUN_MODE_IDLE = void 0;
exports.matterErrorId = matterErrorId;
exports.activityToMatter = activityToMatter;
exports.operationalStateAttributes = operationalStateAttributes;
exports.batteryChargeLevel = batteryChargeLevel;
exports.powerSourceAttributes = powerSourceAttributes;
const settings_1 = require("./settings");
// --- Matter RVC Run Mode -----------------------------------------------------
exports.RUN_MODE_IDLE = 0;
exports.RUN_MODE_CLEANING = 1;
// --- Matter RVC Operational State -------------------------------------------
exports.OP_STATE_STOPPED = 0;
exports.OP_STATE_RUNNING = 1;
exports.OP_STATE_PAUSED = 2;
exports.OP_STATE_ERROR = 3;
exports.OP_STATE_SEEKING_CHARGER = 64;
exports.OP_STATE_CHARGING = 65;
exports.OP_STATE_DOCKED = 66;
// --- Matter PowerSource BatChargeState --------------------------------------
exports.BAT_CHARGE_IS_CHARGING = 1;
exports.BAT_CHARGE_IS_AT_FULL = 2;
exports.BAT_CHARGE_IS_NOT_CHARGING = 3;
// --- Matter PowerSource BatChargeLevel --------------------------------------
exports.BAT_LEVEL_OK = 0;
exports.BAT_LEVEL_WARNING = 1;
exports.BAT_LEVEL_CRITICAL = 2;
// Matter RVC OperationalState ErrorStateEnum values we emit. Only standard ids
// are allowed here: ids 128-191 are manufacturer-specific and matter.js rejects
// them, and ErrorStateLabel/Details may ONLY be set alongside an id in that
// 128-191 range - so for standard ids we must NOT attach a label.
exports.MATTER_ERR_NONE = 0;
exports.MATTER_ERR_UNABLE_TO_COMPLETE = 2; // generic fallback (base OperationalState enum)
exports.MATTER_ERR_FAILED_TO_FIND_DOCK = 64;
exports.MATTER_ERR_STUCK = 65;
exports.MATTER_ERR_DUST_BIN_MISSING = 66;
exports.MATTER_ERR_DUST_BIN_FULL = 67;
exports.MATTER_ERR_WATER_TANK_EMPTY = 68;
exports.MATTER_ERR_WATER_TANK_MISSING = 69;
exports.MATTER_ERR_MOP_PAD_MISSING = 71;
// Added to the RVC enum in Matter 1.4.
exports.MATTER_ERR_LOW_BATTERY = 72;
exports.MATTER_ERR_DIRTY_WATER_TANK_FULL = 74;
exports.MATTER_ERR_WHEELS_JAMMED = 76;
exports.MATTER_ERR_BRUSH_JAMMED = 77;
exports.MATTER_ERR_NAV_SENSOR_OBSCURED = 78;
/**
 * Map eufy novel error codes (see EUFY_ERROR_CODES) to the closest standard
 * Matter RVC error state. Anything not listed (unknown codes, and internal
 * faults such as battery / fan / pump abnormal) falls back to the generic
 * "unable to complete operation".
 */
exports.EUFY_TO_MATTER_ERROR = {
    1: exports.MATTER_ERR_STUCK, // crash buffer stuck
    2: exports.MATTER_ERR_WHEELS_JAMMED, // wheel stuck
    3: exports.MATTER_ERR_BRUSH_JAMMED, // side brush stuck
    4: exports.MATTER_ERR_BRUSH_JAMMED, // rolling brush stuck
    5: exports.MATTER_ERR_STUCK, // host trapped
    6: exports.MATTER_ERR_STUCK, // machine trapped
    7: exports.MATTER_ERR_STUCK, // wheel overhanging
    8: exports.MATTER_ERR_LOW_BATTERY, // power low shutdown
    13: exports.MATTER_ERR_STUCK, // host tilted
    14: exports.MATTER_ERR_DUST_BIN_MISSING, // no dust box
    17: exports.MATTER_ERR_STUCK, // forbidden area detected
    18: exports.MATTER_ERR_NAV_SENSOR_OBSCURED, // laser cover stuck
    19: exports.MATTER_ERR_NAV_SENSOR_OBSCURED, // laser sensor stuck
    20: exports.MATTER_ERR_NAV_SENSOR_OBSCURED, // laser blocked
    21: exports.MATTER_ERR_FAILED_TO_FIND_DOCK, // dock failed
    40: exports.MATTER_ERR_MOP_PAD_MISSING, // mop cloth dislodged
    50: exports.MATTER_ERR_STUCK, // machine on carpet
    51: exports.MATTER_ERR_NAV_SENSOR_OBSCURED, // camera blocked
    52: exports.MATTER_ERR_FAILED_TO_FIND_DOCK, // unable to leave station
    70: exports.MATTER_ERR_DUST_BIN_FULL, // clean dust collector
    72: exports.MATTER_ERR_WATER_TANK_EMPTY, // low water
    73: exports.MATTER_ERR_DIRTY_WATER_TANK_FULL, // dirty tank full
    74: exports.MATTER_ERR_WATER_TANK_EMPTY, // clean water low
    75: exports.MATTER_ERR_WATER_TANK_MISSING, // water tank absent
    102: exports.MATTER_ERR_WHEELS_JAMMED, // wheel module abnormal
    103: exports.MATTER_ERR_BRUSH_JAMMED, // side brush abnormal
    105: exports.MATTER_ERR_BRUSH_JAMMED, // roller brush motor abnormal
};
/** Pick a spec-valid Matter RVC error id for a device error (never 0, never 128-191). */
function matterErrorId(errorCode) {
    return (errorCode !== undefined && exports.EUFY_TO_MATTER_ERROR[errorCode]) || exports.MATTER_ERR_UNABLE_TO_COMPLETE;
}
function activityToMatter(activity) {
    switch (activity) {
        case 'cleaning':
            return { operationalState: exports.OP_STATE_RUNNING, runMode: exports.RUN_MODE_CLEANING };
        case 'paused':
            return { operationalState: exports.OP_STATE_PAUSED, runMode: exports.RUN_MODE_CLEANING };
        case 'returning':
            return { operationalState: exports.OP_STATE_SEEKING_CHARGER, runMode: exports.RUN_MODE_IDLE };
        case 'charging':
            return { operationalState: exports.OP_STATE_CHARGING, runMode: exports.RUN_MODE_IDLE };
        case 'docked':
            return { operationalState: exports.OP_STATE_DOCKED, runMode: exports.RUN_MODE_IDLE };
        case 'error':
            return { operationalState: exports.OP_STATE_ERROR, runMode: exports.RUN_MODE_IDLE };
        default:
            return { operationalState: exports.OP_STATE_STOPPED, runMode: exports.RUN_MODE_IDLE };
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
function operationalStateAttributes(state) {
    const { operationalState } = activityToMatter(state.activity);
    return {
        operationalState,
        operationalError: { errorStateId: state.activity === 'error' ? matterErrorId(state.errorCode) : exports.MATTER_ERR_NONE },
    };
}
/**
 * Matter BatChargeLevel for a battery percentage: Critical at or below
 * LOW_BATTERY_THRESHOLD (10 %), Warning at or below WARNING_BATTERY_THRESHOLD
 * (20 %), otherwise OK. An unknown level (negative / not a number) reports OK
 * rather than raising a false alarm.
 */
function batteryChargeLevel(batteryLevel) {
    if (!Number.isFinite(batteryLevel) || batteryLevel < 0) {
        return exports.BAT_LEVEL_OK;
    }
    if (batteryLevel <= settings_1.LOW_BATTERY_THRESHOLD) {
        return exports.BAT_LEVEL_CRITICAL;
    }
    return batteryLevel <= settings_1.WARNING_BATTERY_THRESHOLD ? exports.BAT_LEVEL_WARNING : exports.BAT_LEVEL_OK;
}
function powerSourceAttributes(state) {
    const hasLevel = state.batteryLevel >= 0;
    const level = state.batteryLevel;
    return {
        batPercentRemaining: hasLevel ? level * 2 : null, // Matter encodes 0-200 (double the percent)
        batChargeLevel: batteryChargeLevel(level),
        batChargeState: state.activity === 'docked' && hasLevel && level >= 100
            ? exports.BAT_CHARGE_IS_AT_FULL
            : state.charging
                ? exports.BAT_CHARGE_IS_CHARGING
                : exports.BAT_CHARGE_IS_NOT_CHARGING,
    };
}
//# sourceMappingURL=matter-mapping.js.map