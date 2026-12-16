import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { TEST_CONFIG } from '../config.js';

export async function createTestBrowser(): Promise<{ browser: Browser; context: BrowserContext; page: Page }> {
  const browser = await chromium.launch({
  headless: false, // Headed Chrome uses your laptop's real GPU cleanly and looks great in the video demo!
  args: ['--no-sandbox'],
});
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  return { browser, context, page };
}

export async function createParticipantBrowser(browser: Browser, isMobile = false): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: isMobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    userAgent: isMobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1' : undefined,
  });
  const page = await context.newPage();
  return { context, page };
}
