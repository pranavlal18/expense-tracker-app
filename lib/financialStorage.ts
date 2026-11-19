import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Expense } from '../types/expense';
import type {
  FinancialState,
  PendingTransaction,
  SharedExpense,
  LedgerEntry,
  Settlement,
  LoanCounterpartyMapping,
  LegacyCounterparty,
} from '../types/ledger';

export const FINANCIAL_STORAGE_KEYS = {
  JOURNAL: '@expense-tracker:tx-journal-v1',
  JOURNAL_CORRUPTED_QUARANTINE: '@expense-tracker:tx-journal-v1:corrupted-quarantine',
  FINANCIAL: '@expense-tracker:financial-v1',
  FINANCIAL_BACKUP: '@expense-tracker:financial-v1:backup-v1',
  EXPENSES: '@expense-tracker:expenses-v1',
  EXPENSES_BACKUP: '@expense-tracker:expenses-v1:backup-v1',
  METADATA: '@expense-tracker:financial-metadata-v1',
} as const;

/**
 * Thrown when financial storage is in an unresolved recovery-required state.
 * Blocks all further mutations until explicitly resolved.
 */
export class StorageRecoveryRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageRecoveryRequiredError';
  }
}

/**
 * Thrown when an update operation targets an obsolete revision of a record.
 * Protects against silent concurrent overwrite.
 */
export class StaleRevisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StaleRevisionError';
  }
}

/**
 * Thrown when primary storage is corrupted and available backup is stale.
 * Prevents silent data loss from overwriting newer committed transactions.
 */
export class StaleBackupRecoveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StaleBackupRecoveryError';
  }
}

/**
 * Durable metadata tracking commit revisions, backup freshness, and recovery status.
 */
export type FinancialStorageMetadata = {
  lastCommittedRevision: number;
  lastCommittedTxId: string;
  pendingRevision?: number;
  pendingTxId?: string;
  backupRevision: number;
  isBackupStale: boolean;
  recoveryRequired: boolean;
  recoveryReason?: string;
  updatedAt: string;
};

/**
 * Result of executing a financial transaction.
 * Distinguishes fully committed/backed up transactions, primary-committed/backup-pending transactions,
 * and pending-recovery transactions where journal is staged but pending metadata write failed.
 */
export type TransactionResult = {
  success: boolean;
  status: 'committed' | 'committed_backup_pending' | 'pending_recovery';
  txId: string;
  expense?: Expense;
  financialState?: FinancialState;
  error?: string;
};

/**
 * Default initial metadata.
 */
function createDefaultMetadata(): FinancialStorageMetadata {
  return {
    lastCommittedRevision: 0,
    lastCommittedTxId: '',
    backupRevision: 0,
    isBackupStale: false,
    recoveryRequired: false,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Load persistent storage metadata.
 */
export async function loadStorageMetadata(): Promise<FinancialStorageMetadata> {
  try {
    const raw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.METADATA);
    if (!raw) return createDefaultMetadata();
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.lastCommittedRevision === 'number') {
      return parsed as FinancialStorageMetadata;
    }
    return createDefaultMetadata();
  } catch {
    return createDefaultMetadata();
  }
}

/**
 * Save persistent storage metadata.
 */
export async function saveStorageMetadata(meta: FinancialStorageMetadata): Promise<void> {
  meta.updatedAt = new Date().toISOString();
  await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.METADATA, JSON.stringify(meta));
}

/**
 * Shared promise chain for serializing all financial state and journal operations.
 * Guarantees FIFO execution and prevents concurrent mutations.
 */
let financialMutationQueue: Promise<unknown> = Promise.resolve();

/**
 * In-memory recovery-required latch. Set immediately when an in-flight transaction
 * encounters a failure while staging journal/metadata, blocking any different subsequent transaction.
 */
let inMemoryRecoveryLatch = false;
let inMemoryRecoveryReason: string | undefined = undefined;

export function resetFinancialStorageForTesting(): void {
  inMemoryRecoveryLatch = false;
  inMemoryRecoveryReason = undefined;
}

/**
 * Execute an operation within the serialized mutation queue.
 * Automatically checks for recovery-required state before executing mutations.
 */
