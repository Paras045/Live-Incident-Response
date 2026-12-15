# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: incident-lifecycle.spec.ts >> Incident Lifecycle >> after end, join returns 410
- Location: tests\e2e\incident-lifecycle.spec.ts:170:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('.incident-status.ended')
Expected: visible
Timeout: 10000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('.incident-status.ended') with timeout 10000ms
  - waiting for locator('.incident-status.ended')

```

```yaml
- banner:
  - heading "Live Incident" [level=1]
  - text: "ENDED Invite Link:"
  - textbox: http://localhost:4010/incident/y3DAedIdYLnuuY7sbrd8prH3zcMaIztkmBVD4KadS-8
  - button "Copy"
- main:
  - complementary:
    - heading "Participants" [level=3]
    - text: 0 No participants yet
- dialog "Join Incident":
  - heading "Join Incident" [level=2]
  - paragraph: Enter your name to join this live incident
  - text: Your Name
  - textbox "Your Name":
    - /placeholder: e.g., Fire Chief Smith
  - button "Join Incident" [disabled]
```

# Test source

```ts
  90  |     await ownerPage.waitForURL(/\/incident\/[^/]+$/);
  91  |     const incidentUrl = ownerPage.url();
  92  | 
  93  |     // Simulate double-click by quickly clicking join twice
  94  |     const participantContext = await browser.newContext();
  95  |     const participantPage = await participantContext.newPage();
  96  |     await participantPage.goto(incidentUrl);
  97  | 
  98  |     // Click join twice rapidly (simulating double-click)
  99  |     await participantPage.fill('#join-name-input', 'Double Clicker');
  100 |     await participantPage.click('button:has-text("Join Incident")');
  101 |     await participantPage.waitForTimeout(50);
  102 |     await participantPage.click('button:has-text("Join Incident")').catch(() => {});
  103 | 
  104 |     // Wait for join to complete on owner page (socket broadcasts participant:joined)
  105 |     // Wait for participant list to have 2 items
  106 |     await expect(ownerPage.locator('.participant-items li').first()).toBeVisible({ timeout: 15000 });
  107 |     await expect(ownerPage.locator('.participant-items li')).toHaveCount(2, { timeout: 5000 });
  108 |     // Verify the second participant is "Double Clicker"
  109 |     const secondParticipant = ownerPage.locator('.participant-items li').nth(1);
  110 |     await expect(secondParticipant.locator('.participant-name')).toHaveText('Double Clicker');
  111 |   });
  112 | 
  113 |   test('same name joins twice = two distinct participants', async ({ browser }) => {
  114 |     const ownerContext = await browser.newContext();
  115 |     const ownerPage = await ownerContext.newPage();
  116 | 
  117 |     await ownerPage.goto('/incident');
  118 |     await ownerPage.fill('#owner-name', 'Owner');
  119 |     await ownerPage.click('button:has-text("Start Incident")');
  120 |     await ownerPage.waitForURL(/\/incident\/[^/]+$/);
  121 |     const incidentUrl = ownerPage.url();
  122 | 
  123 |     // First participant
  124 |     const p1Context = await browser.newContext();
  125 |     const p1Page = await p1Context.newPage();
  126 |     await p1Page.goto(incidentUrl);
  127 |     await p1Page.fill('#join-name-input', 'Same Name');
  128 |     await p1Page.click('button:has-text("Join Incident")');
  129 | 
  130 |     // Second participant (different browser context)
  131 |     const p2Context = await browser.newContext();
  132 |     const p2Page = await p2Context.newPage();
  133 |     await p2Page.goto(incidentUrl);
  134 |     await p2Page.fill('#join-name-input', 'Same Name');
  135 |     await p2Page.click('button:has-text("Join Incident")');
  136 | 
  137 |     // Both should see 3 participants (owner + 2 with same name)
  138 |     await expect(p1Page.locator('.participant-item')).toHaveCount(3);
  139 |     await expect(p2Page.locator('.participant-item')).toHaveCount(3);
  140 | 
  141 |     // Both "Same Name" entries should be visible
  142 |     const names = await p1Page.locator('.participant-name').allTextContents();
  143 |     expect(names.filter(n => n === 'Same Name').length).toBe(2);
  144 |   });
  145 | 
  146 |   test('owner can view incident after end with ownerKey', async ({ browser }) => {
  147 |     const ownerContext = await browser.newContext();
  148 |     const ownerPage = await ownerContext.newPage();
  149 | 
  150 |     await ownerPage.goto('/incident');
  151 |     await ownerPage.fill('#owner-name', 'Owner');
  152 |     await ownerPage.click('button:has-text("Start Incident")');
  153 |     await ownerPage.waitForURL(/\/incident\/[^/]+$/);
  154 |     const incidentUrl = ownerPage.url();
  155 | 
  156 |     // End incident
  157 |     ownerPage.on('dialog', dialog => dialog.accept());
  158 |     await ownerPage.click('button:has-text("End Incident")');
  159 | 
  160 |     // Navigate away and back
  161 |     await ownerPage.goto('/');
  162 |     await ownerPage.goto(incidentUrl);
  163 | 
  164 |     // Should see read-only view
  165 |     await expect(ownerPage.locator('.incident-status.ended')).toBeVisible();
  166 |     await expect(ownerPage.locator('.ended-badge')).toBeVisible();
  167 |   });
  168 | 
  169 |   // FIXME: IncidentPage doesn't re-render ended page when GET returns 410 for new context; join dialog shows instead of ended notice.
  170 |   test('after end, join returns 410', async ({ browser }) => {
  171 |     const ownerContext = await browser.newContext();
  172 |     const ownerPage = await ownerContext.newPage();
  173 | 
  174 |     await ownerPage.goto('/incident');
  175 |     await ownerPage.fill('#owner-name', 'Owner');
  176 |     await ownerPage.click('button:has-text("Start Incident")');
  177 |     await ownerPage.waitForURL(/\/incident\/[^/]+$/);
  178 |     const incidentUrl = ownerPage.url();
  179 | 
  180 |     // End incident
  181 |     ownerPage.on('dialog', dialog => dialog.accept());
  182 |     await ownerPage.click('button:has-text("End Incident")');
  183 | 
  184 |     // Try to join after end
  185 |     const participantContext = await browser.newContext();
  186 |     const participantPage = await participantContext.newPage();
  187 |     await participantPage.goto(incidentUrl);
  188 | 
  189 |     // Wait for incident to load (either ended notice or join dialog)
> 190 |     await expect(participantPage.locator('.incident-status.ended')).toBeVisible({ timeout: 10000 });
      |                                                                     ^ Error: expect(locator).toBeVisible() failed
  191 | 
  192 |     // Should show ended notice (read-only view), not join form
  193 |     await expect(participantPage.locator('.ended-notice')).toBeVisible({ timeout: 10000 });
  194 |     // Join dialog should not be visible
  195 |     await expect(participantPage.locator('#join-name-input')).toBeHidden();
  196 |   });
  197 | 
  198 |   // Feature 2: owner draws polygon, participant joins late sees it, participant shares mock location and owner sees marker
  199 |   // FIXME: Test is flaky - AreaTool drawing on Cesium canvas via pixel coordinates is unreliable in headless CI.
  200 |   // Also "Polygon" text may not appear in UI as expected. Marking fixme for now.
  201 |   test.fixme('owner draws area, late participant sees it, location sharing works', async ({ browser }) => {
  202 |     const ownerContext = await browser.newContext();
  203 |     const ownerPage = await ownerContext.newPage();
  204 | 
  205 |     // Owner starts incident
  206 |     await ownerPage.goto('/incident');
  207 |     await ownerPage.fill('#owner-name', 'Owner');
  208 |     await ownerPage.click('button:has-text("Start Incident")');
  209 |     await ownerPage.waitForURL(/\/incident\/[^/]+$/);
  210 |     const incidentUrl = ownerPage.url();
  211 | 
  212 |     // Owner draws a polygon (4 clicks to make a square, then double-click to finish)
  213 |     // First open the area tool (correct button text is "Start Drawing")
  214 |     await ownerPage.click('button:has-text("Start Drawing")');
  215 |     await ownerPage.waitForTimeout(500);
  216 | 
  217 |     // Click 4 points to make a square (roughly around Denver)
  218 |     // Cesium map canvas
  219 |     const canvas = ownerPage.locator('canvas');
  220 |     await canvas.click({ position: { x: 400, y: 300 } }); // Point 1
  221 |     await ownerPage.waitForTimeout(200);
  222 |     await canvas.click({ position: { x: 500, y: 300 } }); // Point 2
  223 |     await ownerPage.waitForTimeout(200);
  224 |     await canvas.click({ position: { x: 500, y: 400 } }); // Point 3
  225 |     await ownerPage.waitForTimeout(200);
  226 |     await canvas.click({ position: { x: 400, y: 400 } }); // Point 4
  227 |     await ownerPage.waitForTimeout(200);
  228 |     // Double-click to finish (on last point or nearby)
  229 |     await canvas.dblclick({ position: { x: 400, y: 400 } });
  230 |     await ownerPage.waitForTimeout(1000);
  231 | 
  232 |     // Verify area was drawn - check for area entity or sidebar update
  233 |     // The area tool should show the drawn area in sidebar or confirm
  234 |     await expect(ownerPage.locator('text=Polygon')).toBeVisible({ timeout: 5000 });
  235 | 
  236 |     // Participant joins late (new context)
  237 |     const participantContext = await browser.newContext();
  238 |     const participantPage = await participantContext.newPage();
  239 | 
  240 |     // Set up geolocation mock for participant
  241 |     await participantContext.grantPermissions(['geolocation']);
  242 |     await participantPage.setGeolocation({ latitude: 39.7392, longitude: -104.9903 }); // Denver
  243 | 
  244 |     await participantPage.goto(incidentUrl);
  245 |     await expect(participantPage.locator('h2')).toContainText('Join Incident');
  246 |     await participantPage.fill('#join-name-input', 'Participant');
  247 |     await participantPage.click('button:has-text("Join Incident")');
  248 |     await participantPage.waitForTimeout(3000); // Wait for socket connect and snapshot
  249 | 
  250 |     // Late participant should see the area drawn by owner
  251 |     await expect(participantPage.locator('text=Polygon')).toBeVisible({ timeout: 10000 });
  252 | 
  253 |     // Participant shares location
  254 |     await participantPage.click('button:has-text("Share Location")');
  255 |     await participantPage.waitForTimeout(2000);
  256 | 
  257 |     // Owner should see participant's location marker
  258 |     // Check for participant in list with location sharing indicator
  259 |     await expect(ownerPage.locator('.participant-item', { hasText: 'Participant' })).toBeVisible({ timeout: 5000 });
  260 |     // Look for location sharing badge or marker on map
  261 |     // The owner page should have participant's location fresh
  262 |     await expect(ownerPage.locator('text=Participant').first()).toBeVisible({ timeout: 5000 });
  263 |   });
  264 | });
```