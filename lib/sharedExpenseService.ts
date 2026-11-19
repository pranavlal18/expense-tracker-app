import type { Expense } from '../types/expense';
import type {
  PendingTransaction,
  SharedExpense,
  SplitMethod,
  SplitParticipant,
} from '../types/ledger';
import {
  executeFinancialTransaction,
  loadFinancialState,
  StaleRevisionError,
  type TransactionResult,
} from './financialStorage';
import {
  buildEqualSplitParticipants,
  buildCustomSplitParticipants,
  generateSharedExpenseLedgerEntries,
  generateCompensatingReversals,
} from './ledger';
import {
  validateSharedExpenseAllocations,
  InvalidSplitAllocationError,
} from './analytics';
import { minorUnits } from './expenses';

export { StaleRevisionError, InvalidSplitAllocationError };

export type CreateSharedExpenseParams = {
  expense: Expense;
  splitMethod: SplitMethod;
  participantPersonIds?: string[]; // Used when splitMethod === 'equal'
  customAllocations?: { participantId: string | 'self'; shareMinor: number }[]; // Used when splitMethod === 'custom'
  operationId?: string;
  txId?: string;
  now?: string;
};

export type UpdateSharedExpenseParams = {
  expense: Expense;
  splitMethod: SplitMethod;
  participantPersonIds?: string[];
  customAllocations?: { participantId: string | 'self'; shareMinor: number }[];
  expectedRevision?: number; // Optimistic concurrency check
  operationId?: string;
  txId?: string;
  now?: string;
};

export type DeleteSharedExpenseParams = {
  expenseId: string;
  operationId?: string;
  txId?: string;
  now?: string;
};

/**
 * Retrieve the active or voided SharedExpense associated with a given Expense.id.
 */
export async function getSharedExpenseForExpense(
  expenseId: string
): Promise<SharedExpense | undefined> {
  const state = await loadFinancialState();
  return state.sharedExpenses[expenseId];
}

/**
 * Create a new shared expense linked 1-to-1 with an Expense through the Write-Ahead Journal.
 * 
 * Financial Invariants:
 * 1. Fixed payerId = 'self' (user pays 100% of upfront merchant bill).
 * 2. Integer paise arithmetic with deterministic remainder assigned to user's share ('self').
 * 3. Strict mathematical validation before writing (sum of shares strictly equals total).
 * 4. Stored in @expense-tracker:financial-v1 with matching primary in @expense-tracker:expenses-v1.
 */
export async function createSharedExpense(
  params: CreateSharedExpenseParams
): Promise<TransactionResult> {
  const { expense, splitMethod } = params;
  const now = params.now || new Date().toISOString();
  const txId = params.txId || `tx_se_create_${expense.id}`;
  const operationId = params.operationId || `op_se_create_${expense.id}`;

  if (expense.amount <= 0 || !Number.isFinite(expense.amount)) {
    throw new Error('Expense amount must be a positive finite number');
  }

  const totalMinor = minorUnits(expense.amount);
  let participants: SplitParticipant[];

  if (splitMethod === 'equal') {
    if (!params.participantPersonIds || params.participantPersonIds.length === 0) {
      throw new Error('Equal split requires at least one participant person');
    }
    // Deduplicate and build with deterministic payer remainder assigned to 'self'
    participants = buildEqualSplitParticipants(
      totalMinor,
      params.participantPersonIds,
      'self'
    );
  } else if (splitMethod === 'custom') {
    if (!params.customAllocations || params.customAllocations.length === 0) {
      throw new Error('Custom split requires allocation breakdown');
    }
    participants = buildCustomSplitParticipants(
      totalMinor,
      params.customAllocations
    );
  } else {
    throw new Error(`Unsupported split method: "${splitMethod}"`);
  }

  const sharedExpense: SharedExpense = {
    id: `se_${expense.id}`,
    expenseId: expense.id,
    method: splitMethod,
    totalAmountMinor: totalMinor,
    currency: 'INR',
    payerId: 'self',
    participants,
    status: 'active',
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };

  // Mathematical & structural invariant validation
  validateSharedExpenseAllocations(expense, sharedExpense);

  // Generate initial immutable ledger entries
  const ledgerEntries = generateSharedExpenseLedgerEntries(
    sharedExpense,
    expense.date,
    operationId
  );

  const tx: PendingTransaction = {
    txId,
    operationId,
    action: 'create_expense_with_split',
    status: 'pending',
    payload: {
      expense,
      sharedExpense,
      ledgerEntries,
    },
    createdAt: now,
  };

  return executeFinancialTransaction(tx);
}

/**
 * Edit an existing shared expense through optimistic revision locking and compensating reversals.
 * 
 * Safety Invariants:
 * 1. Checks expectedRevision against persistent storage (rejects concurrent stale edits).
 * 2. Emits compensating reversal entries for all prior active ledger entries.
 * 3. Never mutates or destructively removes historical ledger entries.
 * 4. Emits new ledger entries with incremented revision number.
 */
