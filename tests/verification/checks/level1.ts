import { type Page } from 'playwright';

export interface CheckResult {
  name: string;
  level: number;
  passed: boolean;
  error?: string;
  details?: any;
}

export async function runLevel1Checks(
  ownerPage: Page,
  participantPage: Page,
  incidentToken: string
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const targetUrl = 'http://localhost:4010';

  // Check 1.1: Start/Join Page Load (Fresh browser context shows editable join input)
  let freshContext: any;
  try {
    freshContext = await participantPage.context().browser()!.newContext({
      viewport: { width: 390, height: 844 }, // Also validates mobile viewport
    });
    const joinPage = await freshContext.newPage();

    await joinPage.goto(`${targetUrl}/incident/${incidentToken}`, { waitUntil: 'domcontentloaded' });
    const joinInput = joinPage.locator('input[type="text"]:not([readonly])').first();
    await joinInput.waitFor({ state: 'visible', timeout: 10000 });
    const isParticipantOk = await joinInput.isVisible();

    results.push({
      name: 'L1.1: Start/Join Page Load (Mobile & Desktop)',
      level: 1,
      passed: isParticipantOk,
    });

    // Check 1.2: Double-Join Protection (BUG_DOUBLE_JOIN verification)
    await joinInput.fill('Double Joiner');
    const joinBtn = joinPage.locator('button:has-text("Join")').first();

    // Trigger rapid double click
    await joinBtn.click({ clickCount: 2, delay: 30 }).catch(() => {});
    await joinPage.waitForTimeout(2000);

    // Read participants directly from owner's live __incidentState (no unauthenticated fetch)
    const participants: any[] = await ownerPage.evaluate(
      () => (window as any).__incidentState?.participants || []
    );

    const doubleJoiners = participants.filter((p: any) => p.name === 'Double Joiner');
    const hasDuplicate = doubleJoiners.length > 1;

    results.push({
      name: 'L1.2: Single Participant Join (No Double-Join)',
      level: 1,
      passed: !hasDuplicate,
      error: hasDuplicate
        ? `Detected ${doubleJoiners.length} duplicate participant entries for same request`
        : undefined,
      details: { doubleJoinersCount: doubleJoiners.length },
    });
  } catch (err: any) {
    results.push({
      name: 'L1.1 / L1.2: Join & Double-Join Protection',
      level: 1,
      passed: false,
      error: err.message,
    });
  } finally {
    if (freshContext) await freshContext.close().catch(() => {});
  }

  return results;
}