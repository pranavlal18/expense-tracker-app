import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {
  generateStatementData,
  buildStatementHTML,
  generateAndShareStatementPDF,
  type StatementData,
} from '../lib/statementService';
import type { Expense, Loan, Person } from '../types/expense';
import type { FinancialState, LedgerEntry, SharedExpense, Settlement } from '../types/ledger';

describe('Statement Service - Accounting & Data Generation', () => {
  const alice: Person = {
    id: 'pers_alice_1',
    name: 'Alice Sharma',
    phoneNumbers: [{ raw: '+91 98765 43210', normalized: '919876543210', label: 'mobile' }],
    source: 'contacts',
    createdAt: '2026-02-01T12:00:00.000Z',
    updatedAt: '2026-02-01T12:00:00.000Z',
  };

  const bob: Person = {
    id: 'pers_bob_1',
    name: 'Bob Verma',
    phoneNumbers: [{ raw: '+91 91234 56789', normalized: '919123456789', label: 'mobile' }],
    source: 'manual',
    createdAt: '2026-02-01T12:00:00.000Z',
    updatedAt: '2026-02-01T12:00:00.000Z',
  };

  test('generates RECEIVABLE statement with active shared expense obligations', () => {
    const expense: Expense = {
      id: 'exp_1',
      amount: 1000,
      category: 'Food',
      date: '2026-02-10T12:00:00.000Z',
      note: 'Team Dinner',
      createdAt: '2026-02-10T12:00:00.000Z',
      updatedAt: '2026-02-10T12:00:00.000Z',
    };

    const sharedExpense: SharedExpense = {
      id: 'se_1',
      expenseId: 'exp_1',
      method: 'equal',
      totalAmountMinor: 100000,
      currency: 'INR',
      payerId: 'self',
      participants: [
        { type: 'self', participantId: 'self', shareMinor: 50000 },
        { type: 'person', participantId: 'pers_alice_1', shareMinor: 50000 },
      ],
      status: 'active',
      revision: 1,
      createdAt: '2026-02-10T12:00:00.000Z',
      updatedAt: '2026-02-10T12:00:00.000Z',
    };

    const ledgerEntry: LedgerEntry = {
      id: 'ledg_1',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se_1',
      amountMinor: 50000,
      signedDeltaMinor: 50000, // +paise: Alice owes user
      operationId: 'op_1',
      idempotencyKey: 'key_1',
      effectiveDate: '2026-02-10T12:00:00.000Z',
      createdAt: '2026-02-10T12:00:00.000Z',
    };

    const financialState: FinancialState = {
      version: 1,
      sharedExpenses: { se_1: sharedExpense },
      ledgerEntries: [ledgerEntry],
      settlements: [],
      loanMappings: {},
      legacyCounterparties: {},
      migratedLoanIds: [],
      updatedAt: '2026-02-10T12:00:00.000Z',
    };

    const statement = generateStatementData({
      person: alice,
      expenses: [expense],
      loans: [],
      financialState,
      nowISO: '2026-02-15T12:00:00.000Z',
    });

    expect(statement.personName).toBe('Alice Sharma');
    expect(statement.balanceDirection).toBe('RECEIVABLE');
    expect(statement.totalOutstandingRupees).toBe(500);
    expect(statement.items.length).toBe(1);
    expect(statement.items[0].description).toBe('Team Dinner');
    expect(statement.items[0].date).toBe('2026-02-10');
    expect(statement.items[0].amountRupees).toBe(500);
    expect(statement.items[0].isPartiallySettled).toBe(false);
  });

  test('generates PAYABLE statement for borrowed loan obligation', () => {
    const loan: Loan = {
      id: 'loan_borrowed_1',
      person: 'Bob Verma',
      amount: 450,
      type: 'borrowed',
      dateGiven: '2026-02-05T12:00:00.000Z',
      status: 'pending',
      note: 'Auto Rickshaw fare',
      createdAt: '2026-02-05T12:00:00.000Z',
    };

    const ledgerEntry: LedgerEntry = {
      id: 'ledg_loan_1',
      counterparty: { type: 'person', personId: 'pers_bob_1' },
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'loan_borrowed_1',
      amountMinor: 45000,
      signedDeltaMinor: -45000, // -paise: user owes Bob
      operationId: 'op_loan_1',
      idempotencyKey: 'loan:loan_borrowed_1',
      effectiveDate: '2026-02-05T12:00:00.000Z',
      createdAt: '2026-02-05T12:00:00.000Z',
      note: 'Auto Rickshaw fare',
    };

    const financialState: FinancialState = {
      version: 1,
      sharedExpenses: {},
      ledgerEntries: [ledgerEntry],
      settlements: [],
      loanMappings: {},
      legacyCounterparties: {},
      migratedLoanIds: [],
      updatedAt: '2026-02-05T12:00:00.000Z',
    };

    const statement = generateStatementData({
      person: bob,
      expenses: [],
      loans: [loan],
      financialState,
      nowISO: '2026-02-15T12:00:00.000Z',
    });

    expect(statement.personName).toBe('Bob Verma');
    expect(statement.balanceDirection).toBe('PAYABLE');
    expect(statement.totalOutstandingRupees).toBe(450);
    expect(statement.items.length).toBe(1);
    expect(statement.items[0].description).toBe('Auto Rickshaw fare');
    expect(statement.items[0].amountRupees).toBe(450);
    expect(statement.items[0].direction).toBe('payable');
  });

  test('uses source-level remaining balances for partially settled expenses', () => {
    const expense: Expense = {
      id: 'exp_partial',
      amount: 1000,
      category: 'Groceries',
      date: '2026-02-01T12:00:00.000Z',
      note: 'Supermarket bill',
      createdAt: '2026-02-01T12:00:00.000Z',
      updatedAt: '2026-02-01T12:00:00.000Z',
    };

    const sharedExpense: SharedExpense = {
      id: 'se_partial',
      expenseId: 'exp_partial',
      method: 'equal',
      totalAmountMinor: 100000,
      currency: 'INR',
      payerId: 'self',
      participants: [
        { type: 'self', participantId: 'self', shareMinor: 50000 },
        { type: 'person', participantId: 'pers_alice_1', shareMinor: 50000 },
      ],
      status: 'active',
      revision: 1,
      createdAt: '2026-02-01T12:00:00.000Z',
      updatedAt: '2026-02-01T12:00:00.000Z',
    };

    const sharedEntry: LedgerEntry = {
      id: 'ledg_se_partial',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se_partial',
      amountMinor: 50000,
      signedDeltaMinor: 50000,
      operationId: 'op_se_partial',
      idempotencyKey: 'key_se_partial',
      effectiveDate: '2026-02-01T12:00:00.000Z',
      createdAt: '2026-02-01T12:00:00.000Z',
    };

    // Alice paid ₹200 back via cash settlement
    const settlement: Settlement = {
      id: 'stl_alice_1',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      amountMinor: 20000, // ₹200
      direction: 'received',
      currency: 'INR',
      date: '2026-02-05T12:00:00.000Z',
      allocations: [
        {
          sourceType: 'shared_expense',
          sourceId: 'se_partial',
          allocatedAmountMinor: 20000,
        },
      ],
      createdAt: '2026-02-05T12:00:00.000Z',
    };

    const settlementEntry: LedgerEntry = {
      id: 'ledg_stl_alice_1',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      currency: 'INR',
      eventType: 'repayment_received',
      sourceType: 'settlement',
      sourceId: 'stl_alice_1',
      amountMinor: 20000,
      signedDeltaMinor: -20000, // reduces user's receivable
      operationId: 'op_stl_1',
      idempotencyKey: 'settlement:stl_alice_1',
      effectiveDate: '2026-02-05T12:00:00.000Z',
      createdAt: '2026-02-05T12:00:00.000Z',
    };

    const financialState: FinancialState = {
      version: 1,
      sharedExpenses: { se_partial: sharedExpense },
      ledgerEntries: [sharedEntry, settlementEntry],
      settlements: [settlement],
      loanMappings: {},
      legacyCounterparties: {},
      migratedLoanIds: [],
      updatedAt: '2026-02-05T12:00:00.000Z',
    };

    const statement = generateStatementData({
      person: alice,
      expenses: [expense],
      loans: [],
      financialState,
    });

    // Net balance is 500 - 200 = 300
    expect(statement.balanceDirection).toBe('RECEIVABLE');
    expect(statement.totalOutstandingRupees).toBe(300);
    expect(statement.items.length).toBe(1);
    expect(statement.items[0].description).toBe('Supermarket bill');
    // Remaining amount is ₹300, not the original ₹500
    expect(statement.items[0].amountRupees).toBe(300);
    expect(statement.items[0].originalAmountRupees).toBe(500);
    expect(statement.items[0].isPartiallySettled).toBe(true);
  });

  test('excludes fully settled and voided obligations', () => {
    // 1. Fully settled obligation
    const exp1: Expense = {
      id: 'exp_settled',
      amount: 400,
      category: 'Coffee',
      date: '2026-02-01T12:00:00.000Z',
      createdAt: '2026-02-01T12:00:00.000Z',
      updatedAt: '2026-02-01T12:00:00.000Z',
    };
    const se1: SharedExpense = {
      id: 'se_settled',
      expenseId: 'exp_settled',
      method: 'equal',
      totalAmountMinor: 40000,
      currency: 'INR',
      payerId: 'self',
      participants: [
        { type: 'self', participantId: 'self', shareMinor: 20000 },
        { type: 'person', participantId: 'pers_alice_1', shareMinor: 20000 },
      ],
      status: 'active',
      revision: 1,
      createdAt: '2026-02-01T12:00:00.000Z',
      updatedAt: '2026-02-01T12:00:00.000Z',
    };
    const ledg1: LedgerEntry = {
      id: 'ledg_se_settled',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      currency: 'INR',
      eventType: 'shared_expense_share',
      sourceType: 'shared_expense',
      sourceId: 'se_settled',
      amountMinor: 20000,
      signedDeltaMinor: 20000,
      operationId: 'op_1',
      idempotencyKey: 'k_1',
      effectiveDate: '2026-02-01T12:00:00.000Z',
      createdAt: '2026-02-01T12:00:00.000Z',
    };
    const stl1: Settlement = {
      id: 'stl_full_1',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      amountMinor: 20000,
      direction: 'received',
      currency: 'INR',
      date: '2026-02-02T12:00:00.000Z',
      allocations: [{ sourceType: 'shared_expense', sourceId: 'se_settled', allocatedAmountMinor: 20000 }],
      createdAt: '2026-02-02T12:00:00.000Z',
    };
    const stlEntry1: LedgerEntry = {
      id: 'ledg_stl_full_1',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      currency: 'INR',
      eventType: 'repayment_received',
      sourceType: 'settlement',
      sourceId: 'stl_full_1',
      amountMinor: 20000,
      signedDeltaMinor: -20000,
      operationId: 'op_2',
      idempotencyKey: 'k_2',
      effectiveDate: '2026-02-02T12:00:00.000Z',
      createdAt: '2026-02-02T12:00:00.000Z',
    };

    // 2. Voided obligation
    const seVoided: SharedExpense = {
      id: 'se_voided',
      expenseId: 'exp_voided',
      method: 'equal',
      totalAmountMinor: 60000,
      currency: 'INR',
      payerId: 'self',
      participants: [
        { type: 'self', participantId: 'self', shareMinor: 30000 },
        { type: 'person', participantId: 'pers_alice_1', shareMinor: 30000 },
      ],
      status: 'voided',
      revision: 2,
      createdAt: '2026-02-03T12:00:00.000Z',
      updatedAt: '2026-02-03T12:00:00.000Z',
    };

    const financialState: FinancialState = {
      version: 1,
      sharedExpenses: { se_settled: se1, se_voided: seVoided },
      ledgerEntries: [ledg1, stlEntry1],
      settlements: [stl1],
      loanMappings: {},
      legacyCounterparties: {},
      migratedLoanIds: [],
      updatedAt: '2026-02-03T12:00:00.000Z',
    };

    const statement = generateStatementData({
      person: alice,
      expenses: [exp1],
      loans: [],
      financialState,
    });

    expect(statement.balanceDirection).toBe('SETTLED');
    expect(statement.totalOutstandingRupees).toBe(0);
    expect(statement.items.length).toBe(0);
  });

  test('handles migrated legacy loans without double-counting', () => {
    // One pending loan migrated, one settled loan migrated
    const pendingLoan: Loan = {
      id: 'loan_mig_pending',
      person: 'Alice Sharma',
      amount: 600,
      type: 'lent',
      dateGiven: '2026-01-10T12:00:00.000Z',
      status: 'pending',
      note: 'Concert ticket',
      createdAt: '2026-01-10T12:00:00.000Z',
    };

    const settledLoan: Loan = {
      id: 'loan_mig_settled',
      person: 'Alice Sharma',
      amount: 1200,
      type: 'lent',
      dateGiven: '2026-01-01T12:00:00.000Z',
      status: 'settled',
      settledDate: '2026-01-05T12:00:00.000Z',
      note: 'Hotel booking',
      createdAt: '2026-01-01T12:00:00.000Z',
    };

    // Ledger entries created by loanMigration.ts
    const openingPending: LedgerEntry = {
      id: 'ledg_loan_mig_pending',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'loan_mig_pending',
      amountMinor: 60000,
      signedDeltaMinor: 60000,
      operationId: 'op_mig_1',
      idempotencyKey: 'loan:loan_mig_pending',
      effectiveDate: '2026-01-10T12:00:00.000Z',
      createdAt: '2026-01-10T12:00:00.000Z',
      note: 'Concert ticket',
    };

    const openingSettled: LedgerEntry = {
      id: 'ledg_loan_mig_settled',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      currency: 'INR',
      eventType: 'loan_opened',
      sourceType: 'loan',
      sourceId: 'loan_mig_settled',
      amountMinor: 120000,
      signedDeltaMinor: 120000,
      operationId: 'op_mig_2',
      idempotencyKey: 'loan:loan_mig_settled',
      effectiveDate: '2026-01-01T12:00:00.000Z',
      createdAt: '2026-01-01T12:00:00.000Z',
      note: 'Hotel booking',
    };

    const repaymentSettled: LedgerEntry = {
      id: 'ledg_stl_loan_mig_settled',
      counterparty: { type: 'person', personId: 'pers_alice_1' },
      currency: 'INR',
      eventType: 'repayment_received',
      sourceType: 'loan',
      sourceId: 'loan_mig_settled',
      amountMinor: 120000,
      signedDeltaMinor: -120000,
      operationId: 'op_mig_stl_2',
      idempotencyKey: 'loan_settle:loan_mig_settled',
      effectiveDate: '2026-01-05T12:00:00.000Z',
      createdAt: '2026-01-05T12:00:00.000Z',
      note: 'Settled: Hotel booking',
    };

    const financialState: FinancialState = {
      version: 1,
      sharedExpenses: {},
      ledgerEntries: [openingPending, openingSettled, repaymentSettled],
      settlements: [],
      loanMappings: {},
      legacyCounterparties: {},
      migratedLoanIds: [],
      updatedAt: '2026-01-10T12:00:00.000Z',
    };

    const statement = generateStatementData({
      person: alice,
      expenses: [],
      loans: [pendingLoan, settledLoan],
      financialState,
    });

    // Settled loan of 1200 should NOT be included. Only pending loan of 600 should be active.
    expect(statement.balanceDirection).toBe('RECEIVABLE');
    expect(statement.totalOutstandingRupees).toBe(600);
    expect(statement.items.length).toBe(1);
    expect(statement.items[0].description).toBe('Concert ticket');
    expect(statement.items[0].amountRupees).toBe(600);
  });

  test('does not modify financial state or ledger entries (strictly read-only)', () => {
    const financialState: FinancialState = {
      version: 1,
      sharedExpenses: {},
      ledgerEntries: [
        {
          id: 'ledg_ro_1',
          counterparty: { type: 'person', personId: 'pers_alice_1' },
          currency: 'INR',
          eventType: 'loan_opened',
          sourceType: 'loan',
          sourceId: 'loan_ro_1',
          amountMinor: 50000,
          signedDeltaMinor: 50000,
          operationId: 'op_ro',
          idempotencyKey: 'key_ro',
          effectiveDate: '2026-02-01T12:00:00.000Z',
          createdAt: '2026-02-01T12:00:00.000Z',
        },
      ],
      settlements: [],
      loanMappings: {},
      legacyCounterparties: {},
      migratedLoanIds: [],
      updatedAt: '2026-02-01T12:00:00.000Z',
    };

    const entriesSnapshot = JSON.stringify(financialState.ledgerEntries);
    const settlementsSnapshot = JSON.stringify(financialState.settlements);

    generateStatementData({
      person: alice,
      expenses: [],
      loans: [],
      financialState,
    });

    expect(JSON.stringify(financialState.ledgerEntries)).toBe(entriesSnapshot);
    expect(JSON.stringify(financialState.settlements)).toBe(settlementsSnapshot);
  });
});

