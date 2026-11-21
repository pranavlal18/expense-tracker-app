# Settlement metric and recurring expenses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** same-month repayments reduce the Home monthly total, and monthly recurring expenses generate once per month.

**Architecture:** two pure helpers (`lib/netMonthly.ts`, `lib/recurring.ts`), one new AsyncStorage key with a backup mirror, generation on app load in `ExpensesContext`, and a small Add-screen toggle.

**Tech Stack:** Expo 57, AsyncStorage, existing `lib/month.ts` noon-anchored dates, Jest.

**Spec:** `docs/superpowers/specs/2026-11-21-settlement-metric-and-recurring-expenses-design.md`

## Global Constraints

- No native/config/dependency changes; OTA-safe.
- Never mutate stored expenses when a repayment arrives.
- No future-dated generated expenses; use local dates from `toTodayLocalKey()`.
- Preserve every source-level test assertion.

---

### Task 1: Net monthly spend

- [ ] Add `lib/netMonthly.ts` with `netMonthlySpend(expenses, settlements, ledgerEntries, monthKey)` per the spec's source and dedup rules.
- [ ] Test: same-month received repayment reduces the total; different-month repayment does not; result clamps at zero; ledger-only repayment counts once; sent repayment does not subtract.
- [ ] Wire into `app/(tabs)/index.tsx` only when `period === 'Monthly'`; caption mentions repayments received when nonzero.
- [ ] Verify `npx tsc --noEmit` and `npm test`.

### Task 2: Recurring rules model

- [ ] Add `lib/recurring.ts` with `RecurringRule` type, load/save helpers on key `@expense-tracker:recurring-v1` plus `:backup-v1`, and `dueExpenseForRule(rule, todayKey)` returning one Expense or null.
- [ ] Test: no duplicate within a month, day clamping, noon-anchored date, backdated rule still generates current month.
- [ ] Verify tests and types.

### Task 3: Generation and backup

- [ ] In `ExpensesContext`, after boot, generate due recurring expenses and persist updated rules.
- [ ] Extend `buildBackup`/`validateBackup` with optional `recurring` array defaulting to [].
- [ ] Test backup round-trip includes rules and old backups still validate.
- [ ] Verify tests and types.

### Task 4: Add-screen control

- [ ] Add "Repeat monthly" toggle and day selector to `components/ExpenseForm.tsx`; disable when a split is active.
- [ ] On submit, when enabled, create a `RecurringRule` from the entered values with `lastMonthGenerated` set to the expense's month.
- [ ] Keep all existing testIDs and asserted strings intact.
- [ ] Verify tests and types.

### Task 5: Final verification

- [ ] Run full `npm test`, `npx tsc --noEmit`, and an Android `expo export`.
- [ ] Confirm no changes to `app.json`, package files or native folders.
