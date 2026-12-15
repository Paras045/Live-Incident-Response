import { test, expect } from '@playwright/test';

const viewports = [
  { name: 'desktop-1280x800', width: 1280, height: 800 },
  { name: 'mobile-390x844', width: 390, height: 844 },
];

for (const vp of viewports) {
  test(`layout at ${vp.name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();

    page.on('console', msg => console.log(`[${vp.name}] [console]`, msg.type(), msg.text()));
    page.on('pageerror', err => console.log(`[${vp.name}] [error]`, err.message));

    // Navigate to start page
    await page.goto('/incident');
    await expect(page.locator('h1')).toContainText('Start New Incident');

    // Start incident
    await page.fill('#owner-name', 'Test Owner');
    await page.click('button:has-text("Start Incident")');
    await page.waitForURL(/\/incident\/[^/]+$/);

    // Wait for map to render (canvas should appear)
    await expect(page.locator('canvas')).toBeVisible({ timeout: 15000 });

    // Wait a moment for rendering
    await page.waitForTimeout(2000);

    // Verify participant list is visible
    await expect(page.locator('.participant-list')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('.participant-item')).toHaveCount(1);

    // Verify map canvas has reasonable size
    const canvas = page.locator('canvas');
    const box = await canvas.boundingBox();
    console.log(`[${vp.name}] Canvas size:`, box);

    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(100);
    expect(box!.height).toBeGreaterThan(100);

    // Verify sidebar/participant list is visible
    const sidebar = page.locator('.incident-sidebar');
    const sidebarBox = await sidebar.boundingBox();
    console.log(`[${vp.name}] Sidebar size:`, sidebarBox);

    // On desktop, sidebar should be next to map
    if (vp.width >= 900) {
      expect(sidebarBox!.x).toBeGreaterThan(box!.x + box!.width - 50); // sidebar to the right of map
    } else {
      // On mobile, sidebar below map
      expect(sidebarBox!.y).toBeGreaterThan(box!.y + box!.height - 50);
    }

    // Take screenshot
    await page.screenshot({ path: `test-results/layout-${vp.name}.png`, fullPage: true });

    await context.close();
  });
}