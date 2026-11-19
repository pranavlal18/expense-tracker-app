import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  buildBackup,
  buildBackupV2,
  validateBackup,
  restoreBackup,
  BACKUP_STORAGE_KEYS,
  type BackupV1,
  type BackupV2,
} from '../lib/backup';
import {
  FINANCIAL_STORAGE_KEYS,
  loadFinancialState,
  resetFinancialStorageForTesting,
} from '../lib/financialStorage';
import { calculateNetBalance } from '../lib/ledger';
import { addPerson, loadPeople } from '../lib/people';
import { createSharedExpense, updateSharedExpense } from '../lib/sharedExpenseService';
import { recordSettlement } from '../lib/settlementService';
import type { Expense, Loan, Person } from '../types/expense';
import type { FinancialState, CounterpartyRef } from '../types/ledger';

const mockStorage: Record<string, string> = {};
const realSetItem = AsyncStorage.setItem;
const realGetItem = AsyncStorage.getItem;
const realRemoveItem = AsyncStorage.removeItem;
const realClear = AsyncStorage.clear;
const realMultiSet = AsyncStorage.multiSet;

beforeAll(() => {
  // @ts-ignore
  AsyncStorage.setItem = async (key: string, value: string) => {
    mockStorage[key] = value;
  };
  // @ts-ignore
  AsyncStorage.getItem = async (key: string) => mockStorage[key] || null;
  // @ts-ignore
  AsyncStorage.removeItem = async (key: string) => {
    delete mockStorage[key];
  };
  // @ts-ignore
  AsyncStorage.clear = async () => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  };
  // @ts-ignore
  AsyncStorage.multiSet = async (pairs: [string, string][]) => {
    for (const [k, v] of pairs) {
      mockStorage[k] = v;
    }
  };
});

afterAll(() => {
  AsyncStorage.setItem = realSetItem;
  AsyncStorage.getItem = realGetItem;
  AsyncStorage.removeItem = realRemoveItem;
  AsyncStorage.clear = realClear;
  AsyncStorage.multiSet = realMultiSet;
});

