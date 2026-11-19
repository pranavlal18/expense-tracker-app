import {
  createAnalyticsExpenseItem,
  buildMonthlyAnalyticsModel,
  groupByCategoryPersonal,
  getPersonalSpendingMinor,
  getPersonalSpendingAmount,
  getMonthlyPersonalTotal,
  getMonthlyGrossOutflow,
  getDayPersonalTotal,
  InvalidSplitAllocationError,
} from '../lib/analytics';
import {
  getDailyTotals,
  getMonthlyTotals,
  getCategoryTrend,
  getWeekdayAverages,
  getCumulativeSpend,
  getTopExpenses,
} from '../lib/chartHelpers';
import type { Expense } from '../types/expense';
import type { SharedExpense } from '../types/ledger';

const makeExpense = (
  id: string,
  amount: number,
  category: string,
  date: string,
  note?: string,
  linkedLoanId?: string
): Expense => ({
  id,
  amount,
  category,
  date,
  note,
  linkedLoanId,
  createdAt: date,
  updatedAt: date,
});

const makeSharedExpense = (
  expenseId: string,
  totalMinor: number,
  participants: (
    | { type: 'self'; participantId: 'self'; shareMinor: number }
    | { type: 'person'; participantId: string; shareMinor: number }
  )[],
  status: 'active' | 'voided' = 'active'
): SharedExpense => ({
  id: `se_${expenseId}`,
  expenseId,
  totalAmountMinor: totalMinor,
  currency: 'INR',
  method: 'equal',
  payerId: 'self',
  participants,
  revision: 1,
  status,
  createdAt: '2026-09-01T12:00:00.000Z',
  updatedAt: '2026-09-01T12:00:00.000Z',
});

