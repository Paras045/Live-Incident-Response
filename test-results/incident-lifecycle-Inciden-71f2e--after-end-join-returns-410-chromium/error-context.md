# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: incident-lifecycle.spec.ts >> Incident Lifecycle >> after end, join returns 410
- Location: tests\e2e\incident-lifecycle.spec.ts:163:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: .error, .ended-notice, .join-error, text=GONE, text=410
Expected: visible
Error: Unexpected token "=" while parsing css selector ".error, .ended-notice, .join-error, text=GONE, text=410". Did you mean to CSS.escape it?

Call log:
  - Expect "toBeVisible" .error, .ended-notice, .join-error, text=GONE, text=410 with timeout 5000ms
  - waiting for .error, .ended-notice, .join-error, text=GONE, text=410

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - banner [ref=e4]:
    - generic [ref=e5]:
      - heading "Live Incident" [level=1] [ref=e6]
      - generic [ref=e7]: ENDED
      - generic [ref=e8]: Duration < 1s
    - generic [ref=e9]:
      - generic [ref=e10]: Incident ended · Read-only view
      - generic [ref=e11]:
        - generic [ref=e12]: "Invite Link:"
        - textbox [ref=e13]: http://localhost:4010/incident/2rbd5kPPDide-JkyF1-o3qSjMAyoC9lUgaD3uEPXF68
        - button "Copy" [ref=e14] [cursor=pointer]
  - main [ref=e15]:
    - complementary [ref=e16]:
      - generic [ref=e17]:
        - heading "Participants" [level=3] [ref=e18]
        - generic [ref=e19]:
          - generic "Total" [ref=e20]: "1"
          - generic "Connected" [ref=e21]: "1"
          - generic "Disconnected" [ref=e22]: "0"
          - generic "Left" [ref=e23]: "0"
      - list [ref=e24]:
        - listitem [ref=e25]:
          - generic [ref=e26]: O
          - generic [ref=e27]:
            - generic [ref=e28]:
              - generic [ref=e29]: Owner
              - generic [ref=e30]: Owner
              - generic [ref=e31]: You
            - generic [ref=e32]:
              - generic "Connected 12:13:09 PM" [ref=e33]: Live
              - generic "Joined 12:13:09 PM" [ref=e34]
```

# Test source

```ts
  83  |     const ownerPage = await ownerContext.newPage();
  84  | 
  85  |     // Start incident
  86  |     await ownerPage.goto('/incident');
  87  |     await ownerPage.fill('#owner-name', 'Owner');
  88  |     await ownerPage.click('button:has-text("Start Incident")');
  89  |     await ownerPage.waitForURL(/\/incident\/[^/]+$/);
  90  |     const incidentUrl = ownerPage.url();
  91  | 
  92  |     // Simulate double-click by quickly clicking join twice
  93  |     const participantContext = await browser.newContext();
  94  |     const participantPage = await participantContext.newPage();
  95  |     await participantPage.goto(incidentUrl);
  96  | 
  97  |     // Click join twice rapidly (simulating double-click)
  98  |     await participantPage.fill('#join-name-input', 'Double Clicker');
  99  |     await participantPage.click('button:has-text("Join Incident")');
  100 |     await participantPage.waitForTimeout(50);
  101 |     await participantPage.click('button:has-text("Join Incident")').catch(() => {});
  102 | 
  103 |     // Should only have 2 participants (owner + 1)
  104 |     await expect(participantPage.locator('.participant-item')).toHaveCount(2);
  105 |   });
  106 | 
  107 |   test('same name joins twice = two distinct participants', async ({ browser }) => {
  108 |     const ownerContext = await browser.newContext();
  109 |     const ownerPage = await ownerContext.newPage();
  110 | 
  111 |     await ownerPage.goto('/incident');
  112 |     await ownerPage.fill('#owner-name', 'Owner');
  113 |     await ownerPage.click('button:has-text("Start Incident")');
  114 |     await ownerPage.waitForURL(/\/incident\/[^/]+$/);
  115 |     const incidentUrl = ownerPage.url();
  116 | 
  117 |     // First participant
  118 |     const p1Context = await browser.newContext();
  119 |     const p1Page = await p1Context.newPage();
  120 |     await p1Page.goto(incidentUrl);
  121 |     await p1Page.fill('#join-name-input', 'Same Name');
  122 |     await p1Page.click('button:has-text("Join Incident")');
  123 | 
  124 |     // Second participant (different browser context)
  125 |     const p2Context = await browser.newContext();
  126 |     const p2Page = await p2Context.newPage();
  127 |     await p2Page.goto(incidentUrl);
  128 |     await p2Page.fill('#join-name-input', 'Same Name');
  129 |     await p2Page.click('button:has-text("Join Incident")');
  130 | 
  131 |     // Both should see 3 participants (owner + 2 with same name)
  132 |     await expect(p1Page.locator('.participant-item')).toHaveCount(3);
  133 |     await expect(p2Page.locator('.participant-item')).toHaveCount(3);
  134 | 
  135 |     // Both "Same Name" entries should be visible
  136 |     const names = await p1Page.locator('.participant-name').allTextContents();
  137 |     expect(names.filter(n => n === 'Same Name').length).toBe(2);
  138 |   });
  139 | 
  140 |   test('owner can view incident after end with ownerKey', async ({ browser }) => {
  141 |     const ownerContext = await browser.newContext();
  142 |     const ownerPage = await ownerContext.newPage();
  143 | 
  144 |     await ownerPage.goto('/incident');
  145 |     await ownerPage.fill('#owner-name', 'Owner');
  146 |     await ownerPage.click('button:has-text("Start Incident")');
  147 |     await ownerPage.waitForURL(/\/incident\/[^/]+$/);
  148 |     const incidentUrl = ownerPage.url();
  149 | 
  150 |     // End incident
  151 |     ownerPage.on('dialog', dialog => dialog.accept());
  152 |     await ownerPage.click('button:has-text("End Incident")');
  153 | 
  154 |     // Navigate away and back
  155 |     await ownerPage.goto('/');
  156 |     await ownerPage.goto(incidentUrl);
  157 | 
  158 |     // Should see read-only view
  159 |     await expect(ownerPage.locator('.incident-status.ended')).toBeVisible();
  160 |     await expect(ownerPage.locator('.ended-badge')).toBeVisible();
  161 |   });
  162 | 
  163 |   test('after end, join returns 410', async ({ browser }) => {
  164 |     const ownerContext = await browser.newContext();
  165 |     const ownerPage = await ownerContext.newPage();
  166 | 
  167 |     await ownerPage.goto('/incident');
  168 |     await ownerPage.fill('#owner-name', 'Owner');
  169 |     await ownerPage.click('button:has-text("Start Incident")');
  170 |     await ownerPage.waitForURL(/\/incident\/[^/]+$/);
  171 |     const incidentUrl = ownerPage.url();
  172 | 
  173 |     // End incident
  174 |     ownerPage.on('dialog', dialog => dialog.accept());
  175 |     await ownerPage.click('button:has-text("End Incident")');
  176 | 
  177 |     // Try to join after end
  178 |     const participantContext = await browser.newContext();
  179 |     const participantPage = await participantContext.newPage();
  180 |     await participantPage.goto(incidentUrl);
  181 | 
  182 |     // Should show error/ended state, not join form
> 183 |     await expect(participantPage.locator('.error, .ended-notice, .join-error, text=GONE, text=410')).toBeVisible({ timeout: 5000 });
      |                                                                                                      ^ Error: expect(locator).toBeVisible() failed
  184 |   });
  185 | });
```