describe('Statement Service - HTML Generation & Sharing', () => {
  const sampleStatement: StatementData = {
    personId: 'pers_alice_1',
    personName: 'Alice Sharma',
    balanceDirection: 'RECEIVABLE',
    totalOutstandingMinor: 75000,
    totalOutstandingRupees: 750,
    items: [
      {
        id: 'item_1',
        sourceType: 'shared_expense',
        description: 'Dinner at Bistro',
        category: 'Food',
        date: '2026-02-12',
        amountMinor: 50000,
        amountRupees: 500,
        originalAmountMinor: 50000,
        originalAmountRupees: 500,
        isPartiallySettled: false,
        direction: 'receivable',
      },
      {
        id: 'item_2',
        sourceType: 'loan',
        description: 'Cab fare share',
        category: 'Transport',
        date: '2026-02-14',
        amountMinor: 25000,
        amountRupees: 250,
        originalAmountMinor: 50000,
        originalAmountRupees: 500,
        isPartiallySettled: true,
        direction: 'receivable',
      },
    ],
    generatedDate: '2026-02-15',
    generatedAtISO: '2026-02-15T12:00:00.000Z',
  };

  test('builds valid, minimal, professional HTML with all required fields', () => {
    const html = buildStatementHTML(sampleStatement);

    // Header & branding
    expect(html).toContain('Expense Tracker');
    expect(html).toContain('Expense Statement');

    // Person & date
    expect(html).toContain('Alice Sharma');
    expect(html).toContain('2026-02-15');

    // Balance direction & total
    expect(html).toContain('RECEIVABLE');
    expect(html).toContain('They owe you');
    expect(html).toContain('750');

    // Itemized list
    expect(html).toContain('Dinner at Bistro');
    expect(html).toContain('Category:');
    expect(html).toContain('Cab fare share');
    expect(html).toContain('Partially settled');

    // Footer
    expect(html).toContain('Generated for expense reference.');

    // Forbidden elements
    expect(html).not.toContain('Invoice #');
    expect(html).not.toContain('Tax ID');
    expect(html).not.toContain('GSTIN');
    expect(html).not.toContain('Payment Gateway');
  });

  test('generateAndShareStatementPDF calls Print.printToFileAsync and Sharing.shareAsync', async () => {
    const uri = await generateAndShareStatementPDF(sampleStatement);

    expect(Print.printToFileAsync).toHaveBeenCalledTimes(1);
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      expect.stringContaining('.pdf'),
      expect.objectContaining({
        mimeType: 'application/pdf',
        dialogTitle: expect.stringContaining('Alice Sharma'),
      })
    );
    expect(uri).toBeTruthy();
  });
});
