# FigCraft light-kit app screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build eight editable FigCraft screens for the expense-tracker app in the light kit's green-and-mint style, using one reconciling dataset and no figures the app cannot produce.

**Architecture:** All work happens in the existing `docs/theme-mockups.figcraft` document on a new page named "Kit-style screens". Each screen is one 390×844 frame built from primitive layers (frames, rectangles, ellipses, text) through the FigCraft MCP server. A single fictitious dataset defined in Task 1 is the source for every displayed figure.

**Tech Stack:** FigCraft attached at 127.0.0.1:7979, OpenCode MCP server `figcraft`, `tools.figcraft.*` calls inside Code Mode.

**Spec:** `docs/superpowers/specs/2026-11-21-figcraft-kit-based-screens-design.md`

## Global Constraints

- Light theme only. Green header `#00C4A0`, pale mint ground `#EAF7F0`, ink `#0E2A22`, amount blue `#2F6BFF`, white cards, pale mint field `#F1F8F3`, nav pill `#DFF3E8`.
- Every new frame is 390×844. Kit reference PNGs are 430×932 and are adapted, not copied pixel-for-pixel.
- No account balance, income, savings goals, budgets as amounts, targets, login, onboarding, security, profile or delete-account content.
- No product code, config or package changes. Only the FigCraft document and the spec/plan docs change.
- Categories are exactly: Food, Transport, Shopping, Bills, Health, Loan Repayment, Other.
- "Rate the app" stays removed from Settings.
- Save the document to `docs/theme-mockups.figcraft` at the end of every task.

## Review Focus

- A headline total that does not equal the rows shown beneath it — verify Home, Transactions and Stats totals against the Task 1 dataset.
- Income, balance or savings language reappearing from the kit — verify no screen contains those words or figures.
- The approved theme selector losing its three preview cards or showing Active on anything but Light — verify the Settings frame.
- Calendar marks drifting from the four expense dates — verify the marked days are 15, 18, 23, 24.
- Empty categories being styled as if they had spending — verify Health, Loan Repayment and Other print zero.

---

### Task 1: Dataset and page foundation

**Files:** Create page "Kit-style screens" in `docs/theme-mockups.figcraft`.

**Interfaces:**
- Produces: the canonical dataset below, used verbatim by every later task.

- [ ] **Step 1: Write the dataset in the plan's own record (no FigCraft action yet)**

```
Expenses (November 2026):
  24 Nov  Food       Lunch at Cafe     ₹420.00
  23 Nov  Transport  Uber ride         ₹180.00
  18 Nov  Shopping   Groceries         ₹1,250.00
  15 Nov  Bills      Electricity bill  ₹2,300.00
  Total = ₹4,150.00 ; count = 4 ; average/day = ₹138.33 (30 days)
Loans:
  Riya   to get   ₹500.00
  Kabir  to pay   ₹1,200.00
Category totals: Food 420, Transport 180, Shopping 1250, Bills 2300,
                 Health 0, Loan Repayment 0, Other 0
Monthly trend (Jun–Nov): 3200, 2850, 3600, 2950, 3780, 4150
Calendar marked days: 15, 18, 23, 24
```

- [ ] **Step 2: Create the page**

Use `list_commands` filter `page` to find the add-page command, then create a page named "Kit-style screens".

- [ ] **Step 3: Verify**

Run `inspect_document({allPages:true, depth:0})`. Expected: a page named "Kit-style screens" exists and the existing theme frames are still present on Page 1.

- [ ] **Step 4: Save**

`save_file` to `docs/theme-mockups.figcraft`. Expected: `dirty:false`.

---

### Task 2: Home / Expenses

**Files:** Frame "Kit Home" on "Kit-style screens".

**Interfaces:**
- Consumes: Task 1 dataset.

- [ ] **Step 1: Build the chrome**

Green header ~150px with curved lower edge, month label "November 2026", hero "₹4,150.00" labelled "Total spent this month", greeting line, pale mint ground below, bottom nav pill with five labelled items (Expenses active).

- [ ] **Step 2: Build the content**

Two tiles: "By category" with the top four category totals, and "Dues" showing to get ₹500.00 / to pay ₹1,200.00. Below, a "Daily / Weekly / Monthly" segmented control and four expense rows from the dataset with blue amounts.

- [ ] **Step 3: Verify no forbidden figures**

`get_node` on the frame with characters included. Expected: no occurrence of "Balance", "Income", "Saving", "Budget" or "Target".

- [ ] **Step 4: Verify the total**

Sum the four visible row amounts: 420 + 180 + 1250 + 2300 = 4150. Expected: equals the hero figure.

- [ ] **Step 5: Screenshot, inspect visually, save**

`screenshot({ids:[frame]})`; look at it; `save_file`.

---

### Task 3: Transactions

**Files:** Frame "Kit Transactions".

**Interfaces:**
- Consumes: Task 1 dataset.

- [ ] **Step 1: Build the screen**