export function runInFinancialMutationQueue<T>(
  operation: () => Promise<T>,
  bypassRecoveryCheck: boolean = false
): Promise<T> {
  const result = financialMutationQueue.then(
    async () => {
      if (!bypassRecoveryCheck) {
        if (inMemoryRecoveryLatch) {
          throw new StorageRecoveryRequiredError(
            `Financial storage requires recovery (${inMemoryRecoveryReason || 'Pending journal awaiting recovery'}). Mutations are blocked to protect financial data integrity.`
          );
        }
        const meta = await loadStorageMetadata();
        if (meta.recoveryRequired) {
          throw new StorageRecoveryRequiredError(
            `Financial storage requires recovery (${meta.recoveryReason || 'Unresolved fault'}). Mutations are blocked to protect financial data integrity.`
          );
        }
      }
      return operation();
    },
    async () => {
      if (!bypassRecoveryCheck) {
        if (inMemoryRecoveryLatch) {
          throw new StorageRecoveryRequiredError(
            `Financial storage requires recovery (${inMemoryRecoveryReason || 'Pending journal awaiting recovery'}). Mutations are blocked to protect financial data integrity.`
          );
        }
        const meta = await loadStorageMetadata();
        if (meta.recoveryRequired) {
          throw new StorageRecoveryRequiredError(
            `Financial storage requires recovery (${meta.recoveryReason || 'Unresolved fault'}). Mutations are blocked to protect financial data integrity.`
          );
        }
      }
      return operation();
    }
  );
  financialMutationQueue = result.catch(() => {});
  return result;
}

/**
 * Resolve an existing recovery-required state after manual or programmatic recovery.
 */
export async function resolveRecoveryState(options?: {
  clearQuarantine?: boolean;
  resetJournal?: boolean;
}): Promise<void> {
  inMemoryRecoveryLatch = false;
  inMemoryRecoveryReason = undefined;

  const meta = await loadStorageMetadata();
  meta.recoveryRequired = false;
  meta.recoveryReason = undefined;
  await saveStorageMetadata(meta);

  if (options?.resetJournal) {
    await AsyncStorage.removeItem(FINANCIAL_STORAGE_KEYS.JOURNAL);
  }
  if (options?.clearQuarantine) {
    await AsyncStorage.removeItem(FINANCIAL_STORAGE_KEYS.JOURNAL_CORRUPTED_QUARANTINE);
  }
}

/**
 * Factory for a clean, empty FinancialState.
 */
export function createEmptyFinancialState(): FinancialState {
  return {
    version: 1,
    commitRevision: 0,
    sharedExpenses: {},
    ledgerEntries: [],
    settlements: [],
    loanMappings: {},
    legacyCounterparties: {},
    migratedLoanIds: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Validates the schema of a parsed FinancialState object.
 */
export function isValidFinancialState(data: unknown): data is FinancialState {
  if (!data || typeof data !== 'object') return false;
  const s = data as Partial<FinancialState>;
  return (
    s.version === 1 &&
    (s.commitRevision === undefined || typeof s.commitRevision === 'number') &&
    typeof s.sharedExpenses === 'object' &&
    s.sharedExpenses !== null &&
    !Array.isArray(s.sharedExpenses) &&
    Array.isArray(s.ledgerEntries) &&
    Array.isArray(s.settlements) &&
    typeof s.loanMappings === 'object' &&
    s.loanMappings !== null &&
    !Array.isArray(s.loanMappings) &&
    typeof s.legacyCounterparties === 'object' &&
    s.legacyCounterparties !== null &&
    !Array.isArray(s.legacyCounterparties) &&
    Array.isArray(s.migratedLoanIds)
  );
}

/**
 * Load FinancialState from primary storage with backup fallback and schema validation.
 * Invariant: A stale backup must NEVER silently overwrite newer committed data.
 */
export async function loadFinancialState(): Promise<FinancialState> {
  try {
    const raw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.FINANCIAL);
    if (!raw) {
      // Primary is missing -> attempt backup recovery
      return recoverFromFinancialBackup('missing');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      console.warn('Primary financial state JSON corrupted, attempting backup recovery:', err);
      return recoverFromFinancialBackup('corrupted');
    }

    if (!isValidFinancialState(parsed)) {
      console.warn('Primary financial state failed schema validation, attempting backup recovery');
      return recoverFromFinancialBackup('corrupted');
    }

    return parsed;
  } catch (error) {
    console.error('Error loading financial state:', error);
    throw error;
  }
}

/**
 * Recovery routine when primary financial state is missing or corrupted.
 * Strictly verifies backup freshness before restoring.
 */
async function recoverFromFinancialBackup(reason: 'missing' | 'corrupted'): Promise<FinancialState> {
  const meta = await loadStorageMetadata();
  const backupRaw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP);

  if (backupRaw) {
    let parsedBackup: unknown;
    try {
      parsedBackup = JSON.parse(backupRaw);
    } catch {
      throw new Error('Primary financial state is corrupted and backup is unreadable JSON');
    }

    if (!isValidFinancialState(parsedBackup)) {
      throw new Error('Primary financial state is corrupted and backup failed schema validation');
    }

    const backupRevision = parsedBackup.commitRevision ?? 0;

    // Check backup freshness: If metadata recorded that primary committed a higher revision,
    // or marked backup as stale, do NOT restore the stale snapshot!
    const isStale =
      meta.isBackupStale ||
      (meta.lastCommittedRevision > 0 && backupRevision < meta.lastCommittedRevision) ||
      (meta.pendingRevision !== undefined && meta.pendingRevision > backupRevision);

    if (isStale && reason === 'corrupted') {
      meta.recoveryRequired = true;
      meta.recoveryReason = `Primary financial storage corrupted and backup is stale (backup rev ${backupRevision} < committed rev ${meta.lastCommittedRevision})`;
      await saveStorageMetadata(meta);

      throw new StaleBackupRecoveryError(
        `Cannot restore stale backup (revision ${backupRevision}) over committed primary state (revision ${meta.lastCommittedRevision}). Both datasets preserved. Recovery required.`
      );
    }

    // Backup is verified fresh (or clean initial state): restore primary storage
    await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.FINANCIAL, JSON.stringify(parsedBackup));
    return parsedBackup;
  }

  if (reason === 'corrupted') {
    meta.recoveryRequired = true;
    meta.recoveryReason = 'Primary financial state is corrupted and backup is missing';
    await saveStorageMetadata(meta);
    throw new Error('Primary financial state is corrupted and backup is missing');
  }

  // Clean initial install (both missing)
  const empty = createEmptyFinancialState();
  return empty;
}