describe('Canonical Analytics Adapter and Edge Cases', () => {
  describe('createAnalyticsExpenseItem', () => {
    it('creates standard item for regular personal expense without shared record', () => {
      const exp = makeExpense('1', 500, 'Food', '2026-09-15T12:00:00.000Z', 'Lunch');
      const item = createAnalyticsExpenseItem(exp);

      expect(item.id).toBe('1');
      expect(item.originalExpense).toBe(exp);
      expect(item.personalSpendingMinor).toBe(50000);
      expect(item.grossMerchantOutflowMinor).toBe(50000);
      expect(item.othersAllocatedMinor).toBe(0);
      expect(item.personalSpending).toBe(500);
      expect(item.grossMerchantOutflow).toBe(500);
      expect(item.othersAllocated).toBe(0);
      expect(item.isShared).toBe(false);
      expect(item.isLoanRepayment).toBe(false);
      expect(item.isVoided).toBe(false);
    });

    it('allocates personal vs others for active shared expense with multiple participants', () => {
      // Dinner: ₹1,200 total (120000 paise). User pays ₹400 (40000 paise), Bob ₹400, Charlie ₹400
      const exp = makeExpense('2', 1200, 'Food', '2026-09-10T12:00:00.000Z', 'Dinner with Bob and Charlie');
      const se = makeSharedExpense('2', 120000, [
        { participantId: 'self', type: 'self', shareMinor: 40000 },
        { participantId: 'person_bob', type: 'person', shareMinor: 40000 },
        { participantId: 'person_charlie', type: 'person', shareMinor: 40000 },
      ]);

      const item = createAnalyticsExpenseItem(exp, se);

      expect(item.grossMerchantOutflowMinor).toBe(120000);
      expect(item.personalSpendingMinor).toBe(40000);
      expect(item.othersAllocatedMinor).toBe(80000);
      expect(item.grossMerchantOutflow).toBe(1200);
      expect(item.personalSpending).toBe(400);
      expect(item.othersAllocated).toBe(800);
      expect(item.isShared).toBe(true);
      expect(item.isVoided).toBe(false);
    });

    it('excludes generated loan repayment expenses from personal spending and merchant outflow', () => {
      const exp = makeExpense('3', 300, 'Loan Repayment', '2026-09-20T12:00:00.000Z', 'Repay Alice', 'loan_123');
      const item = createAnalyticsExpenseItem(exp);

      expect(item.isLoanRepayment).toBe(true);
      expect(item.personalSpendingMinor).toBe(0);
      expect(item.grossMerchantOutflowMinor).toBe(0);
      expect(item.othersAllocatedMinor).toBe(0);
      expect(item.personalSpending).toBe(0);
      expect(item.grossMerchantOutflow).toBe(0);
    });

    it('includes genuine manual expenses with category Loan Repayment but no linkedLoanId', () => {
      const exp = makeExpense('4', 150, 'Loan Repayment', '2026-09-21T12:00:00.000Z', 'Manual bank fee');
      const item = createAnalyticsExpenseItem(exp);

      expect(item.isLoanRepayment).toBe(false);
      expect(item.personalSpendingMinor).toBe(15000);
      expect(item.grossMerchantOutflowMinor).toBe(15000);
      expect(item.personalSpending).toBe(150);
      expect(item.grossMerchantOutflow).toBe(150);
    });

    it('assigns full personal responsibility when shared expense is voided but merchant bill remains', () => {
      const exp = makeExpense('5', 1000, 'Shopping', '2026-09-12T12:00:00.000Z');
      const se = makeSharedExpense(
        '5',
        100000,
        [
          { participantId: 'self', type: 'self', shareMinor: 50000 },
          { participantId: 'person_bob', type: 'person', shareMinor: 50000 },
        ],
        'voided'
      );

      const item = createAnalyticsExpenseItem(exp, se);

      expect(item.isShared).toBe(true);
      expect(item.isVoided).toBe(true);
      expect(item.personalSpendingMinor).toBe(100000);
      expect(item.othersAllocatedMinor).toBe(0);
      expect(item.personalSpending).toBe(1000);
      expect(item.grossMerchantOutflow).toBe(1000);
      expect(item.othersAllocated).toBe(0);
    });

    it('throws InvalidSplitAllocationError on corrupted split totals', () => {
      const exp = makeExpense('6', 500, 'Food', '2026-09-10T12:00:00.000Z');
      const corruptedSe = makeSharedExpense('6', 50000, [
        { participantId: 'self', type: 'self', shareMinor: 20000 },
        { participantId: 'person_bob', type: 'person', shareMinor: 20000 },
        // Sum is 40000, doesn't match total 50000
      ]);

      expect(() => createAnalyticsExpenseItem(exp, corruptedSe)).toThrow(InvalidSplitAllocationError);
    });
  });

  describe('buildMonthlyAnalyticsModel', () => {
    it('aggregates personal spending, gross outflow, and others allocated for a month', () => {
      const expenses: Expense[] = [
        makeExpense('1', 500, 'Food', '2026-09-01T12:00:00.000Z'),
        makeExpense('2', 1200, 'Food', '2026-09-05T12:00:00.000Z'),
        makeExpense('3', 300, 'Loan Repayment', '2026-09-10T12:00:00.000Z', 'Repay', 'loan_abc'),
        makeExpense('4', 800, 'Transport', '2026-08-15T12:00:00.000Z'), // other month
      ];

      const sharedExpensesMap: Record<string, SharedExpense> = {
        '2': makeSharedExpense('2', 120000, [
          { participantId: 'self', type: 'self', shareMinor: 40000 },
          { participantId: 'p1', type: 'person', shareMinor: 40000 },
          { participantId: 'p2', type: 'person', shareMinor: 40000 },
        ]),
      };

      const model = buildMonthlyAnalyticsModel(expenses, sharedExpensesMap, '2026-09');

      expect(model.count).toBe(3);
      // Personal: 500 (exp 1) + 400 (exp 2) + 0 (exp 3) = 900
      expect(model.personalTotal).toBe(900);
      expect(model.personalTotalMinor).toBe(90000);
      // Gross Outflow: 500 (exp 1) + 1200 (exp 2) + 0 (exp 3) = 1700
      expect(model.grossOutflow).toBe(1700);
      expect(model.grossOutflowMinor).toBe(170000);
      // Others Allocated: 800
      expect(model.othersAllocated).toBe(800);
      expect(model.othersAllocatedMinor).toBe(80000);
      // September has 30 days -> daily average = 900 / 30 = 30
      expect(model.dailyAveragePersonal).toBe(30);
    });

    it('handles empty month cleanly without division-by-zero errors', () => {
      const model = buildMonthlyAnalyticsModel([], {}, '2026-09');
      expect(model.count).toBe(0);
      expect(model.personalTotal).toBe(0);
      expect(model.grossOutflow).toBe(0);
      expect(model.othersAllocated).toBe(0);
      expect(model.dailyAveragePersonal).toBe(0);
    });

    it('handles month with only personal expenses (no shared, no loans)', () => {
      const expenses = [
        makeExpense('1', 200, 'Transport', '2026-09-02T12:00:00.000Z'),
        makeExpense('2', 300, 'Bills', '2026-09-04T12:00:00.000Z'),
      ];
      const model = buildMonthlyAnalyticsModel(expenses, {}, '2026-09');

      expect(model.personalTotal).toBe(500);
      expect(model.grossOutflow).toBe(500);
      expect(model.othersAllocated).toBe(0);
    });
  });

  describe('Partially repaid and fully settled shared expenses do not alter historical consumption', () => {
    it('preserves user personal share and others allocated regardless of ledger settlement entries', () => {
      const exp = makeExpense('1', 1200, 'Food', '2026-09-05T12:00:00.000Z');
      const se = makeSharedExpense('1', 120000, [
        { participantId: 'self', type: 'self', shareMinor: 40000 },
        { participantId: 'person_bob', type: 'person', shareMinor: 80000 },
      ]);

      const sharedExpensesMap = { '1': se };

      // Before repayment
      const modelBefore = buildMonthlyAnalyticsModel([exp], sharedExpensesMap, '2026-09');
      expect(modelBefore.personalTotal).toBe(400);
      expect(modelBefore.othersAllocated).toBe(800);

      // Even if Bob partially or fully repays (repayments are recorded in the ledger, not modifying the split),
      // analytics consumption remains exactly ₹400 personal, ₹800 allocated to others.
      const modelAfter = buildMonthlyAnalyticsModel([exp], sharedExpensesMap, '2026-09');
      expect(modelAfter.personalTotal).toBe(400);
      expect(modelAfter.othersAllocated).toBe(800);
    });
  });
});

