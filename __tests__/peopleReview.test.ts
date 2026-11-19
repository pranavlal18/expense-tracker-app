import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Expense, Loan, Person } from '../types/expense';
import type { CounterpartyRef, LedgerEntry, Settlement, PendingTransaction } from '../types/ledger';
import {
  FINANCIAL_STORAGE_KEYS,
  loadFinancialState,
  recoverFinancialStorage,
  resetFinancialStorageForTesting,
  executeFinancialTransaction,
} from '../lib/financialStorage';
import {
  calculateNetBalance,
  describeNetBalance,
  compareLedgerEntriesChronological,
  getLedgerEntryMonthKey,
  generateLoanOpenedLedgerEntry,
  generateSettlementLedgerEntry,
  generateSharedExpenseLedgerEntries,
} from '../lib/ledger';
import {
  migrateLegacyLoans,
  confirmLoanMapping,
} from '../lib/loanMigration';
import {
  addPerson,
  loadPeople,
  archivePerson,
  unarchivePerson,
} from '../lib/people';
import { createSharedExpense } from '../lib/sharedExpenseService';
import { rupees, minorUnits } from '../lib/expenses';

const mockStorage: Record<string, string> = {};
const realSetItem = AsyncStorage.setItem;
const realGetItem = AsyncStorage.getItem;
const realRemoveItem = AsyncStorage.removeItem;

const LOANS_KEY = '@expense-tracker:loans-v1';
const PEOPLE_KEY = '@expense-tracker:people-v1';
const EXPENSES_KEY = '@expense-tracker:expenses-v1';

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
});

afterAll(() => {
  AsyncStorage.setItem = realSetItem;
  AsyncStorage.getItem = realGetItem;
  AsyncStorage.removeItem = realRemoveItem;
});

beforeEach(() => {
  Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  resetFinancialStorageForTesting();
});