/**
 * Save FinancialState to primary and backup keys.
 */
export async function saveFinancialState(state: FinancialState): Promise<void> {
  const raw = JSON.stringify(state);
  await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.FINANCIAL, raw);
  try {
    await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP, raw);
  } catch (bakErr) {
    console.warn('Failed to write financial backup (primary committed successfully):', bakErr);
  }
}

/**
 * Resynchronize backup storage from primary storage for both expenses and financial state.
 */
export async function resyncFinancialBackups(): Promise<void> {
  const meta = await loadStorageMetadata();

  let finSuccess = false;
  let expSuccess = false;

  // Financial State
  const primaryFinRaw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.FINANCIAL);
  if (primaryFinRaw) {
    try {
      const parsed = JSON.parse(primaryFinRaw);
      if (isValidFinancialState(parsed)) {
        await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP, primaryFinRaw);
        finSuccess = true;
      }
    } catch {}
  } else {
    finSuccess = true;
  }

  // Expenses
  const primaryExpRaw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.EXPENSES);
  if (primaryExpRaw) {
    try {
      const parsed = JSON.parse(primaryExpRaw);
      if (Array.isArray(parsed)) {
        await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.EXPENSES_BACKUP, primaryExpRaw);
        expSuccess = true;
      }
    } catch {}
  } else {
    expSuccess = true;
  }

  if (finSuccess && expSuccess) {
    meta.backupRevision = meta.lastCommittedRevision;
    meta.isBackupStale = false;
    meta.recoveryRequired = false;
    meta.recoveryReason = undefined;
    await saveStorageMetadata(meta);

    // If journal was pending backup, it can now be safely retired
    const journalRaw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.JOURNAL);
    if (journalRaw) {
      try {
        const tx = JSON.parse(journalRaw);
        const curExp = await loadExpensesArray();
        const curFin = await loadFinancialState();
        if (checkExpenseCommitted(tx, curExp) && checkFinancialCommitted(tx, curFin)) {
          await AsyncStorage.removeItem(FINANCIAL_STORAGE_KEYS.JOURNAL);
        }
      } catch {}
    }
  }
}

/**
 * Helper to load raw expenses array from primary storage.
 */
