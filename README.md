# Expense Tracker

An offline-first personal finance app for tracking everyday spending, splitting bills with friends, and keeping tabs on money owed between people. Built with **Expo + React Native + expo-router**. All data lives on the device in `AsyncStorage` — no accounts, no backend, no network calls. Amounts are formatted in INR (₹).

## Screenshots

Captured from the app with sample data so you can see the five main screens.

| Expenses overview | Add an expense | Calendar |
| --- | --- | --- |
| ![Expenses tab](screenshots/expenses.png) | ![Add tab](screenshots/add.png) | ![Calendar tab](screenshots/calendar.png) |

| Dues and settlements | Stats and charts |
| --- | --- |
| ![Dues tab](screenshots/dues.png) | ![Stats tab](screenshots/stats.png) |

## What it does

- **Expenses** — month-by-month list with daily/weekly/monthly totals, a running total, category breakdown, and per-row edit/delete.
- **Add** — amount, category chips, date, and an optional note. New categories can be created inline. Expenses can be split equally or by custom amounts between people.
- **Scan bill** — photograph a bill or pick one from the gallery; on-device OCR (ML Kit on Android, Apple Vision on iOS) extracts the amount, date, merchant and category and prefills the form. Nothing is uploaded. Requires a development build.
- **Calendar** — month view with dots on days with spending; tap a day to see its total and entries, or add an expense for that day.
- **Dues** — a unified view of money lent (`To get`) and borrowed (`To pay`), built on a small double-entry-style ledger. Record settlements; settling a borrowed loan also creates a `Loan Repayment` expense.
- **People** — a directory with contacts import, per-person profiles and net balances. Legacy loans are matched and migrated into the ledger.
- **Stats** — personal spending, category breakdown, daily bars, six-month trend, top expenses, weekday averages and budget pace, plus JSON backup export/import through the native share sheet and document picker.
- **Themes** — Light, Midnight and Warm themes from the Settings screen.

## Getting started

**Prerequisites:** Node.js 20+ and npm, plus Expo Go on a device or an Android/iOS simulator. The web target (`npm run web`) also works for everything except bill scanning.

```bash
git clone https://github.com/pranavlal18/expense-tracker-app.git
cd expense-tracker-app
npm install

# start the dev server and pick a platform from the prompt
npm start

# or go straight to one
npm run android
npm run ios
npm run web
```

> **Bill scanning needs a development build, not Expo Go.** `expo-text-extractor` uses native ML Kit / Vision code that Expo Go cannot load. Every other feature works in Expo Go and on web.

To build and run a development client:

```bash
npx eas-cli build --profile development --platform android
npx expo start --dev-client
```

### Scripts

| Command | What it does |
| --- | --- |
| `npm start` | `expo start` |
| `npm run android` | Start and open on Android |
| `npm run ios` | Start and open on iOS |
| `npm run web` | Start the web build |
| `npm test` | Run the Jest suite (`jest --no-coverage`) |

There are no lint/format scripts. Type checking is available with `npx tsc --noEmit`.

## Tech stack

| Area | Choice |
| --- | --- |
| Runtime | Expo SDK 57, React Native 0.86, React 19.2 |
| Navigation | expo-router 57 (file-based, typed routes), 5 bottom tabs |
| Language | TypeScript (`strict: true`), path alias `@/*` → `./*` |
| State | Single React context (`context/ExpensesContext.tsx`), `useRef` mirrors for fresh state in async actions |
| Persistence | `@react-native-async-storage/async-storage` with mirrored backup keys and WAL-style ledger recovery |
| UI | `react-native-calendars`, `react-native-gifted-charts` / SVG charts, `@expo/vector-icons` (Ionicons) |
| Files/IO | `expo-file-system`, `expo-sharing`, `expo-document-picker` |
| Bill scanning | `expo-image-picker` (camera + gallery), `expo-text-extractor` (on-device OCR) |
| Tests | Jest 30 + ts-jest, `testEnvironment: node` |
| Updates | `expo-updates` (OTA, `ON_LOAD` check) |

## Project structure

```
app/                      expo-router routes
  _layout.tsx             Root stack: ThemeProvider + ExpensesProvider
  (tabs)/
    _layout.tsx           5 tabs: Expenses, Add, Calendar, Dues, Stats
    index.tsx             Monthly expense list + totals
    add.tsx               New expense form + Scan bill + split expenses
    calendar.tsx          Calendar view and per-day totals
    dues.tsx              Ledger-backed balances, settlement, new entry
    stats.tsx             Charts, category breakdown, backup
  edit/[id].tsx           Edit / delete an expense
  people/                 People directory and profile
  settings.tsx            Themes, categories, people
components/               Presentational UI and chart components
context/
  ExpensesContext.tsx     Global state + persistence + mutations
  ThemeContext.tsx        Light / Midnight / Warm theme tokens
lib/                      Pure, testable logic (no React)
  ledger.ts, financialStorage.ts, settlementService.ts, loanMigration.ts
  expenses.ts, month.ts, loans.ts, dues.ts, people.ts, categories.ts
  analytics.ts, chartHelpers.ts, backup.ts, receiptParser.ts, currency.ts
types/                    Expense, Loan, Person and ledger types
__tests__/                Jest tests (logic + a few file-content assertions)
```

