import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  FINANCIAL_STORAGE_KEYS,
  createEmptyFinancialState,
  isValidFinancialState,
  loadFinancialState,
  saveFinancialState,
  resyncFinancialBackups,
  executeFinancialTransaction,
  recoverFinancialStorage,
  runInFinancialMutationQueue,
  loadStorageMetadata,
  resolveRecoveryState,
  getTransactionCommitStatus,
  StorageRecoveryRequiredError,
  StaleBackupRecoveryError,
  resetFinancialStorageForTesting,
} from '../lib/financialStorage';
import type { Expense } from '../types/expense';
import type {
  FinancialState,
  PendingTransaction,
  SharedExpense,
  LedgerEntry,
  Settlement,
  CounterpartyRef,
} from '../types/ledger';

const mockStorage: Record<string, string> = {};
const realSetItem = AsyncStorage.setItem;
const realGetItem = AsyncStorage.getItem;
const realRemoveItem = AsyncStorage.removeItem;

beforeEach(() => {
  resetFinancialStorageForTesting();
  Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
  // @ts-ignore
  AsyncStorage.setItem = async (key: string, value: string) => {
    mockStorage[key] = value;
  };
  // @ts-ignore
  AsyncStorage.getItem = async (key: string) => Promise.resolve(mockStorage[key] || null);
  // @ts-ignore
  AsyncStorage.removeItem = async (key: string) => {
    delete mockStorage[key];
    return Promise.resolve();
  };
});

afterEach(() => {
  // @ts-ignore
  AsyncStorage.setItem = realSetItem;
  // @ts-ignore
  AsyncStorage.getItem = realGetItem;
  // @ts-ignore
  AsyncStorage.removeItem = realRemoveItem;
});

