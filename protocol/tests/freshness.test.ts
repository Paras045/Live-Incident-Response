import { describe, expect, it } from 'vitest';
import { computeFreshness, computeDroneFreshness, computeParticipantFreshness, FRESHNESS_THRESHOLDS, type FreshnessState } from '../src/index';

describe('computeFreshness', () => {
  const now = 1000000; // fixed server time

  it('returns Unavailable when lastUpdateMs is undefined', () => {
    expect(computeFreshness(undefined, now)).toBe('Unavailable');
  });

  it('returns Unavailable when lastUpdateMs is null', () => {
    expect(computeFreshness(null as any, now)).toBe('Unavailable');
  });

  it('returns Live when age < 5s', () => {
    expect(computeFreshness(now - 1000, now)).toBe('Live');
    expect(computeFreshness(now - 4999, now)).toBe('Live');
  });

  it('returns Delayed when 5s <= age < 15s', () => {
    expect(computeFreshness(now - 5000, now)).toBe('Delayed');
    expect(computeFreshness(now - 10000, now)).toBe('Delayed');
    expect(computeFreshness(now - 14999, now)).toBe('Delayed');
  });

  it('returns Stale when 15s <= age < 60s', () => {
    expect(computeFreshness(now - 15000, now)).toBe('Stale');
    expect(computeFreshness(now - 30000, now)).toBe('Stale');
    expect(computeFreshness(now - 59999, now)).toBe('Stale');
  });

  it('returns Disconnected when age >= 60s', () => {
    expect(computeFreshness(now - 60000, now)).toBe('Disconnected');
    expect(computeFreshness(now - 120000, now)).toBe('Disconnected');
    expect(computeFreshness(now - 3600000, now)).toBe('Disconnected');
  });

  it('uses custom thresholds', () => {
    const custom = { live: 1000, delayed: 2000, stale: 3000 };
    expect(computeFreshness(now - 500, now, custom)).toBe('Live');
    expect(computeFreshness(now - 1000, now, custom)).toBe('Delayed');
    expect(computeFreshness(now - 2000, now, custom)).toBe('Stale');
    expect(computeFreshness(now - 3000, now, custom)).toBe('Disconnected');
  });
});

describe('computeDroneFreshness', () => {
  const now = 1000000;

  it('delegates to computeFreshness with drone payload timestamp', () => {
    expect(computeDroneFreshness(now - 1000, now)).toBe('Live');
    expect(computeDroneFreshness(now - 10000, now)).toBe('Delayed');
    expect(computeDroneFreshness(now - 20000, now)).toBe('Stale');
    expect(computeDroneFreshness(now - 70000, now)).toBe('Disconnected');
    expect(computeDroneFreshness(undefined, now)).toBe('Unavailable');
  });
});

describe('computeParticipantFreshness', () => {
  const now = 1000000;

  it('delegates to computeFreshness with participant location timestamp', () => {
    expect(computeParticipantFreshness(now - 1000, now)).toBe('Live');
    expect(computeParticipantFreshness(now - 10000, now)).toBe('Delayed');
    expect(computeParticipantFreshness(now - 20000, now)).toBe('Stale');
    expect(computeParticipantFreshness(now - 70000, now)).toBe('Disconnected');
    expect(computeParticipantFreshness(undefined, now)).toBe('Unavailable');
  });
});

describe('FRESHNESS_THRESHOLDS constant', () => {
  it('has the expected default values', () => {
    expect(FRESHNESS_THRESHOLDS.live).toBe(5000);
    expect(FRESHNESS_THRESHOLDS.delayed).toBe(15000);
    expect(FRESHNESS_THRESHOLDS.stale).toBe(60000);
  });
});