describe('Stage 6: Backup and Restore Version 2', () => {
  beforeEach(() => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
    resetFinancialStorageForTesting();
  });

  const sampleExpense: Expense = {
    id: 'exp_b1',
    amount: 500,
    category: 'Food',
    date: '2026-11-19T12:00:00.000Z',
    note: 'Team lunch',
    createdAt: '2026-11-19T12:00:00.000Z',
    updatedAt: '2026-11-19T12:00:00.000Z',
  };

  const sampleLoan: Loan = {
    id: 'loan_b1',
    type: 'lent',
    person: 'Rohan',
    amount: 1000,
    dateGiven: '2026-11-10T12:00:00.000Z',
    status: 'pending',
    createdAt: '2026-11-10T12:00:00.000Z',
  };

  const samplePerson: Person = {
    id: 'person_b1',
    name: 'Rohan Sharma',
    phoneNumbers: [{ raw: '9876543210', normalized: '919876543210' }],
    source: 'manual',
    createdAt: '2026-11-10T12:00:00.000Z',
    updatedAt: '2026-11-10T12:00:00.000Z',
  };

  const sampleFinancialState: FinancialState = {
    version: 1,
    commitRevision: 3,
    sharedExpenses: {
      exp_b1: {
        id: 'se_exp_b1',
        expenseId: 'exp_b1',
        method: 'equal',
        totalAmountMinor: 50000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 25000 },
          { type: 'person', participantId: 'person_b1', shareMinor: 25000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '2026-11-19T12:00:00.000Z',
        updatedAt: '2026-11-19T12:00:00.000Z',
      },
    },
    ledgerEntries: [
      {
        id: 'ledg_b1',
        counterparty: { type: 'person', personId: 'person_b1' },
        currency: 'INR',
        eventType: 'shared_expense_share',
        sourceType: 'shared_expense',
        sourceId: 'se_exp_b1',
        amountMinor: 25000,
        signedDeltaMinor: 25000,
        operationId: 'op_b1',
        idempotencyKey: 'se:exp_b1:person_b1:rev1',
        effectiveDate: '2026-11-19T12:00:00.000Z',
        createdAt: '2026-11-19T12:00:00.000Z',
      },
    ],
    settlements: [
      {
        id: 'stl_b1',
        counterparty: { type: 'person', personId: 'person_b1' },
        amountMinor: 10000,
        direction: 'received',
        currency: 'INR',
        date: '2026-11-19T12:00:00.000Z',
        allocations: [
          {
            sourceType: 'shared_expense',
            sourceId: 'se_exp_b1',
            allocatedAmountMinor: 10000,
          },
        ],
        createdAt: '2026-11-19T12:00:00.000Z',
      },
    ],
    loanMappings: {
      loan_b1: {
        loanId: 'loan_b1',
        originalPersonName: 'Rohan',
        status: 'linked',
        loanHistoricalStatus: 'pending',
        resolvedPersonId: 'person_b1',
        createdAt: '2026-11-10T12:00:00.000Z',
      },
    },
    legacyCounterparties: {},
    migratedLoanIds: ['loan_b1'],
    updatedAt: '2026-11-19T12:00:00.000Z',
  };

  test('1. buildBackupV2 produces valid Version 2 schema', () => {
    const backup = buildBackupV2({
      expenses: [sampleExpense],
      loans: [sampleLoan],
      categories: ['Food', 'Bills'],
      people: [samplePerson],
      financialState: sampleFinancialState,
      metadata: { lastCommittedRevision: 3, lastCommittedTxId: 'tx_b1' },
    });

    expect(backup.version).toBe(2);
    expect(backup.expenses).toHaveLength(1);
    expect(backup.loans).toHaveLength(1);
    expect(backup.people).toHaveLength(1);
    expect(backup.financialState.commitRevision).toBe(3);
    expect(backup.financialState.sharedExpenses.exp_b1).toBeDefined();
    expect(backup.financialState.settlements).toHaveLength(1);
  });

  test('2. validateBackup validates Version 2 backup successfully', () => {
    const backup = buildBackupV2({
      expenses: [sampleExpense],
      loans: [sampleLoan],
      categories: ['Food', 'Bills'],
      people: [samplePerson],
      financialState: sampleFinancialState,
    });

    const validated = validateBackup(backup);
    expect(validated.version).toBe(2);
    expect(validated.people).toHaveLength(1);
    expect(validated.people[0].name).toBe('Rohan Sharma');
    expect(validated.financialState.sharedExpenses.exp_b1.participants[1].shareMinor).toBe(25000);
  });

  test('3. validateBackup maintains 100% backward compatibility with Version 1', () => {
    const v1Backup: BackupV1 = {
      version: 1,
      exportedAt: '2026-09-01T12:00:00.000Z',
      expenses: [sampleExpense],
      loans: [sampleLoan],
      categories: ['Food', 'Transport'],
    };

    const validated = validateBackup(v1Backup);
    expect(validated.version).toBe(1);
    expect(validated.expenses).toHaveLength(1);
    expect(validated.loans).toHaveLength(1);
    expect(validated.people).toEqual([]);
    expect(validated.financialState.commitRevision).toBe(0);
    expect(validated.financialState.sharedExpenses).toEqual({});
  });

  test('4. validateBackup rejects corrupt, incomplete, or mathematically invalid backups', () => {
    // Non-object
    expect(() => validateBackup('invalid json string')).toThrow();
    expect(() => validateBackup(null)).toThrow();

    // Missing expenses / loans
    expect(() => validateBackup({ version: 2, loans: [] })).toThrow();
    expect(() => validateBackup({ version: 2, expenses: [] })).toThrow();

    // Corrupted person
    const badPersonBackup = {
      version: 2,
      exportedAt: new Date().toISOString(),
      expenses: [sampleExpense],
      loans: [sampleLoan],
      categories: ['Food'],
      people: [{ id: 'p1', name: '' }], // Empty name
      financialState: sampleFinancialState,
    };
    expect(() => validateBackup(badPersonBackup)).toThrow(/person name is required/);

    // Corrupted shared expense (participant shares sum !== totalAmountMinor)
    const badMathFinancialState: FinancialState = {
      ...sampleFinancialState,
      sharedExpenses: {
        exp_b1: {
          ...sampleFinancialState.sharedExpenses.exp_b1,
          totalAmountMinor: 50000,
          participants: [
            { type: 'self', participantId: 'self', shareMinor: 20000 },
            { type: 'person', participantId: 'person_b1', shareMinor: 20000 }, // sum 40000 !== 50000!
          ],
        },
      },
    };
    const badMathBackup = {
      version: 2,
      exportedAt: new Date().toISOString(),
      expenses: [sampleExpense],
      loans: [sampleLoan],
      categories: ['Food'],
      people: [samplePerson],
      financialState: badMathFinancialState,
    };
    expect(() => validateBackup(badMathBackup)).toThrow(/shares sum.*does not match total/);

    // Corrupted settlement allocation sum
    const badSettlementFinancialState: FinancialState = {
      ...sampleFinancialState,
      settlements: [
        {
          ...sampleFinancialState.settlements[0],
          amountMinor: 10000,
          allocations: [
            {
              sourceType: 'shared_expense',
              sourceId: 'se_exp_b1',
              allocatedAmountMinor: 8000, // 8000 !== 10000
            },
          ],
        },
      ],
    };
    const badSettlementBackup = {
      version: 2,
      exportedAt: new Date().toISOString(),
      expenses: [sampleExpense],
      loans: [sampleLoan],
      categories: ['Food'],
      people: [samplePerson],
      financialState: badSettlementFinancialState,
    };
    expect(() => validateBackup(badSettlementBackup)).toThrow(/settlement allocations sum.*does not match/);
  });

  test('5. restoreBackup restores Version 2 snapshot atomically across all primary and backup mirrors', async () => {
    const backupV2 = buildBackupV2({
      expenses: [sampleExpense],
      loans: [sampleLoan],
      categories: ['Food', 'Health'],
      people: [samplePerson],
      financialState: sampleFinancialState,
      metadata: { lastCommittedRevision: 3, lastCommittedTxId: 'tx_b1' },
    });

    const res = await restoreBackup(backupV2);
    expect(res.success).toBe(true);
    expect(res.version).toBe(2);

    // Verify primary storage
    expect(JSON.parse(mockStorage[BACKUP_STORAGE_KEYS.EXPENSES])).toHaveLength(1);
    expect(JSON.parse(mockStorage[BACKUP_STORAGE_KEYS.LOANS])).toHaveLength(1);
    expect(JSON.parse(mockStorage[BACKUP_STORAGE_KEYS.PEOPLE])).toHaveLength(1);
    expect(JSON.parse(mockStorage[BACKUP_STORAGE_KEYS.CATEGORIES])).toEqual(['Food', 'Health']);

    const finStatePrimary = JSON.parse(mockStorage[BACKUP_STORAGE_KEYS.FINANCIAL]);
    expect(finStatePrimary.commitRevision).toBe(3);
    expect(finStatePrimary.sharedExpenses.exp_b1).toBeDefined();

    // Verify backup mirrors are identical
    expect(mockStorage[BACKUP_STORAGE_KEYS.EXPENSES_BACKUP]).toBe(
      mockStorage[BACKUP_STORAGE_KEYS.EXPENSES]
    );
    expect(mockStorage[BACKUP_STORAGE_KEYS.LOANS_BACKUP]).toBe(
      mockStorage[BACKUP_STORAGE_KEYS.LOANS]
    );
    expect(mockStorage[BACKUP_STORAGE_KEYS.PEOPLE_BACKUP]).toBe(
      mockStorage[BACKUP_STORAGE_KEYS.PEOPLE]
    );
    expect(mockStorage[BACKUP_STORAGE_KEYS.FINANCIAL_BACKUP]).toBe(
      mockStorage[BACKUP_STORAGE_KEYS.FINANCIAL]
    );

    // Verify metadata
    const meta = JSON.parse(mockStorage[BACKUP_STORAGE_KEYS.METADATA]);
    expect(meta.lastCommittedRevision).toBe(3);
    expect(meta.isBackupStale).toBe(false);
    expect(meta.recoveryRequired).toBe(false);

    // Verify journal cleared
    expect(mockStorage[BACKUP_STORAGE_KEYS.JOURNAL]).toBeUndefined();

    // Verify net balances match pre-export balances
    const personRef: CounterpartyRef = { type: 'person', personId: 'person_b1' };
    const balance = calculateNetBalance(res.financialState.ledgerEntries, personRef);
    expect(balance).toBe(25000); // +₹250
  });

  test('6. restoreBackup never partially restores when validation fails', async () => {
    // Seed existing valid state
    mockStorage[BACKUP_STORAGE_KEYS.EXPENSES] = JSON.stringify([sampleExpense]);
    mockStorage[BACKUP_STORAGE_KEYS.PEOPLE] = JSON.stringify([samplePerson]);

    const corruptBackup = {
      version: 2,
      expenses: 'not an array',
      loans: [],
    };

    await expect(restoreBackup(corruptBackup)).rejects.toThrow();

    // State is untouched!
    expect(JSON.parse(mockStorage[BACKUP_STORAGE_KEYS.EXPENSES])).toHaveLength(1);
    expect(JSON.parse(mockStorage[BACKUP_STORAGE_KEYS.PEOPLE])).toHaveLength(1);
  });

  test('7. restoreBackup handles Version 1 backups by migrating legacy loans automatically', async () => {
    const v1Backup: BackupV1 = {
      version: 1,
      exportedAt: '2026-10-01T12:00:00.000Z',
      expenses: [sampleExpense],
      loans: [sampleLoan],
      categories: ['Food', 'Transport'],
    };

    const res = await restoreBackup(v1Backup);
    expect(res.success).toBe(true);
    expect(res.version).toBe(1);

    // Legacy loan was automatically migrated into loanMappings and ledger
    expect(res.financialState.migratedLoanIds).toContain(sampleLoan.id);
    const mapping = res.financialState.loanMappings[sampleLoan.id];
    expect(mapping).toBeDefined();
    expect(mapping.loanId).toBe(sampleLoan.id);

    // Ledger has the loan entry
    const loanEntry = res.financialState.ledgerEntries.find((e) => e.sourceId === sampleLoan.id);
    expect(loanEntry).toBeDefined();
    expect(loanEntry?.amountMinor).toBe(100000); // ₹1000
  });
});