async function loadExpensesArray(): Promise<Expense[]> {
  try {
    const raw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.EXPENSES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Apply financial delta updates to a FinancialState instance in memory.
 */
export function applyFinancialDelta(
  state: FinancialState,
  tx: PendingTransaction
): FinancialState {
  const next: FinancialState = {
    ...state,
    commitRevision: (state.commitRevision ?? 0) + 1,
    sharedExpenses: { ...state.sharedExpenses },
    ledgerEntries: [...state.ledgerEntries],
    settlements: [...state.settlements],
    loanMappings: { ...state.loanMappings },
    legacyCounterparties: { ...state.legacyCounterparties },
    migratedLoanIds: [...state.migratedLoanIds],
    updatedAt: new Date().toISOString(),
  };

  const { payload } = tx;

  // 1. Shared Expense
  if (payload.sharedExpense) {
    next.sharedExpenses[payload.sharedExpense.expenseId] = payload.sharedExpense;
  }

  // 2. Void Shared Expense
  if (payload.voidSharedExpenseId) {
    const existing = next.sharedExpenses[payload.voidSharedExpenseId];
    if (existing) {
      next.sharedExpenses[payload.voidSharedExpenseId] = {
        ...existing,
        status: 'voided',
        updatedAt: new Date().toISOString(),
      };
    }
  }

  // 3. Ledger Entries (idempotent deduplication / update by idempotencyKey)
  if (payload.ledgerEntries && payload.ledgerEntries.length > 0) {
    const existingIndexMap = new Map(
      next.ledgerEntries.map((e, idx) => [e.idempotencyKey, idx])
    );
    for (const entry of payload.ledgerEntries) {
      const existingIdx = existingIndexMap.get(entry.idempotencyKey);
      if (existingIdx !== undefined) {
        next.ledgerEntries[existingIdx] = entry;
      } else {
        next.ledgerEntries.push(entry);
        existingIndexMap.set(entry.idempotencyKey, next.ledgerEntries.length - 1);
      }
    }
  }

  // 4. Settlement (deduplicated by settlement.id)
  if (payload.settlement) {
    const exists = next.settlements.some((s) => s.id === payload.settlement!.id);
    if (!exists) {
      next.settlements.push(payload.settlement);
    }
  }

  // 5. Loan Mapping(s)
  if (payload.loanMapping) {
    next.loanMappings[payload.loanMapping.loanId] = payload.loanMapping;
    if (!next.migratedLoanIds.includes(payload.loanMapping.loanId)) {
      next.migratedLoanIds.push(payload.loanMapping.loanId);
    }
  }
  if (payload.loanMappings && payload.loanMappings.length > 0) {
    for (const lm of payload.loanMappings) {
      next.loanMappings[lm.loanId] = lm;
      if (!next.migratedLoanIds.includes(lm.loanId)) {
        next.migratedLoanIds.push(lm.loanId);
      }
    }
  }

  // 6. Legacy Counterparty / Counterparties
  if (payload.legacyCounterparty) {
    next.legacyCounterparties[payload.legacyCounterparty.id] = payload.legacyCounterparty;
  }
  if (payload.legacyCounterparties && payload.legacyCounterparties.length > 0) {
    for (const lc of payload.legacyCounterparties) {
      next.legacyCounterparties[lc.id] = lc;
    }
  }

  return next;
}

/**
 * Execute a financial transaction through the Write-Ahead Transaction Journal.
 * 
 * Strict Transaction Ordering:
 * 1. Write the complete transaction journal.
 * 2. Durably persist pendingTxId, pendingRevision, and isBackupStale = true.
 *    (If the pending metadata write fails, abort before changing either primary).
 * 3. Write the expense primary.
 * 4. Write the financial primary with the intended revision.
 * 5. Finalize lastCommittedRevision and lastCommittedTxId in metadata.
 * 6. Write the expense and financial backup snapshots independently.
 * 7. Advance backupRevision and clear isBackupStale only after both backup writes succeed.
 * 8. Retire the journal only when recovery policy permits it (both backups succeeded).
 */
export async function executeFinancialTransaction(
  tx: PendingTransaction
): Promise<TransactionResult> {
  return runInFinancialMutationQueue(async () => {
    // Step 0A: Check if an unresolved journal already exists on disk
    const existingJournalRaw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.JOURNAL);
    if (existingJournalRaw) {
      let existingTx: PendingTransaction;
      try {
        existingTx = JSON.parse(existingJournalRaw);
      } catch {
        inMemoryRecoveryLatch = true;
        inMemoryRecoveryReason = 'Corrupted transaction journal detected on disk';
        throw new StorageRecoveryRequiredError(
          'Cannot execute transaction: corrupted transaction journal detected. Recovery required.'
        );
      }

      const existingOpId = existingTx.operationId || existingTx.txId;
      const incomingOpId = tx.operationId || tx.txId;

      // Never allow a different transaction to overwrite an unresolved journal
      if (existingTx.txId !== tx.txId) {
        inMemoryRecoveryLatch = true;
        inMemoryRecoveryReason = `Unresolved transaction journal ("${existingTx.txId}") exists`;
        throw new StorageRecoveryRequiredError(
          `Cannot execute transaction "${tx.txId}": an unresolved transaction journal ("${existingTx.txId}") is currently pending. New mutations are blocked until recovery resolves the pending transaction.`
        );
      }

      // Same transaction ID -> strictly enforce stable operation identity and targets
      if (existingOpId !== incomingOpId) {
        throw new StorageRecoveryRequiredError(
          `Retry transaction "${tx.txId}" rejected: mismatched operationId (existing: "${existingOpId}", incoming: "${incomingOpId}"). Retries must retain stable operation identity.`
        );
      }

      if (existingTx.payload.expense?.id !== tx.payload.expense?.id) {
        throw new StorageRecoveryRequiredError(
          `Retry transaction "${tx.txId}" rejected: mismatched expenseId (existing: "${existingTx.payload.expense?.id}", incoming: "${tx.payload.expense?.id}"). Retries must retain stable expense identity.`
        );
      }

      if (existingTx.payload.deleteExpenseId !== tx.payload.deleteExpenseId) {
        throw new StorageRecoveryRequiredError(
          `Retry transaction "${tx.txId}" rejected: mismatched deleteExpenseId.`
        );
      }

      if (existingTx.payload.ledgerEntries || tx.payload.ledgerEntries) {
        const existingKeys = (existingTx.payload.ledgerEntries || []).map((e) => e.idempotencyKey).sort();
        const incomingKeys = (tx.payload.ledgerEntries || []).map((e) => e.idempotencyKey).sort();
        if (
          existingKeys.length !== incomingKeys.length ||
          !existingKeys.every((k, idx) => k === incomingKeys[idx])
        ) {
          throw new StorageRecoveryRequiredError(
            `Retry transaction "${tx.txId}" rejected: mismatched ledger idempotency keys. Retries must retain stable ledger keys.`
          );
        }
      }
    } else {
      if (inMemoryRecoveryLatch) {
        throw new StorageRecoveryRequiredError(
          `Financial storage requires recovery (${inMemoryRecoveryReason || 'Pending journal awaiting recovery'}). Mutations are blocked to protect financial data integrity.`
        );
      }
      const meta = await loadStorageMetadata();
      if (meta.recoveryRequired) {
        throw new StorageRecoveryRequiredError(
          `Financial storage requires recovery (${meta.recoveryReason || 'Unresolved fault'}). Mutations are blocked to protect financial data integrity.`
        );
      }
    }

    // Step 0B: Idempotency check: has this transaction already been committed to primary storage?
    const currentExpenses = await loadExpensesArray();
    const currentState = await loadFinancialState();

    if (checkExpenseCommitted(tx, currentExpenses) && checkFinancialCommitted(tx, currentState)) {
      return {
        success: true,
        status: 'committed',
        txId: tx.txId,
        expense: tx.payload.expense,
        financialState: currentState,
      };
    }

    // Optimistic revision locking for updates: verify expectedRevision is mandatory and strictly matches currentStoredRevision
    if (tx.action === 'update_expense_split' && tx.payload.sharedExpense) {
      const existingSE = currentState.sharedExpenses[tx.payload.sharedExpense.expenseId];
      if (existingSE) {
        if (typeof tx.payload.expectedRevision !== 'number') {
          throw new StaleRevisionError(
            `Cannot update shared expense "${tx.payload.sharedExpense.expenseId}": expectedRevision is mandatory when updating existing shared expense records.`
          );
        }
        if (tx.payload.expectedRevision !== existingSE.revision) {
          throw new StaleRevisionError(
            `Cannot update shared expense "${tx.payload.sharedExpense.expenseId}": revision mismatch (expected: ${tx.payload.expectedRevision}, current: ${existingSE.revision}). Concurrent modification detected.`
          );
        }
        if (tx.payload.sharedExpense.revision !== existingSE.revision + 1) {
          throw new StaleRevisionError(
            `Cannot update shared expense "${tx.payload.sharedExpense.expenseId}": invalid incoming revision ${tx.payload.sharedExpense.revision} (must be strictly current ${existingSE.revision} + 1).`
          );
        }
      }
    }

    // Step 1: Write journal entry ahead of any primary mutation
    // Never replace an existing unresolved journal with a new record!
    if (!existingJournalRaw) {
      const journalRecord: PendingTransaction = {
        ...tx,
        operationId: tx.operationId || tx.txId,
        status: 'pending',
        createdAt: tx.createdAt || new Date().toISOString(),
      };
      await AsyncStorage.setItem(
        FINANCIAL_STORAGE_KEYS.JOURNAL,
        JSON.stringify(journalRecord)
      );
    }

    // Step 2: Durably persist pending metadata
    // If pending metadata write fails, abort before changing either primary!
    const intendedRevision = (currentState.commitRevision ?? 0) + 1;

    const meta = await loadStorageMetadata();
    meta.pendingTxId = tx.txId;
    meta.pendingRevision = intendedRevision;
    meta.isBackupStale = true;

    try {
      await saveStorageMetadata(meta);
    } catch (pendingErr) {
      console.warn('Pending metadata write failed after journal was staged:', pendingErr);
      inMemoryRecoveryLatch = true;
      inMemoryRecoveryReason = `Journal staged for "${tx.txId}" but pending metadata write failed`;
      return {
        success: false,
        status: 'pending_recovery',
        txId: tx.txId,
        expense: tx.payload.expense,
        error: `Journal staged but pending metadata write failed: ${pendingErr instanceof Error ? pendingErr.message : String(pendingErr)}. Safe to retry with same transaction identity or reconcile on recovery.`,
      };
    }

    // Step 3: Apply Primary Expense modification
    let updatedExpenses: Expense[] | null = null;
    let targetExpense: Expense | undefined = tx.payload.expense;

    if (tx.action === 'create_expense_with_split' && tx.payload.expense) {
      const expenses = await loadExpensesArray();
      const existingIdx = expenses.findIndex((e) => e.id === tx.payload.expense!.id);
      if (existingIdx >= 0) {
        expenses[existingIdx] = tx.payload.expense;
      } else {
        expenses.unshift(tx.payload.expense);
      }
      updatedExpenses = expenses;
      await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.EXPENSES, JSON.stringify(expenses));
    } else if (tx.action === 'update_expense_split' && tx.payload.expense) {
      const expenses = await loadExpensesArray();
      const idx = expenses.findIndex((e) => e.id === tx.payload.expense!.id);
      if (idx >= 0) {
        expenses[idx] = tx.payload.expense;
        updatedExpenses = expenses;
        await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.EXPENSES, JSON.stringify(expenses));
      }
    } else if (tx.action === 'delete_expense_and_split' && tx.payload.deleteExpenseId) {
      const expenses = await loadExpensesArray();
      updatedExpenses = expenses.filter((e) => e.id !== tx.payload.deleteExpenseId);
      await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.EXPENSES, JSON.stringify(updatedExpenses));
    }

    // Step 4: Apply Primary Financial State modification with intended revision
    const nextState = applyFinancialDelta(currentState, tx);
    nextState.commitRevision = intendedRevision;
    await AsyncStorage.setItem(FINANCIAL_STORAGE_KEYS.FINANCIAL, JSON.stringify(nextState));

    // PRIMARY COMMITTED AT THIS POINT

    // Step 5: Finalize lastCommittedRevision and lastCommittedTxId in metadata
    meta.lastCommittedRevision = intendedRevision;
    meta.lastCommittedTxId = tx.txId;
    meta.pendingRevision = undefined;
    meta.pendingTxId = undefined;
    await saveStorageMetadata(meta);

    // Step 6: Write backup snapshots independently
    let expenseBackupSucceeded = false;
    let financialBackupSucceeded = false;

    try {
      if (updatedExpenses !== null) {
        await AsyncStorage.setItem(
          FINANCIAL_STORAGE_KEYS.EXPENSES_BACKUP,
          JSON.stringify(updatedExpenses)
        );
      }
      expenseBackupSucceeded = true;
    } catch (expBakErr) {
      console.warn('Expense backup write failed (primary committed):', expBakErr);
    }

    try {
      await AsyncStorage.setItem(
        FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP,
        JSON.stringify(nextState)
      );
      financialBackupSucceeded = true;
    } catch (finBakErr) {
      console.warn('Financial backup write failed (primary committed):', finBakErr);
    }

    // Step 7 & 8: Advance backupRevision and retire journal ONLY if BOTH succeed
    if (expenseBackupSucceeded && financialBackupSucceeded) {
      meta.backupRevision = intendedRevision;
      meta.isBackupStale = false;
      meta.recoveryRequired = false;
      meta.recoveryReason = undefined;
      await saveStorageMetadata(meta);

      // Step 8: Retire journal
      await AsyncStorage.removeItem(FINANCIAL_STORAGE_KEYS.JOURNAL);

      inMemoryRecoveryLatch = false;
      inMemoryRecoveryReason = undefined;

      return {
        success: true,
        status: 'committed',
        txId: tx.txId,
        expense: targetExpense,
        financialState: nextState,
      };
    } else {
      // Backup write failed:
      // - Preserve the journal!
      // - Keep the backup-stale marker
      // - Block additional financial mutations until resynchronized
      meta.isBackupStale = true;
      meta.recoveryRequired = true;
      meta.recoveryReason = `Backup write failed (${!expenseBackupSucceeded ? 'expenses backup failed' : 'financial backup failed'}). Primary committed, resync required.`;
      await saveStorageMetadata(meta);

      return {
        success: true,
        status: 'committed_backup_pending',
        txId: tx.txId,
        expense: targetExpense,
        financialState: nextState,
      };
    }
  }, true);
}

