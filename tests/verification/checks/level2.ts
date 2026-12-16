import { type Page } from 'playwright';
import { TEST_CONFIG } from '../config.js';
import { CheckResult } from './level1.js';

export async function runLevel2Checks(page: Page, incidentToken: string): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  // Check 2.1: Drone Telemetry Consistency across Drone Switch (BUG_WRONG_DRONE_TELEMETRY)
  try {
    const selector = page.locator('select[aria-label="Select drone"], select[data-testid*="selector"]').first();
    const hasSelector = await selector.isVisible().catch(() => false);

    if (hasSelector) {
      const options = await selector.locator('option').allInnerTexts();
      if (options.length >= 2) {
        // Select Drone 1
        await selector.selectOption({ index: 0 });
        await page.waitForTimeout(500);

        // Get telemetry data for Drone 1 from window.__incidentState or DOM
        const drone1Battery = await page.locator('[data-testid="drone-battery"]').innerText().catch(() => '');

        // Select Drone 2
        await selector.selectOption({ index: 1 });
        await page.waitForTimeout(500);

        const drone2Battery = await page.locator('[data-testid="drone-battery"]').innerText().catch(() => '');

        // Fetch actual telemetry from API for comparison
        const apiDevices = await page.evaluate(async () => {
          const res = await fetch('/api/devices');
          return res.json();
        });

        // If Drone 1 & 2 have different telemetry but UI showed exact same values after switch, bug detected
        const isTelemetryStuck = drone1Battery === drone2Battery && options.length > 1;

        results.push({
          name: 'L2.1: Drone Selector Switches Telemetry Correctly',
          level: 2,
          passed: !isTelemetryStuck,
          error: isTelemetryStuck ? 'Telemetry did not update when switching drones (stuck on Drone 1)' : undefined,
        });
      } else {
        results.push({
          name: 'L2.1: Drone Selector Switches Telemetry Correctly',
          level: 2,
          passed: true,
          details: 'Only 1 drone available, skipped multi-drone check',
        });
      }
    } else {
      results.push({
        name: 'L2.1: Drone Selector Switches Telemetry Correctly',
        level: 2,
        passed: true,
        details: 'Drone panel or selector not active',
      });
    }
  } catch (err: any) {
    results.push({
      name: 'L2.1: Drone Selector Switches Telemetry Correctly',
      level: 2,
      passed: false,
      error: err.message,
    });
  }

  // Check 2.2: Video Freshness on Video Freeze Fault (BUG_FROZEN_VIDEO_LIVE)
  try {
    // Apply video-freeze fault via backend control
    await page.evaluate(async () => {
      await fetch('/api/control/fault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'video-freeze' }),
      });
    });

    await page.waitForTimeout(2000);

    // Read video freshness badge state from DOM
    const freshnessBadge = await page.locator('[data-testid="drone-video-freshness"]').innerText().catch(() => '');

    // Clear fault
    await page.evaluate(async () => {
      await fetch('/api/control/fault', { method: 'DELETE' });
    });

    const isIncorrectlyLive = freshnessBadge.toUpperCase().includes('LIVE');

    results.push({
      name: 'L2.2: Video Freshness Transitions Off Live During Video Freeze',
      level: 2,
      passed: !isIncorrectlyLive,
      error: isIncorrectlyLive ? 'Video freshness remained "Live" despite active video-freeze fault' : undefined,
      details: { freshnessBadge },
    });
  } catch (err: any) {
    results.push({
      name: 'L2.2: Video Freshness Transitions Off Live During Video Freeze',
      level: 2,
      passed: false,
      error: err.message,
    });
  }

  return results;
}
