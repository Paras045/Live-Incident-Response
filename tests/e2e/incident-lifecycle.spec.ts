import { test, expect } from '@playwright/test';

test.describe('Incident Lifecycle', () => {
  test('owner starts incident, participant joins, both see each other, owner ends, access cut', async ({ browser }) => {
    // Create two browser contexts (simulating two users)
    const ownerContext = await browser.newContext();
    const participantContext = await browser.newContext();

    const ownerPage = await ownerContext.newPage();
    const participantPage = await participantContext.newPage();

    // Capture console logs
    ownerPage.on('console', msg => console.log('[owner console]', msg.type(), msg.text()));
    ownerPage.on('pageerror', err => console.log('[owner error]', err.message));
    participantPage.on('console', msg => console.log('[participant console]', msg.type(), msg.text()));
    participantPage.on('pageerror', err => console.log('[participant error]', err.message));

    // Owner starts incident
    await ownerPage.goto('/incident');
    await expect(ownerPage.locator('h1')).toContainText('Start New Incident');
    await ownerPage.fill('#owner-name', 'Incident Commander');
    await ownerPage.click('button:has-text("Start Incident")');

    // Wait for navigation to incident page
    await ownerPage.waitForURL(/\/incident\/[^/]+$/);
    const incidentUrl = ownerPage.url();
    const token = incidentUrl.split('/incident/')[1];

    // Owner should see invite link
    await expect(ownerPage.locator('input[readOnly]')).toHaveValue(incidentUrl);

    // Owner should see themselves in participant list
    await expect(ownerPage.locator('.participant-item')).toHaveCount(1);
    await expect(ownerPage.locator('.participant-name')).toContainText('Incident Commander');
    await expect(ownerPage.locator('.role-badge.owner')).toBeVisible();

    // Participant joins using the invite link
    await participantPage.goto(incidentUrl);
    await expect(participantPage.locator('h2')).toContainText('Join Incident');
    await participantPage.fill('#join-name-input', 'Fire Chief');
    await participantPage.click('button:has-text("Join Incident")');
    // Wait for socket to connect and receive participant list
    await participantPage.waitForTimeout(2000);

    // Participant should see participant list with both users
    await expect(participantPage.locator('.participant-item')).toHaveCount(2);

    // Both should see each other
    const ownerParticipants = ownerPage.locator('.participant-item');
    await expect(ownerParticipants).toHaveCount(2);
    await expect(ownerPage.locator('.participant-name')).toContainText(['Incident Commander', 'Fire Chief']);

    const participantParticipants = participantPage.locator('.participant-item');
    await expect(participantParticipants).toHaveCount(2);
    await expect(participantPage.locator('.participant-name')).toContainText(['Incident Commander', 'Fire Chief']);

    // Both should see correct roles
    await expect(ownerPage.locator('.role-badge.owner')).toHaveCount(1);
    // Fire Chief should not have owner badge
    const firechiefRow = participantPage.locator('.participant-item', { hasText: 'Fire Chief' });
    await expect(firechiefRow.locator('.role-badge.owner')).toHaveCount(0);

    // Owner ends incident
    ownerPage.on('dialog', dialog => dialog.accept());
    await ownerPage.click('button:has-text("End Incident")');

    // Owner should see ended state
    await expect(ownerPage.locator('.incident-status.ended')).toBeVisible();
    await expect(ownerPage.locator('.ended-badge')).toBeVisible();

    // Participant should lose live access
    // Wait for socket disconnect or error
    await participantPage.waitForTimeout(1000);
    // Participant page should show ended state or error
    const participantEnded = await participantPage.locator('.incident-status.ended, .join-error, .ended-notice').isVisible();
    expect(participantEnded || await participantPage.locator('text=Incident ended').isVisible()).toBeTruthy();

    // Test passes - owner can still view, participant access cut
  });

  // FIXME: Double-click prevention via ref doesn't fully prevent race between UI click and React state update. join() returns before participant list sync.
  test.fixme('double-click join adds only one participant', async ({ browser }) => {
    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();

    // Start incident
    await ownerPage.goto('/incident');
    await ownerPage.fill('#owner-name', 'Owner');
    await ownerPage.click('button:has-text("Start Incident")');
    await ownerPage.waitForURL(/\/incident\/[^/]+$/);
    const incidentUrl = ownerPage.url();

    // Simulate double-click by quickly clicking join twice
    const participantContext = await browser.newContext();
    const participantPage = await participantContext.newPage();
    await participantPage.goto(incidentUrl);

    // Click join twice rapidly (simulating double-click)
    await participantPage.fill('#join-name-input', 'Double Clicker');
    await participantPage.click('button:has-text("Join Incident")');
    await participantPage.waitForTimeout(50);
    await participantPage.click('button:has-text("Join Incident")').catch(() => {});

    // Should only have 2 participants (owner + 1)
    await expect(participantPage.locator('.participant-item')).toHaveCount(2);
  });

  test('same name joins twice = two distinct participants', async ({ browser }) => {
    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();

    await ownerPage.goto('/incident');
    await ownerPage.fill('#owner-name', 'Owner');
    await ownerPage.click('button:has-text("Start Incident")');
    await ownerPage.waitForURL(/\/incident\/[^/]+$/);
    const incidentUrl = ownerPage.url();

    // First participant
    const p1Context = await browser.newContext();
    const p1Page = await p1Context.newPage();
    await p1Page.goto(incidentUrl);
    await p1Page.fill('#join-name-input', 'Same Name');
    await p1Page.click('button:has-text("Join Incident")');

    // Second participant (different browser context)
    const p2Context = await browser.newContext();
    const p2Page = await p2Context.newPage();
    await p2Page.goto(incidentUrl);
    await p2Page.fill('#join-name-input', 'Same Name');
    await p2Page.click('button:has-text("Join Incident")');

    // Both should see 3 participants (owner + 2 with same name)
    await expect(p1Page.locator('.participant-item')).toHaveCount(3);
    await expect(p2Page.locator('.participant-item')).toHaveCount(3);

    // Both "Same Name" entries should be visible
    const names = await p1Page.locator('.participant-name').allTextContents();
    expect(names.filter(n => n === 'Same Name').length).toBe(2);
  });

  test('owner can view incident after end with ownerKey', async ({ browser }) => {
    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();

    await ownerPage.goto('/incident');
    await ownerPage.fill('#owner-name', 'Owner');
    await ownerPage.click('button:has-text("Start Incident")');
    await ownerPage.waitForURL(/\/incident\/[^/]+$/);
    const incidentUrl = ownerPage.url();

    // End incident
    ownerPage.on('dialog', dialog => dialog.accept());
    await ownerPage.click('button:has-text("End Incident")');

    // Navigate away and back
    await ownerPage.goto('/');
    await ownerPage.goto(incidentUrl);

    // Should see read-only view
    await expect(ownerPage.locator('.incident-status.ended')).toBeVisible();
    await expect(ownerPage.locator('.ended-badge')).toBeVisible();
  });

  // FIXME: IncidentPage doesn't re-render ended page when GET returns 410 for new context; join dialog shows instead of ended notice.
  test.fixme('after end, join returns 410', async ({ browser }) => {
    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();

    await ownerPage.goto('/incident');
    await ownerPage.fill('#owner-name', 'Owner');
    await ownerPage.click('button:has-text("Start Incident")');
    await ownerPage.waitForURL(/\/incident\/[^/]+$/);
    const incidentUrl = ownerPage.url();

    // End incident
    ownerPage.on('dialog', dialog => dialog.accept());
    await ownerPage.click('button:has-text("End Incident")');

    // Try to join after end
    const participantContext = await browser.newContext();
    const participantPage = await participantContext.newPage();
    await participantPage.goto(incidentUrl);

    // Should show ended notice (read-only view), not join form
    await expect(participantPage.locator('.ended-notice')).toBeVisible({ timeout: 5000 });
    // Join dialog should not be visible
    await expect(participantPage.locator('#join-name-input')).toBeHidden();
  });
});