Green header with back arrow, centred title "Transactions", notification glyph. White card "Total spent ₹4,150.00". Grouped list under "November" with the four dataset rows in date order, blue negative amounts, category tiles, and the bottom nav pill.

- [ ] **Step 2: Verify totals and dates**

Expected: the card total equals the sum of the four rows; dates appear as 24 Nov, 23 Nov, 18 Nov, 15 Nov.

- [ ] **Step 3: Screenshot, inspect visually, save**

---

### Task 4: Calendar

**Files:** Frame "Kit Calendar".

**Interfaces:**
- Consumes: Task 1 dataset.

- [ ] **Step 1: Build the screen**

Green header, centred title "Calendar", month and year selectors, weekday row, November 2026 date grid with marks on 15, 18, 23, 24, a "Spends / Categories" segmented control, and a list of the four expenses.

- [ ] **Step 2: Verify the marks**

Expected: exactly four marked days and they match the dataset dates.

- [ ] **Step 3: Screenshot, inspect visually, save**

---

### Task 5: Categories

**Files:** Frame "Kit Categories".

**Interfaces:**
- Consumes: Task 1 dataset.

- [ ] **Step 1: Build the screen**

Green header with the month/total strip from Home, centred title "Categories", a 3-column grid of tiles for the seven real categories, each showing its total from the dataset, then the bottom nav pill.

- [ ] **Step 2: Verify zeros**

Expected: Health, Loan Repayment and Other print `₹0.00`, not a dash and not an empty tile.

- [ ] **Step 3: Verify category total**

Expected: the seven tile totals sum to ₹4,150.00.

- [ ] **Step 4: Screenshot, inspect visually, save**

---

### Task 6: Add Expense

**Files:** Frame "Kit Add Expense".

**Interfaces:**
- Consumes: Task 1 categories and one sample row.

- [ ] **Step 1: Build the form**

Green header with back arrow and title "Add Expenses". Fields: Date (24 Nov 2026), Category (Food), Amount (₹420.00), Expense Title (Lunch at Cafe), a message field, and a green Save button. Bottom nav pill.

- [ ] **Step 2: Verify**

Expected: the category list contains only the seven real categories; no payment or account fields.

- [ ] **Step 3: Screenshot, inspect visually, save**

---

### Task 7: Analysis / Stats

**Files:** Frame "Kit Analysis".

**Interfaces:**
- Consumes: Task 1 dataset.

- [ ] **Step 1: Build the screen**

Green header, centred title "Analysis", month selector, summary strip with personal spending ₹4,150.00, bills 4, average/day ₹138.33, gross outflow ₹4,150.00, others' shares ₹0.00. Then four cards: By Category (donut from category totals), Daily Spending (bars only on 15, 18, 23, 24), Monthly Trend (six values from the dataset, November active), Top Expenses (four rows, not five), and Spend Pace.

- [ ] **Step 2: Verify honesty**

Expected: no income series, no budget amount, no invented fifth top expense; the November point on the trend equals ₹4,150.00.

- [ ] **Step 3: Screenshot, inspect visually, save**

---

### Task 8: Dues

**Files:** Frame "Kit Dues".

**Interfaces:**
- Consumes: Task 1 loans.

- [ ] **Step 1: Build the screen**

Green header, centred title "Dues", two cards: "To get" with Riya ₹500.00 and "To pay" with Kabir ₹1,200.00, using the kit's chrome and blue amounts. A "Settled" section showing zero with an honest empty state. Bottom nav pill.

- [ ] **Step 2: Verify**

Expected: names and amounts match the dataset; settled section does not invent a transaction.

- [ ] **Step 3: Screenshot, inspect visually, save**

---

### Task 9: Settings

**Files:** Frame "Kit Settings".

**Interfaces:**
- Consumes: approved three-card theme selector structure; Task 1 categories.

- [ ] **Step 1: Build the screen in kit palette**

Green header with back arrow and title "Settings". Appearance section with three preview cards — Light, Midnight, Warm — rebuilt in the kit palette, Light marked Active. Data section: Categories, Backup & restore, Currency. About section: App version 1.0.0 only. Bottom nav pill with Settings active.

- [ ] **Step 2: Verify the selector**

Expected: exactly three preview cards; Light is Active; "Rate the app" is absent.

- [ ] **Step 3: Screenshot, inspect visually, save**

---

### Task 10: Final verification and handover

**Files:** `docs/theme-mockups.figcraft`.

- [ ] **Step 1: Verify all eight frames**

Run `inspect_document({allPages:true, depth:1})`. Expected: eight new frames on "Kit-style screens", all existing theme frames intact on Page 1.

- [ ] **Step 2: Re-run the Review Focus checks across the whole page**

Check each of the five items in Review Focus against the finished frames. Fix any failure before continuing.

- [ ] **Step 3: Fit the view and save**

`view.zoomFit`, then `save_file`. Expected: `dirty:false`; the FigCraft window shows the new page.

- [ ] **Step 4: Handover report**

List the eight frames, the paths of the reference PNGs used, every sample name and amount as placeholder content, and the fact that the dark-theme kit is still pending.
