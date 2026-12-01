'use strict';
// Unit tests for the VacuumState -> Matter attribute mapping. Synthetic values only.
const test = require('node:test');
const assert = require('node:assert/strict');

const m = require('../dist/matter-mapping');
const { EUFY_ERROR_CODES } = require('../dist/eufy/constants');

const state = (over) => ({ activity: 'docked', batteryLevel: 80, charging: true, error: null, cleanMode: null, ...over });

test('known eufy error codes map to the matching Matter RVC error state', () => {
    const expected = {
        1: 65, 5: 65, 6: 65, 7: 65, 13: 65, 17: 65, 50: 65, // Stuck
        2: 76, 102: 76, // WheelsJammed
        3: 77, 4: 77, 103: 77, 105: 77, // BrushJammed
        8: 72, // LowBattery
        14: 66, // DustBinMissing
        18: 78, 19: 78, 20: 78, 51: 78, // NavigationSensorObscured
        21: 64, 52: 64, // FailedToFindChargingDock
        40: 71, // MopCleaningPadMissing
        70: 67, // DustBinFull
        72: 68, 74: 68, // WaterTankEmpty
        73: 74, // DirtyWaterTankFull
        75: 69, // WaterTankMissing
    };
    for (const [code, id] of Object.entries(expected)) {
        assert.equal(m.matterErrorId(Number(code)), id, `eufy code ${code}`);
    }
});

test('unmapped, unknown and missing codes fall back to UnableToCompleteOperation', () => {
    for (const code of [101, 104, 106, 9999, undefined]) {
        assert.equal(m.matterErrorId(code), 2);
    }
});

test('every error id is a standard Matter id: never NoError, never manufacturer-specific', () => {
    const standard = new Set([1, 2, 3, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78]);
    for (const code of Object.keys(EUFY_ERROR_CODES).map(Number).filter((c) => c !== 0)) {
        assert.ok(standard.has(m.matterErrorId(code)), `eufy code ${code} -> ${m.matterErrorId(code)}`);
    }
});

test('a device error puts RvcOperationalState in Error with a non-zero error id', () => {
    const attrs = m.operationalStateAttributes(state({ activity: 'error', error: 'wheel stuck', errorCode: 2, charging: false }));
    assert.deepEqual(attrs, { operationalState: 3, operationalError: { errorStateId: 76 } });
    assert.deepEqual(Object.keys(attrs.operationalError), ['errorStateId'], 'no label/details may be attached to a standard id');
});

test('an error without a code (FAULT state, legacy backend) still reports a generic error', () => {
    const attrs = m.operationalStateAttributes(state({ activity: 'error', error: 'something', charging: false }));
    assert.deepEqual(attrs, { operationalState: 3, operationalError: { errorStateId: 2 } });
});

test('the error clears when the device stops reporting it', () => {
    for (const activity of ['cleaning', 'paused', 'returning', 'charging', 'docked', 'stopped']) {
        // errorCode left over on purpose: only the activity decides.
        const attrs = m.operationalStateAttributes(state({ activity, errorCode: 2 }));
        assert.equal(attrs.operationalError.errorStateId, 0, activity);
        assert.notEqual(attrs.operationalState, 3, activity);
    }
});

test('activities map to operational state and run mode', () => {
    assert.deepEqual(m.activityToMatter('cleaning'), { operationalState: 1, runMode: 1 });
    assert.deepEqual(m.activityToMatter('paused'), { operationalState: 2, runMode: 1 });
    assert.deepEqual(m.activityToMatter('returning'), { operationalState: 64, runMode: 0 });
    assert.deepEqual(m.activityToMatter('charging'), { operationalState: 65, runMode: 0 });
    assert.deepEqual(m.activityToMatter('docked'), { operationalState: 66, runMode: 0 });
    assert.deepEqual(m.activityToMatter('error'), { operationalState: 3, runMode: 0 });
    assert.deepEqual(m.activityToMatter('stopped'), { operationalState: 0, runMode: 0 });
});

test('battery charge level: Critical <= 10 %, Warning <= 20 %, else OK', () => {
    const OK = 0, WARNING = 1, CRITICAL = 2;
    const cases = [[100, OK], [50, OK], [21, OK], [20, WARNING], [15, WARNING], [11, WARNING], [10, CRITICAL], [5, CRITICAL], [0, CRITICAL]];
    for (const [level, expected] of cases) {
        assert.equal(m.batteryChargeLevel(level), expected, `${level} %`);
    }
});

test('an unknown battery level reports OK, not an alarm', () => {
    for (const level of [-1, NaN, undefined]) {
        assert.equal(m.batteryChargeLevel(level), 0);
    }
    assert.deepEqual(m.powerSourceAttributes(state({ batteryLevel: -1, charging: false, activity: 'stopped' })), {
        batPercentRemaining: null, batChargeLevel: 0, batChargeState: 3,
    });
});

test('power source attributes carry percent, charge level and charge state', () => {
    assert.deepEqual(m.powerSourceAttributes(state({ activity: 'cleaning', batteryLevel: 18, charging: false })), {
        batPercentRemaining: 36, batChargeLevel: 1, batChargeState: 3,
    });
    assert.deepEqual(m.powerSourceAttributes(state({ activity: 'charging', batteryLevel: 8, charging: true })), {
        batPercentRemaining: 16, batChargeLevel: 2, batChargeState: 1,
    });
    assert.deepEqual(m.powerSourceAttributes(state({ activity: 'docked', batteryLevel: 100, charging: true })), {
        batPercentRemaining: 200, batChargeLevel: 0, batChargeState: 2,
    });
});
