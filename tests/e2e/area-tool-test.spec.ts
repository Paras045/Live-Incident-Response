import { test, expect } from '@playwright/test';

test('test area tool - draw polygon', async ({ page }) => {
  // Navigate to start page
  await page.goto('http://localhost:5175/incident');
  await expect(page.locator('h1')).toContainText('Start New Incident');

  // Start incident as owner
  await page.fill('#owner-name', 'Test Owner');
  await page.click('button:has-text("Start Incident")');
  await page.waitForURL(/\/incident\/[^/]+$/);

  // Wait for map to render
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(3000);

  // Select Polygon mode (should be default)
  await expect(page.locator('button:has-text("Polygon")')).toHaveClass(/btn-primary/);

  // Click Start Drawing
  await page.click('button:has-text("Start Drawing")');

  // Wait for drawing mode to activate
  await expect(page.locator('button:has-text("Drawing…")')).toBeVisible();

  // Check for hint text
  await expect(page.locator('text=/points placed/')).toBeVisible();

  // Get canvas bounding box for clicking
  const canvas = page.locator('canvas');
  const box = await canvas.boundingBox();
  console.log('Canvas box:', box);

  if (box) {
    // Click 4 points to make a polygon (need at least 3)
    const points = [
      { x: box.x + box.width * 0.3, y: box.y + box.height * 0.3 },
      { x: box.x + box.width * 0.7, y: box.y + box.height * 0.3 },
      { x: box.x + box.width * 0.7, y: box.y + box.height * 0.7 },
      { x: box.x + box.width * 0.3, y: box.y + box.height * 0.7 },
    ];

    for (let i = 0; i < points.length; i++) {
      console.log(`Clicking point ${i + 1}`);
      await page.mouse.click(points[i].x, points[i].y);
      await page.waitForTimeout(500);

      // Check hint updates
      const hint = await page.locator('text=/points placed/').textContent();
      console.log(`Hint after click ${i + 1}:`, hint);
    }

    // Wait a bit for the last point to register
    await page.waitForTimeout(1000);

    // Click Finish button (should be enabled now)
    const finishBtn = page.locator('[data-testid="area-finish"]');
    await expect(finishBtn).toBeEnabled({ timeout: 5000 });
    console.log('Finish button enabled, clicking...');
    await finishBtn.click();

    // Wait for save to complete
    await page.waitForTimeout(3000);

    // Take screenshot
    await page.screenshot({ path: 'test-results/area-polygon-finished.png', fullPage: true });
    console.log('Screenshot saved');
  }
});