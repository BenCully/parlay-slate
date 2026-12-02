# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: browse.spec.ts >> browse a saved slate and open the run form without starting work
- Location: web/e2e/browse.spec.ts:3:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('Jev')
Expected: visible
Error: strict mode violation: getByText('Jev') resolved to 2 elements:
    1) <p class="_model_17g9i_31">Model Jev</p> aka getByText('Model Jev')
    2) <p class="_phoneMeta_17g9i_37">Jev · All books · 2026-11-22 Eastern · stored</p> aka getByText('Jev · All books · 2026-11-22')

Call log:
  - Expect "toBeVisible" getByText('Jev') with timeout 5000ms
  - waiting for getByText('Jev')

```

# Page snapshot

```yaml
- generic [ref=e2]:
  - link "Skip to content" [ref=e3] [cursor=pointer]:
    - /url: "#content"
  - generic [ref=e4]:
    - navigation "Primary" [ref=e5]:
      - paragraph [ref=e10]: Parlay Slate
      - link "Slate" [ref=e11] [cursor=pointer]:
        - /url: /
      - link "Parlay intelligence" [ref=e12] [cursor=pointer]:
        - /url: /parlay-intelligence
      - link "Runs" [ref=e13] [cursor=pointer]:
        - /url: /runs
      - link "Compare" [ref=e14] [cursor=pointer]:
        - /url: /compare
      - link "Saved odds" [ref=e15] [cursor=pointer]:
        - /url: /saved-odds
      - link "Settings" [ref=e16] [cursor=pointer]:
        - /url: /settings
      - button "Pause" [ref=e17] [cursor=pointer]
    - main [ref=e18]:
      - generic [ref=e22]:
        - generic [ref=e23]:
          - generic [ref=e24]:
            - heading "Slate Football · NFL" [level=1] [ref=e25]:
              - generic [ref=e26]: Slate
              - generic [ref=e27]: Football · NFL
            - paragraph [ref=e28]: Model Jev
            - generic [ref=e29]:
              - generic [ref=e30]:
                - term [ref=e31]: Odds source
                - definition [ref=e32]: All books
              - generic [ref=e33]:
                - term [ref=e34]: Odds day
                - definition [ref=e35]: 2026-11-22 Eastern
              - generic [ref=e36]:
                - term [ref=e37]: Saved
                - definition [ref=e38]: Nov 22, 1:00 PM EST
              - generic [ref=e39]:
                - term [ref=e40]: Status
                - definition [ref=e41]: stored
              - generic [ref=e42]:
                - term [ref=e43]: Times
                - definition [ref=e44]: Eastern time
              - generic [ref=e45]:
                - term [ref=e46]: Quote age
                - definition [ref=e47]: Not recorded
              - generic [ref=e48]:
                - term [ref=e49]: Records
                - definition [ref=e50]: Stored text
            - paragraph [ref=e51]: "Run-wide counts: Not recorded"
            - link "New run" [ref=e53] [cursor=pointer]:
              - /url: /runs/new
          - region "Sport showcase" [ref=e55]:
            - img "FOOTBALL illustration" [ref=e58]:
              - generic [ref=e60]: FOOTBALL
            - generic [ref=e72]:
              - button "Play intro" [ref=e73]
              - button "Rotate left" [ref=e74]
              - button "Rotate right" [ref=e75]
              - button "Reset view" [ref=e76]
        - group [ref=e79]:
          - generic "Data notes" [ref=e80] [cursor=pointer]
        - generic [ref=e82]:
          - tablist "Sports" [ref=e83]:
            - tab "Football" [selected] [ref=e84] [cursor=pointer]
            - tab "Soccer" [ref=e91] [cursor=pointer]
            - tab "Hockey" [ref=e98] [cursor=pointer]
            - tab "Basketball" [ref=e103] [cursor=pointer]
            - tab "Baseball" [ref=e109] [cursor=pointer]
            - tab "Formula 1" [ref=e115] [cursor=pointer]
          - tablist "Leagues" [ref=e122]:
            - tab "NFL" [selected] [ref=e123] [cursor=pointer]
            - tab "NCAA" [ref=e124] [cursor=pointer]
          - tablist "View" [ref=e125]:
            - tab "Games" [selected] [ref=e126] [cursor=pointer]
            - tab "Props" [ref=e127] [cursor=pointer]
            - tab "Tickets" [ref=e128] [cursor=pointer]
        - search [ref=e129]:
          - generic [ref=e130]:
            - text: Search
            - textbox "Search" [ref=e131]:
              - /placeholder: Team or player
          - generic [ref=e132]:
            - text: Action
            - combobox "Action" [ref=e133]:
              - option "Any action" [selected]
              - option "Take"
              - option "Lean"
              - option "Pass"
              - option "No call"
          - button "Reset filters" [ref=e134] [cursor=pointer]
          - generic [ref=e135]: 1 shown
        - region "Games" [ref=e136]:
          - generic [aria-hidden] [ref=e137]:
            - generic [ref=e138]: Selection
            - generic [ref=e139]: Kickoff
            - generic [ref=e140]: Market
            - generic [ref=e141]: Price
            - generic [ref=e142]: Action
          - button "HF Stored Harbor FC Sun Nov 22, 1:00 PM 60.0% -150 Pass" [ref=e143] [cursor=pointer]:
            - generic [ref=e144]:
              - generic "Harbor FC" [ref=e146]: HF
              - generic [ref=e148]:
                - generic [ref=e149]: Stored
                - text: Harbor FC
            - generic [ref=e150]: Sun Nov 22, 1:00 PM
            - generic [ref=e151]: 60.0%
            - generic [ref=e152]: "-150"
            - generic [ref=e153]: Pass
        - paragraph [ref=e155]: "Server time at load: 2026-12-02T00:10:45.034Z"
```

# Test source

```ts
  1  | import { expect, test } from '@playwright/test';
  2  | 
  3  | test('browse a saved slate and open the run form without starting work', async ({ page }) => {
  4  |   const posts: string[] = [];
  5  |   page.on('request', (request) => {
  6  |     if (request.method() === 'POST') posts.push(request.url());
  7  |   });
  8  |   await page.goto('/');
  9  |   await expect(page.getByRole('heading', { level: 1, name: /Slate/ })).toBeVisible();
> 10 |   await expect(page.getByText('Jev')).toBeVisible();
     |                                       ^ Error: expect(locator).toBeVisible() failed
  11 |   await expect(page.getByRole('button', { name: /Harbor FC/ })).toBeVisible();
  12 |   await page.getByRole('link', { name: 'New run' }).click();
  13 |   await expect(page.getByRole('heading', { name: 'New run' })).toBeVisible();
  14 |   await expect(page.getByRole('button', { name: 'Start analysis' })).toBeVisible();
  15 |   expect(posts).toEqual([]);
  16 |   await page.setViewportSize({ width: 375, height: 800 });
  17 |   await expect(page.getByRole('heading', { name: 'New run' })).toBeVisible();
  18 | });
  19 | 
```