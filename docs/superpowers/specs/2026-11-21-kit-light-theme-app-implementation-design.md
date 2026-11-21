# Kit light theme — app implementation design

## Intent and why

The user approved nine FigCraft mockups in the light kit style (green header, mint ground, white
cards, blue amounts) and wants the real expense-tracker app to look like them. The app already has
working logic for expenses, loans, people, categories, calendar and stats. This is a visual layer
over that logic, not a rewrite. It must stay OTA-safe.

## Goals

- Introduce a single source of theme tokens for the light kit look and use them across the app.
- Restyle the existing screens to match the mockups: Expenses (Home), Add, Calendar, Dues, Stats,
  People directory and person detail.
- Add a Settings screen reachable from a gear icon in the top-right of the screens.
- Add a "People Directory" entry on the Dues screen, matching the mockup.
- Keep all existing behaviour: storage keys, noon-anchored dates, validation, loan settlement,
  backup/restore, navigation routes and tab names.
- Keep the suite green and keep every source-level assertion satisfied.

## Non-goals

- No Midnight or Warm themes yet — the user will supply a dark kit later. The theme selector shows
  Light as active; the other options are visible but not functional in this pass.
- No changes to `app.json`, native plugins, package dependencies or runtime version.
- No new screens beyond Settings and the People Directory entry already in the app's routes.
- No data migration, no changes to storage formats or business logic.

## Anti-goals

- A screen that shows income, account balance, savings goals or budget amounts — the app cannot
  produce them.
- A dead tab, a sixth bottom tab, or a Settings entry that only looks tappable.
- Breaking the 342 passing tests, especially the file-content assertions.

## Constraints

- `app.json` has EAS updates enabled with `checkAutomatically: ON_LOAD`, `runtimeVersion.policy:
  appVersion`, project ID `1bd30e1f-f517-4d8e-b2e1-48b9d3f3b4cf`. Do not change the app version or
  native config; JS-only changes can ship OTA to builds running the same runtime version.
- `__tests__/tabs.test.ts` reads `app/(tabs)/_layout.tsx` and requires the strings `index`,
  `calendar`, `dues`, `stats`, `add`, `tabBarIcon`, `#10B8A0`, `useNativeDriver`, `Animated`,
  `numberOfLines`, and requires that `loans` does not appear.
- Other source-reading tests constrain `app/(tabs)/stats.tsx`, the seven chart components,
  `app/(tabs)/add.tsx`, `app/edit/[id].tsx`, `components/ExpenseForm.tsx`,
  `app/(tabs)/dues.tsx`, `app/people/index.tsx` and `app/people/[id].tsx`. Preserve the strings they
  assert; add new styling around them rather than replacing asserted code.
- Five bottom tabs only. Settings is a stack route, not a tab.
- Reuse what is installed: `@expo/vector-icons`, `react-native-svg`, `react-native-gifted-charts`,
  `react-native-calendars`. No new packages.
- Preserve the existing `constants/Colors.ts` export so any remaining imports keep working.

## Decisions and calls

- **Tokens (builder call).** Add `constants/KitTheme.ts` exporting the light palette: green
  `#00C4A0`, mint ground `#EAF7F0`, ink `#0E2A22`, secondary `#5E7A70`, amount blue `#2F6BFF`,
  white surfaces, pale field `#F1F8F3`, nav pill `#DFF3E8`, rule `#D9E8E0`. Keep `#10B8A0` in the
  tab layout as the existing brand token required by tests, used for the active tab tint.
- **Header (builder call).** Use one shared custom header component with a green field and a
  white/mint sheet with a top corner radius, a back arrow where applicable, a centred title and a
  gear button on the right. Apply it to the tab screens through the tab layout and to stack screens
  through their own options, without removing the strings the tests require.
- **Settings (builder call).** Add `app/settings.tsx` as a stack screen. It shows the three-card
  theme selector (Light active), Data rows and App version only. "Rate the app" stays removed.
- **Theme behaviour (user's stated intent, pending their kits).** Only Light is active. Midnight
  and Warm cards are present and visually selectable but do not change the palette yet; this is a
  known placeholder, not a hidden bug.
- **People (builder call).** Keep the existing stack routes. Add the "People Directory" button to
  Dues, restyle the directory and person detail screens with kit tokens, and keep their search,
  archive, settle and statement behaviour intact.

## Rulings after independent review

- **Settings rows (ruling).** Categories expands a read-only list from `useExpenses()` inside
  Settings; Backup & restore navigates to the existing Bill Backup section on Stats; Currency is a
  read-only row showing `INR` with no chevron. No new routes, no currency logic, no dead tappable
  rows. Cost if wrong: the mockup's chevrons are not all present.
- **Layout fidelity (ruling).** The mockups' layout is in scope, including the greeting, Home
  summary tiles, segmented controls and a labelled pill tab bar. New widgets must use real data
  from the existing context or be omitted. All source-asserted strings stay. Cost if wrong: more
  JSX than a colour pass; tests pin the required strings.

## What is left to the builder

- Exact component boundaries and whether to introduce a small set of shared presentational
  components (KitCard, KitRow, KitHeader) — decide from the existing component structure.
- The precise order of styling work, chosen to keep tests green after each step.
- How closely to reproduce the curved header on small Android devices; approximate with a rounded
  sheet if an exact curve is not reliable.
