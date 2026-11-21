# Settlement metric and recurring expenses — design

## Intent and why

The user wants two related additions:

1. When money owed to them is repaid **in the same month**, that repayment reduces the monthly
   "Total spent" number shown on Home. A repayment in a different month must not change another
   month's figure.
2. Recurring expenses such as subscriptions and phone bills that occur every month.

## Goals

- Add a pure helper computing net monthly spend from expenses and same-month repayments received.
- Use it for the Home hero total and its caption; keep stored expense history untouched.
- Add monthly recurring expense rules, persisted locally, that generate that month's expense once.
- Add a simple Add-screen control to mark an expense as monthly recurring.
- Keep the suite green and stay OTA-safe (JS only).

## Non-goals

- No mutating or deleting historical expenses when a repayment arrives.
- No retroactive adjustment of past months.
- No income tracking, budgets, notifications, or non-monthly frequencies.
- No changes to storage keys or formats for expenses/loans/ledger; recurring uses a new key.

## Anti-goals

- A monthly total that can go negative because of a large repayment.
- Duplicate recurring expenses for the same month.
- A recurring rule that silently changes an already-created expense.

## Constraints

- Stored dates are noon-anchored ISO; month key is `date.slice(0, 7)`. Use `toTodayLocalKey()` for
  today, never UTC.
- Settlements live in `financialState.settlements` with `direction: 'received' | 'sent'`, a `date`
  and `amountMinor`.
- All source-level test assertions must remain satisfied (tabs layout, charts, forms, people).
- Reuse installed packages: AsyncStorage, no new dependencies.

## Decisions

- **Net monthly spend (builder call).** `sum(expenses in month) − sum(settlements received in same
  month)`, clamped at zero. Money you pay out (`direction: 'sent'`) is already a loan repayment
  expense and is not double-counted. Repayments are matched by the settlement's own date, so a
  later-month repayment never changes an earlier month. Apply this to the Home hero only; Stats
  keeps its existing personal/gross/allocated breakdown, which already explains the difference.
- **Recurring rules (builder call).** A rule stores amount, category, note, day of month and the
  last month generated. On app load, if the current month has not been generated, create the
  expense with a noon-anchored date for that day (clamped to the month's last day) and mark the
  month generated. One rule produces at most one expense per month.
- **UI (builder call).** An "Repeat monthly" toggle and day-of-month selector on the Add screen;
  the generated expense carries a note marker so it is recognisable. A list of rules in Settings
  is deferred unless the user asks.

## Rulings after independent review

- **Repayment source (ruling).** Use `financialState.settlements` (direction `received`) as the
  primary source, plus any `repayment_received` ledger entry that has no matching Settlement,
  deduplicated by source ID. This covers migrated legacy loans without double-counting. Cost if
  wrong: a migrated repayment may be missed or counted twice.
- **Rule creation (ruling).** When created from a saved expense, `lastMonthGenerated` is set to that
  expense's month. Generation then checks the current month separately, so a backdated first entry
  does not suppress this month's instance. Cost if wrong: one extra expense in the creation month.
- **Where the net applies (ruling).** Only when `period === 'Monthly'`, matched to the month shown
  by MonthPicker. Daily and Weekly keep the raw expense sum, because a whole month of repayments
  would distort a short window. Cost if wrong: the Daily/Weekly hero differs from the Monthly hero.
- **Future day (ruling).** Clamp generation to `min(chosenDay, today's day, last day of month)` for
  the current month, so no future-dated expense is created. Cost if wrong: a bill due on the 25th
  appears earlier when first set up on the 21st.
- **Backup (ruling).** Include recurring rules as an optional `recurring` field in the backup
  payload with a default empty array on older backups. Cost if wrong: backup schema tests need
  small updates.
- **Split expenses (ruling).** A split/shared expense cannot be marked recurring; the Add-screen
  toggle is disabled while split is active. Generated instances are plain expenses. Cost if wrong:
  a recurring split would not recreate its obligations.

## What is left to the builder

- Exact storage helpers and where generation is triggered in `ExpensesContext`.
- Test cases for clamping, cross-month isolation and duplicate prevention.
