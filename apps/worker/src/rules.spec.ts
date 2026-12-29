import { describe, expect, it } from 'vitest';
import {
  clearanceConfirmed,
  countNightActivity,
  countCurrentNightActivity,
  isDoorOpenTooLong,
  isInMinuteWindow,
  isStale,
  isUnavailableLongEnough,
  devicesWithBatteryPercentage,
  isBatteryLowFlag,
  numericPayload,
  offlineReporterByDevice,
  persistentTemperatureViolation,
  sensorCoverageState,
  shouldOpenInactivityAlert,
} from './rules.js';

const now = new Date('2026-08-09T12:00:00.000Z');

describe('deterministic alert rules', () => {
  it('marks missing or old sensors as stale and accepts a recent sensor', () => {
    expect(isStale(null, now, 120)).toBe(true);
    expect(isStale(new Date('2026-08-09T09:59:00.000Z'), now, 120)).toBe(true);
    expect(isStale(new Date('2026-08-09T11:30:00.000Z'), now, 120)).toBe(false);
  });

  it('requires a door to remain open for the configured duration', () => {
    expect(isDoorOpenTooLong({ open: true }, new Date('2026-08-09T11:54:00Z'), now, 5)).toBe(true);
    expect(isDoorOpenTooLong({ open: false }, new Date('2026-08-09T11:50:00Z'), now, 5)).toBe(
      false,
    );
    expect(isDoorOpenTooLong({ open: 'false' }, new Date('2026-08-09T11:50:00Z'), now, 5)).toBe(
      false,
    );
  });

  it('requires a continuous temperature violation and resets after normal data', () => {
    const low = persistentTemperatureViolation(
      [
        { occurredAt: new Date('2026-08-09T11:30:00Z'), value: 16.8 },
        { occurredAt: new Date('2026-08-09T11:50:00Z'), value: 16.5 },
      ],
      now,
      17,
      15,
      'low',
    );
    expect(low.active).toBe(true);
    const recovered = persistentTemperatureViolation(
      [
        { occurredAt: new Date('2026-08-09T11:30:00Z'), value: 16.5 },
        { occurredAt: new Date('2026-08-09T11:55:00Z'), value: 18 },
      ],
      now,
      17,
      15,
      'low',
    );
    expect(recovered.active).toBe(false);
    expect(
      persistentTemperatureViolation(
        [{ occurredAt: new Date('2026-08-09T11:40:00Z'), value: 16.5 }],
        now,
        17,
        15,
        'low',
      ).active,
    ).toBe(false);
    expect(
      persistentTemperatureViolation(
        [
          { occurredAt: new Date('2026-08-09T08:00:00Z'), value: 16.5 },
          { occurredAt: new Date('2026-08-09T08:20:00Z'), value: 16.2 },
        ],
        now,
        17,
        15,
        'low',
      ).active,
    ).toBe(false);
  });

  it('keeps a cold room reported between two measurements of an hourly sensor', () => {
    const readings = [
      { occurredAt: new Date('2026-08-09T09:30:00Z'), value: 16.4 },
      { occurredAt: new Date('2026-08-09T10:35:00Z'), value: 16.3 },
    ];
    expect(persistentTemperatureViolation(readings, now, 17, 15, 'low').active).toBe(true);
  });

  it('supports an overnight activity window in the home timezone', () => {
    expect(isInMinuteWindow(23 * 60, 22 * 60, 6 * 60)).toBe(true);
    expect(isInMinuteWindow(3 * 60, 22 * 60, 6 * 60)).toBe(true);
    expect(isInMinuteWindow(12 * 60, 22 * 60, 6 * 60)).toBe(false);
    expect(
      countNightActivity(
        [new Date('2026-08-09T00:10:00Z'), new Date('2026-08-09T10:00:00Z')],
        'Europe/Paris',
        22 * 60,
        6 * 60,
      ),
    ).toBe(1);
    const duringNight = new Date('2026-08-09T23:30:00Z');
    expect(
      countCurrentNightActivity(
        [
          new Date('2026-08-09T02:30:00Z'),
          new Date('2026-08-09T21:00:00Z'),
          new Date('2026-08-09T21:02:00Z'),
          new Date('2026-08-09T21:10:00Z'),
          new Date('2026-08-09T23:00:00Z'),
        ],
        duringNight,
        'Europe/Paris',
        22 * 60,
        6 * 60,
      ),
    ).toBe(2);
    expect(
      countCurrentNightActivity(
        [new Date('2026-08-09T21:00:00Z')],
        new Date('2026-08-10T12:00:00Z'),
        'Europe/Paris',
        22 * 60,
        6 * 60,
      ),
    ).toBe(0);
  });

  describe('times out of bed at night', () => {
    const night = (times: string[], at = '2026-01-15T04:30:00Z') =>
      countCurrentNightActivity(
        times.map((time) => new Date(time)),
        new Date(at),
        'Europe/Paris',
        22 * 60,
        6 * 60,
      );

    it('counts a slow trip to the bathroom once', () => {
      expect(
        night([
          '2026-01-15T02:00:00Z',
          '2026-01-15T02:06:00Z',
          '2026-01-15T02:12:00Z',
          '2026-01-15T02:19:00Z',
        ]),
      ).toBe(1);
    });

    it('does not count an evening that goes on after the start of the night', () => {
      expect(night(['2026-01-14T20:52:00Z', '2026-01-14T21:01:00Z', '2026-01-14T21:09:00Z'])).toBe(
        0,
      );
    });

    it('counts someone who keeps walking around for more than an hour', () => {
      const start = new Date('2026-01-15T01:00:00Z').getTime();
      const walking = Array.from({ length: 13 }, (_, index) =>
        new Date(start + index * 5 * 60_000).toISOString(),
      );
      expect(night(walking)).toBe(3);
    });
  });

  describe('inactivity and sleep', () => {
    const rest = { startMinute: 21 * 60, endMinute: 7 * 60 + 30, timezone: 'Europe/Paris' };
    const bedtime = new Date('2026-01-14T21:30:00Z'); // 22:30 in Paris
    const alert = (at: string, during: typeof rest | null = rest, last = bedtime) =>
      shouldOpenInactivityAlert(last, new Date(at), 180, 'READY', during);

    it('does not wake the family while the resident sleeps', () => {
      expect(alert('2026-01-15T00:30:00Z')).toBe(false);
      expect(alert('2026-01-15T06:00:00Z')).toBe(false);
      expect(alert('2026-01-15T09:25:00Z')).toBe(false);
    });

    it('tells the family when nobody got up in the morning', () => {
      expect(alert('2026-01-15T09:31:00Z')).toBe(true);
    });

    it('reports at any hour someone who left the bedroom and no longer moves', () => {
      expect(alert('2026-01-15T00:30:00Z', null)).toBe(true);
    });

    it('keeps an alert opened in the day during the night that follows', () => {
      const afternoon = new Date('2026-01-14T14:00:00Z');
      expect(alert('2026-01-14T17:00:00Z', rest, afternoon)).toBe(true);
      expect(alert('2026-01-15T02:00:00Z', rest, afternoon)).toBe(true);
    });

    it('always alerts after a full day, whatever the hours given at setup', () => {
      const wholeDay = { startMinute: 0, endMinute: 1_439, timezone: 'Europe/Paris' };
      expect(alert('2026-01-16T00:31:00Z', wholeDay)).toBe(true);
    });
  });

  it('reads safe numeric values from sensor payloads', () => {
    expect(numericPayload({ value: 8 })).toBe(8);
    expect(numericPayload({ value: '15.5' })).toBe(15.5);
    expect(numericPayload({ value: 'unknown' })).toBeNull();
  });

  it('does not report a coverage outage before a real sensor is configured', () => {
    expect(sensorCoverageState(0, 0)).toBe('UNCONFIGURED');
    expect(sensorCoverageState(2, 0)).toBe('OUTAGE');
    expect(sensorCoverageState(2, 1)).toBe('OUTAGE');
    expect(sensorCoverageState(2, 2)).toBe('READY');
    expect(shouldOpenInactivityAlert(null, now, 180, 'READY')).toBe(false);
    expect(shouldOpenInactivityAlert(new Date('2026-08-09T08:00:00Z'), now, 180, 'OUTAGE')).toBe(
      false,
    );
    expect(shouldOpenInactivityAlert(new Date('2026-08-09T08:00:00Z'), now, 180, 'READY')).toBe(
      true,
    );
  });

  it('respects the configured unavailability delay without treating silence as an outage', () => {
    expect(isUnavailableLongEnough(true, new Date('2026-08-09T08:00:00Z'), now, 120)).toBe(false);
    expect(isUnavailableLongEnough(false, null, now, 120)).toBe(false);
    expect(isUnavailableLongEnough(false, new Date('2026-08-09T11:00:00Z'), now, 120)).toBe(false);
    expect(isUnavailableLongEnough(false, new Date('2026-08-09T09:00:00Z'), now, 120)).toBe(true);
  });

  it('requires a sustained return to normal before closing or reopening an alert', () => {
    expect(clearanceConfirmed(null, now)).toBe(false);
    expect(clearanceConfirmed(new Date('2026-08-09T11:59:00Z'), now)).toBe(false);
    expect(clearanceConfirmed(new Date('2026-08-09T11:58:00Z'), now)).toBe(true);
  });

  it('reports an offline SNZB-02P once, through its main measurement', () => {
    const reporters = offlineReporterByDevice([
      { id: 's-battery', deviceId: 'snzb-02p', capability: 'battery' },
      { id: 's-temperature', deviceId: 'snzb-02p', capability: 'temperature' },
      { id: 's-humidity', deviceId: 'snzb-02p', capability: 'humidity' },
      { id: 's-low-battery', deviceId: 'snzb-04p', capability: 'battery' },
      { id: 'z-contact', deviceId: 'snzb-04p', capability: 'contact' },
      { id: 'standalone', deviceId: null, capability: 'motion' },
    ]);
    expect(reporters.get('snzb-02p')).toBe('s-humidity');
    expect(reporters.get('snzb-04p')).toBe('z-contact');
    expect(reporters.has('standalone')).toBe(false);
  });

  it('lets the battery percentage alert for a SNZB-04P that also reports battery_low', () => {
    const lowFlag = { value: 0, low: true, unit: '%' };
    expect(isBatteryLowFlag(lowFlag)).toBe(true);
    expect(isBatteryLowFlag({ value: 8, unit: '%' })).toBe(false);
    const devices = devicesWithBatteryPercentage([
      { deviceId: 'snzb-04p', capability: 'battery', payload: lowFlag },
      { deviceId: 'snzb-04p', capability: 'battery', payload: { value: 8, unit: '%' } },
      { deviceId: 'hs1sa-e', capability: 'battery', payload: lowFlag },
    ]);
    expect([...devices]).toEqual(['snzb-04p']);
  });
});
