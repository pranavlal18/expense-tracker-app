import {
  calculateNetBalance,
  describeNetBalance,
  generateSharedExpenseLedgerEntries,
  generateCompensatingReversals,
  generateSettlementLedgerEntry,
  generateLoanOpenedLedgerEntry,
  validateSettlementInput,
  buildEqualSplitParticipants,
  buildCustomSplitParticipants,
  reconcileObligationBalances,
  getLedgerEntryMonthKey,
  compareLedgerEntriesChronological,
} from '../lib/ledger';
import {
  getPersonalSpendingAmount,
  getPersonalSpendingMinor,
  getGrossMerchantOutflow,
  getMonthlyPersonalTotal,
  groupByCategoryPersonal,
  isLoanRepaymentExpense,
  validateSharedExpenseAllocations,
  InvalidSplitAllocationError,
} from '../lib/analytics';
import type { CounterpartyRef, LedgerEntry, Settlement, SharedExpense } from '../types/ledger';
import type { Expense, Loan } from '../types/expense';

const rahul: CounterpartyRef = { type: 'person', personId: 'pers_rahul' };
const aman: CounterpartyRef = { type: 'person', personId: 'pers_aman' };

describe('Ledger Core Calculations - Section 4 Mandatory Scenarios', () => {

  test('Scenario A: Existing payable + shared expense share (-500 + 170 = -330)', () => {
    // User borrowed ₹500 from Rahul
    const loanEntry = generateLoanOpenedLedgerEntry(
      {
        id: 'L1',
        type: 'borrowed',
        person: 'Rahul',
        amount: 500,
        dateGiven: '2026-09-01T12:00:00.000Z',
        status: 'pending',
        createdAt: '2026-09-01T12:00:00.000Z',
      },
      rahul,
      'op_1'
    );
    expect(loanEntry.signedDeltaMinor).toBe(-50000);

    // Shared expense: restaurant bill ₹340, Rahul's share is ₹170 (user paid)
    const sharedExpense: SharedExpense = {
      id: 'se_1',
      expenseId: 'exp_1',
      method: 'equal',
      totalAmountMinor: 34000,
      currency: 'INR',
      payerId: 'self',
      participants: [
        { type: 'self', participantId: 'self', shareMinor: 17000 },
        { type: 'person', participantId: 'pers_rahul', shareMinor: 17000 },
      ],
      status: 'active',
      revision: 1,
      createdAt: '2026-09-02T12:00:00.000Z',
      updatedAt: '2026-09-02T12:00:00.000Z',
    };
    const splitEntries = generateSharedExpenseLedgerEntries(sharedExpense, '2026-09-02', 'op_2');
    expect(splitEntries).toHaveLength(1);
    expect(splitEntries[0].signedDeltaMinor).toBe(+17000);

    // Net balance calculation
    const netMinor = calculateNetBalance([loanEntry, ...splitEntries], rahul);
    expect(netMinor).toBe(-33000); // -₹330.00
    const desc = describeNetBalance(netMinor);
    expect(desc.type).toBe('payable');
    expect(desc.amountRupees).toBe(330);
    expect(desc.label).toBe('You owe');
  });

  test('Scenario B: Existing receivable + shared expense share (+300 + 170 = +470)', () => {
    // User lent Rahul ₹300
    const loanEntry = generateLoanOpenedLedgerEntry(
      {
        id: 'L2',
        type: 'lent',
        person: 'Rahul',
        amount: 300,
        dateGiven: '2026-09-01T12:00:00.000Z',
        status: 'pending',
        createdAt: '2026-09-01T12:00:00.000Z',
      },
      rahul,
      'op_1'
    );
    expect(loanEntry.signedDeltaMinor).toBe(+30000);

    // Rahul's share is ₹170
    const seEntries: LedgerEntry[] = [
      {
        id: 'ledg_1',
        counterparty: rahul,
        currency: 'INR',
        eventType: 'shared_expense_share',
        sourceType: 'shared_expense',
        sourceId: 'se_2',
        amountMinor: 17000,
        signedDeltaMinor: +17000,
        operationId: 'op_2',
        idempotencyKey: 'se:se_2:pers_rahul:rev1',
        effectiveDate: '2026-09-02',
        createdAt: '2026-09-02T12:00:00.000Z',
      },
    ];

    const netMinor = calculateNetBalance([loanEntry, ...seEntries], rahul);
    expect(netMinor).toBe(+47000);
    const desc = describeNetBalance(netMinor);
    expect(desc.type).toBe('receivable');
    expect(desc.amountRupees).toBe(470);
    expect(desc.label).toBe('Owes you');
  });

  test('Scenario C: Exact zero (-170 + 170 = 0)', () => {
    // User owes Rahul ₹170
    const initialDebt: LedgerEntry = {
      id: 'ledg_0',
      counterparty: rahul,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'L3',
      amountMinor: 17000,
      signedDeltaMinor: -17000,
      operationId: 'op_0',
      idempotencyKey: 'loan:L3',
      effectiveDate: '2026-09-01',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    // Rahul owes user ₹170 from shared expense
    const seEntry: LedgerEntry = {
      id: 'ledg_1',
      counterparty: rahul,
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se_3',
      amountMinor: 17000,
      signedDeltaMinor: +17000,
      operationId: 'op_1',
      idempotencyKey: 'se:se_3:pers_rahul:rev1',
      effectiveDate: '2026-09-02',
      createdAt: '2026-09-02T12:00:00.000Z',
    };

    const netMinor = calculateNetBalance([initialDebt, seEntry], rahul);
    expect(netMinor).toBe(0);
    const desc = describeNetBalance(netMinor);
    expect(desc.type).toBe('settled');
    expect(desc.amountRupees).toBe(0);
    expect(desc.label).toBe('Settled');
  });

  test('Scenario D: Balance reversal (-100 + 170 = +70)', () => {
    // User owes Rahul ₹100
    const initialDebt: LedgerEntry = {
      id: 'ledg_0',
      counterparty: rahul,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'L4',
      amountMinor: 10000,
      signedDeltaMinor: -10000,
      operationId: 'op_0',
      idempotencyKey: 'loan:L4',
      effectiveDate: '2026-09-01',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    // Rahul owes ₹170 from shared bill
    const seEntry: LedgerEntry = {
      id: 'ledg_1',
      counterparty: rahul,
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se_4',
      amountMinor: 17000,
      signedDeltaMinor: +17000,
      operationId: 'op_1',
      idempotencyKey: 'se:se_4:pers_rahul:rev1',
      effectiveDate: '2026-09-02',
      createdAt: '2026-09-02T12:00:00.000Z',
    };

    const netMinor = calculateNetBalance([initialDebt, seEntry], rahul);
    expect(netMinor).toBe(+7000);
    const desc = describeNetBalance(netMinor);
    expect(desc.type).toBe('receivable');
    expect(desc.amountRupees).toBe(70);
  });

  test('Scenario E: Multiple expenses (-500 + 170 + 80 + 50 = -200)', () => {
    const entries: LedgerEntry[] = [
      {
        id: 'e0',
        counterparty: rahul,
        currency: 'INR',
        eventType: 'loan_opened',
        sourceType: 'loan',
        sourceId: 'L5',
        amountMinor: 50000,
        signedDeltaMinor: -50000,
        operationId: 'op_0',
        idempotencyKey: 'loan:L5',
        effectiveDate: '2026-09-01',
        createdAt: '2026-09-01T12:00:00.000Z',
      },
      {
        id: 'e1',
        counterparty: rahul,
        currency: 'INR',
        eventType: 'shared_expense_share',
        sourceType: 'shared_expense',
        sourceId: 'se_restaurant',
        amountMinor: 17000,
        signedDeltaMinor: +17000,
        operationId: 'op_1',
        idempotencyKey: 'se:se_res:pers_rahul:rev1',
        effectiveDate: '2026-09-02',
        createdAt: '2026-09-02T12:00:00.000Z',
      },
      {
        id: 'e2',
        counterparty: rahul,
        currency: 'INR',
        eventType: 'shared_expense_share',
        sourceType: 'shared_expense',
        sourceId: 'se_taxi',
        amountMinor: 8000,
        signedDeltaMinor: +8000,
        operationId: 'op_2',
        idempotencyKey: 'se:se_taxi:pers_rahul:rev1',
        effectiveDate: '2026-09-03',
        createdAt: '2026-09-03T12:00:00.000Z',
      },
      {
        id: 'e3',
        counterparty: rahul,
        currency: 'INR',
        eventType: 'shared_expense_share',
        sourceType: 'shared_expense',
        sourceId: 'se_grocery',
        amountMinor: 5000,
        signedDeltaMinor: +5000,
        operationId: 'op_3',
        idempotencyKey: 'se:se_groc:pers_rahul:rev1',
        effectiveDate: '2026-09-04',
        createdAt: '2026-09-04T12:00:00.000Z',
      },
    ];

    const netMinor = calculateNetBalance(entries, rahul);
    expect(netMinor).toBe(-20000);
    const desc = describeNetBalance(netMinor);
    expect(desc.type).toBe('payable');
    expect(desc.amountRupees).toBe(200);
  });

  test('Scenario F: Multiple people in one bill (Restaurant ₹600: User 200, Rahul 200, Aman 200)', () => {
    const sharedExpense: SharedExpense = {
      id: 'se_group',
      expenseId: 'exp_group',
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

    const entries = generateSharedExpenseLedgerEntries(sharedExpense, '2026-09-05', 'op_grp');
    expect(entries).toHaveLength(2); // Only Rahul and Aman; self generates 0 entries

    // Rahul receives +₹200
    const rahulNet = calculateNetBalance(entries, rahul);
    expect(rahulNet).toBe(+20000);

    // Aman receives +₹200
    const amanNet = calculateNetBalance(entries, aman);
    expect(amanNet).toBe(+20000);

    // Completely isolated counterparties
    expect(rahulNet).toBe(20000);
    expect(amanNet).toBe(20000);
  });

  test('Scenario G: Partial repayment received (+470 - 200 = +270)', () => {
    const initialReceivable: LedgerEntry = {
      id: 'ledg_rec',
      counterparty: rahul,
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se_prior',
      amountMinor: 47000,
      signedDeltaMinor: +47000,
      operationId: 'op_prior',
      idempotencyKey: 'se:se_prior:pers_rahul:rev1',
      effectiveDate: '2026-09-01',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    // Rahul repays user ₹200
    const settlement: Settlement = {
      id: 'stl_1',
      counterparty: rahul,
      amountMinor: 20000,
      direction: 'received',
      currency: 'INR',
      date: '2026-09-06',
      createdAt: '2026-09-06T12:00:00.000Z',
    };
    const repaymentEntry = generateSettlementLedgerEntry(settlement, 'op_stl1');
    expect(repaymentEntry.eventType).toBe('repayment_received');
    expect(repaymentEntry.signedDeltaMinor).toBe(-20000);

    const netMinor = calculateNetBalance([initialReceivable, repaymentEntry], rahul);
    expect(netMinor).toBe(+27000);
    const desc = describeNetBalance(netMinor);
    expect(desc.type).toBe('receivable');
    expect(desc.amountRupees).toBe(270);
  });

  test('Scenario H: User partially repays person (-330 + 100 = -230)', () => {
    // Current net balance: user owes Rahul ₹330
    const debtEntry: LedgerEntry = {
      id: 'ledg_debt',
      counterparty: rahul,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'L_combo',
      amountMinor: 33000,
      signedDeltaMinor: -33000,
      operationId: 'op_combo',
      idempotencyKey: 'loan:L_combo',
      effectiveDate: '2026-09-01',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    // User pays Rahul ₹100
    const settlement: Settlement = {
      id: 'stl_2',
      counterparty: rahul,
      amountMinor: 10000,
      direction: 'sent',
      currency: 'INR',
      date: '2026-09-07',
      createdAt: '2026-09-07T12:00:00.000Z',
    };
    const paymentEntry = generateSettlementLedgerEntry(settlement, 'op_stl2');
    expect(paymentEntry.eventType).toBe('repayment_sent');
    expect(paymentEntry.signedDeltaMinor).toBe(+10000);

    const netMinor = calculateNetBalance([debtEntry, paymentEntry], rahul);
    expect(netMinor).toBe(-23000);
    const desc = describeNetBalance(netMinor);
    expect(desc.type).toBe('payable');
    expect(desc.amountRupees).toBe(230);
  });

  test('Scenario I: Complete settlement (-330 + 330 = 0)', () => {
    // User owes Rahul ₹330
    const debtEntry: LedgerEntry = {
      id: 'ledg_debt',
      counterparty: rahul,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'L_final',
      amountMinor: 33000,
      signedDeltaMinor: -33000,
      operationId: 'op_f',
      idempotencyKey: 'loan:L_final',
      effectiveDate: '2026-09-01',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    // User pays Rahul exact outstanding debt ₹330
    const settlement: Settlement = {
      id: 'stl_full',
      counterparty: rahul,
      amountMinor: 33000,
      direction: 'sent',
      currency: 'INR',
      date: '2026-09-08',
      createdAt: '2026-09-08T12:00:00.000Z',
    };
    const paymentEntry = generateSettlementLedgerEntry(settlement, 'op_full');
    expect(paymentEntry.signedDeltaMinor).toBe(+33000);

    const netMinor = calculateNetBalance([debtEntry, paymentEntry], rahul);
    expect(netMinor).toBe(0);
    const desc = describeNetBalance(netMinor);
    expect(desc.type).toBe('settled');
    expect(desc.amountRupees).toBe(0);
  });
});

describe('Counterparty Reference Discrimination', () => {
  test('strictly isolates confirmed Person from provisional Legacy Counterparty', () => {
    const personRef: CounterpartyRef = { type: 'person', personId: 'pers_123' };
    const provRef: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: 'prov_123' };

    const entries: LedgerEntry[] = [
      {
        id: 'e1',
        counterparty: personRef,
        currency: 'INR',
        eventType: 'shared_expense_share',
        sourceType: 'shared_expense',
        sourceId: 'se_1',
        amountMinor: 5000,
        signedDeltaMinor: +5000,
        operationId: 'op_1',
        idempotencyKey: 'k1',
        effectiveDate: '2026-09-01',
        createdAt: '2026-09-01T12:00:00.000Z',
      },
      {
        id: 'e2',
        counterparty: provRef,
        currency: 'INR',
        eventType: 'loan_opened',
        sourceType: 'loan',
        sourceId: 'L_prov',
        amountMinor: 9000,
        signedDeltaMinor: -9000,
        operationId: 'op_2',
        idempotencyKey: 'k2',
        effectiveDate: '2026-09-01',
        createdAt: '2026-09-01T12:00:00.000Z',
      },
    ];

    // Person balance must be exactly +₹50
    expect(calculateNetBalance(entries, personRef)).toBe(+5000);
    // Provisional counterparty balance must be exactly -₹90
    expect(calculateNetBalance(entries, provRef)).toBe(-9000);
  });

  test('proposed_match, ambiguous, and archived matches do not affect confirmed person balance', () => {
    const confirmedRahul: CounterpartyRef = { type: 'person', personId: 'pers_rahul' };
    const proposedRahul: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: 'prov_proposed_rahul' };
    const ambiguousAman: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: 'prov_ambig_aman' };
    const archivedPriya: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: 'prov_arch_priya' };

    const entries: LedgerEntry[] = [
      {
        id: 'e_prop',
        counterparty: proposedRahul,
        currency: 'INR',
        eventType: 'loan_opened',
        sourceType: 'loan',
        sourceId: 'L_prop',
        amountMinor: 50000,
        signedDeltaMinor: -50000,
        operationId: 'op_prop',
        idempotencyKey: 'loan_opened:L_prop',
        effectiveDate: '2026-08-10',
        createdAt: '2026-08-10T12:00:00.000Z',
      },
      {
        id: 'e_ambig',
        counterparty: ambiguousAman,
        currency: 'INR',
        eventType: 'loan_opened',
        sourceType: 'loan',
        sourceId: 'L_ambig',
        amountMinor: 20000,
        signedDeltaMinor: +20000,
        operationId: 'op_ambig',
        idempotencyKey: 'loan_opened:L_ambig',
        effectiveDate: '2026-08-11',
        createdAt: '2026-08-11T12:00:00.000Z',
      },
      {
        id: 'e_arch',
        counterparty: archivedPriya,
        currency: 'INR',
        eventType: 'loan_opened',
        sourceType: 'loan',
        sourceId: 'L_arch',
        amountMinor: 30000,
        signedDeltaMinor: -30000,
        operationId: 'op_arch',
        idempotencyKey: 'loan_opened:L_arch',
        effectiveDate: '2026-08-12',
        createdAt: '2026-08-12T12:00:00.000Z',
      },
    ];

    // Confirmed Rahul has zero active obligations until proposed_match is explicitly confirmed
    expect(calculateNetBalance(entries, confirmedRahul)).toBe(0);

    // Provisional counterparties hold the exact obligations
    expect(calculateNetBalance(entries, proposedRahul)).toBe(-50000);
    expect(calculateNetBalance(entries, ambiguousAman)).toBe(+20000);
    expect(calculateNetBalance(entries, archivedPriya)).toBe(-30000);
  });

  test('settled legacy loan without settledDate has zero net balance and does not contaminate monthly analytics', () => {
    const counterparty: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: 'prov_old_friend' };

    // Legacy loan: ₹1,000 borrowed on 2026-08-01, marked settled in DB, but settledDate is undefined
    const openingEntry: LedgerEntry = {
      id: 'ledg_open_undated',
      counterparty,
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'L_old_settled',
      amountMinor: 100000,
      signedDeltaMinor: -100000, // User borrowed ₹1,000
      operationId: 'op_mig_L_old',
      idempotencyKey: 'loan_opened:L_old_settled',
      effectiveDate: '2026-08-01',
      createdAt: '2026-08-01T12:00:00.000Z',
    };

    // Symmetrical undated settlement entry: offsets debt without fabricating a fake dated repayment event
    const undatedSettlementEntry: LedgerEntry = {
      id: 'ledg_settle_undated',
      counterparty,
      currency: 'INR',
      eventType: 'repayment_sent',
      sourceType: 'loan',
      sourceId: 'L_old_settled',
      amountMinor: 100000,
      signedDeltaMinor: +100000, // Offsets payable to exact 0
      operationId: 'op_mig_L_old',
      idempotencyKey: 'loan_settled:L_old_settled',
      effectiveDate: null, // Explicitly null when unknown
      isUndatedLegacySettlement: true,
      createdAt: '2026-08-01T12:00:00.000Z',
      note: 'Legacy loan settled prior to migration (unrecorded date)',
    };

    const entries = [openingEntry, undatedSettlementEntry];

    // 1. Net balance is exact ₹0 (no active debt)
    const net = calculateNetBalance(entries, counterparty);
    expect(net).toBe(0);
    expect(describeNetBalance(net).type).toBe('settled');

    // 2. Monthly analytics filter ignoring undated entries does not contaminate any month
    const augEntries = entries.filter((e) => getLedgerEntryMonthKey(e) === '2026-08');
    const septEntries = entries.filter((e) => getLedgerEntryMonthKey(e) === '2026-09');

    // Undated settlement entry has null effectiveDate so it never claims to belong to Aug or Sept
    expect(augEntries).toHaveLength(1);
    expect(augEntries[0].id).toBe('ledg_open_undated');
    expect(septEntries).toHaveLength(0);

    // 3. Chronological sorting safely places undated entry without crashing
    const sorted = [...entries].sort(compareLedgerEntriesChronological);
    expect(sorted[0].id).toBe('ledg_open_undated');
    expect(sorted[1].id).toBe('ledg_settle_undated');
  });

  describe('Separation of Identity Resolution from Historical Loan Status', () => {
    test('settled loan with ambiguous identity retains zero balance and ambiguous mapping', () => {
      const ambigCounterparty: CounterpartyRef = {
        type: 'legacy_counterparty',
        counterpartyId: 'prov_rohit_ambig',
      };

      const opening: LedgerEntry = {
        id: 'ledg_rohit_open',
        counterparty: ambigCounterparty,
        currency: 'INR',
        eventType: 'loan_opened',
        sourceType: 'loan',
        sourceId: 'L_rohit_settled',
        amountMinor: 50000,
        signedDeltaMinor: -50000,
        operationId: 'op_mig',
        idempotencyKey: 'loan_opened:L_rohit_settled',
        effectiveDate: '2026-07-01',
        createdAt: '2026-07-01T12:00:00.000Z',
      };
      const settled: LedgerEntry = {
        id: 'ledg_rohit_settled',
        counterparty: ambigCounterparty,
        currency: 'INR',
        eventType: 'repayment_sent',
        sourceType: 'loan',
        sourceId: 'L_rohit_settled',
        amountMinor: 50000,
        signedDeltaMinor: +50000,
        operationId: 'op_mig',
        idempotencyKey: 'loan_settled:L_rohit_settled',
        effectiveDate: '2026-07-15', // Known settled date
        createdAt: '2026-07-15T12:00:00.000Z',
      };

      const entries = [opening, settled];
      expect(calculateNetBalance(entries, ambigCounterparty)).toBe(0);
    });

    test('settled loan with proposed match keeps zero balance on provisional counterparty without affecting person', () => {
      const confirmedPerson: CounterpartyRef = { type: 'person', personId: 'pers_priya' };
      const proposedCounterparty: CounterpartyRef = {
        type: 'legacy_counterparty',
        counterpartyId: 'prov_priya_proposed',
      };

      // Settled loan without recorded settledDate (effectiveDate: null)
      const opening: LedgerEntry = {
        id: 'ledg_priya_open',
        counterparty: proposedCounterparty,
        currency: 'INR',
        eventType: 'loan_opened',
        sourceType: 'loan',
        sourceId: 'L_priya_settled',
        amountMinor: 80000,
        signedDeltaMinor: +80000, // User lent ₹800
        operationId: 'op_mig',
        idempotencyKey: 'loan_opened:L_priya_settled',
        effectiveDate: '2026-06-01',
        createdAt: '2026-06-01T12:00:00.000Z',
      };
      const settled: LedgerEntry = {
        id: 'ledg_priya_settled',
        counterparty: proposedCounterparty,
        currency: 'INR',
        eventType: 'repayment_received',
        sourceType: 'loan',
        sourceId: 'L_priya_settled',
        amountMinor: 80000,
        signedDeltaMinor: -80000,
        operationId: 'op_mig',
        idempotencyKey: 'loan_settled:L_priya_settled',
        effectiveDate: null, // Undated settlement
        isUndatedLegacySettlement: true,
        createdAt: '2026-06-01T12:00:00.000Z',
      };

      const entries = [opening, settled];
      // Zero active balance for proposed legacy counterparty
      expect(calculateNetBalance(entries, proposedCounterparty)).toBe(0);
      // Confirmed Priya has zero balance from this loan
      expect(calculateNetBalance(entries, confirmedPerson)).toBe(0);
    });

    test('settled loan with confirmed identity has zero net balance on confirmed person', () => {
      const confirmedRahul: CounterpartyRef = { type: 'person', personId: 'pers_rahul' };

      const opening: LedgerEntry = {
        id: 'ledg_rahul_settled_open',
        counterparty: confirmedRahul,
        currency: 'INR',
        eventType: 'loan_opened',
        sourceType: 'loan',
        sourceId: 'L_rahul_settled',
        amountMinor: 40000,
        signedDeltaMinor: -40000,
        operationId: 'op_mig',
        idempotencyKey: 'loan_opened:L_rahul_settled',
        effectiveDate: '2026-05-01',
        createdAt: '2026-05-01T12:00:00.000Z',
      };
      const settled: LedgerEntry = {
        id: 'ledg_rahul_settled_closed',
        counterparty: confirmedRahul,
        currency: 'INR',
        eventType: 'repayment_sent',
        sourceType: 'loan',
        sourceId: 'L_rahul_settled',
        amountMinor: 40000,
        signedDeltaMinor: +40000,
        operationId: 'op_mig',
        idempotencyKey: 'loan_settled:L_rahul_settled',
        effectiveDate: '2026-05-20',
        createdAt: '2026-05-20T12:00:00.000Z',
      };

      const entries = [opening, settled];
      expect(calculateNetBalance(entries, confirmedRahul)).toBe(0);
      expect(describeNetBalance(0).type).toBe('settled');
    });
  });
});

describe('Compensating Reversals and Edits', () => {
  const person: CounterpartyRef = { type: 'person', personId: 'p1' };

  test('generates exact mirror reversals for active entries', () => {
    const prior: LedgerEntry = {
      id: 'ledg_orig',
      counterparty: person,
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se_test',
      amountMinor: 17000,
      signedDeltaMinor: +17000,
      operationId: 'op_orig',
      idempotencyKey: 'se:se_test:p1:rev1',
      effectiveDate: '2026-09-01',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    const reversals = generateCompensatingReversals([prior], 'op_edit');
    expect(reversals).toHaveLength(1);
    expect(reversals[0].eventType).toBe('reversal');
    expect(reversals[0].reversesEntryId).toBe('ledg_orig');
    expect(reversals[0].signedDeltaMinor).toBe(-17000);

    // Summing original + reversal yields exact 0
    expect(calculateNetBalance([prior, reversals[0]], person)).toBe(0);
  });

  test('does not double-reverse already reversed entries', () => {
    const prior: LedgerEntry = {
      id: 'ledg_orig2',
      counterparty: person,
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se_test2',
      amountMinor: 10000,
      signedDeltaMinor: +10000,
      operationId: 'op_orig',
      idempotencyKey: 'k1',
      effectiveDate: '2026-09-01',
      createdAt: '2026-09-01T12:00:00.000Z',
    };
    const rev1: LedgerEntry = {
      id: 'ledg_rev2',
      counterparty: person,
      currency: 'INR',
      eventType: 'reversal',
      sourceType: 'shared_expense',
      sourceId: 'se_test2',
      amountMinor: 10000,
      signedDeltaMinor: -10000,
      reversesEntryId: 'ledg_orig2',
      operationId: 'op_rev',
      idempotencyKey: 'k2',
      effectiveDate: '2026-09-01',
      createdAt: '2026-09-01T12:00:00.000Z',
    };

    const newReversals = generateCompensatingReversals([prior, rev1], 'op_next');
    expect(newReversals).toHaveLength(0);
  });
});

describe('Split Allocation Builders and Invariants', () => {
  test('equal split assigns 1-paisa rounding remainder to payer (self)', () => {
    // ₹1 (100 paise) among 3 people (self, p1, p2)
    // 100 / 3 = 33 base, remainder 1 -> self gets 34, others get 33
    const participants = buildEqualSplitParticipants(100, ['p1', 'p2']);
    expect(participants).toHaveLength(3);

    const selfPart = participants.find((p) => p.type === 'self');
    expect(selfPart?.shareMinor).toBe(34);

    const p1Part = participants.find((p) => p.type === 'person' && p.participantId === 'p1');
    expect(p1Part?.shareMinor).toBe(33);

    const p2Part = participants.find((p) => p.type === 'person' && p.participantId === 'p2');
    expect(p2Part?.shareMinor).toBe(33);

    // Sum strictly equals 100 paise
    const total = participants.reduce((acc, p) => acc + p.shareMinor, 0);
    expect(total).toBe(100);
  });

  test('custom split validates exact minor unit match and requires self', () => {
    const valid = buildCustomSplitParticipants(50000, [
      { participantId: 'self', shareMinor: 20000 },
      { participantId: 'p1', shareMinor: 20000 },
      { participantId: 'p2', shareMinor: 10000 },
    ]);
    expect(valid).toHaveLength(3);

    // Throws if sum does not match
    expect(() => {
      buildCustomSplitParticipants(50000, [
        { participantId: 'self', shareMinor: 20000 },
        { participantId: 'p1', shareMinor: 10000 },
      ]);
    }).toThrow('does not match total');

    // Throws if self is missing
    expect(() => {
      buildCustomSplitParticipants(50000, [
        { participantId: 'p1', shareMinor: 25000 },
        { participantId: 'p2', shareMinor: 25000 },
      ]);
    }).toThrow("must include user's personal share ('self')");
  });
});

describe('Settlement Validation and Overpayment Protection', () => {
  test('warns on overpayment when user pays more than debt', () => {
    // Current debt is ₹330 (user owes Rahul) -> net is -33000
    const resNormal = validateSettlementInput(-33000, 10000, 'sent');
    expect(resNormal.valid).toBe(true);
    expect(resNormal.isOverpayment).toBe(false);

    // User attempts to pay ₹400 (exceeds ₹330)
    const resOver = validateSettlementInput(-33000, 40000, 'sent');
    expect(resOver.valid).toBe(true);
    expect(resOver.isOverpayment).toBe(true);
    expect(resOver.warning).toContain('exceeds outstanding debt');
  });

  test('warns on overpayment when counterparty pays more than receivable', () => {
    // Current receivable is ₹270 -> net is +27000
    const resOver = validateSettlementInput(27000, 30000, 'received');
    expect(resOver.valid).toBe(true);
    expect(resOver.isOverpayment).toBe(true);
    expect(resOver.warning).toContain('exceeds outstanding receivable');
  });

  test('rejects non-positive and non-integer amounts', () => {
    expect(validateSettlementInput(1000, 0, 'received').valid).toBe(false);
    expect(validateSettlementInput(1000, -500, 'received').valid).toBe(false);
    expect(validateSettlementInput(1000, 12.5, 'received').valid).toBe(false);
  });
});

describe('Analytics Personal Spending Decoupling', () => {
  test('personal spending counts only user share, gross outflow counts full bill', () => {
    const originalExpense: Expense = {
      id: 'exp_restaurant',
      amount: 340,
      category: 'Food',
      date: '2026-09-12T12:00:00.000Z',
      createdAt: '2026-09-12T12:00:00.000Z',
      updatedAt: '2026-09-12T12:00:00.000Z',
    };

    const sharedExpense: SharedExpense = {
      id: 'se_res',
      expenseId: 'exp_restaurant',
      method: 'equal',
      totalAmountMinor: 34000,
      currency: 'INR',
      payerId: 'self',
      participants: [
        { type: 'self', participantId: 'self', shareMinor: 17000 },
        { type: 'person', participantId: 'p1', shareMinor: 17000 },
      ],
      status: 'active',
      revision: 1,
      createdAt: '2026-09-12T12:00:00.000Z',
      updatedAt: '2026-09-12T12:00:00.000Z',
    };

    // User personal consumption is ₹170
    expect(getPersonalSpendingAmount(originalExpense, sharedExpense)).toBe(170);
    // Gross merchant cash outflow is ₹340
    expect(getGrossMerchantOutflow(originalExpense)).toBe(340);
  });

  test('legacy loan repayment expense contributes ₹0 to personal spending', () => {
    const settlementExpense: Expense = {
      id: 'exp_loan_repay',
      amount: 500,
      category: 'Loan Repayment',
      date: '2026-09-15T12:00:00.000Z',
      linkedLoanId: 'L1',
      createdAt: '2026-09-15T12:00:00.000Z',
      updatedAt: '2026-09-15T12:00:00.000Z',
    };

    expect(getPersonalSpendingAmount(settlementExpense)).toBe(0);
    expect(getGrossMerchantOutflow(settlementExpense)).toBe(0);
  });

  test('genuine manual expense with category Loan Repayment without linkedLoanId counts as personal spending', () => {
    // User manually created an expense for personal bank EMI categorized as "Loan Repayment"
    const manualEMIExpense: Expense = {
      id: 'exp_manual_emi',
      amount: 15000,
      category: 'Loan Repayment',
      date: '2026-09-05T12:00:00.000Z',
      note: 'Home Loan EMI to HDFC',
      createdAt: '2026-09-05T12:00:00.000Z',
      updatedAt: '2026-09-05T12:00:00.000Z',
      // linkedLoanId is deliberately undefined
    };

    expect(isLoanRepaymentExpense(manualEMIExpense)).toBe(false);
    expect(getPersonalSpendingAmount(manualEMIExpense)).toBe(15000);
    expect(getGrossMerchantOutflow(manualEMIExpense)).toBe(15000);
  });

  describe('Strict Shared Expense Allocation Validation', () => {
    const baseExpense: Expense = {
      id: 'exp_split_val',
      amount: 500,
      category: 'Food',
      date: '2026-09-01T12:00:00.000Z',
      createdAt: '',
      updatedAt: '',
    };

    test('rejects over-allocation where participant shares exceed total bill', () => {
      // Bill is ₹500, but ₹300 + ₹300 = ₹600 allocated
      const overAllocated: SharedExpense = {
        id: 'se_over',
        expenseId: 'exp_split_val',
        method: 'custom',
        totalAmountMinor: 50000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 30000 },
          { type: 'person', participantId: 'p1', shareMinor: 30000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '',
        updatedAt: '',
      };

      expect(() => getPersonalSpendingMinor(baseExpense, overAllocated)).toThrow(
        InvalidSplitAllocationError
      );
      expect(() => getPersonalSpendingMinor(baseExpense, overAllocated)).toThrow(
        /does not equal total amount/
      );
    });

    test('rejects under-allocation where participant shares do not sum to total bill', () => {
      // Bill is ₹500, but only ₹200 + ₹200 = ₹400 allocated
      const underAllocated: SharedExpense = {
        id: 'se_under',
        expenseId: 'exp_split_val',
        method: 'custom',
        totalAmountMinor: 50000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 20000 },
          { type: 'person', participantId: 'p1', shareMinor: 20000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '',
        updatedAt: '',
      };

      expect(() => getPersonalSpendingMinor(baseExpense, underAllocated)).toThrow(
        InvalidSplitAllocationError
      );
    });

    test('rejects duplicate participant IDs in allocations', () => {
      const duplicateParticipants: SharedExpense = {
        id: 'se_dup',
        expenseId: 'exp_split_val',
        method: 'custom',
        totalAmountMinor: 50000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 20000 },
          { type: 'person', participantId: 'p1', shareMinor: 15000 },
          { type: 'person', participantId: 'p1', shareMinor: 15000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '',
        updatedAt: '',
      };

      expect(() => getPersonalSpendingMinor(baseExpense, duplicateParticipants)).toThrow(
        InvalidSplitAllocationError
      );
      expect(() => getPersonalSpendingMinor(baseExpense, duplicateParticipants)).toThrow(
        /Duplicate participant ID/
      );
    });

    test('rejects missing self allocation', () => {
      const missingSelf: SharedExpense = {
        id: 'se_no_self',
        expenseId: 'exp_split_val',
        method: 'custom',
        totalAmountMinor: 50000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'person', participantId: 'p1', shareMinor: 25000 },
          { type: 'person', participantId: 'p2', shareMinor: 25000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '',
        updatedAt: '',
      };

      expect(() => getPersonalSpendingMinor(baseExpense, missingSelf)).toThrow(
        InvalidSplitAllocationError
      );
      expect(() => getPersonalSpendingMinor(baseExpense, missingSelf)).toThrow(
        /must contain exactly one 'self'/
      );
    });

    test('rejects multiple self allocations', () => {
      const multipleSelf: SharedExpense = {
        id: 'se_multi_self',
        expenseId: 'exp_split_val',
        method: 'custom',
        totalAmountMinor: 50000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 20000 },
          { type: 'self', participantId: 'self', shareMinor: 10000 },
          { type: 'person', participantId: 'p1', shareMinor: 20000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '',
        updatedAt: '',
      };

      expect(() => getPersonalSpendingMinor(baseExpense, multipleSelf)).toThrow(
        InvalidSplitAllocationError
      );
    });

    test('rejects expense amount mismatch with shared expense total', () => {
      // Expense is ₹500, but shared expense claims ₹600
      const amountMismatch: SharedExpense = {
        id: 'se_mismatch',
        expenseId: 'exp_split_val',
        method: 'custom',
        totalAmountMinor: 60000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 30000 },
          { type: 'person', participantId: 'p1', shareMinor: 30000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '',
        updatedAt: '',
      };

      expect(() => getPersonalSpendingMinor(baseExpense, amountMismatch)).toThrow(
        InvalidSplitAllocationError
      );
      expect(() => getPersonalSpendingMinor(baseExpense, amountMismatch)).toThrow(
        /does not match shared expense total/
      );
    });

    test('rejects negative or fractional shares', () => {
      const negativeShare: SharedExpense = {
        id: 'se_negative',
        expenseId: 'exp_split_val',
        method: 'custom',
        totalAmountMinor: 50000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 60000 },
          { type: 'person', participantId: 'p1', shareMinor: -10000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '',
        updatedAt: '',
      };

      expect(() => getPersonalSpendingMinor(baseExpense, negativeShare)).toThrow(
        InvalidSplitAllocationError
      );
    });
  });

  test('monthly aggregations properly sum personal shares and group by category', () => {
    const expenses: Expense[] = [
      {
        id: 'e1',
        amount: 340,
        category: 'Food',
        date: '2026-09-10T12:00:00.000Z',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'e2',
        amount: 100,
        category: 'Transport',
        date: '2026-09-11T12:00:00.000Z',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'e3',
        amount: 500,
        category: 'Loan Repayment',
        date: '2026-09-15T12:00:00.000Z',
        linkedLoanId: 'L1',
        createdAt: '',
        updatedAt: '',
      },
    ];

    const sharedMap: Record<string, SharedExpense> = {
      e1: {
        id: 'se_e1',
        expenseId: 'e1',
        method: 'equal',
        totalAmountMinor: 34000,
        currency: 'INR',
        payerId: 'self',
        participants: [
          { type: 'self', participantId: 'self', shareMinor: 17000 },
          { type: 'person', participantId: 'p1', shareMinor: 17000 },
        ],
        status: 'active',
        revision: 1,
        createdAt: '',
        updatedAt: '',
      },
    };

    // e1 personal: 170, e2 personal: 100, e3 repayment: 0 => Monthly personal total: 270
    const personalTotal = getMonthlyPersonalTotal(expenses, sharedMap, '2026-09');
    expect(personalTotal).toBe(270);

    // Category personal breakdown
    const catBreakdown = groupByCategoryPersonal(expenses, sharedMap);
    expect(catBreakdown['Food']).toBe(170);
    expect(catBreakdown['Transport']).toBe(100);
    expect(catBreakdown['Loan Repayment']).toBeUndefined();
  });

  describe('Settlement Allocations & Obligation Reconciliation', () => {
    test('reconciles partial repayment against obligations via FIFO', () => {
      // User borrowed ₹500 from Rahul, and later Rahul owes ₹170
      // In this test from user's perspective:
      // Obligation 1: User owes Rahul ₹500
      // Obligation 2: Rahul owes user ₹170
      // User pays Rahul ₹200 (direction: 'sent')
      const obligations = [
        {
          sourceId: 'loan_borrowed_500',
          sourceType: 'loan' as const,
          amountMinor: 50000,
          direction: 'user_owes_counterparty' as const,
          date: '2026-09-01T12:00:00.000Z',
        },
        {
          sourceId: 'se_share_170',
          sourceType: 'shared_expense' as const,
          amountMinor: 17000,
          direction: 'counterparty_owes_user' as const,
          date: '2026-09-02T12:00:00.000Z',
        },
      ];

      // User pays Rahul ₹200
      const settlements: Settlement[] = [
        {
          id: 'stl_user_pays_200',
          counterparty: rahul,
          amountMinor: 20000,
          direction: 'sent',
          currency: 'INR',
          date: '2026-09-03T12:00:00.000Z',
          createdAt: '2026-09-03T12:00:00.000Z',
        },
      ];

      const reconciled = reconcileObligationBalances(obligations, settlements);

      const loanObligation = reconciled.find((o) => o.sourceId === 'loan_borrowed_500')!;
      expect(loanObligation.settledAmountMinor).toBe(20000);
      expect(loanObligation.remainingAmountMinor).toBe(30000);
      expect(loanObligation.isFullySettled).toBe(false);

      const seObligation = reconciled.find((o) => o.sourceId === 'se_share_170')!;
      expect(seObligation.settledAmountMinor).toBe(0);
      expect(seObligation.remainingAmountMinor).toBe(17000);
      expect(seObligation.isFullySettled).toBe(false);
    });

    test('reconciles explicit allocations and tracks full settlement', () => {
      const obligations = [
        {
          sourceId: 'loan_borrowed_500',
          sourceType: 'loan' as const,
          amountMinor: 50000,
          direction: 'user_owes_counterparty' as const,
          date: '2026-09-01T12:00:00.000Z',
        },
      ];

      const settlements: Settlement[] = [
        {
          id: 'stl_part_1',
          counterparty: rahul,
          amountMinor: 30000,
          direction: 'sent',
          currency: 'INR',
          date: '2026-09-02T12:00:00.000Z',
          allocations: [
            {
              sourceType: 'loan',
              sourceId: 'loan_borrowed_500',
              allocatedAmountMinor: 30000,
            },
          ],
          createdAt: '2026-09-02T12:00:00.000Z',
        },
        {
          id: 'stl_part_2',
          counterparty: rahul,
          amountMinor: 20000,
          direction: 'sent',
          currency: 'INR',
          date: '2026-09-03T12:00:00.000Z',
          allocations: [
            {
              sourceType: 'loan',
              sourceId: 'loan_borrowed_500',
              allocatedAmountMinor: 20000,
            },
          ],
          createdAt: '2026-09-03T12:00:00.000Z',
        },
      ];

      const reconciled = reconcileObligationBalances(obligations, settlements);
      const loanObligation = reconciled.find((o) => o.sourceId === 'loan_borrowed_500')!;
      expect(loanObligation.settledAmountMinor).toBe(50000);
      expect(loanObligation.remainingAmountMinor).toBe(0);
      expect(loanObligation.isFullySettled).toBe(true);
    });

    test('generates unique idempotency keys per settlement ID allowing partial repayments', () => {
      const stl1: Settlement = {
        id: 'stl_payment_1',
        counterparty: rahul,
        amountMinor: 10000,
        direction: 'sent',
        currency: 'INR',
        date: '2026-09-01T12:00:00.000Z',
        createdAt: '2026-09-01T12:00:00.000Z',
      };
      const stl2: Settlement = {
        id: 'stl_payment_2',
        counterparty: rahul,
        amountMinor: 15000,
        direction: 'sent',
        currency: 'INR',
        date: '2026-09-02T12:00:00.000Z',
        createdAt: '2026-09-02T12:00:00.000Z',
      };

      const entry1 = generateSettlementLedgerEntry(stl1, 'op_pay1');
      const entry2 = generateSettlementLedgerEntry(stl2, 'op_pay2');

      expect(entry1.idempotencyKey).toBe('stl:stl_payment_1');
      expect(entry2.idempotencyKey).toBe('stl:stl_payment_2');
      expect(entry1.idempotencyKey).not.toBe(entry2.idempotencyKey);
    });
  });
});
