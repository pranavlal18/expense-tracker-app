import type { Expense } from '../types/expense';
import type { SharedExpense } from '../types/ledger';
import { toDayKey, toMonthKey, minorUnits } from './expenses';

/**
 * Error thrown when a shared expense contains mathematically or structurally invalid split allocations.
 */
export class InvalidSplitAllocationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidSplitAllocationError';
  }
}

/**
 * Determine whether an expense is an internal loan repayment transfer.
 * Only returns true if linkedLoanId is explicitly set (generated debt transfers).
 * Genuine manually entered expenses under category "Loan Repayment" without linkedLoanId
 * are NOT excluded from personal spending.
 */
export function isLoanRepaymentExpense(expense: Expense): boolean {
  return Boolean(expense.linkedLoanId && expense.linkedLoanId.trim().length > 0);
}

/**
 * Strictly validate the mathematical and structural invariants of a shared expense allocation.
 * Enforces:
 * 1. Expense amount strictly equals sharedExpense.totalAmountMinor.
 * 2. All participant shares are non-negative integer paise values.
 * 3. All participant IDs are strictly unique (no duplicates).
 * 4. Exactly one 'self' allocation exists.
 * 5. Sum of all participant shares strictly equals totalAmountMinor (no under- or over-allocation).
 */
export function validateSharedExpenseAllocations(
  expense: Expense,
  sharedExpense: SharedExpense
): void {
  const expenseMinor = minorUnits(expense.amount);
  if (sharedExpense.totalAmountMinor !== expenseMinor) {
    throw new InvalidSplitAllocationError(
      `Expense amount (₹${expense.amount} = ${expenseMinor} paise) does not match shared expense total (${sharedExpense.totalAmountMinor} paise)`
    );
  }

  const seenIds = new Set<string>();
  let selfCount = 0;
  let allocatedSum = 0;

  for (const p of sharedExpense.participants) {
    if (!Number.isInteger(p.shareMinor) || p.shareMinor < 0) {
      throw new InvalidSplitAllocationError(
        `Participant share must be a non-negative integer in paise: received ${p.shareMinor}`
      );
    }

    if (seenIds.has(p.participantId)) {
      throw new InvalidSplitAllocationError(
        `Duplicate participant ID in shared expense: "${p.participantId}"`
      );
    }
    seenIds.add(p.participantId);

    if (p.type === 'self' || p.participantId === 'self') {
      selfCount++;
    }

    allocatedSum += p.shareMinor;
  }

  if (selfCount !== 1) {
    throw new InvalidSplitAllocationError(
      `Shared expense must contain exactly one 'self' allocation; found ${selfCount}`
    );
  }

  if (allocatedSum !== sharedExpense.totalAmountMinor) {
    throw new InvalidSplitAllocationError(
      `Sum of participant shares (${allocatedSum} paise) does not equal total amount (${sharedExpense.totalAmountMinor} paise)`
    );
  }
}

/**
 * Calculate user's personal consumption share in minor integer units (paise).
 * Invariants:
 * 1. Generated loan repayment expenses (linkedLoanId != null) contribute 0 to personal spending.
 * 2. Active shared expenses contribute totalAmountMinor minus validated non-self shares.
 * 3. Non-split expenses contribute the full original expense amount in paise.
 * Throws InvalidSplitAllocationError on corrupted, over-allocated, or inconsistent split allocations.
 */
export function getPersonalSpendingMinor(
  expense: Expense,
  sharedExpense?: SharedExpense
): number {
  if (isLoanRepaymentExpense(expense)) {
    return 0; // Pure debt settlement transfer; not consumption
  }

  if (sharedExpense && sharedExpense.status === 'active') {
    // Strictly validate split allocations
    validateSharedExpenseAllocations(expense, sharedExpense);

    // Derive nonSelfSharesMinor from validated peer participant allocations
    const nonSelfSharesMinor = sharedExpense.participants
      .filter((p) => p.type === 'person')
      .reduce((sum, p) => sum + p.shareMinor, 0);

    return sharedExpense.totalAmountMinor - nonSelfSharesMinor;
  }

  return minorUnits(expense.amount);
}

/**
 * Calculate user's personal consumption share for an individual expense in major units (rupees).
 */
export function getPersonalSpendingAmount(
  expense: Expense,
  sharedExpense?: SharedExpense
): number {
  return getPersonalSpendingMinor(expense, sharedExpense) / 100;
}

/**
 * Calculate gross cash outflow paid to merchants for an individual expense.
 * Excludes internal debt repayments.
 */
export function getGrossMerchantOutflow(expense: Expense): number {
  if (isLoanRepaymentExpense(expense)) {
    return 0;
  }
  return expense.amount;
}

/**
 * Monthly personal spending aggregation (user's actual consumption).
 */
export function getMonthlyPersonalTotal(
  expenses: Expense[],
  sharedExpensesMap: Record<string, SharedExpense>,
  monthKey: string
): number {
  return expenses
    .filter((e) => toMonthKey(e.date) === monthKey)
    .reduce((sum, e) => {
      const se = sharedExpensesMap[e.id];
      return sum + getPersonalSpendingAmount(e, se);
    }, 0);
}

/**
 * Monthly gross cash outflow aggregation (total cash paid upfront to merchants).
 */
export function getMonthlyGrossOutflow(
  expenses: Expense[],
  monthKey: string
): number {
  return expenses
    .filter((e) => toMonthKey(e.date) === monthKey)
    .reduce((sum, e) => sum + getGrossMerchantOutflow(e), 0);
}

/**
 * Group personal spending by category for a specific list of expenses.
 */
export function groupByCategoryPersonal(
  expenses: Expense[],
  sharedExpensesMap: Record<string, SharedExpense>
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const e of expenses) {
    const personalShare = getPersonalSpendingAmount(e, sharedExpensesMap[e.id]);
    if (personalShare > 0) {
      result[e.category] = (result[e.category] ?? 0) + personalShare;
    }
  }
  return result;
}

/**
 * Daily personal spending aggregation for a specific dayKey.
 */
export function getDayPersonalTotal(
  expenses: Expense[],
  sharedExpensesMap: Record<string, SharedExpense>,
  dayKey: string
): number {
  return expenses
    .filter((e) => toDayKey(e.date) === dayKey)
    .reduce((sum, e) => sum + getPersonalSpendingAmount(e, sharedExpensesMap[e.id]), 0);
}
