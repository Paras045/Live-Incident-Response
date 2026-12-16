import { chromium } from 'playwright';

async function test() {
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--disable-webgl', '--disable-gpu'],
    headless: true,
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  
  // Log requests
  page.on('request', req => console.log('[REQUEST]', req.method(), req.url()));
  page.on('response', res => console.log('[RESPONSE]', res.status(), res.url()));
  page.on('pageerror', err => console.error('[PAGE ERROR]', err.message));
  
  console.log('Navigating to page...');
  
  try {
    await page.goto('http://localhost:4010/', { waitUntil: 'load', timeout: 30000 });
    console.log('Page loaded successfully');
  } catch (e) {
    console.error('Error:', e);
  }
  
  await browser.close();
}

test().catch(console.error);
