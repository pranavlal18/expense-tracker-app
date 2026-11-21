# Dark kit theme — design and implementation spec

## Intent and why

The user supplied `C:\Users\prana\Downloads\Finance & Expense Tracker App.fig` as the dark-theme
reference. It imported into FigCraft cleanly (429 layers, three screens: Login, Dashboard, Add
Transaction). The user wants dark versions of the app's own nine screens designed in FigCraft and
then implemented in the app, with a real theme switcher.

## Source palette (read from the imported .fig)

- Ground: `#060D07` (dashboard), `#0D190E` (forms)
- Surfaces: `#020503`, `#1C2622`, `#242626`
- Accent: `#7FFE8C` (primary lime), `#92FE9D`, pale `#D2FFD7`
- Text: `#FFFFFF`, secondary `#A3BFA5`
- Negative/red: red family used on expense amounts
- Effects: soft green glows, glass blur, generous corner radii (30–37.5 on the source's 281px frames)

Translated to our 390px frames: ground `#060D07`, surface `#101C12`, field `#16241A`, accent
`#7FFE8C`, text `#FFFFFF`, secondary `#A3BFA5`, rule `#1F3324`, card radius 20, pill radius 24.

## Goals

- Add a "Dark theme screens" page to `docs/theme-mockups.figcraft` with nine 390×844 frames:
  Home, Transactions, Calendar, Categories, Add Expense, Analysis, Dues, Settings, People.
- Follow the .fig's visual language: near-black green ground, lime accent, glowing primary surfaces,
  dark chips, white text, rounded cards.
- Keep the app's own content and data model — no balance/income/savings figures that the app cannot
  produce, even though the source .fig shows them.
- Implement a real Light/Midnight/Warm switcher in the app: Light uses the existing kit palette,
  Midnight uses this dark palette, Warm uses the existing warm tokens. Persist the choice.
- Keep all tests green; no native/config changes; OTA-safe.

## Non-goals

- No login screen — this app has no authentication.
- No pixel-perfect copy of the .fig's layout; only its visual language.
- No changes to business logic, storage formats, routes or tab names.

## Anti-goals

- A theme switch that changes colours on some screens but not others.
- A dark screen showing income/balance figures the app cannot produce.
- Breaking the source-level test assertions listed in the earlier implementation spec.

## Constraints

- Same test constraints as the light implementation: preserve asserted strings in tabs layout,
  stats, charts, forms, people screens.
- Theme choice persisted with AsyncStorage under a new key `@expense-tracker:theme-v1`; default
  to system preference, then light.
- Reuse installed packages only.

## Decisions

- **Palette mapping (builder call):** the source's bright "Total Balance" card becomes the app's
  "Total spent this month" card in lime; income/expense tiles become category and dues tiles, as in
  the light design.
- **Switcher (builder call):** a ThemeProvider context exposes `theme` and `setTheme`; components
  read tokens from `useKit()` rather than the static `Kit` constant. The Settings cards become real
  buttons. Warm palette reuses the earlier FigCraft warm tokens.

## Rulings after independent review

- **Design work (resolved by execution):** all nine dark frames now exist on the "Dark theme
  screens" page of `docs/theme-mockups.figcraft` (Home, Transactions, Calendar, Categories, Add
  Expense, Analysis, Dues, Settings, People). Do not redo or overwrite them.
- **Warm tokens (ruling):** take the FigCraft `Warm — Expenses` frame as authoritative — ground
  `#F7F4ED`, surface `#FFFFFF`, field `#E4F1EC`, accent `#0F8F7E`, text `#1E2A26`, secondary
  `#5E6B65`, dim `#85908A`, rule `#DDD9CE`, danger `#EF4444`, warn `#9A5B12`. Cost if wrong:
  Warm is a third theme and may not match the preview card exactly.
- **System preference (ruling):** first-launch default only. With no stored choice, system dark maps
  to Midnight and system light to Light; once written to storage the OS scheme is ignored. The
  expo-router ThemeProvider follows the chosen theme so navigation chrome matches content. Cost if
  wrong: users who change OS theme later keep their original choice until they switch manually.

## What is left to the builder

- Exact component boundaries for the theme context and token hook.
- The order of design work and the order of code refactor steps.
