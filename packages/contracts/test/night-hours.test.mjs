// The night of a home, from the hours given at setup. They run against the built package (dist/).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { alertRulesFor, DEFAULT_ALERT_RULE_SETTINGS, restHours } from '../dist/index.js';

const at = (hour, minute = 0) => hour * 60 + minute;
const bedtime = (from, to) => ({ kind: 'Coucher', startMinute: from, endMinute: to });
const wakeUp = (from, to) => ({ kind: 'Lever', startMinute: from, endMinute: to });
const setup = [bedtime(at(21), at(23)), wakeUp(at(7, 30), at(9))];
const standard = DEFAULT_ALERT_RULE_SETTINGS.nightActivity;

describe('night hours', () => {
  it('starts the watched night once the resident is usually in bed', () => {
    const night = alertRulesFor({}, setup).nightActivity;
    assert.equal(night.startMinute, at(23));
    assert.equal(night.endMinute, at(6));
    const lateBedtime = alertRulesFor(null, [bedtime(at(23), at(0, 30))]).nightActivity;
    assert.equal(lateBedtime.startMinute, at(0, 30));
  });

  it('keeps the defaults when the hours are unknown or do not describe a night', () => {
    assert.deepEqual(alertRulesFor(undefined, []), DEFAULT_ALERT_RULE_SETTINGS);
    const unknown = [{ kind: 'Coucher', startMinute: null, endMinute: null }];
    assert.deepEqual(alertRulesFor({}, unknown), DEFAULT_ALERT_RULE_SETTINGS);
    assert.deepEqual(alertRulesFor({}, [bedtime(at(10), at(11))]), DEFAULT_ALERT_RULE_SETTINGS);
  });

  it('never replaces the rules chosen by the family', () => {
    const alertRules = {
      ...DEFAULT_ALERT_RULE_SETTINGS,
      nightActivity: { ...standard, startMinute: at(20) },
    };
    assert.deepEqual(alertRulesFor({ alertRules }, setup), alertRules);
  });

  it('expects no movement from the earliest bedtime to the usual wake-up', () => {
    assert.deepEqual(restHours(standard, setup, 180), {
      startMinute: at(21),
      endMinute: at(7, 30),
    });
    assert.deepEqual(restHours(standard, [], 180), { startMinute: at(22), endMinute: at(6) });
  });

  it('waits for the latest usual wake-up when the threshold is short', () => {
    assert.equal(restHours(standard, setup, 30).endMinute, at(8, 30));
  });
});
