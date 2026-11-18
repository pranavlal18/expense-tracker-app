# Expense Tracker

A small, offline-first personal expense and loan tracker built with **Expo + React Native + expo-router**. All data lives on the device in `AsyncStorage` — no accounts, no backend, no network calls. Amounts are formatted in INR (₹).

## Features

- **Expenses** — month-by-month list with a running monthly total, tap any row to edit or delete it.
- **Add** — amount, category (chips), date (`yyyy-MM-dd`) and an optional 140-character note. New categories can be created inline (max 30 chars, case-insensitive duplicate check).
- **Scan bill** — photograph a bill or pick one from the gallery and the app runs on-device OCR (ML Kit on Android, Apple Vision on iOS), parses the amount, date, merchant and category, and prefills the add form for you to confirm. Fully offline; the photo is never saved or uploaded. Requires a development build (see below).
- **Calendar** — month calendar with dots on days that have spending; selecting a day shows its total and entries, plus a shortcut to add an expense for that day.
- **Dues** — track money lent (`To Get`) and borrowed (`To Pay`), with a settled history. Settling a *borrowed* loan automatically records a `Loan Repayment` expense in the settlement month; settling a *lent* loan only marks it settled.
- **Stats** — monthly total, bill count, average per day, category breakdown bars, and JSON **backup export/import** through the native share sheet and document picker.
- **Light/dark** theming via device color scheme; teal accent `#10B8A0`.

## Tech Stack

| Area | Choice |
| --- | --- |
| Runtime | Expo SDK 57, React Native 0.86, React 19.2 |
| Navigation | expo-router 57 (file-based, typed routes), 5 bottom tabs |
| Language | TypeScript (`strict: true`), path alias `@/*` → `./*` |
| State | Single React context (`context/ExpensesContext.tsx`), `useRef` mirrors for fresh state in async actions |
| Persistence | `@react-native-async-storage/async-storage` |
| UI bits | `react-native-calendars`, `@expo/vector-icons` (Ionicons) |
| Files/IO | `expo-file-system`, `expo-sharing`, `expo-document-picker` |
| Bill scanning | `expo-image-picker` (camera + gallery), `expo-text-extractor` (on-device OCR: ML Kit / Vision) |
| Tests | Jest 30 + ts-jest, `testEnvironment: node` |
| Updates | `expo-updates` (OTA, `ON_LOAD` check) |

## Getting Started

**Prerequisites:** Node.js 20+ and npm, plus the Expo Go app on a device or an Android/iOS simulator (the web target also works).

> **Bill scanning needs a development build, not Expo Go.** `expo-text-extractor` ships native ML Kit / Vision code, which Expo Go cannot load. Everything else works in Expo Go.

```bash
# install dependencies
npm install

# start the dev server (choose a platform from the prompt)
npm start

# or go straight to a platform
npm run android
npm run ios
npm run web
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | `expo start` |
| `npm run android` | Start and open on Android |
| `npm run ios` | Start and open on iOS |
| `npm run web` | Start the web build |
| `npm test` | Run the Jest suite (`jest --no-coverage`) |

There are no lint/format scripts. Type checking is available with `npx tsc --noEmit`.

## Project Structure

```
app/                      expo-router routes
  _layout.tsx             Root stack: ThemeProvider + ExpensesProvider
  (tabs)/
    _layout.tsx           5 tabs: Expenses, Add, Calendar, Dues, Stats
    index.tsx             Monthly expense list + total
    add.tsx               New expense form + Scan bill (accepts ?amount=&category=&date=&note=&low= prefills)
    calendar.tsx          Calendar view and per-day totals
    dues.tsx              Loans: add, settle, history
    stats.tsx             Monthly stats, category breakdown, backup
  edit/[id].tsx           Edit / delete an expense
  modal.tsx               Template modal screen
components/               Presentational UI (ExpenseForm, ExpenseItem, MonthPicker, …)
context/
  ExpensesContext.tsx     Global state + persistence + mutations
  settleHelper.ts         Builds the expense created when a loan is settled
lib/                      Pure, testable logic (no React)
  expenses.ts             Month/day keys and aggregations
  month.ts                Date helpers, noon-anchoring, month shifting
  loans.ts                Loan splitting and validation
  categories.ts           Default categories, add/dedupe helper
  expenseValidation.ts    Expense form validation
  receiptParser.ts        Pure OCR text → amount/date/merchant/category parser
  scanPrefill.ts          Validates the scan → add-form query params
  calendar.ts             Marked-date builder for the calendar
  backup.ts               Backup build + strict validation
  currency.ts             INR formatting
  storage.ts              AsyncStorage JSON load/save with backup key
types/expense.ts          Expense, Loan, LoanType
constants/Colors.ts       Light/dark palette
__tests__/                Jest tests (logic + a few file-content assertions)
```

## Data Model

```ts
type Expense = {
  id: string; amount: number; category: string;
  date: string;            // noon-anchored ISO, see below
  note?: string;
  createdAt: string; updatedAt: string;
  linkedLoanId?: string;   // set on auto-created Loan Repayment expenses
};

