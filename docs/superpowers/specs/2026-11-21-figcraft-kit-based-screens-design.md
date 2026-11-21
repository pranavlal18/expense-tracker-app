# Kit-based app screens in FigCraft — design

## Intent and why

The user wants the expense-tracker app screens designed to look like the locally installed
"Finance Management Mobile App UI UX Kit for Budget Tracker Financial Prototype". The kit is
**127 PNG screenshots (430×932) plus one overview SVG** — a visual reference only, with no
editable Figma source. The task is to rebuild the useful parts as editable FigCraft frames,
and to produce a build plan, not to change any product code.

## Goals

- Rebuild the screens that map to real features of this app, in the kit's visual language:
  1. Home / Expenses — kit "9 - A - Home - Bottom Navigation"
  2. Transactions — kit "9.3.0 - A - Transaction"
  3. Calendar — kit "9.2.6 - A - Calender"
  4. Analysis / Stats — kit "9.2.3 - A - Monthly"
  5. Categories — kit "9.4.0 - A - Categories"
  6. Add Expense — kit "9.4.1 - B - Food / Add Expenses"
  7. Dues — no kit reference; derive from this app's loans model (to pay / to get / settled)
  8. Settings — kit "9.5.3 - A - Settings", keeping the approved three-card theme selector
  9. People Directory — no kit screen; derived from `app/people/index.tsx`, reached from a
     "People Directory" button on the Dues screen
- A settings gear sits in the top-right corner of every kit-style screen, replacing the kit's
  bell glyph.
- Keep the theme selector exactly as the user approved it: Light / Midnight / Warm preview cards
  with the Active marker. "Rate the app" stays removed.
- Every displayed total must be the sum of the displayed rows. Sample names and amounts are
  placeholders for design density and must be listed as such in the handover.
- Add the screens to the existing FigCraft file `docs/theme-mockups.figcraft` on a new page
  named "Kit-style screens", keeping the existing Midnight / Warm theme frames untouched.

## Non-goals

- No login, onboarding, launch, security pin, fingerprint, notification, help, profile edit,
  password, delete-account or log-out screens — none exist in this app.
- No account balance, income, savings goals, budgets or targets — the app does not store them.
- No travel / house / car / wedding savings sets.
- No product code, package, or config changes. FigCraft only.

## Anti-goals (what would make this a failure)

- A screen showing a balance, income or savings figure the app cannot produce.
- Copying the kit's content verbatim when the app's data model differs.
- Losing the user-approved theme selector in Settings.

## Constraints and decisions

- The kit's phone frame is 430×932; the existing mockups use 390×844. Use **390×844** for all
  new screens so the file stays consistent. Adapt the kit's proportions rather than copying pixels.
- Palette sampled by eye from the PNGs (builder may tune exact hexes during the build):
  green header `#00C4A0`, pale mint ground `#EAF7F0`, ink `#0E2A22`, amount blue `#2F6BFF`,
  white cards, pale mint field `#F1F8F3`, nav pill `#DFF3E8`, active green.
- Structure: a green header about 150px tall with a large curved lower edge; content on a pale
  mint ground inside white cards with about 20px radius; a pale mint pill bottom navigation with
  one green active item; blue amounts; small blue category tiles with white line glyphs.
- The kit says "Hi, Welcome Back / Good Morning" and uses icon tiles plus blue amounts. These are
  normally design tells, but the user explicitly asked for this look, so they are kept as the
  user's call. Data honesty is not negotiable; chrome styling is.
- Use the app's real categories: Food, Transport, Shopping, Bills, Health, Loan Repayment, Other.
- Icons: draw simplified vector shapes in FigCraft. No external icon library or image import is
  needed for the screens themselves. Selected reference PNGs may be placed on a separate
  "Reference" page for side-by-side comparison if useful.

## Decisions settled by the project or by the builder

- **Home hero and tiles (builder call, grounded in `app/(tabs)/index.tsx`).** The real Home shows a
  month and a total expense figure, then a list of expenses. So the kit's balance hero becomes
  "total spent this month", and its income/savings tiles become a category breakdown and a dues
  summary (to pay / to get). No balance, income or savings figure appears.
- **Stats content (settled by `app/(tabs)/stats.tsx`).** The app already renders personal spending
  total, bills count, average per day, gross merchant outflow, others' allocated shares, a category
  donut, daily spending bars, a six-month trend line, top-five expenses, weekday averages and a
  cumulative spend pace chart. The kit-style Stats screen takes those blocks and drops any income
  or budget-amount framing. "Budget Pace" in the app means cumulative spend against an even pace,
  not a budget figure.
- **One shared dataset (builder call).** All eight screens derive from a single fictitious dataset
  (expenses, categories, loans) so that Home's total, Transactions' rows, Calendar's days, Stats'
  charts and Categories' totals agree. The dataset uses the existing ₹4,150 / four-entry sample as
  its starting point and is listed as placeholder content in the handover.

## Resolved by the user

- This build is **the light theme only**, using this kit's green-and-mint visual language.
- The theme selector on the new Settings screen keeps the approved three-card structure but is
  rebuilt in the kit palette, with **Light** marked Active. The earlier dark selector in the
  existing theme-mockups frames stays untouched.
- A separate kit will be supplied later for the dark-theme design; it is out of scope here.

## What is left to the builder

- Exact hex values and the header curve radius, tuned against the PNGs during the build.
- The Dues screen layout, since the kit has no equivalent; it must use the kit's chrome and the
  app's loans model.
- Whether the reference PNGs are placed in the file at all — optional, and only for comparison.
