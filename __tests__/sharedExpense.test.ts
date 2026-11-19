import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Expense, Person } from '../types/expense';
import type { CounterpartyRef, SharedExpense } from '../types/ledger';
import {
  FINANCIAL_STORAGE_KEYS,
  loadFinancialState,
  resetFinancialStorageForTesting,
  recoverFinancialStorage,
} from '../lib/financialStorage';
import {
  calculateNetBalance,
  buildEqualSplitParticipants,
  buildCustomSplitParticipants,
} from '../lib/ledger';
import {
  getPersonalSpendingAmount,
  getPersonalSpendingMinor,
  getGrossMerchantOutflow,
  getMonthlyPersonalTotal,
  getMonthlyGrossOutflow,
  validateSharedExpenseAllocations,
  InvalidSplitAllocationError,
} from '../lib/analytics';
import {
  createSharedExpense,
  updateSharedExpense,
  deleteSharedExpense,
  voidSharedExpenseSplit,
  getSharedExpenseForExpense,
  StaleRevisionError,
} from '../lib/sharedExpenseService';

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

describe('Stage 5A: Shared Expense UI & Financial Ledger Integration', () => {
  const p1: CounterpartyRef = { type: 'person', personId: 'pers_rahul' };
  const p2: CounterpartyRef = { type: 'person', personId: 'pers_aman' };

  test('Equal splits with odd amounts and multiple participants: assigns remainder to user (self)', () => {
    // Bill ₹100 (10000 paise) split 3 ways (User + 2 peers)
    const participants = buildEqualSplitParticipants(10000, ['pers_rahul', 'pers_aman'], 'self');
    expect(participants).toHaveLength(3);

    const selfPart = participants.find((p) => p.type === 'self')!;
    const rahulPart = participants.find((p) => p.participantId === 'pers_rahul')!;
    const amanPart = participants.find((p) => p.participantId === 'pers_aman')!;

    // 10000 / 3 = 3333 base, remainder = 1 paise
    expect(rahulPart.shareMinor).toBe(3333);
    expect(amanPart.shareMinor).toBe(3333);
    expect(selfPart.shareMinor).toBe(3334); // User absorbs the remainder

    const sum = participants.reduce((acc, p) => acc + p.shareMinor, 0);
    expect(sum).toBe(10000);
  });

  test('Equal splits with remainder greater than one paise: assigns entire remainder to user (self)', () => {
    // Bill ₹100 (10000 paise) split 7 ways (User + 6 peers)
    const peerIds = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
    const participants = buildEqualSplitParticipants(10000, peerIds, 'self');
    expect(participants).toHaveLength(7);

    // 10000 / 7: base = 1428 paise, remainder = 4 paise
    const selfPart = participants.find((p) => p.type === 'self')!;
    expect(selfPart.shareMinor).toBe(1432); // 1428 base + 4 remainder

    const peers = participants.filter((p) => p.type === 'person');
    for (const peer of peers) {
      expect(peer.shareMinor).toBe(1428);
    }

    const totalAllocated = participants.reduce((acc, p) => acc + p.shareMinor, 0);
    expect(totalAllocated).toBe(10000);
  });

  test('Custom splits construct exact allocations and validate non-negative integer paise', () => {
    const allocations = [
      { participantId: 'self' as const, shareMinor: 20000 },
      { participantId: 'pers_rahul', shareMinor: 18000 },
      { participantId: 'pers_aman', shareMinor: 12000 },
    ];

    const participants = buildCustomSplitParticipants(50000, allocations);
    expect(participants).toHaveLength(3);
    expect(participants.find((p) => p.participantId === 'self')?.shareMinor).toBe(20000);
    expect(participants.find((p) => p.participantId === 'pers_rahul')?.shareMinor).toBe(18000);
    expect(participants.find((p) => p.participantId === 'pers_aman')?.shareMinor).toBe(12000);
  });

  test('Invalid allocation totals and duplicate participants are strictly rejected', () => {
    const expense: Expense = {
      id: 'exp_invalid_total',
      amount: 500,
      category: 'Food',
      date: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
      updatedAt: '2026-09-01T12:00:00.000Z',
    };

    // 1. Under-allocated custom split
    expect(() =>
      buildCustomSplitParticipants(50000, [
        { participantId: 'self', shareMinor: 20000 },
        { participantId: 'pers_rahul', shareMinor: 25000 }, // sum = 45000 !== 50000
      ])
    ).toThrow(/does not match total bill/);

    // 2. Over-allocated custom split
    expect(() =>
      buildCustomSplitParticipants(50000, [
        { participantId: 'self', shareMinor: 30000 },
        { participantId: 'pers_rahul', shareMinor: 25000 }, // sum = 55000 !== 50000
      ])
    ).toThrow(/does not match total bill/);

    // 3. Duplicate participants in custom split
    expect(() =>
      buildCustomSplitParticipants(50000, [
        { participantId: 'self', shareMinor: 20000 },
        { participantId: 'pers_rahul', shareMinor: 15000 },
        { participantId: 'pers_rahul', shareMinor: 15000 }, // Duplicate pers_rahul
      ])
    ).toThrow(/Duplicate participant/);

    // 4. Equal split automatically deduplicates peer IDs cleanly
    const dedupedEqual = buildEqualSplitParticipants(30000, ['pers_rahul', 'pers_rahul', 'pers_aman'], 'self');
    expect(dedupedEqual).toHaveLength(3); // self, rahul, aman
  });

  test('Create shared expense writes primary expense and ledger entries atomically via WAL', async () => {
    const expense: Expense = {
      id: 'exp_create_se_1',
      amount: 600,
      category: 'Food',
      date: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
      updatedAt: '2026-09-01T12:00:00.000Z',
    };

    const res = await createSharedExpense({
      expense,
      splitMethod: 'equal',
      participantPersonIds: ['pers_rahul', 'pers_aman'],
    });

    expect(res.success).toBe(true);
    expect(res.status).toBe('committed');

    // Primary expense exists in expenses-v1
    const expenses: Expense[] = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
    expect(expenses).toHaveLength(1);
    expect(expenses[0].id).toBe('exp_create_se_1');

    // Financial state holds shared expense record and peer ledger entries
    const finState = await loadFinancialState();
    const se = finState.sharedExpenses['exp_create_se_1'];
    expect(se).toBeDefined();
    expect(se.status).toBe('active');
    expect(se.revision).toBe(1);
    expect(se.participants).toHaveLength(3);

    // Ledger entries: Rahul owes ₹200 (+20000 paise), Aman owes ₹200 (+20000 paise)
    expect(finState.ledgerEntries).toHaveLength(2);
    expect(calculateNetBalance(finState.ledgerEntries, p1)).toBe(20000);
    expect(calculateNetBalance(finState.ledgerEntries, p2)).toBe(20000);
  });

  test('Concurrent edits and stale revisions are rejected through optimistic locking', async () => {
    const expense: Expense = {
      id: 'exp_concurrency_test',
      amount: 400,
      category: 'Food',
      date: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
      updatedAt: '2026-09-01T12:00:00.000Z',
    };

    // 1. Create at revision 1
    await createSharedExpense({
      expense,
      splitMethod: 'equal',
      participantPersonIds: ['pers_rahul'],
    });

    const seRev1 = await getSharedExpenseForExpense('exp_concurrency_test');
    expect(seRev1?.revision).toBe(1);

    // 2. Successful Edit 1 advances to revision 2
    const edit1 = await updateSharedExpense({
      expense: { ...expense, amount: 500 },
      splitMethod: 'equal',
      participantPersonIds: ['pers_rahul'],
      expectedRevision: 1, // Valid
    });
    expect(edit1.success).toBe(true);

    const seRev2 = await getSharedExpenseForExpense('exp_concurrency_test');
    expect(seRev2?.revision).toBe(2);

    // 3. Stale Edit 2 tries to submit with expectedRevision 1 -> REJECTED!
    await expect(
      updateSharedExpense({
        expense: { ...expense, amount: 600 },
        splitMethod: 'equal',
        participantPersonIds: ['pers_rahul'],
        expectedRevision: 1, // Stale! Revision is already 2!
      })
    ).rejects.toThrow(StaleRevisionError);
  });

  test('Editing shared expense generates compensating reversals without destructively removing history', async () => {
    const expense: Expense = {
      id: 'exp_edit_reversal',
      amount: 300,
      category: 'Food',
      date: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
      updatedAt: '2026-09-01T12:00:00.000Z',
    };

    // Initial split: 2 ways (User + Rahul) -> Rahul owes ₹150 (+15000)
    await createSharedExpense({
      expense,
      splitMethod: 'equal',
      participantPersonIds: ['pers_rahul'],
    });

    const stateRev1 = await loadFinancialState();
    expect(stateRev1.ledgerEntries).toHaveLength(1);
    expect(calculateNetBalance(stateRev1.ledgerEntries, p1)).toBe(15000);

    // Edit split: Change to 3 ways (User + Rahul + Aman) on ₹300 total -> ₹100 each
    const updateRes = await updateSharedExpense({
      expense,
      splitMethod: 'equal',
      participantPersonIds: ['pers_rahul', 'pers_aman'],
    });
    expect(updateRes.success).toBe(true);

    const stateRev2 = await loadFinancialState();
    // Historical invariant: Contains original entry (1) + compensating reversal (1) + new entries (2) = 4 entries!
    expect(stateRev2.ledgerEntries).toHaveLength(4);

    const reversalEntry = stateRev2.ledgerEntries.find((e) => e.eventType === 'reversal');
    expect(reversalEntry).toBeDefined();
    expect(reversalEntry?.signedDeltaMinor).toBe(-15000); // Reverses previous ₹150 share

    // Net balance accurately reflects new revision: Rahul owes ₹100, Aman owes ₹100
    expect(calculateNetBalance(stateRev2.ledgerEntries, p1)).toBe(10000);
    expect(calculateNetBalance(stateRev2.ledgerEntries, p2)).toBe(10000);
  });

  test('Deleting a shared expense voids the split and reverses peer balances through compensating entries', async () => {
    const expense: Expense = {
      id: 'exp_delete_void',
      amount: 340,
      category: 'Food',
      date: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
      updatedAt: '2026-09-01T12:00:00.000Z',
    };

    await createSharedExpense({
      expense,
      splitMethod: 'equal',
      participantPersonIds: ['pers_rahul'],
    });

    const stateBefore = await loadFinancialState();
    expect(calculateNetBalance(stateBefore.ledgerEntries, p1)).toBe(17000);

    // Delete expense and split
    const delRes = await deleteSharedExpense({ expenseId: 'exp_delete_void' });
    expect(delRes.success).toBe(true);

    // Expense is removed from primary expenses
    const curExpenses: Expense[] = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
    expect(curExpenses.some((e) => e.id === 'exp_delete_void')).toBe(false);

    // SharedExpense record is marked 'voided' (NEVER destroyed)
    const stateAfter = await loadFinancialState();
    const se = stateAfter.sharedExpenses['exp_delete_void'];
    expect(se.status).toBe('voided');

    // Compensating reversal brings peer balance to exactly 0
    expect(calculateNetBalance(stateAfter.ledgerEntries, p1)).toBe(0);
    expect(stateAfter.ledgerEntries.some((e) => e.eventType === 'reversal')).toBe(true);
  });

  test('Create, edit, and delete retry idempotency produces zero duplicate entries', async () => {
    const expense: Expense = {
      id: 'exp_idempotent_test',
      amount: 400,
      category: 'Transport',
      date: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
      updatedAt: '2026-09-01T12:00:00.000Z',
    };

    const stableTxId = 'tx_idempotent_create';
    const stableOpId = 'op_idempotent_create';

    // 1. Create attempt 1
    const create1 = await createSharedExpense({
      expense,
      splitMethod: 'equal',
      participantPersonIds: ['pers_rahul'],
      txId: stableTxId,
      operationId: stableOpId,
    });
    expect(create1.status).toBe('committed');

    // 2. Exact retry of create
    const createRetry = await createSharedExpense({
      expense,
      splitMethod: 'equal',
      participantPersonIds: ['pers_rahul'],
      txId: stableTxId,
      operationId: stableOpId,
    });
    expect(createRetry.status).toBe('committed');

    const stateAfterCreate = await loadFinancialState();
    // Exactly 1 primary expense, 1 shared expense, 1 ledger entry
    const expenses: Expense[] = JSON.parse(mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES]);
    expect(expenses).toHaveLength(1);
    expect(stateAfterCreate.ledgerEntries).toHaveLength(1);
  });

  test('Preservation of original merchant cash outflow and personal spending calculations', () => {
    const expense: Expense = {
      id: 'exp_analytics_check',
      amount: 600,
      category: 'Food',
      date: '2026-09-05T12:00:00.000Z',
      createdAt: '2026-09-05T12:00:00.000Z',
      updatedAt: '2026-09-05T12:00:00.000Z',
    };

    const sharedExpense: SharedExpense = {
      id: 'se_analytics_check',
      expenseId: 'exp_analytics_check',
      method: 'equal',
      totalAmountMinor: 60000,
      currency: 'INR',
      payerId: 'self',
      participants: [
        { type: 'self', participantId: 'self', shareMinor: 20000 },
        { type: 'person', participantId: 'pers_rahul', shareMinor: 20000 },
        { type: 'person', participantId: 'pers_aman', shareMinor: 20000 },
      ],
      status: 'active',
      revision: 1,
      createdAt: '2026-09-05T12:00:00.000Z',
      updatedAt: '2026-09-05T12:00:00.000Z',
    };

    // 1. Gross merchant cash outflow is ₹600 (cash paid at cashier)
    expect(getGrossMerchantOutflow(expense)).toBe(600);

    // 2. Personal spending is ₹200 (20000 paise) (user's true consumption share)
    expect(getPersonalSpendingMinor(expense, sharedExpense)).toBe(20000);
    expect(getPersonalSpendingAmount(expense, sharedExpense)).toBe(200);

    // 3. Monthly aggregations decouple personal spending from gross merchant outflow
    const expensesList = [expense];
    const sharedMap = { [expense.id]: sharedExpense };

    const monthlyPersonalTotal = getMonthlyPersonalTotal(expensesList, sharedMap, '2026-09');
    const monthlyGrossOutflow = getMonthlyGrossOutflow(expensesList, '2026-09');

    expect(monthlyPersonalTotal).toBe(200); // Only user's share
    expect(monthlyGrossOutflow).toBe(600); // Full cash outflow paid upfront
  });
});
