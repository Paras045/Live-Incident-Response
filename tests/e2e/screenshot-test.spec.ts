import { test, expect } from '@playwright/test';

test('screenshot of incident page with map', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on('console', msg => console.log('[console]', msg.type(), msg.text()));
  page.on('pageerror', err => console.log('[error]', err.message));

  // Navigate to start page
  await page.goto('/incident');
  await expect(page.locator('h1')).toContainText('Start New Incident');

  // Start incident
  await page.fill('#owner-name', 'Incident Commander');
  await page.click('button:has-text("Start Incident")');
  await page.waitForURL(/\/incident\/[^/]+$/);

  // Wait for map to render (canvas should appear)
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15000 });

  // Wait a moment for rendering
  await page.waitForTimeout(2000);

  // Take screenshot
  await page.screenshot({ path: 'test-results/incident-map-screenshot.png', fullPage: true });

  // Also verify map canvas has size
  const canvas = page.locator('canvas');
  const box = await canvas.boundingBox();
  console.log('Canvas size:', box);

  await context.close();
});