## Data and storage

Main `AsyncStorage` keys written by `lib/storage.ts`, each mirrored to a `…:backup-v1` key:

- `@expense-tracker:expenses-v1`
- `@expense-tracker:loans-v1`
- `@expense-tracker:categories-v1`

The ledger adds `@expense-tracker:financial-v1` with its own backup, journal and metadata keys. Reads fall back to the mirror if the primary value fails to parse, then to a caller-supplied default; on boot, storage is validated and recovered before the UI is shown.

Default categories: `Food`, `Transport`, `Shopping`, `Bills`, `Health`, `Loan Repayment`, `Other`.

### Noon-anchored dates

Dates are stored as `${yyyy-MM-dd}T12:00:00.000Z` — noon UTC — so slicing the string always yields the intended calendar day in every timezone.

- `toNoonISO(dayKey)` in `lib/month.ts` produces the stored value.
- `lib/expenses.ts` derives `toMonthKey(iso) = slice(0, 7)` and `toDayKey(iso) = slice(0, 10)`.
- "Today" always comes from local time via `toTodayLocalKey()` — never from a UTC slice.
- The two `toMonthKey` helpers have different signatures (`lib/expenses.ts` takes an ISO string, `lib/month.ts` takes a `Date`); import the right one explicitly.

### Backup format

Export produces a single JSON file (`expense-backup-<month>.json`) from the Stats tab:

```json
{
  "version": 1,
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "expenses": [],
  "loans": [],
  "categories": ["Food", "Other"]
}
```

Import validates the file strictly (`lib/backup.ts` `validateBackup` throws a descriptive error on bad data) and **replaces** all local data. `categories` and newer `people`/`financialState` fields are optional for older backups.

## Tests

```bash
npm test                                           # whole suite
npx jest __tests__/expenses.test.ts --no-coverage   # one file
```

Tests run under ts-jest in a Node environment, covering `lib/` logic (dates, aggregation, loans, dues, ledger, backup) and a handful of source-file assertions. Keep tab route names (`index`, `add`, `calendar`, `dues`, `stats`) and the teal `#10B8A0` / `Animated` / `useNativeDriver` usage intact.

## Bill scanning details

1. **Scan bill** on the Add tab → choose **Camera** or **Gallery** (permission is requested first).
2. The image URI goes straight to `extractTextFromImage` — nothing is copied, stored or uploaded.
3. `lib/receiptParser.ts` (pure, no React) extracts amount, date, merchant and category from the OCR lines.
4. The result is passed to the add screen as `?amount=&category=&date=&note=&low=`, validated by `lib/scanPrefill.ts`, and shown in the existing form.
5. Low-confidence fields are highlighted with “Low confidence — please double-check”.

The parser prefers totals such as `grand total`, `total`, `amount payable`, `₹`/`Rs`/`INR`, handles Indian grouping (`1,23,456.00`) and OCR slips (`5O0.O0` → `500.00`), and ignores phone numbers, GSTIN and invoice numbers. Dates accept `dd/mm/yyyy`, `dd-mm-yyyy`, `dd MMM yyyy`, `yyyy-mm-dd` and similar forms; impossible and future dates are rejected. Categories are matched by keyword against the user's own list. Every scanned field is editable before saving.

## Builds and updates

The app is wired to EAS project `1bd30e1f-f517-4d8e-b2e1-48b9d3f3b4cf` (owner `pranav2025`), with OTA updates enabled at launch.

| Profile | Purpose |
| --- | --- |
| `development` | Dev client, internal distribution, `development` channel |
| `preview` | Internal APK, `preview` channel, arm64-v8a only |
| `production` | APK, `production` channel, arm64-v8a only |

```bash
npx eas-cli build --profile preview --platform android
npx eas-cli update --channel preview   # push an OTA update
```

`eas-cli` is not a project dependency; use `npx eas-cli` or install it globally. Identifiers: Android and iOS `com.prana.expensetracker`, deep-link scheme `expensetracker`.

## Limitations

- Data is local to the device. Reinstalling the app or clearing storage removes it — export a backup first.
- Import is a full replace, not a merge.
- There is no sync, multi-device support or authentication.
- Bill scanning needs a development/release build; Expo Go and web show a “use the mobile app” message instead.
- OCR accuracy varies with lighting and crumpled receipts; every scanned field is editable before saving.

See `AGENTS.md` for the project conventions contributors are expected to follow.