export type FinancialRecoveryResult = {
  recoveredTxId?: string;
  actionTaken:
    | 'none'
    | 'replayed'
    | 'retired_already_applied'
    | 'backup_resynced'
    | 'quarantined_corrupted_journal';
  error?: string;
};

/**
 * Startup crash recovery and reconciliation.
 * Must run before ExpensesProvider loads state into memory.
 */
export async function recoverFinancialStorage(): Promise<FinancialRecoveryResult> {
  return runInFinancialMutationQueue(
    async () => {
      try {
        const journalRaw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.JOURNAL);

        if (journalRaw) {
          let tx: PendingTransaction;
          try {
            tx = JSON.parse(journalRaw);
          } catch (parseErr) {
            // DO NOT DELETE CORRUPTED JOURNAL!
            // Preserve corrupted journal into quarantine key, preserve original on disk,
            // and enter recovery-required state to block mutations.
            console.error('Journal entry is corrupted JSON, preserving in quarantine:', parseErr);
            await AsyncStorage.setItem(
              FINANCIAL_STORAGE_KEYS.JOURNAL_CORRUPTED_QUARANTINE,
              journalRaw
            );

            const meta = await loadStorageMetadata();
            meta.recoveryRequired = true;
            meta.recoveryReason = 'Unreadable or corrupted transaction journal detected';
            await saveStorageMetadata(meta);

            return {
              actionTaken: 'quarantined_corrupted_journal',
              error: 'Corrupted journal detected and quarantined. Storage recovery required.',
            };
          }

          // Check if transaction was already committed to primary state
          const currentExpenses = await loadExpensesArray();
          const currentFin = await loadFinancialState();

          const isExpenseApplied = checkExpenseCommitted(tx, currentExpenses);
          const isFinancialApplied = checkFinancialCommitted(tx, currentFin);

          if (isExpenseApplied && isFinancialApplied) {
            // Transaction completed primary writes before crash, but journal wasn't retired
            const meta = await loadStorageMetadata();
            meta.lastCommittedRevision = currentFin.commitRevision ?? (meta.pendingRevision || 1);
            meta.lastCommittedTxId = tx.txId;
            meta.pendingRevision = undefined;
            meta.pendingTxId = undefined;
            await saveStorageMetadata(meta);

            await resyncFinancialBackups();
            await AsyncStorage.removeItem(FINANCIAL_STORAGE_KEYS.JOURNAL);
            inMemoryRecoveryLatch = false;
            inMemoryRecoveryReason = undefined;
            return {
              recoveredTxId: tx.txId,
              actionTaken: 'retired_already_applied',
            };
          }

          // Needs replay: missing from expense and/or financial state
          if (!isExpenseApplied) {
            if (tx.action === 'create_expense_with_split' && tx.payload.expense) {
              const idx = currentExpenses.findIndex((e) => e.id === tx.payload.expense!.id);
              if (idx >= 0) {
                currentExpenses[idx] = tx.payload.expense;
              } else {
                currentExpenses.unshift(tx.payload.expense);
              }
              await AsyncStorage.setItem(
                FINANCIAL_STORAGE_KEYS.EXPENSES,
                JSON.stringify(currentExpenses)
              );
            } else if (tx.action === 'update_expense_split' && tx.payload.expense) {
              const idx = currentExpenses.findIndex((e) => e.id === tx.payload.expense!.id);
              if (idx >= 0) {
                currentExpenses[idx] = tx.payload.expense;
                await AsyncStorage.setItem(
                  FINANCIAL_STORAGE_KEYS.EXPENSES,
                  JSON.stringify(currentExpenses)
                );
              }
            } else if (tx.action === 'delete_expense_and_split' && tx.payload.deleteExpenseId) {
              const filtered = currentExpenses.filter((e) => e.id !== tx.payload.deleteExpenseId);
              await AsyncStorage.setItem(
                FINANCIAL_STORAGE_KEYS.EXPENSES,
                JSON.stringify(filtered)
              );
            }
          }

          const meta = await loadStorageMetadata();

          if (!isFinancialApplied) {
            const intendedRevision = meta.pendingRevision || ((currentFin.commitRevision ?? 0) + 1);
            const nextFin = applyFinancialDelta(currentFin, tx);
            nextFin.commitRevision = intendedRevision;
            await AsyncStorage.setItem(
              FINANCIAL_STORAGE_KEYS.FINANCIAL,
              JSON.stringify(nextFin)
            );
            meta.lastCommittedRevision = intendedRevision;
            meta.lastCommittedTxId = tx.txId;
            meta.pendingRevision = undefined;
            meta.pendingTxId = undefined;
            await saveStorageMetadata(meta);
          }

          // Ensure backups match recovered primary state
          await resyncFinancialBackups();

          // Safely retire journal
          await AsyncStorage.removeItem(FINANCIAL_STORAGE_KEYS.JOURNAL);
          inMemoryRecoveryLatch = false;
          inMemoryRecoveryReason = undefined;

          return {
            recoveredTxId: tx.txId,
            actionTaken: 'replayed',
          };
        }

        // No journal exists -> check if primary and backup are in sync
        const primaryFinRaw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.FINANCIAL);
        const backupFinRaw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP);

        if (!primaryFinRaw && backupFinRaw) {
          // Primary missing, restore from backup (subject to freshness check)
          await loadFinancialState();
          return { actionTaken: 'backup_resynced' };
        }

        if (primaryFinRaw && !backupFinRaw) {
          // Backup missing, resync from primary
          await resyncFinancialBackups();
          return { actionTaken: 'backup_resynced' };
        }

        return { actionTaken: 'none' };
      } catch (err) {
        console.error('Fatal error during startup financial recovery:', err);
        return {
          actionTaken: 'none',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    true // Bypass recovery check inside recoverFinancialStorage itself
  );
}