describe('Financial Storage & Transaction Safety - Stage 3', () => {
  const rahul: CounterpartyRef = { type: 'person', personId: 'p_rahul' };

  const sampleExpense: Expense = {
    id: 'exp_1',
    amount: 340,
    category: 'Food',
    date: '2026-09-01T12:00:00.000Z',
    createdAt: '2026-09-01T12:00:00.000Z',
    updatedAt: '2026-09-01T12:00:00.000Z',
  };

  const sampleSharedExpense: SharedExpense = {
    id: 'se_1',
    expenseId: 'exp_1',
    method: 'equal',
    totalAmountMinor: 34000,
    currency: 'INR',
    payerId: 'self',
    participants: [
      { type: 'self', participantId: 'self', shareMinor: 17000 },
      { type: 'person', participantId: 'p_rahul', shareMinor: 17000 },
    ],
    status: 'active',
    revision: 1,
    createdAt: '2026-09-01T12:00:00.000Z',
    updatedAt: '2026-09-01T12:00:00.000Z',
  };

  const sampleLedgerEntry: LedgerEntry = {
    id: 'ledg_1',
    counterparty: rahul,
    currency: 'INR',
    eventType: 'shared_expense_share',
    sourceType: 'shared_expense',
    sourceId: 'se_1',
    amountMinor: 17000,
    signedDeltaMinor: 17000,
    operationId: 'op_1',
    idempotencyKey: 'se:se_1:p_rahul:rev1',
    effectiveDate: '2026-09-01',
    createdAt: '2026-09-01T12:00:00.000Z',
  };

  test('executes clean create_expense_with_split transaction', async () => {
    const tx: PendingTransaction = {
      txId: 'tx_create_1',
      action: 'create_expense_with_split',
      status: 'pending',
      payload: {
        expense: sampleExpense,
        sharedExpense: sampleSharedExpense,
        ledgerEntries: [sampleLedgerEntry],
      },
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    const res = await executeFinancialTransaction(tx);
    expect(res.success).toBe(true);

    // Primary state committed
    const expensesRaw = mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES];
    expect(expensesRaw).toBeDefined();
    const expenses: Expense[] = JSON.parse(expensesRaw);
    expect(expenses).toHaveLength(1);
    expect(expenses[0].id).toBe('exp_1');

    const fin = await loadFinancialState();
    expect(fin.sharedExpenses['exp_1']).toBeDefined();
    expect(fin.ledgerEntries).toHaveLength(1);
    expect(fin.ledgerEntries[0].idempotencyKey).toBe('se:se_1:p_rahul:rev1');

    // Backups mirrored
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES_BACKUP]).toBe(expensesRaw);
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP]).toBeDefined();

    // Journal retired
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();
  });

  test('Crash Scenario 1: Crash after Journal write (Primary unwritten)', async () => {
    // Simulate crash where journal was written ahead, but app crashed before primary writes
    const tx: PendingTransaction = {
      txId: 'tx_crash_stage1',
      action: 'create_expense_with_split',
      status: 'pending',
      payload: {
        expense: sampleExpense,
        sharedExpense: sampleSharedExpense,
        ledgerEntries: [sampleLedgerEntry],
      },
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeUndefined();
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

    // Run startup recovery
    const recovery = await recoverFinancialStorage();
    expect(recovery.actionTaken).toBe('replayed');
    expect(recovery.recoveredTxId).toBe('tx_crash_stage1');

    // Primary state is now fully committed
    const expenses = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
    expect(expenses).toHaveLength(1);
    expect(expenses[0].id).toBe('exp_1');

    const fin = await loadFinancialState();
    expect(fin.sharedExpenses['exp_1']).toBeDefined();
    expect(fin.ledgerEntries).toHaveLength(1);

    // Backups are populated
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES_BACKUP]).toBeDefined();
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP]).toBeDefined();

    // Journal is retired
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();
  });

  test('Crash Scenario 2: Crash after Expense write (Expense written, Financial unwritten)', async () => {
    const tx: PendingTransaction = {
      txId: 'tx_crash_stage2',
      action: 'create_expense_with_split',
      status: 'pending',
      payload: {
        expense: sampleExpense,
        sharedExpense: sampleSharedExpense,
        ledgerEntries: [sampleLedgerEntry],
      },
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
    // Expense was written before crash
    mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES] = JSON.stringify([sampleExpense]);
    // Financial state was NOT yet written
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

    const recovery = await recoverFinancialStorage();
    expect(recovery.actionTaken).toBe('replayed');
    expect(recovery.recoveredTxId).toBe('tx_crash_stage2');

    // Expense is still present without duplicate
    const expenses = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
    expect(expenses).toHaveLength(1);

    // Financial state is now committed
    const fin = await loadFinancialState();
    expect(fin.sharedExpenses['exp_1']).toBeDefined();
    expect(fin.ledgerEntries).toHaveLength(1);

    // Journal retired
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();
  });

  test('Crash Scenario 3: Crash after Financial state write (Primary committed, Journal not deleted)', async () => {
    const tx: PendingTransaction = {
      txId: 'tx_crash_stage3',
      action: 'create_expense_with_split',
      status: 'pending',
      payload: {
        expense: sampleExpense,
        sharedExpense: sampleSharedExpense,
        ledgerEntries: [sampleLedgerEntry],
      },
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
    // Both primary keys were committed before crash
    mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES] = JSON.stringify([sampleExpense]);
    const finState = createEmptyFinancialState();
    finState.sharedExpenses['exp_1'] = sampleSharedExpense;
    finState.ledgerEntries.push(sampleLedgerEntry);
    mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = JSON.stringify(finState);

    const recovery = await recoverFinancialStorage();
    expect(recovery.actionTaken).toBe('retired_already_applied');
    expect(recovery.recoveredTxId).toBe('tx_crash_stage3');

    // Exactly 1 expense and 1 ledger entry (0 duplicate items)
    const expenses = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
    expect(expenses).toHaveLength(1);

    const fin = await loadFinancialState();
    expect(fin.ledgerEntries).toHaveLength(1);

    // Backups resynced and journal retired
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES_BACKUP]).toBeDefined();
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP]).toBeDefined();
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();
  });

  test('Duplicate Replay Idempotency: replaying an already committed transaction produces 0 duplicates', async () => {
    const tx: PendingTransaction = {
      txId: 'tx_idempotent',
      action: 'create_expense_with_split',
      status: 'pending',
      payload: {
        expense: sampleExpense,
        sharedExpense: sampleSharedExpense,
        ledgerEntries: [sampleLedgerEntry],
      },
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    // First execution commits cleanly
    await executeFinancialTransaction(tx);

    // Simulate an interrupted re-submission with the same tx
    mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
    const rec1 = await recoverFinancialStorage();
    expect(rec1.actionTaken).toBe('retired_already_applied');

    const fin = await loadFinancialState();
    expect(fin.ledgerEntries).toHaveLength(1);
    const expenses = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
    expect(expenses).toHaveLength(1);
  });

  test('Concurrent transactions are serialized through the mutation queue without race conditions', async () => {
    const tasks = [1, 2, 3, 4, 5].map((i) => {
      const exp: Expense = {
        id: `exp_concurrent_${i}`,
        amount: 100 * i,
        category: 'Food',
        date: '2026-09-01T12:00:00.000Z',
        createdAt: '2026-09-01T12:00:00.000Z',
        updatedAt: '2026-09-01T12:00:00.000Z',
      };
      const se: SharedExpense = {
        id: `se_concurrent_${i}`,
        expenseId: `exp_concurrent_${i}`,
        method: 'equal',
        totalAmountMinor: 10000 * i,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 5000 * i },
          { type: 'person', participantId: 'p_rahul', shareMinor: 5000 * i },
        ],
        status: 'active',
        revision: 1,
        createdAt: '2026-09-01T12:00:00.000Z',
        updatedAt: '2026-09-01T12:00:00.000Z',
      };
      const entry: LedgerEntry = {
        id: `ledg_concurrent_${i}`,
        counterparty: rahul,
        currency: 'INR',
        eventType: 'shared_expense_share',
        sourceType: 'shared_expense',
        sourceId: `se_concurrent_${i}`,
        amountMinor: 5000 * i,
        signedDeltaMinor: 5000 * i,
        operationId: `op_concurrent_${i}`,
        idempotencyKey: `se:se_concurrent_${i}:p_rahul:rev1`,
        effectiveDate: '2026-09-01',
        createdAt: '2026-09-01T12:00:00.000Z',
      };
      const tx: PendingTransaction = {
        txId: `tx_concurrent_${i}`,
        action: 'create_expense_with_split',
        status: 'pending',
        payload: {
          expense: exp,
          sharedExpense: se,
          ledgerEntries: [entry],
        },
        createdAt: '2026-09-01T12:00:00.000Z',
      };
      return executeFinancialTransaction(tx);
    });

    const results = await Promise.all(tasks);
    expect(results).toHaveLength(5);
    results.forEach((r) => expect(r.success).toBe(true));

    const expenses = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
    expect(expenses).toHaveLength(5);

    const fin = await loadFinancialState();
    expect(Object.keys(fin.sharedExpenses)).toHaveLength(5);
    expect(fin.ledgerEntries).toHaveLength(5);
  });

  describe('Five Stage Transaction Ordering & Crash Fault-Injection', () => {
    test('Crash 1: After journal write but before pending metadata', async () => {
      const tx: PendingTransaction = {
        txId: 'tx_seq_crash_1',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { expense: sampleExpense, sharedExpense: sampleSharedExpense, ledgerEntries: [sampleLedgerEntry] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
      // Pending metadata NOT yet written
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.METADATA]).toBeUndefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeUndefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('replayed');
      expect(rec.recoveredTxId).toBe('tx_seq_crash_1');

      // State committed & journal retired
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();

      const meta = await loadStorageMetadata();
      expect(meta.lastCommittedRevision).toBe(1);
      expect(meta.backupRevision).toBe(1);
      expect(meta.isBackupStale).toBe(false);
    });

    test('Crash 2: After pending metadata but before expense primary', async () => {
      const tx: PendingTransaction = {
        txId: 'tx_seq_crash_2',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { expense: sampleExpense, sharedExpense: sampleSharedExpense, ledgerEntries: [sampleLedgerEntry] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
      // Pending metadata written
      mockStorage[FINANCIAL_STORAGE_KEYS.METADATA] = JSON.stringify({
        lastCommittedRevision: 0,
        lastCommittedTxId: '',
        pendingTxId: 'tx_seq_crash_2',
        pendingRevision: 1,
        backupRevision: 0,
        isBackupStale: true,
        recoveryRequired: false,
        updatedAt: '2026-09-01T12:00:00.000Z',
      });
      // Neither primary written
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeUndefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('replayed');

      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();

      const meta = await loadStorageMetadata();
      expect(meta.lastCommittedRevision).toBe(1);
      expect(meta.pendingRevision).toBeUndefined();
      expect(meta.isBackupStale).toBe(false);
    });

    test('Crash 3: After expense primary but before financial primary', async () => {
      const tx: PendingTransaction = {
        txId: 'tx_seq_crash_3',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { expense: sampleExpense, sharedExpense: sampleSharedExpense, ledgerEntries: [sampleLedgerEntry] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
      mockStorage[FINANCIAL_STORAGE_KEYS.METADATA] = JSON.stringify({
        lastCommittedRevision: 0,
        lastCommittedTxId: '',
        pendingTxId: 'tx_seq_crash_3',
        pendingRevision: 1,
        backupRevision: 0,
        isBackupStale: true,
        recoveryRequired: false,
        updatedAt: '2026-09-01T12:00:00.000Z',
      });
      // Expense primary written, Financial primary NOT written
      mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES] = JSON.stringify([sampleExpense]);
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('replayed');

      const fin = await loadFinancialState();
      expect(fin.sharedExpenses['exp_1']).toBeDefined();
      expect(fin.commitRevision).toBe(1);
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();
    });

    test('Crash 4: After financial primary but before final commit metadata', async () => {
      const tx: PendingTransaction = {
        txId: 'tx_seq_crash_4',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { expense: sampleExpense, sharedExpense: sampleSharedExpense, ledgerEntries: [sampleLedgerEntry] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
      mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES] = JSON.stringify([sampleExpense]);
      const fin = createEmptyFinancialState();
      fin.commitRevision = 1;
      fin.sharedExpenses['exp_1'] = sampleSharedExpense;
      fin.ledgerEntries.push(sampleLedgerEntry);
      mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = JSON.stringify(fin);

      // Metadata still had pendingTxId
      mockStorage[FINANCIAL_STORAGE_KEYS.METADATA] = JSON.stringify({
        lastCommittedRevision: 0,
        lastCommittedTxId: '',
        pendingTxId: 'tx_seq_crash_4',
        pendingRevision: 1,
        backupRevision: 0,
        isBackupStale: true,
        recoveryRequired: false,
        updatedAt: '2026-09-01T12:00:00.000Z',
      });

      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('retired_already_applied');

      const meta = await loadStorageMetadata();
      expect(meta.lastCommittedRevision).toBe(1);
      expect(meta.pendingRevision).toBeUndefined();
      expect(meta.isBackupStale).toBe(false);
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();
    });

    test('Crash 5: After final commit metadata but before backup completion', async () => {
      const tx: PendingTransaction = {
        txId: 'tx_seq_crash_5',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { expense: sampleExpense, sharedExpense: sampleSharedExpense, ledgerEntries: [sampleLedgerEntry] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
      mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES] = JSON.stringify([sampleExpense]);
      const fin = createEmptyFinancialState();
      fin.commitRevision = 1;
      fin.sharedExpenses['exp_1'] = sampleSharedExpense;
      fin.ledgerEntries.push(sampleLedgerEntry);
      mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = JSON.stringify(fin);

      // Final metadata was written, but backup is missing
      mockStorage[FINANCIAL_STORAGE_KEYS.METADATA] = JSON.stringify({
        lastCommittedRevision: 1,
        lastCommittedTxId: 'tx_seq_crash_5',
        backupRevision: 0,
        isBackupStale: true,
        recoveryRequired: false,
        updatedAt: '2026-09-01T12:00:00.000Z',
      });
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP]).toBeUndefined();

      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('retired_already_applied');

      // Backups completed and journal safely retired
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();

      const meta = await loadStorageMetadata();
      expect(meta.backupRevision).toBe(1);
      expect(meta.isBackupStale).toBe(false);
    });

    test('Recovery never trusts an older backup when a pending transaction reached primary', async () => {
      // Primary is corrupted, but metadata indicates pending revision 2 was initiated
      mockStorage[FINANCIAL_STORAGE_KEYS.METADATA] = JSON.stringify({
        lastCommittedRevision: 1,
        lastCommittedTxId: 'tx_1',
        pendingRevision: 2,
        pendingTxId: 'tx_2',
        backupRevision: 1,
        isBackupStale: true,
        recoveryRequired: false,
        updatedAt: '2026-09-01T12:00:00.000Z',
      });

      mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = 'corrupted-primary{{{';
      const validBackup = createEmptyFinancialState();
      validBackup.commitRevision = 1;
      mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP] = JSON.stringify(validBackup);

      // Loading state must refuse to silently restore the rev 1 backup
      await expect(loadFinancialState()).rejects.toThrow(StaleBackupRecoveryError);

      const meta = await loadStorageMetadata();
      expect(meta.recoveryRequired).toBe(true);
    });

    test('Journal success followed by metadata failure, caller retry, and recovery produces exactly one expense and one set of ledger entries', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      const stableTxId = 'tx_retry_safe_123';
      const stableExpenseId = 'exp_form_session_123';
      const stableExpense: Expense = {
        ...sampleExpense,
        id: stableExpenseId,
      };
      const stableSharedExpense: SharedExpense = {
        ...sampleSharedExpense,
        id: 'se_form_session_123',
        expenseId: stableExpenseId,
      };
      const stableLedgerEntry: LedgerEntry = {
        ...sampleLedgerEntry,
        id: 'ledg_form_session_123',
        idempotencyKey: 'se:se_form_session_123:p_rahul:rev1',
      };

      const tx: PendingTransaction = {
        txId: stableTxId,
        action: 'create_expense_with_split',
        status: 'pending',
        payload: {
          expense: stableExpense,
          sharedExpense: stableSharedExpense,
          ledgerEntries: [stableLedgerEntry],
        },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      // 1. Simulate failure on Step 2 (saving METADATA)
      const originalSetItem = AsyncStorage.setItem;
      let failMetadataOnce = true;
      // @ts-ignore
      AsyncStorage.setItem = async (key: string, val: string) => {
        if (key === FINANCIAL_STORAGE_KEYS.METADATA && failMetadataOnce) {
          failMetadataOnce = false;
          throw new Error('Disk write failure on metadata partition');
        }
        return originalSetItem(key, val);
      };

      // Attempt transaction
      const firstAttempt = await executeFinancialTransaction(tx);

      // Returns explicit pending_recovery result
      expect(firstAttempt.success).toBe(false);
      expect(firstAttempt.status).toBe('pending_recovery');
      expect(firstAttempt.txId).toBe(stableTxId);

      // Journal was successfully staged on disk
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeDefined();

      // Check transaction status: reports 'pending'
      const statusBeforeRecovery = await getTransactionCommitStatus(stableTxId);
      expect(statusBeforeRecovery).toBe('pending');

      // 2. Primaries were NOT written during the aborted first attempt
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeUndefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      // Restore normal setItem
      // @ts-ignore
      AsyncStorage.setItem = originalSetItem;

      // 3. Caller retries the same operation with same transaction ID and stable expense ID
      const retryResult = await executeFinancialTransaction(tx);
      expect(retryResult.success).toBe(true);
      expect(retryResult.status).toBe('committed');

      // 4. Subsequent startup recovery run (e.g. on reboot)
      const recovery = await recoverFinancialStorage();
      expect(recovery.actionTaken).toBe('none');

      // 5. Check durable commit status: reports 'committed'
      const statusAfterCommit = await getTransactionCommitStatus(stableTxId);
      expect(statusAfterCommit).toBe('committed');

      // 6. Strict financial invariant: EXACTLY ONE expense and EXACTLY ONE set of ledger entries
      const expenses: Expense[] = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
      expect(expenses).toHaveLength(1);
      expect(expenses[0].id).toBe(stableExpenseId);

      const finState = await loadFinancialState();
      expect(Object.keys(finState.sharedExpenses)).toHaveLength(1);
      expect(finState.sharedExpenses[stableExpenseId]).toBeDefined();
      expect(finState.ledgerEntries).toHaveLength(1);
      expect(finState.ledgerEntries[0].idempotencyKey).toBe('se:se_form_session_123:p_rahul:rev1');

      warnSpy.mockRestore();
    });

    test('Exact retry re-attempts metadata write; when both attempts fail, primaries remain unchanged and pending_recovery is returned', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      const tx: PendingTransaction = {
        txId: 'tx_double_meta_fail',
        operationId: 'op_double_meta_fail',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: {
          expense: { ...sampleExpense, id: 'exp_meta_fail' },
          sharedExpense: { ...sampleSharedExpense, id: 'se_meta_fail', expenseId: 'exp_meta_fail' },
          ledgerEntries: [{ ...sampleLedgerEntry, id: 'ledg_meta_fail', idempotencyKey: 'se:se_meta_fail:p_rahul:rev1' }],
        },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      // 1. Simulate failure on Step 2 (saving METADATA) on both attempts
      const originalSetItem = AsyncStorage.setItem;
      let metadataFailCount = 2;
      // @ts-ignore
      AsyncStorage.setItem = async (key: string, val: string) => {
        if (key === FINANCIAL_STORAGE_KEYS.METADATA && metadataFailCount > 0) {
          metadataFailCount--;
          throw new Error('Disk metadata failure on attempt');
        }
        return originalSetItem(key, val);
      };

      // First attempt fails at Step 2
      const firstAttempt = await executeFinancialTransaction(tx);
      expect(firstAttempt.success).toBe(false);
      expect(firstAttempt.status).toBe('pending_recovery');
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeUndefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      // Second attempt (exact retry) also fails at Step 2
      const secondAttempt = await executeFinancialTransaction(tx);
      expect(secondAttempt.success).toBe(false);
      expect(secondAttempt.status).toBe('pending_recovery');

      // Crucial assertion: BOTH primaries remain completely unchanged!
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeUndefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      // Original journal is preserved on disk
      expect(JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).txId).toBe('tx_double_meta_fail');

      // Now restore normal disk behavior and retry third time: succeeds
      const thirdAttempt = await executeFinancialTransaction(tx);
      expect(thirdAttempt.success).toBe(true);
      expect(thirdAttempt.status).toBe('committed');
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();

      warnSpy.mockRestore();
    });

    test('Transaction A journal failure blocks Transaction B from overwriting journal; permits exact retry of A and rejects conflicting retries', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      const txA: PendingTransaction = {
        txId: 'tx_A',
        operationId: 'op_A_1',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: {
          expense: { ...sampleExpense, id: 'exp_A' },
          sharedExpense: { ...sampleSharedExpense, id: 'se_A', expenseId: 'exp_A' },
          ledgerEntries: [{ ...sampleLedgerEntry, id: 'ledg_A', idempotencyKey: 'se:se_A:p_rahul:rev1' }],
        },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      // 1. Transaction A writes journal, then metadata fails
      const originalSetItem = AsyncStorage.setItem;
      let failMetaOnce = true;
      // @ts-ignore
      AsyncStorage.setItem = async (key: string, val: string) => {
        if (key === FINANCIAL_STORAGE_KEYS.METADATA && failMetaOnce) {
          failMetaOnce = false;
          throw new Error('Disk metadata failure');
        }
        return originalSetItem(key, val);
      };

      const resA1 = await executeFinancialTransaction(txA);
      expect(resA1.success).toBe(false);
      expect(resA1.status).toBe('pending_recovery');

      // Journal for tx_A exists on disk
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeDefined();
      expect(JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).txId).toBe('tx_A');

      // Restore normal setItem
      // @ts-ignore
      AsyncStorage.setItem = originalSetItem;

      // 2. Transaction B is submitted without restarting application
      const txB: PendingTransaction = {
        txId: 'tx_B',
        operationId: 'op_B',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: {
          expense: { ...sampleExpense, id: 'exp_B' },
          sharedExpense: { ...sampleSharedExpense, id: 'se_B', expenseId: 'exp_B' },
          ledgerEntries: [{ ...sampleLedgerEntry, id: 'ledg_B', idempotencyKey: 'se:se_B:p_rahul:rev1' }],
        },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      // 3. Transaction B MUST be rejected!
      await expect(executeFinancialTransaction(txB)).rejects.toThrow(StorageRecoveryRequiredError);

      // 4. Transaction A's journal remains intact and untouched
      expect(JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).txId).toBe('tx_A');

      // 5. Conflicting retry of Transaction A with mismatched operationId is rejected
      const txA_mismatched_op: PendingTransaction = {
        ...txA,
        operationId: 'op_A_different',
      };
      await expect(executeFinancialTransaction(txA_mismatched_op)).rejects.toThrow(
        /mismatched operationId/
      );

      // Conflicting retry of Transaction A with mismatched expenseId is rejected
      const txA_mismatched_exp: PendingTransaction = {
        ...txA,
        payload: {
          ...txA.payload,
          expense: { ...sampleExpense, id: 'exp_A_different' },
        },
      };
      await expect(executeFinancialTransaction(txA_mismatched_exp)).rejects.toThrow(
        /mismatched expenseId/
      );

      // 6. Exact legitimate retry of Transaction A with matching IDs succeeds
      const resA2 = await executeFinancialTransaction(txA);
      expect(resA2.success).toBe(true);
      expect(resA2.status).toBe('committed');

      // 7. Exactly one expense and one set of ledger entries exist on disk
      const expenses: Expense[] = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
      expect(expenses).toHaveLength(1);
      expect(expenses[0].id).toBe('exp_A');

      const finState = await loadFinancialState();
      expect(finState.sharedExpenses['exp_A']).toBeDefined();
      expect(finState.ledgerEntries).toHaveLength(1);

      warnSpy.mockRestore();
    });
  });

  describe('Independent Expense and Financial Backup Failure Tests', () => {
    test('Expense backup failure: preserves journal, flags backup stale, blocks mutations until resynced', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      // Hook setItem to fail ONLY when writing to EXPENSES_BACKUP
      const originalSetItem = AsyncStorage.setItem;
      // @ts-ignore
      AsyncStorage.setItem = async (key: string, val: string) => {
        if (key === FINANCIAL_STORAGE_KEYS.EXPENSES_BACKUP) {
          throw new Error('Simulated expense backup disk error');
        }
        return originalSetItem(key, val);
      };

      const tx: PendingTransaction = {
        txId: 'tx_exp_bak_fail',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { expense: sampleExpense, sharedExpense: sampleSharedExpense, ledgerEntries: [sampleLedgerEntry] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      const res = await executeFinancialTransaction(tx);
      // Status explicitly distinguishes committed but backup pending!
      expect(res.success).toBe(true);
      expect(res.status).toBe('committed_backup_pending');

      // Primary state is committed
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeDefined();

      // Journal MUST be preserved
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeDefined();

      // Metadata must NOT advance backupRevision
      const meta = await loadStorageMetadata();
      expect(meta.lastCommittedRevision).toBe(1);
      expect(meta.backupRevision).toBe(0); // Did not advance!
      expect(meta.isBackupStale).toBe(true);
      expect(meta.recoveryRequired).toBe(true);

      // Further mutations are blocked while backup is pending
      const nextTx: PendingTransaction = {
        txId: 'tx_next_blocked',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { ledgerEntries: [] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };
      await expect(executeFinancialTransaction(nextTx)).rejects.toThrow(StorageRecoveryRequiredError);

      // Safe reads are still permitted
      const loadedFin = await loadFinancialState();
      expect(loadedFin.sharedExpenses['exp_1']).toBeDefined();

      // Restore setItem and perform resync
      // @ts-ignore
      AsyncStorage.setItem = originalSetItem;
      await resyncFinancialBackups();

      const metaAfterResync = await loadStorageMetadata();
      expect(metaAfterResync.backupRevision).toBe(1); // Now advanced!
      expect(metaAfterResync.isBackupStale).toBe(false);
      expect(metaAfterResync.recoveryRequired).toBe(false);

      // Journal is now safely retired
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();

      warnSpy.mockRestore();
    });

    test('Financial backup failure: preserves journal, flags backup stale, blocks mutations until resynced', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      // Hook setItem to fail ONLY when writing to FINANCIAL_BACKUP
      const originalSetItem = AsyncStorage.setItem;
      // @ts-ignore
      AsyncStorage.setItem = async (key: string, val: string) => {
        if (key === FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP) {
          throw new Error('Simulated financial backup disk error');
        }
        return originalSetItem(key, val);
      };

      const tx: PendingTransaction = {
        txId: 'tx_fin_bak_fail',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { expense: sampleExpense, sharedExpense: sampleSharedExpense, ledgerEntries: [sampleLedgerEntry] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };

      const res = await executeFinancialTransaction(tx);
      expect(res.success).toBe(true);
      expect(res.status).toBe('committed_backup_pending');

      // Journal MUST be preserved
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeDefined();

      // backupRevision must not advance
      const meta = await loadStorageMetadata();
      expect(meta.lastCommittedRevision).toBe(1);
      expect(meta.backupRevision).toBe(0);
      expect(meta.isBackupStale).toBe(true);

      // Restore setItem and resync
      // @ts-ignore
      AsyncStorage.setItem = originalSetItem;
      await resyncFinancialBackups();

      const metaAfterResync = await loadStorageMetadata();
      expect(metaAfterResync.backupRevision).toBe(1);
      expect(metaAfterResync.isBackupStale).toBe(false);
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();

      warnSpy.mockRestore();
    });
  });

  test('Corrupted primary state recovers from valid backup', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const validFin = createEmptyFinancialState();
    validFin.sharedExpenses['exp_1'] = sampleSharedExpense;
    validFin.ledgerEntries.push(sampleLedgerEntry);

    // Primary is corrupted JSON
    mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = 'not-valid-json{{{';
    // Backup is valid
    mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP] = JSON.stringify(validFin);

    const loaded = await loadFinancialState();
    expect(loaded.sharedExpenses['exp_1']).toBeDefined();
    expect(loaded.ledgerEntries).toHaveLength(1);

    // Primary was repopulated with recovered data
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBe(JSON.stringify(validFin));

    warnSpy.mockRestore();
  });

  test('Corrupted backup is resynchronized from valid primary', async () => {
    const validFin = createEmptyFinancialState();
    validFin.sharedExpenses['exp_1'] = sampleSharedExpense;

    mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = JSON.stringify(validFin);
    mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP] = 'corrupt-backup';

    await resyncFinancialBackups();
    expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP]).toBe(JSON.stringify(validFin));
  });

  describe('Corrupted Journal Recovery & Mutation Blocking', () => {
    test('Fault Injection Point 1: Journal corrupted before any primary write', async () => {
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = 'corrupted-journal-before-primary';
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]).toBeUndefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      const recovery = await recoverFinancialStorage();
      expect(recovery.actionTaken).toBe('quarantined_corrupted_journal');
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL_CORRUPTED_QUARANTINE]).toBe(
        'corrupted-journal-before-primary'
      );
      // Journal is preserved on disk for forensics
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBe(
        'corrupted-journal-before-primary'
      );

      // System enters recovery-required state
      const meta = await loadStorageMetadata();
      expect(meta.recoveryRequired).toBe(true);

      // Any attempt to execute mutations is blocked
      const dummyTx: PendingTransaction = {
        txId: 'tx_blocked',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { expense: sampleExpense, sharedExpense: sampleSharedExpense, ledgerEntries: [] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };
      await expect(executeFinancialTransaction(dummyTx)).rejects.toThrow(
        StorageRecoveryRequiredError
      );

      errSpy.mockRestore();
    });

    test('Fault Injection Point 2: Journal corrupted after expense write but before financial write', async () => {
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES] = JSON.stringify([sampleExpense]);
      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = 'corrupted-journal-after-expense';
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      const recovery = await recoverFinancialStorage();
      expect(recovery.actionTaken).toBe('quarantined_corrupted_journal');

      // Expense is preserved
      expect(JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES])).toHaveLength(1);

      // Mutations are blocked
      const meta = await loadStorageMetadata();
      expect(meta.recoveryRequired).toBe(true);

      const dummyTx: PendingTransaction = {
        txId: 'tx_blocked_2',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { ledgerEntries: [] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };
      await expect(executeFinancialTransaction(dummyTx)).rejects.toThrow(
        StorageRecoveryRequiredError
      );

      errSpy.mockRestore();
    });

    test('Fault Injection Point 3: Journal corrupted after both primary writes before retirement', async () => {
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES] = JSON.stringify([sampleExpense]);
      const fin = createEmptyFinancialState();
      fin.sharedExpenses['exp_1'] = sampleSharedExpense;
      mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = JSON.stringify(fin);
      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = 'corrupted-journal-after-primaries';

      const recovery = await recoverFinancialStorage();
      expect(recovery.actionTaken).toBe('quarantined_corrupted_journal');

      // Both primary states remain intact
      expect(JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES])).toHaveLength(1);
      const loadedFin = await loadFinancialState();
      expect(loadedFin.sharedExpenses['exp_1']).toBeDefined();

      // Mutations are blocked until explicitly resolved
      const dummyTx: PendingTransaction = {
        txId: 'tx_blocked_3',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: { ledgerEntries: [] },
        createdAt: '2026-09-01T12:00:00.000Z',
      };
      await expect(executeFinancialTransaction(dummyTx)).rejects.toThrow(
        StorageRecoveryRequiredError
      );

      // Resolve recovery explicitly
      await resolveRecoveryState({ clearQuarantine: true, resetJournal: true });
      const metaAfter = await loadStorageMetadata();
      expect(metaAfter.recoveryRequired).toBe(false);

      errSpy.mockRestore();
    });
  });

  describe('Backup Freshness & Stale Backup Prevention', () => {
    test('Stale backup cannot silently overwrite newer committed data after primary corruption', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      // 1. Commit tx1 successfully (revision 1)
      const tx1: PendingTransaction = {
        txId: 'tx_v1',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: {
          expense: sampleExpense,
          sharedExpense: sampleSharedExpense,
          ledgerEntries: [sampleLedgerEntry],
        },
        createdAt: '2026-09-01T12:00:00.000Z',
      };
      await executeFinancialTransaction(tx1);

      // Both primary and backup are at revision 1
      const finAfterTx1 = await loadFinancialState();
      expect(finAfterTx1.commitRevision).toBe(1);
      const metaAfterTx1 = await loadStorageMetadata();
      expect(metaAfterTx1.lastCommittedRevision).toBe(1);
      expect(metaAfterTx1.backupRevision).toBe(1);
      expect(metaAfterTx1.isBackupStale).toBe(false);

      // 2. Commit tx2 (revision 2), but force backup write to fail
      const originalSetItem = AsyncStorage.setItem;
      // @ts-ignore
      AsyncStorage.setItem = async (key: string, val: string) => {
        if (key.includes(':backup-v1')) {
          throw new Error('Simulated disk error on backup storage');
        }
        return originalSetItem(key, val);
      };

      const exp2: Expense = {
        id: 'exp_2',
        amount: 200,
        category: 'Food',
        date: '2026-09-02T12:00:00.000Z',
        createdAt: '2026-09-02T12:00:00.000Z',
        updatedAt: '2026-09-02T12:00:00.000Z',
      };
      const se2: SharedExpense = {
        id: 'se_2',
        expenseId: 'exp_2',
        method: 'equal',
        totalAmountMinor: 20000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 10000 },
          { type: 'person', participantId: 'p_rahul', shareMinor: 10000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '2026-09-02T12:00:00.000Z',
        updatedAt: '2026-09-02T12:00:00.000Z',
      };
      const entry2: LedgerEntry = {
        id: 'ledg_2',
        counterparty: rahul,
        currency: 'INR',
        eventType: 'shared_expense_share',
        sourceType: 'shared_expense',
        sourceId: 'se_2',
        amountMinor: 10000,
        signedDeltaMinor: 10000,
        operationId: 'op_2',
        idempotencyKey: 'se:se_2:p_rahul:rev1',
        effectiveDate: '2026-09-02',
        createdAt: '2026-09-02T12:00:00.000Z',
      };
      const tx2: PendingTransaction = {
        txId: 'tx_v2',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: {
          expense: exp2,
          sharedExpense: se2,
          ledgerEntries: [entry2],
        },
        createdAt: '2026-09-02T12:00:00.000Z',
      };

      await executeFinancialTransaction(tx2);

      // Restore normal setItem
      // @ts-ignore
      AsyncStorage.setItem = originalSetItem;

      // Primary is now revision 2, but backup is still revision 1
      const metaAfterTx2 = await loadStorageMetadata();
      expect(metaAfterTx2.lastCommittedRevision).toBe(2);
      expect(metaAfterTx2.backupRevision).toBe(1);
      expect(metaAfterTx2.isBackupStale).toBe(true);

      // Verify backup on disk has revision 1
      const backupOnDisk: FinancialState = JSON.parse(
        mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP]
      );
      expect(backupOnDisk.commitRevision).toBe(1);
      expect(backupOnDisk.sharedExpenses['exp_2']).toBeUndefined();

      // 3. Primary storage becomes corrupted
      mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = 'corrupted-primary-json{{{';

      // 4. Attempt to load financial state
      // Must NOT silently restore revision 1 backup over committed revision 2 data!
      await expect(loadFinancialState()).rejects.toThrow(StaleBackupRecoveryError);

      // 5. System enters recovery-required state
      const metaCorrupt = await loadStorageMetadata();
      expect(metaCorrupt.recoveryRequired).toBe(true);
      expect(metaCorrupt.recoveryReason).toContain('backup is stale');

      // 6. Verify that primary storage was NOT overwritten with old revision 1 data
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBe('corrupted-primary-json{{{');

      warnSpy.mockRestore();
    });
  });

  test('Settlement transaction records settlement and ledger entry with unique settlement ID', async () => {
    const settlement: Settlement = {
      id: 'stl_unique_1',
      counterparty: rahul,
      amountMinor: 20000,
      direction: 'sent',
      currency: 'INR',
      date: '2026-09-02T12:00:00.000Z',
      createdAt: '2026-09-02T12:00:00.000Z',
    };

    const stlEntry: LedgerEntry = {
      id: 'ledg_stl_1',
      counterparty: rahul,
      currency: 'INR',
      eventType: 'repayment_sent',
      sourceType: 'settlement',
      sourceId: 'stl_unique_1',
      amountMinor: 20000,
      signedDeltaMinor: 20000,
      operationId: 'op_stl_1',
      idempotencyKey: 'stl:stl_unique_1',
      effectiveDate: '2026-09-02',
      createdAt: '2026-09-02T12:00:00.000Z',
    };

    const tx: PendingTransaction = {
      txId: 'tx_settle_1',
      action: 'record_settlement',
      status: 'pending',
      payload: {
        settlement,
        ledgerEntries: [stlEntry],
      },
      createdAt: '2026-09-02T12:00:00.000Z',
    };

    const res = await executeFinancialTransaction(tx);
    expect(res.success).toBe(true);

    const fin = await loadFinancialState();
    expect(fin.settlements).toHaveLength(1);
    expect(fin.settlements[0].id).toBe('stl_unique_1');
    expect(fin.ledgerEntries).toHaveLength(1);
    expect(fin.ledgerEntries[0].idempotencyKey).toBe('stl:stl_unique_1');
  });
});