type Loan = {
  id: string; type: 'lent' | 'borrowed';
  person: string; amount: number;
  dateGiven: string; note?: string;
  status: 'pending' | 'settled'; settledDate?: string;
  createdAt: string;
};
```

### Storage keys

`AsyncStorage` entries written by `lib/storage.ts`:

- `@expense-tracker:expenses-v1`
- `@expense-tracker:loans-v1`
- `@expense-tracker:categories-v1`

Each write is mirrored to a `…:backup-v1` key. Reads fall back to the mirror if the primary value fails to parse, then to the caller's default. On boot the context validates shapes (arrays, non-empty category strings) and falls back to `DEFAULT_CATEGORIES`.

Default categories: `Food`, `Transport`, `Shopping`, `Bills`, `Health`, `Loan Repayment`, `Other`.

## Important Convention: Noon-Anchored Dates

Dates are stored as `${yyyy-MM-dd}T12:00:00.000Z` — noon UTC — so that slicing the string always yields the intended calendar day in every timezone.

- `toNoonISO(dayKey)` in `lib/month.ts` produces the stored value.
- `lib/expenses.ts` derives `toMonthKey(iso) = slice(0, 7)` and `toDayKey(iso) = slice(0, 10)`.
- **"Today" must always come from local time** via `toTodayLocalKey()` — never from UTC slices.
- Note the two `toMonthKey` helpers have different signatures (`lib/expenses.ts` takes an ISO string, `lib/month.ts` takes a `Date`); import the right one explicitly.

## Backup Format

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

Import validates the file strictly (`lib/backup.ts` `validateBackup` throws a descriptive error on bad data) and then **replaces** all local data. `categories` is optional for older backups and defaults to the built-in list.

## Testing

```bash
npm test                                        # whole suite
npx jest __tests__/expenses.test.ts --no-coverage  # one file
```

Tests run under ts-jest in a Node environment, so they cover `lib/` logic (dates, aggregation, loans, validation, backup) and a handful of source-file assertions (e.g. tab names in `app/(tabs)/_layout.tsx`). Keep tab route names (`index`, `add`, `calendar`, `dues`, `stats`) and the teal `#10B8A0` / `Animated` / `useNativeDriver` usage intact.

## Scanning bills (development build)

`expo-image-picker` and `expo-text-extractor` are native modules, so the Scan bill flow only runs inside a development build (or a release build) — **not** in Expo Go, and not on the web target.

```bash
# one-time: install the dev client on a device/simulator
npx eas-cli build --profile development --platform android
# then start Metro against that client
npx expo start --dev-client
```

How the flow works:

1. **Scan bill** on the Add tab → choose **Camera** or **Gallery** (permission is requested first).
2. The image URI is passed straight to `extractTextFromImage` — nothing is copied, stored or uploaded.
3. `lib/receiptParser.ts` (pure, no React) reads the OCR lines and extracts the amount, date, merchant and category.
4. The result is passed to the add screen as `?amount=&category=&date=&note=&low=`, validated by `lib/scanPrefill.ts`, and shown in the existing `ExpenseForm`.
5. Low-confidence fields are highlighted with “Low confidence — please double-check”.

Parser behaviour worth knowing:

- **Amount** — prefers numbers on (or adjacent to) lines with `grand total`, `total`, `amount payable`, `net amount`, `bill amount`, `amount paid`, `₹`/`Rs`/`INR`. Handles Indian grouping (`1,23,456.00`) and OCR slips (`5O0.O0` → `500.00`). Phone numbers, GSTIN, invoice/UTR numbers, quantities and percentages are ignored; between equal candidates the largest wins.
- **Date** — `dd/mm/yyyy`, `dd-mm-yyyy`, `dd.mm.yyyy`, `dd MMM yyyy`, `yyyy-mm-dd`, day-first when ambiguous; impossible and future dates are rejected. Falls back to `toTodayLocalKey()` and is flagged `none`.
- **Merchant** — the payee line on UPI screenshots (`Paid to …`), otherwise the first meaningful non-numeric line near the top. Used as the note, capped at 140 characters.
- **Category** — keyword map (restaurant/cafe/swiggy → Food, petrol/uber/metro → Transport, pharmacy/hospital → Health, electricity/recharge → Bills, mall/store/mart → Shopping, …). Only returns a category that exists in the user's list, otherwise `Other`.
- The saved expense still goes through `validateExpenseInput` and is stored with a noon-anchored date (`toNoonISO`).

## Builds & Updates

The app is wired to EAS project `1bd30e1f-f517-4d8e-b2e1-48b9d3f3b4cf` (`owner: pranav2025`), with OTA updates enabled at launch.

`eas.json` profiles:

| Profile | Purpose |
| --- | --- |
| `development` | Dev client, internal distribution, `development` channel |
| `preview` | Internal APK, `preview` channel, arm64-v8a only |
| `production` | APK, `production` channel, arm64-v8a only |

```bash
npx eas-cli build --profile preview --platform android
npx eas-cli update --channel preview   # push an OTA update
```

`eas-cli` is not a project dependency; use `npx eas-cli` or install it globally.

Identifiers: Android `com.prana.expensetracker`, iOS `com.prana.expensetracker`, deep-link scheme `expensetracker`.

## Notes & Limitations

- Data is local to the device. Reinstalling the app or clearing storage removes it — export a backup first.
- Import is a full replace, not a merge.
- There is no sync, multi-device support, or authentication.
- Bill scanning needs a development/release build; Expo Go and the web target show a “use the mobile app” message instead.
- OCR accuracy varies with lighting and crumpled receipts — every scanned field is editable before saving.

See `AGENTS.md` for the project conventions contributors are expected to follow.