/**
 * Determine if the expense portion of a transaction has been committed.
 */
function checkExpenseCommitted(tx: PendingTransaction, expenses: Expense[]): boolean {
  if (tx.action === 'create_expense_with_split' && tx.payload.expense) {
    return expenses.some((e) => e.id === tx.payload.expense!.id);
  }
  if (tx.action === 'update_expense_split' && tx.payload.expense) {
    const existing = expenses.find((e) => e.id === tx.payload.expense!.id);
    if (!existing) return false;
    return existing.updatedAt === tx.payload.expense.updatedAt;
  }
  if (tx.action === 'delete_expense_and_split' && tx.payload.deleteExpenseId) {
    return !expenses.some((e) => e.id === tx.payload.deleteExpenseId);
  }
  return true;
}

/**
 * Determine if the financial state portion of a transaction has been committed.
 */
function checkFinancialCommitted(tx: PendingTransaction, state: FinancialState): boolean {
  if (tx.payload.sharedExpense) {
    const se = state.sharedExpenses[tx.payload.sharedExpense.expenseId];
    if (!se || se.revision < tx.payload.sharedExpense.revision) {
      return false;
    }
  }

  if (tx.payload.voidSharedExpenseId) {
    const se = state.sharedExpenses[tx.payload.voidSharedExpenseId];
    if (se && se.status !== 'voided') {
      return false;
    }
  }

  if (tx.payload.settlement) {
    const exists = state.settlements.some((s) => s.id === tx.payload.settlement!.id);
    if (!exists) return false;
  }

  if (tx.payload.ledgerEntries && tx.payload.ledgerEntries.length > 0) {
    const existingMap = new Map(state.ledgerEntries.map((e) => [e.idempotencyKey, e]));
    for (const entry of tx.payload.ledgerEntries) {
      const existing = existingMap.get(entry.idempotencyKey);
      if (!existing) return false;
      if (entry.counterparty.type !== existing.counterparty.type) return false;
      if (
        entry.counterparty.type === 'person' &&
        existing.counterparty.type === 'person' &&
        entry.counterparty.personId !== existing.counterparty.personId
      ) {
        return false;
      }
    }
  }

  if (tx.payload.loanMapping) {
    const lm = state.loanMappings[tx.payload.loanMapping.loanId];
    if (!lm) return false;
    if (lm.status !== tx.payload.loanMapping.status) return false;
    if (lm.resolvedPersonId !== tx.payload.loanMapping.resolvedPersonId) return false;
  }

  if (tx.payload.loanMappings && tx.payload.loanMappings.length > 0) {
    for (const target of tx.payload.loanMappings) {
      const lm = state.loanMappings[target.loanId];
      if (!lm) return false;
      if (lm.status !== target.status) return false;
      if (lm.resolvedPersonId !== target.resolvedPersonId) return false;
    }
  }

  return true;
}

/**
 * Determine the durable commit status of an operation by its transaction ID.
 * Returns 'committed', 'pending', or 'unknown'.
 */
export async function getTransactionCommitStatus(
  txId: string
): Promise<'committed' | 'pending' | 'unknown'> {
  const meta = await loadStorageMetadata();
  if (meta.lastCommittedTxId === txId) {
    return 'committed';
  }

  const journalRaw = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.JOURNAL);
  if (journalRaw) {
    try {
      const tx: PendingTransaction = JSON.parse(journalRaw);
      if (tx.txId === txId) {
        const curExp = await loadExpensesArray();
        const curFin = await loadFinancialState();
        if (checkExpenseCommitted(tx, curExp) && checkFinancialCommitted(tx, curFin)) {
          return 'committed';
        }
        return 'pending';
      }
    } catch {}
  }

  return 'unknown';
}