describe('All Six Charts with Unified Financial Data', () => {
  const expenses: Expense[] = [
    // Sep 1: Dinner ₹1,200 split equally 3 ways: user ₹400, Alice ₹400, Bob ₹400
    makeExpense('1', 1200, 'Food', '2026-09-01T12:00:00.000Z', 'Team dinner'),
    // Sep 1: Taxi ₹200 personal
    makeExpense('2', 200, 'Transport', '2026-09-01T12:00:00.000Z', 'Taxi home'),
    // Sep 5: Grocery ₹600 personal
    makeExpense('3', 600, 'Food', '2026-09-05T12:00:00.000Z', 'Groceries'),
    // Sep 10: Loan Repayment to Charlie ₹500 (generated debt settlement transfer)
    makeExpense('4', 500, 'Loan Repayment', '2026-09-10T12:00:00.000Z', 'Settle debt', 'loan_charlie'),
  ];

  const sharedExpensesMap: Record<string, SharedExpense> = {
    '1': makeSharedExpense('1', 120000, [
      { participantId: 'self', type: 'self', shareMinor: 40000 },
      { participantId: 'person_alice', type: 'person', shareMinor: 40000 },
      { participantId: 'person_bob', type: 'person', shareMinor: 40000 },
    ]),
  };

  test('1. CategoryDonut / groupByCategoryPersonal calculates category spending from personal share', () => {
    const list = expenses.filter((e) => e.date.startsWith('2026-09'));
    const byCat = groupByCategoryPersonal(list, sharedExpensesMap);

    // Food: ₹400 (user share of dinner) + ₹600 (groceries) = ₹1,000 (NOT ₹1,200 + ₹600 = ₹1,800!)
    expect(byCat.Food).toBe(1000);
    // Transport: ₹200
    expect(byCat.Transport).toBe(200);
    // Loan Repayment: 0 (excluded from personal consumption)
    expect(byCat['Loan Repayment']).toBeUndefined();
  });

  test('2. DailyBarChart / getDailyTotals reflects daily personal spending', () => {
    const daily = getDailyTotals(expenses, '2026-09', sharedExpensesMap);
    expect(daily).toHaveLength(30);

    // Day 1: dinner personal share (₹400) + taxi (₹200) = ₹600 (NOT ₹1,400)
    expect(daily[0]).toEqual({ day: 1, total: 600, dayKey: '2026-09-01' });

    // Day 5: groceries (₹600)
    expect(daily[4]).toEqual({ day: 5, total: 600, dayKey: '2026-09-05' });

    // Day 10: debt repayment (₹0 personal spend)
    expect(daily[9]).toEqual({ day: 10, total: 0, dayKey: '2026-09-10' });
  });

  test('3. MonthlyTrendChart / getMonthlyTotals reflects monthly personal consumption', () => {
    const months = ['2026-08', '2026-09', '2026-10'];
    const monthly = getMonthlyTotals(expenses, months, sharedExpensesMap);

    expect(monthly).toEqual([
      { month: '2026-08', total: 0 },
      // September personal total: ₹400 (dinner) + ₹200 (taxi) + ₹600 (groceries) = ₹1,200 (NOT ₹2,500!)
      { month: '2026-09', total: 1200 },
      { month: '2026-10', total: 0 },
    ]);
  });

  test('4. TopExpensesList / getTopExpenses ranks by personal share and exposes original bill', () => {
    const top = getTopExpenses(expenses, '2026-09', 5, sharedExpensesMap);

    // Filtered: debt repayment is excluded (personalAmount = 0).
    // Remaining:
    // - Groceries: personalAmount = 600, originalAmount = 600, isShared = false
    // - Taxi: personalAmount = 200, originalAmount = 200, isShared = false
    // - Dinner: personalAmount = 400, originalAmount = 1200, isShared = true
    //
    // Sorted by personal share descending:
    // Rank 1: Groceries (₹600)
    // Rank 2: Dinner (₹400 personal, ₹1,200 bill)
    // Rank 3: Taxi (₹200)
    expect(top).toHaveLength(3);

    expect(top[0].note).toBe('Groceries');
    expect(top[0].personalAmount).toBe(600);
    expect(top[0].originalAmount).toBe(600);
    expect(top[0].isShared).toBe(false);

    expect(top[1].note).toBe('Team dinner');
    expect(top[1].personalAmount).toBe(400);
    expect(top[1].originalAmount).toBe(1200);
    expect(top[1].isShared).toBe(true);

    expect(top[2].note).toBe('Taxi home');
    expect(top[2].personalAmount).toBe(200);
    expect(top[2].originalAmount).toBe(200);
    expect(top[2].isShared).toBe(false);

    // Verify original input array was not mutated
    expect(expenses[0].amount).toBe(1200);
  });

  test('5. WeekdayChart / getWeekdayAverages calculates averages from personal spending', () => {
    // Sep 1, 2026 was Tuesday (2). Total personal spend = ₹600. Active day count = 1 -> avg = ₹600.
    // Sep 5, 2026 was Saturday (6). Total personal spend = ₹600. Active day count = 1 -> avg = ₹600.
    // Sep 10, 2026 was Thursday (4). Loan repayment only (₹0 personal) -> not counted as active day.
    const averages = getWeekdayAverages(expenses, '2026-09', sharedExpensesMap);
    expect(averages).toHaveLength(7);

    expect(averages[2]).toEqual({ weekday: 2, label: 'Tue', average: 600 });
    expect(averages[6]).toEqual({ weekday: 6, label: 'Sat', average: 600 });
    expect(averages[4]).toEqual({ weekday: 4, label: 'Thu', average: 0 });
    expect(averages[0]).toEqual({ weekday: 0, label: 'Sun', average: 0 });
  });

  test('6. BudgetPaceChart / getCumulativeSpend tracks cumulative personal spend vs pace', () => {
    const pace = getCumulativeSpend(expenses, '2026-09', sharedExpensesMap);
    expect(pace).toHaveLength(30);

    // Month personal total is ₹1,200. Daily pace = 1200 / 30 = 40.
    // Day 1: cumulative personal spend = ₹600, pace = 40
    expect(pace[0]).toEqual({ day: 1, cumulative: 600, pace: 40 });

    // Day 5: cumulative personal spend = ₹600 + ₹600 = ₹1,200, pace = 40 * 5 = 200
    expect(pace[4]).toEqual({ day: 5, cumulative: 1200, pace: 200 });

    // Day 30: cumulative personal spend = ₹1,200, pace = 1200
    expect(pace[29]).toEqual({ day: 30, cumulative: 1200, pace: 1200 });
  });
});