describe('Stage 5B: People and Loan Review', () => {
  test('1. Positive, negative, and zero balances calculated accurately from signed ledger', async () => {
    const personRef: CounterpartyRef = { type: 'person', personId: 'pers_alice' };

    // Case A: Positive balance (Person owes user)
    // User gave a loan of ₹500 to Alice (+50,000 paise)
    const entryLent: LedgerEntry = {
      id: 'ledg_1',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'loan_1',
      amountMinor: 50000,
      signedDeltaMinor: 50000,
      operationId: 'op_1',
      idempotencyKey: 'loan:1',
      effectiveDate: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    const positiveBal = calculateNetBalance([entryLent], personRef);
    expect(positiveBal).toBe(50000);
    const descPos = describeNetBalance(positiveBal);
    expect(descPos.type).toBe('receivable');
    expect(descPos.label).toBe('Owes you');
    expect(descPos.amountRupees).toBe(500);

    // Case B: Negative balance (User owes person)
    // User took a loan of ₹300 from Alice (-30,000 paise)
    const entryBorrowed: LedgerEntry = {
      id: 'ledg_2',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'loan_2',
      amountMinor: 30000,
      signedDeltaMinor: -30000,
      operationId: 'op_2',
      idempotencyKey: 'loan:2',
      effectiveDate: '2026-09-02T12:00:00.000Z',
      createdAt: '2026-09-02T12:00:00.000Z',
    };

    const negativeBal = calculateNetBalance([entryBorrowed], personRef);
    expect(negativeBal).toBe(-30000);
    const descNeg = describeNetBalance(negativeBal);
    expect(descNeg.type).toBe('payable');
    expect(descNeg.label).toBe('You owe');
    expect(descNeg.amountRupees).toBe(300);

    // Case C: Zero balance (Settled)
    // Alice repays the ₹500 lent to her (repayment_received: -50,000 paise)
    const entryRepaid: LedgerEntry = {
      id: 'ledg_3',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'repayment_received',
      sourceType: 'settlement',
      sourceId: 'stl_1',
      amountMinor: 50000,
      signedDeltaMinor: -50000,
      operationId: 'op_3',
      idempotencyKey: 'stl:1',
      effectiveDate: '2026-09-10T12:00:00.000Z',
      createdAt: '2026-09-10T12:00:00.000Z',
    };

    const zeroBal = calculateNetBalance([entryLent, entryRepaid], personRef);
    expect(zeroBal).toBe(0);
    const descZero = describeNetBalance(zeroBal);
    expect(descZero.type).toBe('settled');
    expect(descZero.label).toBe('Settled');
    expect(descZero.amountRupees).toBe(0);
  });

  test('2. Multiple loans belonging to the same person aggregate correctly and settle with source isolation', async () => {
    const personRef: CounterpartyRef = { type: 'person', personId: 'pers_bob' };

    // Loan 1: ₹700 lent
    const loan1Entry: LedgerEntry = {
      id: 'ledg_loan_b1',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'loan_b1',
      amountMinor: 70000,
      signedDeltaMinor: 70000,
      operationId: 'op_b1',
      idempotencyKey: 'loan:b1',
      effectiveDate: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    // Loan 2: ₹300 lent
    const loan2Entry: LedgerEntry = {
      id: 'ledg_loan_b2',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'loan_b2',
      amountMinor: 30000,
      signedDeltaMinor: 30000,
      operationId: 'op_b2',
      idempotencyKey: 'loan:b2',
      effectiveDate: '2026-09-05T12:00:00.000Z',
      createdAt: '2026-09-05T12:00:00.000Z',
    };

    // Initial total balance: ₹700 + ₹300 = ₹1,000 (100,000 paise)
    expect(calculateNetBalance([loan1Entry, loan2Entry], personRef)).toBe(100000);

    // Targeted settlement of Loan 1 specifically
    const settleLoan1: LedgerEntry = {
      id: 'ledg_stl_b1',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'repayment_received',
      sourceType: 'settlement',
      sourceId: 'stl_b1',
      amountMinor: 70000,
      signedDeltaMinor: -70000,
      operationId: 'op_stl_b1',
      idempotencyKey: 'stl:b1',
      effectiveDate: '2026-09-15T12:00:00.000Z',
      createdAt: '2026-09-15T12:00:00.000Z',
    };

    const entriesAfterLoan1Settled = [loan1Entry, loan2Entry, settleLoan1];
    const finalBalance = calculateNetBalance(entriesAfterLoan1Settled, personRef);

    // Remaining balance is exactly Loan 2: ₹300 (30,000 paise)
    expect(finalBalance).toBe(30000);
    expect(rupees(finalBalance)).toBe(300);
  });

  test('3. Shared expenses combined with loans calculate unified net balance correctly', async () => {
    const personRef: CounterpartyRef = { type: 'person', personId: 'pers_charlie' };

    // 1. Loan: User borrowed ₹400 from Charlie (liability: -40,000 paise)
    const loanEntry: LedgerEntry = {
      id: 'ledg_loan_c',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'loan_c',
      amountMinor: 40000,
      signedDeltaMinor: -40000,
      operationId: 'op_loan_c',
      idempotencyKey: 'loan:c',
      effectiveDate: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    // 2. Shared expense: Charlie owes ₹650 for dinner (+65,000 paise)
    const sharedExpenseEntry: LedgerEntry = {
      id: 'ledg_se_c',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se_dinner',
      amountMinor: 65000,
      signedDeltaMinor: 65000,
      operationId: 'op_se_c',
      idempotencyKey: 'se:dinner:charlie:rev1',
      effectiveDate: '2026-09-03T12:00:00.000Z',
      createdAt: '2026-09-03T12:00:00.000Z',
    };

    // Net: -40,000 + 65,000 = +25,000 paise (Charlie owes user net ₹250)
    const netBeforeSettle = calculateNetBalance([loanEntry, sharedExpenseEntry], personRef);
    expect(netBeforeSettle).toBe(25000);
    expect(rupees(netBeforeSettle)).toBe(250);

    // 3. Charlie pays user ₹250 cash to settle
    const repaymentEntry: LedgerEntry = {
      id: 'ledg_stl_c',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'repayment_received',
      sourceType: 'settlement',
      sourceId: 'stl_c',
      amountMinor: 25000,
      signedDeltaMinor: -25000,
      operationId: 'op_stl_c',
      idempotencyKey: 'stl:c',
      effectiveDate: '2026-09-05T12:00:00.000Z',
      createdAt: '2026-09-05T12:00:00.000Z',
    };

    const netAfterSettle = calculateNetBalance(
      [loanEntry, sharedExpenseEntry, repaymentEntry],
      personRef
    );
    expect(netAfterSettle).toBe(0);
  });

  test('4. Proposed and ambiguous counterparties are strictly excluded from confirmed Person balances', async () => {
    // 1. Setup Person in registry
    const addRes = await addPerson('David', [{ raw: '+91 9876543210' }]);
    const davidId = addRes.person!.id;

    // 2. Legacy loan with raw name "David" (will match David as proposed_match)
    const loan: Loan = {
      id: 'loan_david_proposed',
      person: 'David',
      amount: 900,
      type: 'lent',
      status: 'pending',
      dateGiven: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    // 3. Migrate
    const migRes = await migrateLegacyLoans();
    expect(migRes.success).toBe(true);
    expect(migRes.mappings[0].status).toBe('proposed_match');
    expect(migRes.mappings[0].proposedPersonId).toBe(davidId);

    const finState = await loadFinancialState();

    // Invariant: Confirmed Person balance is STRICTLY 0 before explicit confirmation!
    const davidRef: CounterpartyRef = { type: 'person', personId: davidId };
    const confirmedBal = calculateNetBalance(finState.ledgerEntries, davidRef);
    expect(confirmedBal).toBe(0);

    // Provisional balance exists separately under legacy_counterparty
    const provId = migRes.mappings[0].counterpartyId!;
    const provRef: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: provId };
    const provBal = calculateNetBalance(finState.ledgerEntries, provRef);
    expect(provBal).toBe(90000); // ₹900

    // B. Ambiguous counterparty matching (multiple active matches)
    const addRes2 = await addPerson('Aman', [{ raw: '+91 9111111111' }]);
    const addRes3 = await addPerson('Aman', [{ raw: '+91 9222222222' }]);
    const aman1Id = addRes2.person!.id;
    const aman2Id = addRes3.person!.id;

    const loanAman: Loan = {
      id: 'loan_aman_ambiguous',
      person: 'Aman',
      amount: 400,
      type: 'lent',
      status: 'pending',
      dateGiven: '2026-09-02T12:00:00.000Z',
      createdAt: '2026-09-02T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan, loanAman]);

    const migRes2 = await migrateLegacyLoans();
    const amanMapping = migRes2.mappings.find((m) => m.loanId === 'loan_aman_ambiguous');
    expect(amanMapping?.status).toBe('ambiguous');
    expect(amanMapping?.candidatePersonIds).toContain(aman1Id);
    expect(amanMapping?.candidatePersonIds).toContain(aman2Id);

    const finState2 = await loadFinancialState();
    // Neither candidate has this loan in their confirmed balance!
    expect(calculateNetBalance(finState2.ledgerEntries, { type: 'person', personId: aman1Id })).toBe(0);
    expect(calculateNetBalance(finState2.ledgerEntries, { type: 'person', personId: aman2Id })).toBe(0);
  });

  test('5. confirmLoanMapping links atomically and is resilient across crash recovery and retries', async () => {
    // 1. Setup Person and migrated provisional loan
    const addRes = await addPerson('Kiran Patel', [{ raw: '+91 9123456789' }]);
    const kiranId = addRes.person!.id;

    const loan: Loan = {
      id: 'loan_kiran_1',
      person: 'Kiran',
      amount: 550,
      type: 'lent',
      status: 'pending',
      dateGiven: '2026-09-01T12:00:00.000Z',
      createdAt: '2026-09-01T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    await migrateLegacyLoans();

    // Verify balance is 0 initially
    const kiranRef: CounterpartyRef = { type: 'person', personId: kiranId };
    let state = await loadFinancialState();
    expect(calculateNetBalance(state.ledgerEntries, kiranRef)).toBe(0);

    // 2. Explicitly confirm mapping
    const confirmRes = await confirmLoanMapping('loan_kiran_1', kiranId);
    expect(confirmRes.success).toBe(true);

    state = await loadFinancialState();
    const mapping = state.loanMappings['loan_kiran_1'];
    expect(mapping.status).toBe('linked');
    expect(mapping.resolvedPersonId).toBe(kiranId);

    // Confirmed Person balance now reflects the ₹550 lent
    expect(calculateNetBalance(state.ledgerEntries, kiranRef)).toBe(55000);

    // 3. Retry idempotency: calling confirmLoanMapping again produces 0 duplicate ledger entries
    const retryRes = await confirmLoanMapping('loan_kiran_1', kiranId);
    expect(retryRes.success).toBe(true);

    const stateAfterRetry = await loadFinancialState();
    expect(calculateNetBalance(stateAfterRetry.ledgerEntries, kiranRef)).toBe(55000);
    const kiranEntries = stateAfterRetry.ledgerEntries.filter(
      (e) => e.counterparty.type === 'person' && e.counterparty.personId === kiranId
    );
    expect(kiranEntries).toHaveLength(1);

    // 4. Crash recovery during confirmLoanMapping:
    const loan2: Loan = {
      id: 'loan_kiran_2',
      person: 'Kiran',
      amount: 250,
      type: 'borrowed',
      status: 'pending',
      dateGiven: '2026-09-03T12:00:00.000Z',
      createdAt: '2026-09-03T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan, loan2]);
    await migrateLegacyLoans();

    // Stage a crash during confirmLoanMapping (journal written with pending status)
    const now = new Date().toISOString();
    const journalTx: PendingTransaction = {
      txId: 'tx_confirm_link_loan_kiran_2',
      operationId: 'op_confirm_link_loan_kiran_2',
      action: 'migrate_legacy_loan',
      status: 'pending',
      payload: {
        loanMapping: {
          loanId: 'loan_kiran_2',
          originalPersonName: 'Kiran',
          status: 'linked',
          loanHistoricalStatus: 'pending',
          resolvedPersonId: kiranId,
          createdAt: now,
        },
        ledgerEntries: [
          {
            id: 'ledg_loan_loan_kiran_2',
            counterparty: { type: 'person', personId: kiranId },
            currency: 'INR',
            eventType: 'loan_opened',
            sourceType: 'loan',
            sourceId: 'loan_kiran_2',
            amountMinor: 25000,
            signedDeltaMinor: -25000,
            operationId: 'op_confirm_link_loan_kiran_2',
            idempotencyKey: 'loan:loan_kiran_2',
            effectiveDate: '2026-09-03T12:00:00.000Z',
            createdAt: now,
          },
        ],
      },
      createdAt: now,
    };
    mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(journalTx);

    // Run recovery
    const recoveryRes = await recoverFinancialStorage();
    expect(recoveryRes.actionTaken).toBe('replayed');

    // State now reflects the recovered link
    const stateRecovered = await loadFinancialState();
    expect(stateRecovered.loanMappings['loan_kiran_2'].status).toBe('linked');
    expect(stateRecovered.loanMappings['loan_kiran_2'].resolvedPersonId).toBe(kiranId);
    // Kiran balance: +55000 (lent) - 25000 (borrowed) = +30000 paise
    expect(calculateNetBalance(stateRecovered.ledgerEntries, kiranRef)).toBe(30000);
  });

  test('6. Archived Person handling requires explicit confirmation and never silently reactivates', async () => {
    // 1. Setup Person and archive them
    const addRes = await addPerson('Edward', [{ raw: '+91 9998887776' }]);
    const edwardId = addRes.person!.id;
    await archivePerson(edwardId);

    const people = await loadPeople();
    const edward = people.find((p) => p.id === edwardId);
    expect(edward?.isArchived).toBe(true);

    // 2. Legacy loan for Edward
    const loan: Loan = {
      id: 'loan_edward_1',
      person: 'Edward',
      amount: 350,
      type: 'lent',
      status: 'pending',
      dateGiven: '2026-08-01T12:00:00.000Z',
      createdAt: '2026-08-01T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);
    const migRes = await migrateLegacyLoans();
    expect(migRes.mappings[0].status).toBe('archived_match');

    // 3. Confirming without allowArchived: true MUST throw an error
    await expect(confirmLoanMapping('loan_edward_1', edwardId)).rejects.toThrow(
      /Cannot link loan to archived person.*without explicit confirmation/
    );

    // 4. Confirming WITH allowArchived: true succeeds
    const confirmRes = await confirmLoanMapping('loan_edward_1', edwardId, {
      allowArchived: true,
    });
    expect(confirmRes.success).toBe(true);

    // INVARIANT: Person MUST REMAIN ARCHIVED (never silently reactivated)
    const peopleAfter = await loadPeople();
    const edwardAfter = peopleAfter.find((p) => p.id === edwardId);
    expect(edwardAfter?.isArchived).toBe(true);

    // Confirmed balance is linked to Edward
    const edwardRef: CounterpartyRef = { type: 'person', personId: edwardId };
    const state = await loadFinancialState();
    expect(calculateNetBalance(state.ledgerEntries, edwardRef)).toBe(35000);

    // 5. Explicit reactivation via unarchivePerson works safely
    await unarchivePerson(edwardId);
    const peopleReactivated = await loadPeople();
    expect(peopleReactivated.find((p) => p.id === edwardId)?.isArchived).toBe(false);
  });

  test('7. Transaction history handles undated entries safely without crashing or corrupting sorting', () => {
    const personRef: CounterpartyRef = { type: 'person', personId: 'pers_fatima' };

    const datedEntry1: LedgerEntry = {
      id: 'ledg_d1',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'l1',
      amountMinor: 100000,
      signedDeltaMinor: 100000,
      operationId: 'op_d1',
      idempotencyKey: 'l1',
      effectiveDate: '2026-03-01T12:00:00.000Z',
      createdAt: '2026-03-01T12:00:00.000Z',
    };

    const datedEntry2: LedgerEntry = {
      id: 'ledg_d2',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se1',
      amountMinor: 30000,
      signedDeltaMinor: 30000,
      operationId: 'op_d2',
      idempotencyKey: 'se1',
      effectiveDate: '2026-04-15T12:00:00.000Z',
      createdAt: '2026-04-15T12:00:00.000Z',
    };

    const undatedEntry: LedgerEntry = {
      id: 'ledg_u1',
      counterparty: personRef,
      currency: 'INR',
      eventType: 'repayment_received',
      sourceType: 'settlement',
      sourceId: 'stl_undated',
      amountMinor: 100000,
      signedDeltaMinor: -100000,
      operationId: 'op_u1',
      idempotencyKey: 'stl_undated',
      effectiveDate: null, // Undated legacy settlement
      isUndatedLegacySettlement: true,
      createdAt: '2026-04-20T12:00:00.000Z',
    };

    // Sorting chronologically places undated entries last
    const list = [undatedEntry, datedEntry2, datedEntry1];
    list.sort(compareLedgerEntriesChronological);

    expect(list[0].id).toBe('ledg_d1'); // 2026-03-01
    expect(list[1].id).toBe('ledg_d2'); // 2026-04-15
    expect(list[2].id).toBe('ledg_u1'); // Undated placed last

    // Month key helper returns null safely for undated entry
    expect(getLedgerEntryMonthKey(undatedEntry)).toBeNull();
    expect(getLedgerEntryMonthKey(datedEntry1)).toBe('2026-03');
    expect(getLedgerEntryMonthKey(datedEntry2)).toBe('2026-04');
  });

  test('8. Zero duplicate balances: legacy Loan records are never double-counted on top of ledger entries', async () => {
    // 1. Add Person
    const addRes = await addPerson('George Clooney', [{ raw: '+91 9876500000' }]);
    const georgeId = addRes.person!.id;

    // 2. Legacy loan of ₹800
    const loan: Loan = {
      id: 'loan_george_legacy',
      person: 'George Clooney',
      amount: 800,
      type: 'lent',
      status: 'pending',
      dateGiven: '2026-05-01T12:00:00.000Z',
      createdAt: '2026-05-01T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    // 3. Migrate and confirm
    await migrateLegacyLoans();
    await confirmLoanMapping('loan_george_legacy', georgeId);

    const state = await loadFinancialState();
    const georgeRef: CounterpartyRef = { type: 'person', personId: georgeId };

    // Unified ledger balance
    const ledgerNetMinor = calculateNetBalance(state.ledgerEntries, georgeRef);
    const ledgerRupees = rupees(ledgerNetMinor);

    // Assert: Balance is strictly ₹800 from the unified ledger
    expect(ledgerRupees).toBe(800);

    // If an old buggy implementation added the legacy loan amount (₹800) to the ledger balance (₹800),
    // it would erroneously report ₹1,600. Verify that the balance is strictly ₹800!
    expect(ledgerRupees).not.toBe(1600);
    expect(ledgerRupees).toBe(800);
  });
});
