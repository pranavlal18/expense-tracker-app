import { toDayKey } from './expenses';
import { toTodayLocalKey } from './month';

export type ExpenseFormInput = {
  amount: number;
  category: string;
  date: string;
  note?: string;
};

export function validateExpenseInput(input: ExpenseFormInput): string[] {
  const errors: string[] = [];
  if (typeof input.amount !== 'number' || !Number.isFinite(input.amount) || input.amount <= 0) {
    errors.push('Amount must be greater than 0');
  }
  if (!input.category || !input.category.trim()) {
    errors.push('Category is required');
  }
  if (!input.date) {
    errors.push('Date is required');
  } else {
    const dayKey = toDayKey(input.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) {
      errors.push('Date is invalid');
    } else {
      const todayKey = toTodayLocalKey();
      if (dayKey > todayKey) {
        errors.push('Date cannot be in the future');
      }
    }
  }
  if (input.note != null && input.note.length > 140) {
    errors.push('Note must be 140 characters or less');
  }
  return errors;
}
