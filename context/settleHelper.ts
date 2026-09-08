import type { Expense, Loan } from '../types/expense';
export function buildSettledExpense(loan: Loan, settledISO: string): Expense {
  const now = new Date().toISOString();
  return { id: `exp_${Date.now()}`, amount: loan.amount, category: 'Loan Repayment', date: settledISO, note: `Repaid to ${loan.person}`, createdAt: now, updatedAt: now, linkedLoanId: loan.id };
}
