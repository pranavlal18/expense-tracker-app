export type Expense = { id: string; amount: number; category: string; date: string; note?: string; createdAt: string; updatedAt: string; linkedLoanId?: string; };
export type LoanType = 'lent' | 'borrowed';
export type Loan = { id: string; type: LoanType; person: string; amount: number; dateGiven: string; note?: string; status: 'pending' | 'settled'; settledDate?: string; createdAt: string; };

export type Person = {
  id: string;
  name: string;
  phoneNumbers: { raw: string; normalized: string; label?: string }[];
  source: 'contacts' | 'manual';
  createdAt: string;
  updatedAt: string;
  isArchived?: boolean;
};

export * from './ledger';
