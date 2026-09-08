import type { Expense } from '../types/expense';

export type EditInitialValues = {
  amount: string;
  category: string;
  date: string;
  note: string;
};

/**
 * Maps an Expense to pre-filled edit-form display values.
 * amount -> string, date -> YYYY-MM-DD slice, note defaults to ''.
 */
export function buildEditInitial(expense: Expense): EditInitialValues {
  return {
    amount: String(expense.amount),
    category: expense.category,
    date: expense.date.slice(0, 10),
    note: expense.note ?? '',
  };
}
