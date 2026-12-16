#!/usr/bin/env node
import { TEST_CONFIG } from './config.js';
import { createTestBrowser, createParticipantBrowser } from './utils/browser.js';
import { runLevel1Checks } from './checks/level1.js';
import { runLevel2Checks } from './checks/level2.js';
import { runLevel3Checks } from './checks/level3.js';
import { generateReport, writeReportFiles } from './report/generate.js';

async function main() {
  const targetUrl = 'http://localhost:4010';
  console.log('🚀 Starting verification suite...');
  console.log(`Target: ${targetUrl}`);

  const { browser, page: ownerPage } = await createTestBrowser();
  console.log('📱 Owner browser launched');

  try {
    const { page: participantPage } = await createParticipantBrowser(browser, false);
    console.log('👤 Participant browser launched');

    // 1. Start incident through Owner UI so localStorage holds ownerKey & sessionKey
    console.log('🎬 Starting incident via Owner UI...');
    await ownerPage.goto(`${targetUrl}/incident`, { waitUntil: 'domcontentloaded' });

    const ownerInput = ownerPage.locator('input[type="text"]').first();
    await ownerInput.waitFor({ state: 'visible', timeout: 15000 });
    await ownerInput.fill('Test Owner');

    const startBtn = ownerPage.locator('button:has-text("Start")').first();
    await startBtn.click();

    await ownerPage.waitForURL(/\/incident\/[^/]+$/, { timeout: 15000 });
    const incidentUrl = ownerPage.url();
    const incidentToken = incidentUrl.split('/incident/')[1]?.split('?')[0];
    if (!incidentToken) {
      throw new Error(`Could not extract incident token from URL: ${incidentUrl}`);
    }
    console.log(`📋 Incident token: ${incidentToken}`);

    // 2. Participant joins via invite URL
    console.log('🚶 Participant navigating to incident...');
    await participantPage.goto(`${targetUrl}/incident/${incidentToken}`, { waitUntil: 'domcontentloaded' });

const joinInput = participantPage.locator('input[type="text"]:not([readonly])').first();    await joinInput.waitFor({ state: 'visible', timeout: 15000 });
    await joinInput.fill('Test Participant');

    const joinBtn = participantPage.locator('button:has-text("Join")').first();
    await joinBtn.click();
    await participantPage.waitForTimeout(1500);

    // 3. Run all check levels blindly (never reads active bug flags beforehand)
    console.log('\n🔍 Running Level 1 checks...');
    const level1Checks = await runLevel1Checks(ownerPage, participantPage, incidentToken);

    console.log('\n🔍 Running Level 2 checks...');
    const level2Checks = await runLevel2Checks(ownerPage, incidentToken);

    console.log('\n🔍 Running Level 3 checks...');
    const level3Checks = await runLevel3Checks(ownerPage, participantPage, incidentToken);

    // 4. Fetch active bug flags AFTER checks complete (for report metadata only)
    let activeBugFlags: string[] = [];
    try {
      const response = await fetch(`${targetUrl}/api/control/bugs`);
      if (response.ok) {
        const data = await response.json();
        activeBugFlags = data.flags || [];
      }
    } catch {
      // Ignore if endpoint is unreachable
    }

    const report = generateReport(activeBugFlags, level1Checks, level2Checks, level3Checks);
    writeReportFiles(report, 'test-results');

    console.log('\n📊 ===== VERIFICATION SUMMARY =====');
    console.log(`Status: ${report.status}`);
    console.log(`Level 1: ${report.results.level1.passed} passed, ${report.results.level1.failed} failed`);
    console.log(`Level 2: ${report.results.level2.passed} passed, ${report.results.level2.failed} failed`);
    console.log(`Level 3: ${report.results.level3.passed} passed, ${report.results.level3.failed} failed`);

    const allFailed = [
      ...level1Checks.filter(c => !c.passed),
      ...level2Checks.filter(c => !c.passed),
      ...level3Checks.filter(c => !c.passed),
    ];

    if (allFailed.length > 0) {
      console.log('\n❌ Failed checks:');
      for (const check of allFailed) {
        console.log(`  - ${check.name}: ${check.error}`);
      }
    }

    process.exit(report.status === 'HEALTHY' ? 0 : 1);
  } catch (err: any) {
    console.error('💥 Test suite error:', err.message);
    const report = generateReport([], [], [], []);
    report.status = 'BUGS_DETECTED';
    writeReportFiles(report, 'test-results');
    process.exit(1);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});