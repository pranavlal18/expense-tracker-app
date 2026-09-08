# AGENTS.md — expense-tracker

Expo 57 + expo-router 57 + React 19 + RN 0.86. Single app, no monorepo. File-based routing.

## Commands
- `npm start` / `npm run android|ios|web` — `expo start` variants
- `npm test` — `jest --no-coverage` (ts-jest, `testEnvironment: node`)
- Single test: `npx jest __tests__/expenses.test.ts --no-coverage` (same for any file in `__tests__/`)
- No lint/typecheck/format scripts configured. `npx tsc --noEmit` works via `tsconfig.json` (strict).

## Entrypoints & Structure
- `app/_layout.tsx:48` — `RootLayoutNav`: ThemeProvider + `ExpensesProvider` + Stack (`(tabs)`, `edit/[id]`, `modal`)
- `app/(tabs)/_layout.tsx:40` — 5 tabs: `index` (Expenses), `add`, `calendar`, `dues`, `stats`. Do not rename to `loans` — tests assert `dues` (`__tests__/tabs.test.ts:8`).
- `context/ExpensesContext.tsx:7` — sole global state. Keys: `@expense-tracker:expenses-v1|loans-v1|categories-v1` (+ `:backup-v1` mirrors in `lib/storage.ts:16`). Uses `useRef` mirrors to avoid stale closures — keep pattern.
- `lib/` — pure logic; `components/` — UI; `types/expense.ts:1` — `Expense`/`Loan` types; `constants/Colors.ts` — theme.
- Path alias: `@/*` → `./*` (`tsconfig.json:6`), `strict: true`.

## Critical Convention — Noon-Anchored Dates
- All stored dates are `${yyyy-MM-dd}T12:00:00.000Z` (`lib/month.ts:21` `toNoonISO`). Slicing is intentional: `lib/expenses.ts:5` `toMonthKey(iso:string)=slice(0,7)`, `toDayKey=slice(0,10)`.
- **Never use UTC for "today"** — use `lib/month.ts:6` `toTodayLocalKey()` (local `yyyy-MM-dd`). `lib/expenses.ts:toMonthKey` vs `lib/month.ts:toMonthKey` have different signatures (string vs Date) — import explicitly.
- Validation: `lib/expenseValidation.ts:11` rejects future `dayKey > todayKey` and notes >140 chars.

## State & Domain Gotchas
- Boot validates shapes: `Array.isArray` + `isCategoryList` fallback to `DEFAULT_CATEGORIES` (`context/ExpensesContext.tsx:22`). `lib/storage.ts:8` falls back to `:backup-v1` on parse failure, dual-writes on save.
- Categories: `lib/categories.ts:1` defaults `['Food','Transport','Shopping','Bills','Health','Loan Repayment','Other']`, max 30, case-insensitive dedup via `addCategoryToList`.
- Loans: `lib/loans.ts:12` `splitLoans` → `toPay(borrowed/pending)`, `toGet(lent/pending)`, `settled`. Only `borrowed` creates expense on settle (`context/ExpensesContext.tsx:40` + `context/settleHelper.ts:2` `buildSettledExpense` with `Loan Repayment` category).
- Backup: `lib/backup.ts:41` `validateBackup` throws on invalid; `categories` optional → defaults for backward compat. `buildBackup` emits `{version:1, exportedAt, expenses, loans, categories}`.

## Build / Deploy
- EAS project `1bd30e1f-f517-4d8e-b2e1-48b9d3f3b4cf` (`app.json:54`), owner `pranav2025`. Profiles in `eas.json:6` — `development` (dev client), `preview` (apk), `production` (app-bundle). OTA updates enabled `ON_LOAD` (`app.json:13`).

## Tests
- `jest` preset `ts-jest`, run all with `--no-coverage`. Tests in `__tests__/` include file-content assertions (e.g., `tabs.test.ts` reads `app/(tabs)/_layout.tsx`) — do not break tab names/colors (`#10B8A0`, `Animated`, `useNativeDriver`).