export async function updateSharedExpense(
  params: UpdateSharedExpenseParams
): Promise<TransactionResult> {
  const { expense, splitMethod } = params;
  const now = params.now || new Date().toISOString();
  const txId = params.txId || `tx_se_update_${expense.id}_${Date.now()}`;
  const operationId = params.operationId || `op_se_update_${expense.id}_${Date.now()}`;

  const state = await loadFinancialState();
  const existingSE = state.sharedExpenses[expense.id];

  if (!existingSE) {
    throw new Error(`No existing shared expense found for expense ID "${expense.id}"`);
  }

  if (existingSE.status === 'voided') {
    throw new Error(`Cannot update voided shared expense "${existingSE.id}"`);
  }

  // Optimistic concurrency check
  if (params.expectedRevision !== undefined && existingSE.revision !== params.expectedRevision) {
    throw new StaleRevisionError(
      `Cannot update shared expense "${existingSE.id}": expected revision ${params.expectedRevision}, but current revision is ${existingSE.revision}`
    );
  }

  const newRevision = existingSE.revision + 1;
  const totalMinor = minorUnits(expense.amount);
  let participants: SplitParticipant[];

  if (splitMethod === 'equal') {
    if (!params.participantPersonIds || params.participantPersonIds.length === 0) {
      throw new Error('Equal split requires at least one participant person');
    }
    participants = buildEqualSplitParticipants(
      totalMinor,
      params.participantPersonIds,
      'self'
    );
  } else if (splitMethod === 'custom') {
    if (!params.customAllocations || params.customAllocations.length === 0) {
      throw new Error('Custom split requires allocation breakdown');
    }
    participants = buildCustomSplitParticipants(
      totalMinor,
      params.customAllocations
    );
  } else {
    throw new Error(`Unsupported split method: "${splitMethod}"`);
  }

  const updatedSE: SharedExpense = {
    ...existingSE,
    method: splitMethod,
    totalAmountMinor: totalMinor,
    participants,
    revision: newRevision,
    updatedAt: now,
  };

  validateSharedExpenseAllocations(expense, updatedSE);

  // 1. Find all prior active ledger entries for this shared expense
  const priorEntries = state.ledgerEntries.filter(
    (e) => e.sourceType === 'shared_expense' && e.sourceId === existingSE.id
  );

  // 2. Generate compensating reversals for prior active entries
  const reversals = generateCompensatingReversals(
    priorEntries,
    operationId
  );

  // 3. Generate new ledger entries for the revised allocation
  const newEntries = generateSharedExpenseLedgerEntries(
    updatedSE,
    expense.date,
    operationId
  );

  const tx: PendingTransaction = {
    txId,
    operationId,
    action: 'update_expense_split',
    status: 'pending',
    payload: {
      expense,
      sharedExpense: updatedSE,
      expectedRevision: existingSE.revision,
      ledgerEntries: [...reversals, ...newEntries],
    },
    createdAt: now,
  };

  return executeFinancialTransaction(tx);
}

/**
 * Delete an expense and its associated shared expense.
 * 
 * Safety Invariants:
 * 1. Emits compensating reversals for any active shared expense ledger entries.
 * 2. Marks the shared expense record as 'voided'.
 * 3. Removes the expense from primary @expense-tracker:expenses-v1.
 * 4. Never removes historical financial records destructively.
 */
export async function deleteSharedExpense(
  params: DeleteSharedExpenseParams
): Promise<TransactionResult> {
  const { expenseId } = params;
  const now = params.now || new Date().toISOString();
  const txId = params.txId || `tx_se_delete_${expenseId}`;
  const operationId = params.operationId || `op_se_delete_${expenseId}`;

  const state = await loadFinancialState();
  const existingSE = state.sharedExpenses[expenseId];

  let reversals: ReturnType<typeof generateCompensatingReversals> = [];
  if (existingSE && existingSE.status === 'active') {
    const priorEntries = state.ledgerEntries.filter(
      (e) => e.sourceType === 'shared_expense' && e.sourceId === existingSE.id
    );
    reversals = generateCompensatingReversals(
      priorEntries,
      operationId
    );
  }

  const tx: PendingTransaction = {
    txId,
    operationId,
    action: 'delete_expense_and_split',
    status: 'pending',
    payload: {
      deleteExpenseId: expenseId,
      voidSharedExpenseId: existingSE ? existingSE.expenseId : undefined,
      ledgerEntries: reversals,
    },
    createdAt: now,
  };

  return executeFinancialTransaction(tx);
}

/**
 * Void a shared expense split without deleting the original merchant expense.
 * Converts the expense into a 100% personal expense while reversing all peer shares.
 */
export async function voidSharedExpenseSplit(
  expenseId: string,
  options?: { operationId?: string; txId?: string; now?: string }
): Promise<TransactionResult> {
  const now = options?.now || new Date().toISOString();
  const txId = options?.txId || `tx_se_void_${expenseId}`;
  const operationId = options?.operationId || `op_se_void_${expenseId}`;

  const state = await loadFinancialState();
  const existingSE = state.sharedExpenses[expenseId];

  if (!existingSE || existingSE.status === 'voided') {
    return {
      success: true,
      status: 'committed',
      txId,
      financialState: state,
    };
  }

  const priorEntries = state.ledgerEntries.filter(
    (e) => e.sourceType === 'shared_expense' && e.sourceId === existingSE.id
  );
  const reversals = generateCompensatingReversals(
    priorEntries,
    operationId
  );

  const tx: PendingTransaction = {
    txId,
    operationId,
    action: 'void_split_only',
    status: 'pending',
    payload: {
      voidSharedExpenseId: existingSE.expenseId,
      ledgerEntries: reversals,
    },
    createdAt: now,
  };

  return executeFinancialTransaction(tx);
}
