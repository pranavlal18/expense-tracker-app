import type { Loan, LoanType } from '../types/expense';
import { toDayKey } from './expenses';

export type LoanInput = {
  person: string;
  amount: number;
  type: LoanType | string;
  date?: string;
  note?: string;
};

export function splitLoans(loans: Loan[]): { toPay: Loan[]; toGet: Loan[]; settled: Loan[] } {
  const toPay = loans.filter((l) => l.status === 'pending' && l.type === 'borrowed');
  const toGet = loans.filter((l) => l.status === 'pending' && l.type === 'lent');
  const settled = loans.filter((l) => l.status === 'settled');
  return { toPay, toGet, settled };
}

export function validateLoanInput(input: LoanInput): string[] {
  const errors: string[] = [];
  if (!input.person || !input.person.trim()) {
    errors.push('Person is required');
  }
  if (typeof input.amount !== 'number' || !Number.isFinite(input.amount) || input.amount <= 0) {
    errors.push('Amount must be greater than 0');
  }
  if (input.type !== 'lent' && input.type !== 'borrowed') {
    errors.push('Type must be lent or borrowed');
  }
  if (input.date != null && input.date !== '') {
    const dayKey = toDayKey(input.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) {
      errors.push('Date is invalid');
    }
  }
  if (input.note != null && input.note.length > 140) {
    errors.push('Note must be 140 characters or less');
  }
  return errors;
}
