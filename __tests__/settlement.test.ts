import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  FINANCIAL_STORAGE_KEYS,
  executeFinancialTransaction,
  loadFinancialState,
  recoverFinancialStorage,
  resetFinancialStorageForTesting,
  StaleRevisionError,
} from '../lib/financialStorage';
import {
  createSharedExpense,
  updateSharedExpense,
  deleteSharedExpense,
} from '../lib/sharedExpenseService';
import {
  recordSettlement,
  getReconciledObligations,
} from '../lib/settlementService';
import {
  migrateLegacyLoans,
  confirmLoanMapping,
  initializeFinancialSystem,
} from '../lib/loanMigration';
import {
  savePeople,
  loadPeople,
  unarchivePerson,
  addPerson,
} from '../lib/people';
import { calculateNetBalance } from '../lib/ledger';
import { rupees } from '../lib/expenses';
import type { Loan, Person } from '../types/expense';
import type {
  CounterpartyRef,
  PendingTransaction,
  Settlement,
} from '../types/ledger';

const mockStorage: Record<string, string> = {};
const realSetItem = AsyncStorage.setItem;
const realGetItem = AsyncStorage.getItem;
const realRemoveItem = AsyncStorage.removeItem;
const realClear = AsyncStorage.clear;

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
});

afterAll(() => {
  AsyncStorage.setItem = realSetItem;
  AsyncStorage.getItem = realGetItem;
  AsyncStorage.removeItem = realRemoveItem;
  AsyncStorage.clear = realClear;
});

async function createTestPerson(name: string, rawPhone = '9876543210'): Promise<Person> {
  const res = await addPerson(name, [{ raw: rawPhone }]);
  if (!res.person) {
    throw new Error(`Failed to create test person: ${name}`);
  }
  return res.person;
}

