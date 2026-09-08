import type { Expense, Loan } from '../types/expense';
import { DEFAULT_CATEGORIES, isCategoryList } from './categories';

export type BackupData = {
  expenses: Expense[];
  loans: Loan[];
  categories: string[];
};

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function validateExpense(e: unknown): void {
  if (typeof e !== 'object' || e === null) throw new Error('Invalid backup: expense must be an object');
  const o = e as Record<string, unknown>;
  if (!isNonEmptyString(o.id)) throw new Error('Invalid backup: expense id is required');
  if (typeof o.amount !== 'number' || !Number.isFinite(o.amount) || o.amount <= 0)
    throw new Error('Invalid backup: expense amount must be a number > 0');
  if (!isNonEmptyString(o.category)) throw new Error('Invalid backup: expense category is required');
  if (!isNonEmptyString(o.date)) throw new Error('Invalid backup: expense date is required');
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: expense createdAt is required');
  if (!isNonEmptyString(o.updatedAt)) throw new Error('Invalid backup: expense updatedAt is required');
}

function validateLoan(l: unknown): void {
  if (typeof l !== 'object' || l === null) throw new Error('Invalid backup: loan must be an object');
  const o = l as Record<string, unknown>;
  if (!isNonEmptyString(o.id)) throw new Error('Invalid backup: loan id is required');
  if (!isNonEmptyString(o.person)) throw new Error('Invalid backup: loan person is required');
  if (typeof o.amount !== 'number' || !Number.isFinite(o.amount) || o.amount <= 0)
    throw new Error('Invalid backup: loan amount must be a number > 0');
  if (o.type !== 'lent' && o.type !== 'borrowed')
    throw new Error("Invalid backup: loan type must be 'lent' or 'borrowed'");
  if (!isNonEmptyString(o.dateGiven)) throw new Error('Invalid backup: loan dateGiven is required');
  if (o.status !== 'pending' && o.status !== 'settled')
    throw new Error("Invalid backup: loan status must be 'pending' or 'settled'");
  if (!isNonEmptyString(o.createdAt)) throw new Error('Invalid backup: loan createdAt is required');
}

export function validateBackup(json: unknown): BackupData {
  if (typeof json !== 'object' || json === null) throw new Error('Invalid backup: root must be an object');
  const o = json as Record<string, unknown>;
  if (!Array.isArray(o.expenses)) throw new Error('Invalid backup: expenses must be an array');
  if (!Array.isArray(o.loans)) throw new Error('Invalid backup: loans must be an array');
  for (const e of o.expenses) validateExpense(e);
  for (const l of o.loans) validateLoan(l);
  // Categories are optional for backward compatibility with older backups.
  const categories = o.categories === undefined ? [...DEFAULT_CATEGORIES] : o.categories;
  if (!isCategoryList(categories) || categories.length === 0)
    throw new Error('Invalid backup: categories must be a non-empty string array');
  return { expenses: o.expenses as Expense[], loans: o.loans as Loan[], categories };
}

export function buildBackup(expenses: Expense[], loans: Loan[], categories: string[] = [...DEFAULT_CATEGORIES]): {
  version: 1;
  exportedAt: string;
  expenses: Expense[];
  loans: Loan[];
  categories: string[];
} {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    expenses,
    loans,
    categories: [...categories],
  };
}