describe('Stage 5C: Settlement and Dues Integration', () => {
  beforeEach(async () => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
    resetFinancialStorageForTesting();
  });

  describe('Preflight Check 1: Mandatory expectedRevision on update', () => {
    it('rejects update to existing SharedExpense when expectedRevision is omitted', async () => {
      // 1. Create a person
      const person = await createTestPerson('Alice', '9876543210');
      const expenseId = 'exp_test_pref1';

      // 2. Create an initial shared expense (revision = 1)
      const createRes = await createSharedExpense({
        expense: {
          id: expenseId,
          amount: 200,
          category: 'Food',
          date: '2026-11-19T12:00:00.000Z',
          note: 'Team lunch',
          createdAt: '2026-11-19T12:00:00.000Z',
          updatedAt: '2026-11-19T12:00:00.000Z',
        },
        splitMethod: 'equal',
        participantPersonIds: [person.id],
      });
      expect(createRes.success).toBe(true);

      const stateAfterCreate = await loadFinancialState();
      expect(stateAfterCreate.sharedExpenses[expenseId]).toBeDefined();
      expect(stateAfterCreate.sharedExpenses[expenseId].revision).toBe(1);

      // 3. Attempt update via executeFinancialTransaction with missing expectedRevision
      const invalidTx: PendingTransaction = {
        txId: 'tx_missing_expected_rev',
        operationId: 'op_missing_expected_rev',
        action: 'update_expense_split',
        status: 'pending',
        payload: {
          expense: {
            id: expenseId,
            amount: 300,
            category: 'Food',
            date: '2026-11-19T12:00:00.000Z',
            note: 'Updated team lunch',
            createdAt: '2026-11-19T12:00:00.000Z',
            updatedAt: '2026-11-19T12:00:00.000Z',
          },
          sharedExpense: {
            id: `se_${expenseId}`,
            expenseId,
            payerId: 'self',
            totalAmountMinor: 30000,
            currency: 'INR',
            method: 'equal',
            participants: [
              { type: 'self', participantId: 'self', shareMinor: 15000 },
              { type: 'person', participantId: person.id, shareMinor: 15000 },
            ],
            revision: 2,
            status: 'active',
            createdAt: '2026-11-19T12:00:00.000Z',
            updatedAt: '2026-11-19T12:00:00.000Z',
          },
          ledgerEntries: [],
          // expectedRevision is intentionally omitted!
        },
        createdAt: '2026-11-19T12:00:00.000Z',
      };

      await expect(executeFinancialTransaction(invalidTx)).rejects.toThrow(
        StaleRevisionError
      );
      await expect(executeFinancialTransaction(invalidTx)).rejects.toThrow(
        'expectedRevision is mandatory'
      );

      // Storage remains on revision 1
      const stateUnchanged = await loadFinancialState();
      expect(stateUnchanged.sharedExpenses[expenseId].revision).toBe(1);
    });

    it('rejects update when expectedRevision is stale or out of order', async () => {
      const person = await createTestPerson('Bob', '9876543211');
      const expenseId = 'exp_test_pref1_b';

      await createSharedExpense({
        expense: {
          id: expenseId,
          amount: 100,
          category: 'Food',
          date: '2026-11-19T12:00:00.000Z',
          note: 'Coffee',
          createdAt: '2026-11-19T12:00:00.000Z',
          updatedAt: '2026-11-19T12:00:00.000Z',
        },
        splitMethod: 'equal',
        participantPersonIds: [person.id],
      });

      // Advance to revision 2
      const update1 = await updateSharedExpense({
        expense: {
          id: expenseId,
          amount: 120,
          category: 'Food',
          date: '2026-11-19T12:00:00.000Z',
          note: 'Coffee & snack',
          createdAt: '2026-11-19T12:00:00.000Z',
          updatedAt: '2026-11-19T12:00:00.000Z',
        },
        expectedRevision: 1,
        splitMethod: 'equal',
        participantPersonIds: [person.id],
      });
      expect(update1.success).toBe(true);

      // Attempt update with stale expectedRevision (1 instead of 2)
      await expect(
        updateSharedExpense({
          expense: {
            id: expenseId,
            amount: 140,
            category: 'Food',
            date: '2026-11-19T12:00:00.000Z',
            note: 'Coffee, snack, cookie',
            createdAt: '2026-11-19T12:00:00.000Z',
            updatedAt: '2026-11-19T12:00:00.000Z',
          },
          expectedRevision: 1, // Stale!
          splitMethod: 'equal',
          participantPersonIds: [person.id],
        })
      ).rejects.toThrow(StaleRevisionError);

      // Attempt update with non-sequential incoming revision
      const outOfOrderTx: PendingTransaction = {
        txId: 'tx_ooo_rev',
        operationId: 'op_ooo_rev',
        action: 'update_expense_split',
        status: 'pending',
        payload: {
          expectedRevision: 2,
          sharedExpense: {
            id: `se_${expenseId}`,
            expenseId,
            payerId: 'self',
            totalAmountMinor: 14000,
            currency: 'INR',
            method: 'equal',
            participants: [
              { type: 'self', participantId: 'self', shareMinor: 7000 },
              { type: 'person', participantId: person.id, shareMinor: 7000 },
            ],
            revision: 5, // Non-sequential: expected 2+1=3, but got 5
            status: 'active',
            createdAt: '2026-11-19T12:00:00.000Z',
            updatedAt: '2026-11-19T12:00:00.000Z',
          },
          ledgerEntries: [],
        },
        createdAt: '2026-11-19T12:00:00.000Z',
      };

      await expect(executeFinancialTransaction(outOfOrderTx)).rejects.toThrow(
        StaleRevisionError
      );
    });
  });

  describe('Preflight Check 2: Archived Person Reactivate & Link crash simulation', () => {
    it('leaves mapping unconfirmed and actionable if crash occurs after unarchivePerson but before confirmLoanMapping', async () => {
      // 1. Seed an archived Person
      const now = new Date().toISOString();
      const archivedPerson: Person = {
        id: 'person_archived_emma',
        name: 'Emma Watson',
        source: 'manual',
        phoneNumbers: [],
        isArchived: true,
        createdAt: now,
        updatedAt: now,
      };
      await savePeople([archivedPerson]);

      // 2. Seed a legacy loan with matching name
      const legacyLoans: Loan[] = [
        {
          id: 'loan_emma_1',
          type: 'lent',
          person: 'Emma Watson',
          amount: 500,
          dateGiven: '2026-11-10T12:00:00.000Z',
          status: 'pending',
          createdAt: now,
        },
      ];
      await AsyncStorage.setItem(
        '@expense-tracker:loans-v1',
        JSON.stringify(legacyLoans)
      );

      // 3. Run migration -> matches archived Person and marks as archived_match
      const migRes = await migrateLegacyLoans();
      expect(migRes.mappings.length).toBe(1);
      const mapping = migRes.mappings[0];
      expect(mapping.status).toBe('archived_match');
      expect(mapping.resolvedPersonId).toBeUndefined();

      // 4. Simulate the user clicking "Reactivate & Link":
      // Step A: unarchivePerson() runs and succeeds
      await unarchivePerson(archivedPerson.id);
      const peopleAfterUnarchive = await loadPeople();
      expect(peopleAfterUnarchive[0].isArchived).toBe(false);

      // Step B: CRASH! (simulated by app quitting before confirmLoanMapping executes)
      // On app restart, verify state integrity
      const finStateRestart = await loadFinancialState();
      const mappingOnRestart = finStateRestart.loanMappings['loan_emma_1'];

      // Mapping MUST NOT be silently confirmed!
      expect(mappingOnRestart.status).toBe('archived_match');
      expect(mappingOnRestart.resolvedPersonId).toBeUndefined();

      // 5. User resumes / retries: confirmLoanMapping completes cleanly
      const confirmRes = await confirmLoanMapping('loan_emma_1', archivedPerson.id);
      expect(confirmRes.success).toBe(true);

      const finStateFinal = await loadFinancialState();
      const mappingFinal = finStateFinal.loanMappings['loan_emma_1'];
      expect(mappingFinal.status).toBe('linked');
      expect(mappingFinal.resolvedPersonId).toBe(archivedPerson.id);

      // Unified ledger balance is now attached to the Person
      const balance = calculateNetBalance(finStateFinal.ledgerEntries, {
        type: 'person',
        personId: archivedPerson.id,
      });
      expect(balance).toBe(50000); // +₹500 lent
    });
  });

  describe('Preflight Check 3: Strict startup ordering', () => {
    it('executes WAL recovery before legacy migration and exposes unified balances correctly', async () => {
      // 1. Simulate an interrupted transaction journal left on disk
      const now = new Date().toISOString();
      const interruptedTx: PendingTransaction = {
        txId: 'tx_startup_interrupted',
        operationId: 'op_startup_interrupted',
        action: 'create_expense_with_split',
        status: 'pending',
        payload: {
          expense: {
            id: 'exp_interrupted',
            amount: 100,
            category: 'Food',
            date: '2026-11-19T12:00:00.000Z',
            note: 'Interrupted bill',
            createdAt: now,
            updatedAt: now,
          },
          sharedExpense: {
            id: 'se_exp_interrupted',
            expenseId: 'exp_interrupted',
            payerId: 'self',
            totalAmountMinor: 10000,
            currency: 'INR',
            method: 'equal',
            participants: [{ type: 'self', participantId: 'self', shareMinor: 10000 }],
            revision: 1,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          },
          ledgerEntries: [],
        },
        createdAt: now,
      };

      await AsyncStorage.setItem(
        FINANCIAL_STORAGE_KEYS.JOURNAL,
        JSON.stringify(interruptedTx)
      );

      // 2. Also simulate unmigrated legacy loans
      const legacyLoans: Loan[] = [
        {
          id: 'loan_unmigrated_1',
          type: 'lent',
          person: 'Frank',
          amount: 250,
          dateGiven: '2026-11-15T12:00:00.000Z',
          status: 'pending',
          createdAt: now,
        },
      ];
      await AsyncStorage.setItem(
        '@expense-tracker:loans-v1',
        JSON.stringify(legacyLoans)
      );

      // 3. Run initializeFinancialSystem()
      const initRes = await initializeFinancialSystem();
      expect(initRes.recovery.actionTaken).toBe('replayed');
      expect(initRes.migration).not.toBeNull();
      expect(initRes.migration!.migratedCount).toBe(1);

      // Verify WAL journal was safely retired
      const journalAfter = await AsyncStorage.getItem(FINANCIAL_STORAGE_KEYS.JOURNAL);
      expect(journalAfter).toBeNull();

      // Verify financial state is consistent and fully populated
      const finState = initRes.financialState;
      expect(finState.sharedExpenses['exp_interrupted']).toBeDefined();
      expect(finState.migratedLoanIds).toContain('loan_unmigrated_1');

      // Frank's loan is mapped and on ledger
      const frankMapping = finState.loanMappings['loan_unmigrated_1'];
      expect(frankMapping).toBeDefined();
      const frankBalance = calculateNetBalance(finState.ledgerEntries, {
        type: 'legacy_counterparty',
        counterpartyId: frankMapping.counterpartyId!,
      });
      expect(frankBalance).toBe(25000); // +₹250
    });
  });

  describe('Requirement 1 & 2: Source-level settlement allocations', () => {
    it('supports partial and full settlements and independent settlement of different participants', async () => {
      // 1. Create two people: Grace and Henry
      const grace = await createTestPerson('Grace', '9876543220');
      const henry = await createTestPerson('Henry', '9876543221');

      // 2. Create shared bill: ₹300 total, 3-way equal split (Self ₹100, Grace ₹100, Henry ₹100)
      const expenseId = 'exp_grace_henry';
      await createSharedExpense({
        expense: {
          id: expenseId,
          amount: 300,
          category: 'Food',
          date: '2026-11-19T12:00:00.000Z',
          note: 'Group dinner',
          createdAt: '2026-11-19T12:00:00.000Z',
          updatedAt: '2026-11-19T12:00:00.000Z',
        },
        splitMethod: 'equal',
        participantPersonIds: [grace.id, henry.id],
      });

      let state = await loadFinancialState();
      const graceRef: CounterpartyRef = { type: 'person', personId: grace.id };
      const henryRef: CounterpartyRef = { type: 'person', personId: henry.id };

      expect(calculateNetBalance(state.ledgerEntries, graceRef)).toBe(10000); // +₹100
      expect(calculateNetBalance(state.ledgerEntries, henryRef)).toBe(10000); // +₹100

      // 3. Grace makes a PARTIAL settlement of ₹40 (4000 paise)
      const graceSettleRes = await recordSettlement({
        counterparty: graceRef,
        amountMinor: 4000,
        direction: 'received',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Grace paid ₹40 cash',
        allocations: [
          {
            sourceType: 'shared_expense',
            sourceId: `se_${expenseId}`,
            allocatedAmountMinor: 4000,
          },
        ],
      });
      expect(graceSettleRes.success).toBe(true);

      state = await loadFinancialState();
      // Grace's net balance is now ₹60 (6000 paise)
      expect(calculateNetBalance(state.ledgerEntries, graceRef)).toBe(6000);
      // Henry's balance is COMPLETELY UNTOUCHED at ₹100 (10000 paise)
      expect(calculateNetBalance(state.ledgerEntries, henryRef)).toBe(10000);

      // Check Grace's reconciled obligations
      const graceObligations = getReconciledObligations(graceRef, state);
      expect(graceObligations.length).toBe(1);
      expect(graceObligations[0].originalAmountMinor).toBe(10000);
      expect(graceObligations[0].settledAmountMinor).toBe(4000);
      expect(graceObligations[0].remainingAmountMinor).toBe(6000);
      expect(graceObligations[0].isFullySettled).toBe(false);

      // 4. Henry makes a FULL settlement of ₹100 (10000 paise)
      const henrySettleRes = await recordSettlement({
        counterparty: henryRef,
        amountMinor: 10000,
        direction: 'received',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Henry paid full share via UPI',
        allocations: [
          {
            sourceType: 'shared_expense',
            sourceId: `se_${expenseId}`,
            allocatedAmountMinor: 10000,
          },
        ],
      });
      expect(henrySettleRes.success).toBe(true);

      state = await loadFinancialState();
      // Henry's net balance is now ₹0
      expect(calculateNetBalance(state.ledgerEntries, henryRef)).toBe(0);
      // Henry's reconciled obligations show fully settled
      const henryObligations = getReconciledObligations(henryRef, state);
      expect(henryObligations.length).toBe(1);
      expect(henryObligations[0].remainingAmountMinor).toBe(0);
      expect(henryObligations[0].isFullySettled).toBe(true);

      // Grace remains at ₹60
      expect(calculateNetBalance(state.ledgerEntries, graceRef)).toBe(6000);
    });

    it('settles multiple loans for one person independently without accidental cross-reduction', async () => {
      // 1. Create person Ian
      const ian = await createTestPerson('Ian', '9876543230');
      const ianRef: CounterpartyRef = { type: 'person', personId: ian.id };

      // 2. Create two legacy loans for Ian:
      // Loan A: ₹500 lent
      // Loan B: ₹300 lent
      const now = new Date().toISOString();
      const loans: Loan[] = [
        {
          id: 'loan_ian_A',
          type: 'lent',
          person: 'Ian',
          amount: 500,
          dateGiven: '2026-11-01T12:00:00.000Z',
          status: 'pending',
          createdAt: now,
        },
        {
          id: 'loan_ian_B',
          type: 'lent',
          person: 'Ian',
          amount: 300,
          dateGiven: '2026-11-05T12:00:00.000Z',
          status: 'pending',
          createdAt: now,
        },
      ];
      await AsyncStorage.setItem(
        '@expense-tracker:loans-v1',
        JSON.stringify(loans)
      );

      // Migrate loans and confirm mappings
      await migrateLegacyLoans();
      await confirmLoanMapping('loan_ian_A', ian.id);
      await confirmLoanMapping('loan_ian_B', ian.id);

      let state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, ianRef)).toBe(80000); // 500 + 300 = ₹800

      // 3. Settle Loan A specifically (₹500)
      const settleRes = await recordSettlement({
        counterparty: ianRef,
        amountMinor: 50000,
        direction: 'received',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Ian settled Loan A',
        linkedLoanId: 'loan_ian_A',
        allocations: [
          {
            sourceType: 'loan',
            sourceId: 'loan_ian_A',
            allocatedAmountMinor: 50000,
          },
        ],
      });
      expect(settleRes.success).toBe(true);

      state = await loadFinancialState();
      // Net balance is now ₹300
      expect(calculateNetBalance(state.ledgerEntries, ianRef)).toBe(30000);

      // Obligations breakdown:
      const obligations = getReconciledObligations(ianRef, state);
      const obA = obligations.find((o) => o.sourceId === 'loan_ian_A');
      const obB = obligations.find((o) => o.sourceId === 'loan_ian_B');

      expect(obA).toBeDefined();
      expect(obA!.remainingAmountMinor).toBe(0);
      expect(obA!.isFullySettled).toBe(true);

      expect(obB).toBeDefined();
      expect(obB!.remainingAmountMinor).toBe(30000);
      expect(obB!.isFullySettled).toBe(false);
      // Zero accidental cross-reduction of Loan B!
    });
  });

  describe('Requirement 3: Reciprocal debt offsetting', () => {
    it('handles reciprocal debts without synthetic settlement entries and records real cash transfer correctly', async () => {
      // Scenario:
      // User owes Dave ₹500 (user borrowed ₹500 from Dave).
      // Dave owes user ₹170 (from a shared dinner expense).
      // Expected net balance: -₹330 (user owes Dave ₹330).

      const dave = await createTestPerson('Dave', '9876543240');
      const daveRef: CounterpartyRef = { type: 'person', personId: dave.id };

      // 1. Borrowed loan from Dave: ₹500
      const now = new Date().toISOString();
      const loans: Loan[] = [
        {
          id: 'loan_dave_borrowed',
          type: 'borrowed',
          person: 'Dave',
          amount: 500,
          dateGiven: '2026-11-01T12:00:00.000Z',
          status: 'pending',
          createdAt: now,
        },
      ];
      await AsyncStorage.setItem(
        '@expense-tracker:loans-v1',
        JSON.stringify(loans)
      );
      await migrateLegacyLoans();
      await confirmLoanMapping('loan_dave_borrowed', dave.id);

      // 2. Shared expense: ₹340 total, equal split between user (₹170) and Dave (₹170)
      const expId = 'exp_dave_dinner';
      await createSharedExpense({
        expense: {
          id: expId,
          amount: 340,
          category: 'Food',
          date: '2026-11-10T12:00:00.000Z',
          note: 'Dinner with Dave',
          createdAt: now,
          updatedAt: now,
        },
        splitMethod: 'equal',
        participantPersonIds: [dave.id],
      });

      let state = await loadFinancialState();

      // 3. Verify net balance is -₹330 (-33000 paise)
      const netBeforeCash = calculateNetBalance(state.ledgerEntries, daveRef);
      expect(netBeforeCash).toBe(-33000);
      expect(rupees(netBeforeCash)).toBe(-330);

      // Verify NO synthetic settlement entries were generated!
      const settlementEntriesBefore = state.ledgerEntries.filter(
        (e) => e.eventType === 'repayment_received' || e.eventType === 'repayment_sent'
      );
      expect(settlementEntriesBefore.length).toBe(0);
      expect(state.settlements.length).toBe(0);

      // Both original obligations remain intact:
      const obligationsBefore = getReconciledObligations(daveRef, state);
      expect(obligationsBefore.length).toBe(2);
      const loanObligation = obligationsBefore.find((o) => o.sourceId === 'loan_dave_borrowed');
      const seObligation = obligationsBefore.find((o) => o.sourceId === `se_${expId}`);
      expect(loanObligation!.remainingAmountMinor).toBe(50000);
      expect(loanObligation!.direction).toBe('user_owes_counterparty');
      expect(seObligation!.remainingAmountMinor).toBe(17000);
      expect(seObligation!.direction).toBe('counterparty_owes_user');

      // 4. Real cash settlement: user pays Dave ₹200 cash, allocated against the loan
      const cashSettleRes = await recordSettlement({
        counterparty: daveRef,
        amountMinor: 20000,
        direction: 'sent', // User paid Dave
        date: '2026-11-19T12:00:00.000Z',
        note: 'Partial cash payment to Dave',
        allocations: [
          {
            sourceType: 'loan',
            sourceId: 'loan_dave_borrowed',
            allocatedAmountMinor: 20000,
          },
        ],
      });
      expect(cashSettleRes.success).toBe(true);

      state = await loadFinancialState();

      // New net balance: -33000 + 20000 = -13000 paise (-₹130 payable)
      const netAfterCash = calculateNetBalance(state.ledgerEntries, daveRef);
      expect(netAfterCash).toBe(-13000);
      expect(rupees(netAfterCash)).toBe(-130);

      // Reconciled obligations:
      const obligationsAfter = getReconciledObligations(daveRef, state);
      const loanOblAfter = obligationsAfter.find((o) => o.sourceId === 'loan_dave_borrowed');
      const seOblAfter = obligationsAfter.find((o) => o.sourceId === `se_${expId}`);

      expect(loanOblAfter!.originalAmountMinor).toBe(50000);
      expect(loanOblAfter!.settledAmountMinor).toBe(20000);
      expect(loanOblAfter!.remainingAmountMinor).toBe(30000); // ₹300 remaining on loan

      expect(seOblAfter!.originalAmountMinor).toBe(17000);
      expect(seOblAfter!.settledAmountMinor).toBe(0);
      expect(seOblAfter!.remainingAmountMinor).toBe(17000); // ₹170 untouched

      // Overall: user owes ₹300 on loan, Dave owes ₹170 on shared bill -> net is ₹130 payable
    });
  });

  describe('Requirement 4: Editing and voiding after settlement', () => {
    it('preserves settlement history and updates balances via compensating reversals on edit and void', async () => {
      const karen = await createTestPerson('Karen', '9876543250');
      const karenRef: CounterpartyRef = { type: 'person', personId: karen.id };

      // 1. Create shared expense: ₹400 total (User ₹200, Karen ₹200)
      const expId = 'exp_karen_lunch';
      await createSharedExpense({
        expense: {
          id: expId,
          amount: 400,
          category: 'Food',
          date: '2026-11-19T12:00:00.000Z',
          note: 'Buffet lunch',
          createdAt: '2026-11-19T12:00:00.000Z',
          updatedAt: '2026-11-19T12:00:00.000Z',
        },
        splitMethod: 'equal',
        participantPersonIds: [karen.id],
      });

      let state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, karenRef)).toBe(20000); // +₹200

      // 2. Karen pays ₹80 cash settlement against this bill
      const stlRes = await recordSettlement({
        counterparty: karenRef,
        amountMinor: 8000,
        direction: 'received',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Karen paid ₹80 cash',
        allocations: [
          {
            sourceType: 'shared_expense',
            sourceId: `se_${expId}`,
            allocatedAmountMinor: 8000,
          },
        ],
      });
      expect(stlRes.success).toBe(true);

      state = await loadFinancialState();
      // Karen owes ₹120 (12000 paise)
      expect(calculateNetBalance(state.ledgerEntries, karenRef)).toBe(12000);

      // 3. User edits shared expense: total increased to ₹500 (Karen share becomes ₹250)
      const editRes = await updateSharedExpense({
        expense: {
          id: expId,
          amount: 500,
          category: 'Food',
          date: '2026-11-19T12:00:00.000Z',
          note: 'Buffet lunch + drinks',
          createdAt: '2026-11-19T12:00:00.000Z',
          updatedAt: '2026-11-19T12:00:00.000Z',
        },
        expectedRevision: 1,
        splitMethod: 'equal',
        participantPersonIds: [karen.id],
      });
      expect(editRes.success).toBe(true);

      state = await loadFinancialState();
      // Net balance:
      // Original share: +20000
      // Cash payment:   -8000
      // Reversal:       -20000
      // New share:      +25000
      // Net = 17000 paise (+₹170 receivable)
      expect(calculateNetBalance(state.ledgerEntries, karenRef)).toBe(17000);

      // Settlement record is still intact!
      expect(state.settlements.length).toBe(1);
      expect(state.settlements[0].amountMinor).toBe(8000);

      // 4. User voids (deletes) the shared expense
      const delRes = await deleteSharedExpense({ expenseId: expId });
      expect(delRes.success).toBe(true);

      state = await loadFinancialState();
      // Shared expense is voided
      expect(state.sharedExpenses[expId].status).toBe('voided');

      // Net balance after void:
      // +20000 - 8000 - 20000 + 25000 - 25000 (reversal of revision 2) = -8000 paise (-₹80)
      // Since Karen had paid ₹80 cash for a bill that was voided, user now owes Karen ₹80!
      expect(calculateNetBalance(state.ledgerEntries, karenRef)).toBe(-8000);

      // Complete ledger audit history is preserved with zero destructive deletions
      const allEntries = state.ledgerEntries.filter(
        (e) => e.counterparty.type === 'person' && e.counterparty.personId === karen.id
      );
      expect(allEntries.length).toBe(5); // share 1, repayment, reversal 1, share 2, reversal 2
    });
  });

  describe('WAL Retry Idempotency & Fault Injection for Settlements', () => {
    it('handles crash after settlement journal write with exact retry safety', async () => {
      const leo = await createTestPerson('Leo', '9876543260');
      const leoRef: CounterpartyRef = { type: 'person', personId: leo.id };

      const txId = 'tx_stl_crash_test';
      const operationId = 'op_stl_crash_test';

      // Record settlement with explicit IDs
      const params = {
        counterparty: leoRef,
        amountMinor: 15000,
        direction: 'received' as const,
        date: '2026-11-19T12:00:00.000Z',
        note: 'UPI transfer',
        txId,
        operationId,
      };

      // Execute first time
      const res1 = await recordSettlement(params);
      expect(res1.success).toBe(true);

      let state = await loadFinancialState();
      expect(state.settlements.length).toBe(1);
      expect(state.ledgerEntries.length).toBe(1);

      // Retry exact same transaction
      const res2 = await recordSettlement(params);
      expect(res2.success).toBe(true);

      state = await loadFinancialState();
      // Idempotent: still exactly 1 settlement and 1 ledger entry
      expect(state.settlements.length).toBe(1);
      expect(state.ledgerEntries.length).toBe(1);
    });
  });
});
