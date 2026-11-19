import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Loan, Person } from '../types/expense';
import type { CounterpartyRef } from '../types/ledger';
import {
  FINANCIAL_STORAGE_KEYS,
  loadFinancialState,
  resetFinancialStorageForTesting,
  recoverFinancialStorage,
  resyncFinancialBackups,
  loadStorageMetadata,
} from '../lib/financialStorage';
import {
  calculateNetBalance,
  getLedgerEntryMonthKey,
  reconcileObligationBalances,
} from '../lib/ledger';
import {
  loadLegacyLoans,
  matchLoanToPeople,
  migrateLegacyLoans,
  confirmLoanMapping,
  isValidLoanDate,
  isValidLoanAmount,
  InvalidLoanAmountError,
} from '../lib/loanMigration';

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

describe('Legacy Loan Migration & People Ledger Integration - Stage 4', () => {
  const PEOPLE_KEY = '@expense-tracker:people-v1';
  const LOANS_KEY = '@expense-tracker:loans-v1';

  const personRahul: Person = {
    id: 'pers_rahul_1',
    name: 'Rahul Sharma',
    phoneNumbers: [{ raw: '9876543210', normalized: '919876543210' }],
    source: 'manual',
    createdAt: '2026-01-01T12:00:00.000Z',
    updatedAt: '2026-01-01T12:00:00.000Z',
  };

  const personPooja1: Person = {
    id: 'pers_pooja_1',
    name: 'Pooja Patel',
    phoneNumbers: [{ raw: '9876500001', normalized: '919876500001' }],
    source: 'manual',
    createdAt: '2026-01-01T12:00:00.000Z',
    updatedAt: '2026-01-01T12:00:00.000Z',
  };

  const personPooja2: Person = {
    id: 'pers_pooja_2',
    name: 'Pooja Patel',
    phoneNumbers: [{ raw: '9876500002', normalized: '919876500002' }],
    source: 'manual',
    createdAt: '2026-01-02T12:00:00.000Z',
    updatedAt: '2026-01-02T12:00:00.000Z',
  };

  const personAmitArchived: Person = {
    id: 'pers_amit_archived',
    name: 'Amit Verma',
    phoneNumbers: [{ raw: '9876599999', normalized: '919876599999' }],
    source: 'manual',
    createdAt: '2026-01-01T12:00:00.000Z',
    updatedAt: '2026-01-01T12:00:00.000Z',
    isArchived: true,
  };

  const sampleRegistry: Person[] = [
    personRahul,
    personPooja1,
    personPooja2,
    personAmitArchived,
  ];

  test('Date validation helper handles valid and invalid date formats', () => {
    expect(isValidLoanDate('2026-06-01T12:00:00.000Z')).toBe(true);
    expect(isValidLoanDate('2026-06-01')).toBe(true);
    expect(isValidLoanDate('')).toBe(false);
    expect(isValidLoanDate(null)).toBe(false);
    expect(isValidLoanDate(undefined)).toBe(false);
    expect(isValidLoanDate('not-a-date')).toBe(false);
  });

  test('Matching State Machine: classifies proposed_match, ambiguous, archived_match, and provisional', () => {
    // 1. Single active match -> proposed_match
    const matchRahul = matchLoanToPeople('Rahul Sharma', sampleRegistry);
    expect(matchRahul.status).toBe('proposed_match');
    expect(matchRahul.proposedPersonId).toBe('pers_rahul_1');
    expect(matchRahul.candidatePersonIds).toEqual(['pers_rahul_1']);

    // Case-insensitive trimming match
    const matchRahulCase = matchLoanToPeople('  rahul sharma  ', sampleRegistry);
    expect(matchRahulCase.status).toBe('proposed_match');
    expect(matchRahulCase.proposedPersonId).toBe('pers_rahul_1');

    // 2. Multiple active matches -> ambiguous
    const matchPooja = matchLoanToPeople('Pooja Patel', sampleRegistry);
    expect(matchPooja.status).toBe('ambiguous');
    expect(matchPooja.proposedPersonId).toBeUndefined();
    expect(matchPooja.candidatePersonIds).toEqual(['pers_pooja_1', 'pers_pooja_2']);

    // 3. Match archived person -> archived_match
    const matchAmit = matchLoanToPeople('Amit Verma', sampleRegistry);
    expect(matchAmit.status).toBe('archived_match');
    expect(matchAmit.proposedPersonId).toBeUndefined();
    expect(matchAmit.candidatePersonIds).toEqual(['pers_amit_archived']);

    // 4. No match in registry -> provisional
    const matchVikram = matchLoanToPeople('Vikram Singh', sampleRegistry);
    expect(matchVikram.status).toBe('provisional');
    expect(matchVikram.proposedPersonId).toBeUndefined();
    expect(matchVikram.candidatePersonIds).toEqual([]);
  });

  test('Scenario 1: Single active match migrates to proposed_match without altering confirmed Person balance', async () => {
    mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

    const loan: Loan = {
      id: 'loan_rahul_1',
      person: 'Rahul Sharma',
      amount: 1000,
      type: 'lent',
      status: 'pending',
      dateGiven: '2026-06-01T12:00:00.000Z',
      createdAt: '2026-06-01T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    const result = await migrateLegacyLoans();
    expect(result.success).toBe(true);
    expect(result.migratedCount).toBe(1);
    expect(result.skippedCount).toBe(0);

    const finState = await loadFinancialState();
    expect(finState.migratedLoanIds).toContain('loan_rahul_1');

    const mapping = finState.loanMappings['loan_rahul_1'];
    expect(mapping).toBeDefined();
    expect(mapping.status).toBe('proposed_match');
    expect(mapping.proposedPersonId).toBe('pers_rahul_1');
    expect(mapping.resolvedPersonId).toBeUndefined();
    expect(mapping.loanHistoricalStatus).toBe('pending');

    // Crucial financial invariant: Person's active balance MUST BE 0!
    const rahulRef: CounterpartyRef = { type: 'person', personId: 'pers_rahul_1' };
    const personBalance = calculateNetBalance(finState.ledgerEntries, rahulRef);
    expect(personBalance).toBe(0);

    // Provisional counterparty holds the balance
    const provRef: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: mapping.counterpartyId! };
    const provBalance = calculateNetBalance(finState.ledgerEntries, provRef);
    expect(provBalance).toBe(100000); // User is owed ₹1000 (+100000 paise)

    // Original loan record in AsyncStorage is untouched
    const storedLoans = await loadLegacyLoans();
    expect(storedLoans).toHaveLength(1);
    expect(storedLoans[0].id).toBe('loan_rahul_1');
  });

  test('Scenario 2: No match in registry migrates to provisional counterparty', async () => {
    mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

    const loan: Loan = {
      id: 'loan_vikram_1',
      person: 'Vikram Singh',
      amount: 500,
      type: 'borrowed',
      status: 'pending',
      dateGiven: '2026-06-05T12:00:00.000Z',
      createdAt: '2026-06-05T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    const result = await migrateLegacyLoans();
    expect(result.success).toBe(true);

    const finState = await loadFinancialState();
    const mapping = finState.loanMappings['loan_vikram_1'];
    expect(mapping.status).toBe('provisional');
    expect(mapping.proposedPersonId).toBeUndefined();
    expect(mapping.resolvedPersonId).toBeUndefined();

    // Borrowed loan -> user owes ₹500 (-50000 paise)
    const provRef: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: mapping.counterpartyId! };
    const provBalance = calculateNetBalance(finState.ledgerEntries, provRef);
    expect(provBalance).toBe(-50000);
  });

  test('Scenario 3: Multiple active matches migrate to ambiguous status with all candidates preserved', async () => {
    mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

    const loan: Loan = {
      id: 'loan_pooja_1',
      person: 'Pooja Patel',
      amount: 750,
      type: 'lent',
      status: 'pending',
      dateGiven: '2026-06-10T12:00:00.000Z',
      createdAt: '2026-06-10T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    const result = await migrateLegacyLoans();
    expect(result.success).toBe(true);

    const finState = await loadFinancialState();
    const mapping = finState.loanMappings['loan_pooja_1'];
    expect(mapping.status).toBe('ambiguous');
    expect(mapping.candidatePersonIds).toEqual(['pers_pooja_1', 'pers_pooja_2']);

    // Neither Pooja's confirmed balance is altered
    const p1Ref: CounterpartyRef = { type: 'person', personId: 'pers_pooja_1' };
    const p2Ref: CounterpartyRef = { type: 'person', personId: 'pers_pooja_2' };
    expect(calculateNetBalance(finState.ledgerEntries, p1Ref)).toBe(0);
    expect(calculateNetBalance(finState.ledgerEntries, p2Ref)).toBe(0);
  });

  test('Scenario 4: Archived person match migrates to archived_match status awaiting user review', async () => {
    mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

    const loan: Loan = {
      id: 'loan_amit_1',
      person: 'Amit Verma',
      amount: 1200,
      type: 'lent',
      status: 'pending',
      dateGiven: '2026-06-12T12:00:00.000Z',
      createdAt: '2026-06-12T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    const result = await migrateLegacyLoans();
    expect(result.success).toBe(true);

    const finState = await loadFinancialState();
    const mapping = finState.loanMappings['loan_amit_1'];
    expect(mapping.status).toBe('archived_match');
    expect(mapping.candidatePersonIds).toEqual(['pers_amit_archived']);

    const amitRef: CounterpartyRef = { type: 'person', personId: 'pers_amit_archived' };
    expect(calculateNetBalance(finState.ledgerEntries, amitRef)).toBe(0);
  });

  test('Scenario 5 (Requirement C): Settled loan with known opening date and unknown settlement date preserves distinct dates', async () => {
    mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

    // Known opening date (2026-05-10) but NO settledDate
    const loan: Loan = {
      id: 'loan_neha_settled_undated',
      person: 'Neha',
      amount: 800,
      type: 'lent',
      status: 'settled',
      dateGiven: '2026-05-10T12:00:00.000Z',
      settledDate: undefined, // Missing / unrecorded settlement date
      createdAt: '2026-05-10T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    const result = await migrateLegacyLoans();
    expect(result.success).toBe(true);

    const finState = await loadFinancialState();
    const entries = finState.ledgerEntries.filter((e) => e.sourceId === 'loan_neha_settled_undated');
    expect(entries).toHaveLength(2);

    const openingEntry = entries.find((e) => e.eventType === 'loan_opened')!;
    const settlementEntry = entries.find((e) => e.eventType === 'repayment_received')!;

    expect(openingEntry).toBeDefined();
    expect(settlementEntry).toBeDefined();

    // STRICT REQUIREMENT C VERIFICATIONS:
    // 1. loan_opened uses the original loan.dateGiven
    expect(openingEntry.effectiveDate).toBe('2026-05-10T12:00:00.000Z');
    expect(openingEntry.isUndatedLegacySettlement).toBe(false);

    // 2. Settlement event uses effectiveDate: null when settledDate is missing
    expect(settlementEntry.effectiveDate).toBeNull();
    expect(settlementEntry.isUndatedLegacySettlement).toBe(true);

    // 3. Never use the settlement date as the loan opening date
    expect(openingEntry.effectiveDate).not.toBeNull();

    // 4. Never use dateGiven as a substitute settlement date
    expect(settlementEntry.effectiveDate).not.toBe(loan.dateGiven);

    // 5. Arithmetic balance: opening (+800) + settlement (-800) = 0 exactly
    const provRef: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: openingEntry.counterparty.type === 'legacy_counterparty' ? openingEntry.counterparty.counterpartyId : '' };
    expect(calculateNetBalance(finState.ledgerEntries, provRef)).toBe(0);

    // 6. Undated settlement does not claim monthly analytics
    expect(getLedgerEntryMonthKey(settlementEntry)).toBeNull();
    expect(getLedgerEntryMonthKey(openingEntry)).toBe('2026-05');
  });

  test('Scenario 6 (Requirement C): Settled loan with known opening date and known settlement date preserves both dates', async () => {
    mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

    const loan: Loan = {
      id: 'loan_deepak_settled_dated',
      person: 'Deepak',
      amount: 600,
      type: 'borrowed',
      status: 'settled',
      dateGiven: '2026-04-01T12:00:00.000Z',
      settledDate: '2026-04-20T12:00:00.000Z', // Distinct settlement date
      createdAt: '2026-04-01T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    const result = await migrateLegacyLoans();
    expect(result.success).toBe(true);

    const finState = await loadFinancialState();
    const entries = finState.ledgerEntries.filter((e) => e.sourceId === 'loan_deepak_settled_dated');
    expect(entries).toHaveLength(2);

    const openingEntry = entries.find((e) => e.eventType === 'loan_opened')!;
    const settlementEntry = entries.find((e) => e.eventType === 'repayment_sent')!;

    // Two different date values are preserved
    expect(openingEntry.effectiveDate).toBe('2026-04-01T12:00:00.000Z');
    expect(settlementEntry.effectiveDate).toBe('2026-04-20T12:00:00.000Z');
    expect(openingEntry.effectiveDate).not.toEqual(settlementEntry.effectiveDate);

    expect(openingEntry.signedDeltaMinor).toBe(-60000);
    expect(settlementEntry.signedDeltaMinor).toBe(60000);

    const provRef: CounterpartyRef = { type: 'legacy_counterparty', counterpartyId: openingEntry.counterparty.type === 'legacy_counterparty' ? openingEntry.counterparty.counterpartyId : '' };
    expect(calculateNetBalance(finState.ledgerEntries, provRef)).toBe(0);
  });

  test('Scenario 7: Migration is strictly idempotent and safe on retries', async () => {
    mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

    const loans: Loan[] = [
      {
        id: 'loan_1',
        person: 'Rahul Sharma',
        amount: 1000,
        type: 'lent',
        status: 'pending',
        dateGiven: '2026-06-01T12:00:00.000Z',
        createdAt: '2026-06-01T12:00:00.000Z',
      },
      {
        id: 'loan_2',
        person: 'Vikram Singh',
        amount: 500,
        type: 'borrowed',
        status: 'settled',
        dateGiven: '2026-06-05T12:00:00.000Z',
        settledDate: '2026-06-15T12:00:00.000Z',
        createdAt: '2026-06-05T12:00:00.000Z',
      },
    ];
    mockStorage[LOANS_KEY] = JSON.stringify(loans);

    // First migration run
    const res1 = await migrateLegacyLoans();
    expect(res1.success).toBe(true);
    expect(res1.migratedCount).toBe(2);
    expect(res1.skippedCount).toBe(0);

    const finState1 = await loadFinancialState();
    expect(finState1.migratedLoanIds).toHaveLength(2);
    expect(finState1.ledgerEntries).toHaveLength(3); // loan_1 opened + loan_2 opened + loan_2 settled

    // Second migration run (retry or reboot)
    const res2 = await migrateLegacyLoans();
    expect(res2.success).toBe(true);
    expect(res2.migratedCount).toBe(0); // 0 newly migrated
    expect(res2.skippedCount).toBe(2); // Both skipped

    const finState2 = await loadFinancialState();
    expect(finState2.migratedLoanIds).toHaveLength(2);
    expect(finState2.ledgerEntries).toHaveLength(3); // Exactly identical; 0 duplicates
  });

  test('Scenario 8: Explicit user confirmation (confirmLoanMapping) transitions mapping to linked and updates ledger counterparty', async () => {
    mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

    const loan: Loan = {
      id: 'loan_rahul_confirm',
      person: 'Rahul Sharma',
      amount: 1000,
      type: 'lent',
      status: 'pending',
      dateGiven: '2026-06-01T12:00:00.000Z',
      createdAt: '2026-06-01T12:00:00.000Z',
    };
    mockStorage[LOANS_KEY] = JSON.stringify([loan]);

    await migrateLegacyLoans();

    // Confirm the proposed match
    const confirmRes = await confirmLoanMapping('loan_rahul_confirm', 'pers_rahul_1');
    expect(confirmRes.success).toBe(true);

    const finState = await loadFinancialState();
    const mapping = finState.loanMappings['loan_rahul_confirm'];
    expect(mapping.status).toBe('linked');
    expect(mapping.resolvedPersonId).toBe('pers_rahul_1');
    expect(mapping.resolvedAt).toBeDefined();

    // Now Rahul's confirmed balance reflects the ₹1000 lent loan
    const rahulRef: CounterpartyRef = { type: 'person', personId: 'pers_rahul_1' };
    const personBalance = calculateNetBalance(finState.ledgerEntries, rahulRef);
    expect(personBalance).toBe(100000);
  });

  describe('Migration Input Validation & Name Collision', () => {
    test('Loan amount validation helper rejects zero, negative, NaN, and Infinity', () => {
      expect(isValidLoanAmount(100)).toBe(true);
      expect(isValidLoanAmount(50.5)).toBe(true);
      expect(isValidLoanAmount(0.01)).toBe(true);
      expect(isValidLoanAmount(0)).toBe(false);
      expect(isValidLoanAmount(-100)).toBe(false);
      expect(isValidLoanAmount(NaN)).toBe(false);
      expect(isValidLoanAmount(Infinity)).toBe(false);
      expect(isValidLoanAmount(-Infinity)).toBe(false);
      expect(isValidLoanAmount('100')).toBe(false);
      expect(isValidLoanAmount(null)).toBe(false);
      expect(isValidLoanAmount(undefined)).toBe(false);
    });

    test('Migration rejects loan with zero amount', async () => {
      const loan: Loan = {
        id: 'loan_zero_amt',
        person: 'Ramesh',
        amount: 0,
        type: 'lent',
        status: 'pending',
        dateGiven: '2026-06-01T12:00:00.000Z',
        createdAt: '2026-06-01T12:00:00.000Z',
      };
      mockStorage[LOANS_KEY] = JSON.stringify([loan]);

      await expect(migrateLegacyLoans()).rejects.toThrow(InvalidLoanAmountError);
    });

    test('Migration rejects loan with negative amount', async () => {
      const loan: Loan = {
        id: 'loan_neg_amt',
        person: 'Ramesh',
        amount: -500,
        type: 'lent',
        status: 'pending',
        dateGiven: '2026-06-01T12:00:00.000Z',
        createdAt: '2026-06-01T12:00:00.000Z',
      };
      mockStorage[LOANS_KEY] = JSON.stringify([loan]);

      await expect(migrateLegacyLoans()).rejects.toThrow(InvalidLoanAmountError);
    });

    test('Migration rejects loan with NaN and Infinity amounts', async () => {
      const loanNaN: Loan = {
        id: 'loan_nan_amt',
        person: 'Ramesh',
        amount: NaN,
        type: 'lent',
        status: 'pending',
        dateGiven: '2026-06-01T12:00:00.000Z',
        createdAt: '2026-06-01T12:00:00.000Z',
      };
      mockStorage[LOANS_KEY] = JSON.stringify([loanNaN]);
      await expect(migrateLegacyLoans()).rejects.toThrow(InvalidLoanAmountError);

      const loanInf: Loan = {
        id: 'loan_inf_amt',
        person: 'Ramesh',
        amount: Infinity,
        type: 'lent',
        status: 'pending',
        dateGiven: '2026-06-01T12:00:00.000Z',
        createdAt: '2026-06-01T12:00:00.000Z',
      };
      mockStorage[LOANS_KEY] = JSON.stringify([loanInf]);
      await expect(migrateLegacyLoans()).rejects.toThrow(InvalidLoanAmountError);
    });

    test('Colliding active and archived names are flagged ambiguous and never silently selected', () => {
      const collidingRegistry: Person[] = [
        {
          id: 'pers_suresh_active',
          name: 'Suresh Rao',
          phoneNumbers: [{ raw: '9876500010', normalized: '919876500010' }],
          source: 'manual',
          createdAt: '2026-01-01T12:00:00.000Z',
          updatedAt: '2026-01-01T12:00:00.000Z',
          isArchived: false,
        },
        {
          id: 'pers_suresh_archived',
          name: 'Suresh Rao',
          phoneNumbers: [{ raw: '9876500011', normalized: '919876500011' }],
          source: 'manual',
          createdAt: '2026-01-02T12:00:00.000Z',
          updatedAt: '2026-01-02T12:00:00.000Z',
          isArchived: true,
        },
      ];

      const match = matchLoanToPeople('Suresh Rao', collidingRegistry);
      expect(match.status).toBe('ambiguous');
      expect(match.proposedPersonId).toBeUndefined(); // Crucial: NOT silently proposed!
      expect(match.candidatePersonIds).toContain('pers_suresh_active');
      expect(match.candidatePersonIds).toContain('pers_suresh_archived');
      expect(match.candidatePersonIds).toHaveLength(2);
    });
  });

  describe('Source-Level Settlement Reconciliation', () => {
    test('Two loans for same counterparty: settled Loan A closes Loan A specifically and does NOT reduce pending Loan B', async () => {
      // Loan A: ₹500 borrowed, settled
      const loanA: Loan = {
        id: 'loan_A_500',
        person: 'Karan Mehra',
        amount: 500,
        type: 'borrowed',
        status: 'settled',
        dateGiven: '2026-06-01T12:00:00.000Z',
        settledDate: '2026-06-15T12:00:00.000Z',
        createdAt: '2026-06-01T12:00:00.000Z',
      };

      // Loan B: ₹300 borrowed, pending
      const loanB: Loan = {
        id: 'loan_B_300',
        person: 'Karan Mehra',
        amount: 300,
        type: 'borrowed',
        status: 'pending',
        dateGiven: '2026-06-10T12:00:00.000Z',
        createdAt: '2026-06-10T12:00:00.000Z',
      };

      mockStorage[LOANS_KEY] = JSON.stringify([loanA, loanB]);
      const res = await migrateLegacyLoans();
      expect(res.success).toBe(true);

      const finState = await loadFinancialState();
      expect(finState.ledgerEntries).toHaveLength(3); // A opened, A settled, B opened

      // Mapping check: Both point to the same provisional counterparty
      const mappingA = finState.loanMappings['loan_A_500'];
      const mappingB = finState.loanMappings['loan_B_300'];
      expect(mappingA.counterpartyId).toBe(mappingB.counterpartyId);

      const provRef: CounterpartyRef = {
        type: 'legacy_counterparty',
        counterpartyId: mappingA.counterpartyId!,
      };

      // 1. Overall net balance calculation:
      // Loan A opened (-500) + Loan A repayment (+500) + Loan B opened (-300) = -300
      const netBalance = calculateNetBalance(finState.ledgerEntries, provRef);
      expect(netBalance).toBe(-30000); // User owes ₹300 payable (-30000 paise)

      // 2. Source-level obligation reconciliation:
      const obligations = [
        {
          sourceId: 'loan_A_500',
          sourceType: 'loan' as const,
          amountMinor: 50000,
          direction: 'user_owes_counterparty' as const,
          date: '2026-06-01',
        },
        {
          sourceId: 'loan_B_300',
          sourceType: 'loan' as const,
          amountMinor: 30000,
          direction: 'user_owes_counterparty' as const,
          date: '2026-06-10',
        },
      ];

      // Settlement explicitly linked to Loan A
      const settlements = [
        {
          id: 'stl_loan_A',
          counterparty: provRef,
          amountMinor: 50000,
          direction: 'sent' as const,
          currency: 'INR' as const,
          date: '2026-06-15T12:00:00.000Z',
          createdAt: '2026-06-15T12:00:00.000Z',
          linkedLoanId: 'loan_A_500', // Explicit source targeting
        },
      ];

      const summaries = reconcileObligationBalances(obligations, settlements);
      expect(summaries).toHaveLength(2);

      const summaryA = summaries.find((s) => s.sourceId === 'loan_A_500')!;
      const summaryB = summaries.find((s) => s.sourceId === 'loan_B_300')!;

      // Loan A is completely closed and settled
      expect(summaryA.originalAmountMinor).toBe(50000);
      expect(summaryA.settledAmountMinor).toBe(50000);
      expect(summaryA.remainingAmountMinor).toBe(0);
      expect(summaryA.isFullySettled).toBe(true);

      // Loan B is completely open and unaffected by Loan A's settlement
      expect(summaryB.originalAmountMinor).toBe(30000);
      expect(summaryB.settledAmountMinor).toBe(0); // NOT reduced by generic FIFO!
      expect(summaryB.remainingAmountMinor).toBe(30000);
      expect(summaryB.isFullySettled).toBe(false);
    });
  });

  describe('confirmLoanMapping Transaction Safety & Fault Injection', () => {
    test('Validates selected Person exists before confirmation', async () => {
      mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

      const loan: Loan = {
        id: 'loan_validate_person',
        person: 'Rahul Sharma',
        amount: 1000,
        type: 'lent',
        status: 'pending',
        dateGiven: '2026-06-01T12:00:00.000Z',
        createdAt: '2026-06-01T12:00:00.000Z',
      };
      mockStorage[LOANS_KEY] = JSON.stringify([loan]);
      await migrateLegacyLoans();

      // Attempt to link to non-existent person ID
      await expect(
        confirmLoanMapping('loan_validate_person', 'pers_non_existent_999')
      ).rejects.toThrow(/person not found in registry/);

      // Verify mapping remains in proposed_match
      const finState = await loadFinancialState();
      expect(finState.loanMappings['loan_validate_person'].status).toBe('proposed_match');
    });

    test('Crash during confirmLoanMapping preserves staged journal and cannot leave partially re-linked state', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockStorage[PEOPLE_KEY] = JSON.stringify(sampleRegistry);

      const loan: Loan = {
        id: 'loan_confirm_crash',
        person: 'Rahul Sharma',
        amount: 1000,
        type: 'lent',
        status: 'pending',
        dateGiven: '2026-06-01T12:00:00.000Z',
        createdAt: '2026-06-01T12:00:00.000Z',
      };
      mockStorage[LOANS_KEY] = JSON.stringify([loan]);
      await migrateLegacyLoans();

      // Hook setItem to fail on Step 2 (METADATA) during confirmLoanMapping
      const originalSetItem = AsyncStorage.setItem;
      let failMetadataOnce = true;
      // @ts-ignore
      AsyncStorage.setItem = async (key: string, val: string) => {
        if (key === FINANCIAL_STORAGE_KEYS.METADATA && failMetadataOnce) {
          failMetadataOnce = false;
          throw new Error('Disk metadata failure during confirm');
        }
        return originalSetItem(key, val);
      };

      const confirmResult = await confirmLoanMapping('loan_confirm_crash', 'pers_rahul_1');
      expect(confirmResult.success).toBe(false);
      expect(confirmResult.status).toBe('pending_recovery');

      // Primary state was NOT partially modified: status is still proposed_match
      const stateBeforeRecovery = await loadFinancialState();
      expect(stateBeforeRecovery.loanMappings['loan_confirm_crash'].status).toBe('proposed_match');

      // Ledger entries remain under provisional counterparty
      const entryBefore = stateBeforeRecovery.ledgerEntries.find((e) => e.sourceId === 'loan_confirm_crash')!;
      expect(entryBefore.counterparty.type).toBe('legacy_counterparty');

      // Restore disk setItem
      // @ts-ignore
      AsyncStorage.setItem = originalSetItem;

      // Startup recovery replays and finalizes confirmation cleanly
      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('replayed');

      const stateAfterRecovery = await loadFinancialState();
      const mappingAfter = stateAfterRecovery.loanMappings['loan_confirm_crash'];
      expect(mappingAfter.status).toBe('linked');
      expect(mappingAfter.resolvedPersonId).toBe('pers_rahul_1');

      const entryAfter = stateAfterRecovery.ledgerEntries.find((e) => e.sourceId === 'loan_confirm_crash')!;
      expect(entryAfter.counterparty.type).toBe('person');
      if (entryAfter.counterparty.type === 'person') {
        expect(entryAfter.counterparty.personId).toBe('pers_rahul_1');
      }

      warnSpy.mockRestore();
    });
  });

  describe('Migration-Specific WAL Fault Injection & Crash Recovery', () => {
    const loanToMigrate: Loan = {
      id: 'loan_wal_fault_1',
      person: 'Vikram Singh',
      amount: 1500,
      type: 'lent',
      status: 'settled',
      dateGiven: '2026-06-01T12:00:00.000Z',
      settledDate: '2026-06-20T12:00:00.000Z',
      createdAt: '2026-06-01T12:00:00.000Z',
    };

    test('Crash 1: Crash after journal write but before pending metadata', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockStorage[LOANS_KEY] = JSON.stringify([loanToMigrate]);

      // Fail on Step 2 (METADATA)
      const originalSetItem = AsyncStorage.setItem;
      let failOnce = true;
      // @ts-ignore
      AsyncStorage.setItem = async (key: string, val: string) => {
        if (key === FINANCIAL_STORAGE_KEYS.METADATA && failOnce) {
          failOnce = false;
          throw new Error('Simulated crash after journal write');
        }
        return originalSetItem(key, val);
      };

      const res = await migrateLegacyLoans();
      expect(res.success).toBe(false);

      // Journal exists on disk, but primary is completely unwritten
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeDefined();
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      // Restore setItem
      // @ts-ignore
      AsyncStorage.setItem = originalSetItem;

      // Startup recovery replays the journal
      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('replayed');

      // Verified: exactly 1 mapping, 1 opening entry, 1 settlement entry, 1 provisional counterparty
      const finState = await loadFinancialState();
      expect(Object.keys(finState.loanMappings)).toHaveLength(1);
      expect(finState.loanMappings['loan_wal_fault_1']).toBeDefined();
      expect(finState.ledgerEntries).toHaveLength(2); // 1 opened + 1 settled
      expect(Object.keys(finState.legacyCounterparties)).toHaveLength(1);
      expect(finState.migratedLoanIds).toEqual(['loan_wal_fault_1']);

      // Subsequent retry of migrateLegacyLoans skips cleanly
      const retryRes = await migrateLegacyLoans();
      expect(retryRes.success).toBe(true);
      expect(retryRes.migratedCount).toBe(0);
      expect(retryRes.skippedCount).toBe(1);

      warnSpy.mockRestore();
    });

    test('Crash 2: Crash after pending metadata but before financial primary', async () => {
      mockStorage[LOANS_KEY] = JSON.stringify([loanToMigrate]);

      // Stage journal and pending metadata
      const now = new Date().toISOString();
      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify({
        txId: 'tx_mig_crash_2',
        operationId: 'op_mig_crash_2',
        action: 'migrate_legacy_loan',
        status: 'pending',
        payload: {
          ledgerEntries: [
            {
              id: 'ledg_loan_c2',
              counterparty: { type: 'legacy_counterparty', counterpartyId: 'prov_vikram' },
              currency: 'INR',
              eventType: 'loan_opened',
              sourceType: 'loan',
              sourceId: 'loan_wal_fault_1',
              amountMinor: 150000,
              signedDeltaMinor: 150000,
              operationId: 'op_c2_1',
              idempotencyKey: 'loan:loan_wal_fault_1',
              effectiveDate: '2026-06-01',
              createdAt: now,
            },
            {
              id: 'ledg_stl_c2',
              counterparty: { type: 'legacy_counterparty', counterpartyId: 'prov_vikram' },
              currency: 'INR',
              eventType: 'repayment_received',
              sourceType: 'loan',
              sourceId: 'loan_wal_fault_1',
              amountMinor: 150000,
              signedDeltaMinor: -150000,
              operationId: 'op_c2_2',
              idempotencyKey: 'loan_settle:loan_wal_fault_1',
              effectiveDate: '2026-06-20',
              createdAt: now,
            },
          ],
          loanMapping: {
            loanId: 'loan_wal_fault_1',
            originalPersonName: 'Vikram Singh',
            status: 'provisional',
            loanHistoricalStatus: 'settled',
            counterpartyId: 'prov_vikram',
            candidatePersonIds: [],
            createdAt: now,
          },
          legacyCounterparty: {
            id: 'prov_vikram',
            displayName: 'Vikram Singh',
            originalLoanIds: ['loan_wal_fault_1'],
            createdAt: now,
          },
        },
        createdAt: now,
      });

      mockStorage[FINANCIAL_STORAGE_KEYS.METADATA] = JSON.stringify({
        lastCommittedRevision: 0,
        pendingRevision: 1,
        pendingTxId: 'tx_mig_crash_2',
        backupRevision: 0,
        isBackupStale: true,
        recoveryRequired: false,
        updatedAt: now,
      });

      // Primary unwritten
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL]).toBeUndefined();

      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('replayed');

      // Verify on disk: exactly 1 mapping, 1 opening entry, 1 settlement entry, 1 provisional counterparty
      const finState = await loadFinancialState();
      expect(finState.loanMappings['loan_wal_fault_1']).toBeDefined();
      expect(finState.ledgerEntries).toHaveLength(2);
      expect(finState.legacyCounterparties['prov_vikram']).toBeDefined();
      expect(finState.migratedLoanIds).toContain('loan_wal_fault_1');

      // Journal safely retired
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();
    });

    test('Crash 3: Crash after financial primary written but before commit metadata finalized', async () => {
      mockStorage[LOANS_KEY] = JSON.stringify([loanToMigrate]);

      const now = new Date().toISOString();
      const tx = {
        txId: 'tx_mig_crash_3',
        operationId: 'op_mig_crash_3',
        action: 'migrate_legacy_loan',
        status: 'pending',
        payload: {
          ledgerEntries: [
            {
              id: 'ledg_loan_c3',
              counterparty: { type: 'legacy_counterparty', counterpartyId: 'prov_vikram' },
              currency: 'INR',
              eventType: 'loan_opened',
              sourceType: 'loan',
              sourceId: 'loan_wal_fault_1',
              amountMinor: 150000,
              signedDeltaMinor: 150000,
              operationId: 'op_c3_1',
              idempotencyKey: 'loan:loan_wal_fault_1',
              effectiveDate: '2026-06-01',
              createdAt: now,
            },
          ],
          loanMapping: {
            loanId: 'loan_wal_fault_1',
            originalPersonName: 'Vikram Singh',
            status: 'provisional',
            loanHistoricalStatus: 'settled',
            counterpartyId: 'prov_vikram',
            candidatePersonIds: [],
            createdAt: now,
          },
        },
        createdAt: now,
      };

      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);

      // Financial primary was written with intended revision 1
      mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = JSON.stringify({
        version: 1,
        commitRevision: 1,
        sharedExpenses: {},
        ledgerEntries: tx.payload.ledgerEntries,
        settlements: [],
        loanMappings: { loan_wal_fault_1: tx.payload.loanMapping },
        legacyCounterparties: {},
        migratedLoanIds: ['loan_wal_fault_1'],
        updatedAt: now,
      });

      // Commit metadata was NOT finalized (still has pending revision 1)
      mockStorage[FINANCIAL_STORAGE_KEYS.METADATA] = JSON.stringify({
        lastCommittedRevision: 0,
        pendingRevision: 1,
        pendingTxId: 'tx_mig_crash_3',
        backupRevision: 0,
        isBackupStale: true,
        recoveryRequired: false,
        updatedAt: now,
      });

      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('retired_already_applied');

      const meta = await loadStorageMetadata();
      expect(meta.lastCommittedRevision).toBe(1);
      expect(meta.backupRevision).toBe(1);
      expect(meta.isBackupStale).toBe(false);
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();

      // Zero duplicate entries
      const finState = await loadFinancialState();
      expect(finState.ledgerEntries).toHaveLength(1);
    });

    test('Crash 4: Crash after commit metadata finalized but before backup synchronization', async () => {
      const now = new Date().toISOString();
      const tx = {
        txId: 'tx_mig_crash_4',
        operationId: 'op_mig_crash_4',
        action: 'migrate_legacy_loan',
        status: 'pending',
        payload: {
          ledgerEntries: [],
          loanMapping: {
            loanId: 'loan_wal_fault_1',
            originalPersonName: 'Vikram Singh',
            status: 'provisional',
            loanHistoricalStatus: 'settled',
            counterpartyId: 'prov_vikram',
            candidatePersonIds: [],
            createdAt: now,
          },
        },
        createdAt: now,
      };

      mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL] = JSON.stringify(tx);
      mockStorage[FINANCIAL_STORAGE_KEYS.FINANCIAL] = JSON.stringify({
        version: 1,
        commitRevision: 1,
        sharedExpenses: {},
        ledgerEntries: [],
        settlements: [],
        loanMappings: { loan_wal_fault_1: tx.payload.loanMapping },
        legacyCounterparties: {},
        migratedLoanIds: ['loan_wal_fault_1'],
        updatedAt: now,
      });

      // Commit metadata finalized, but backups missing
      mockStorage[FINANCIAL_STORAGE_KEYS.METADATA] = JSON.stringify({
        lastCommittedRevision: 1,
        lastCommittedTxId: 'tx_mig_crash_4',
        backupRevision: 0,
        isBackupStale: true,
        recoveryRequired: false,
        updatedAt: now,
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

    test('Crash 5: Backup write failure during migration preserves journal, flags stale, and resyncs cleanly', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockStorage[LOANS_KEY] = JSON.stringify([loanToMigrate]);

      // Hook setItem to fail on FINANCIAL_BACKUP
      const originalSetItem = AsyncStorage.setItem;
      // @ts-ignore
      AsyncStorage.setItem = async (key: string, val: string) => {
        if (key === FINANCIAL_STORAGE_KEYS.FINANCIAL_BACKUP) {
          throw new Error('Simulated backup disk write failure');
        }
        return originalSetItem(key, val);
      };

      const res = await migrateLegacyLoans();
      // Primary was committed, but backup failed
      expect(res.success).toBe(true);

      const meta = await loadStorageMetadata();
      expect(meta.isBackupStale).toBe(true);
      expect(meta.recoveryRequired).toBe(true);
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeDefined();

      // Restore setItem and resync backups
      // @ts-ignore
      AsyncStorage.setItem = originalSetItem;

      await resyncFinancialBackups();

      const metaAfter = await loadStorageMetadata();
      expect(metaAfter.isBackupStale).toBe(false);
      expect(metaAfter.recoveryRequired).toBe(false);
      expect(mockStorage[FINANCIAL_STORAGE_KEYS.JOURNAL]).toBeUndefined();

      warnSpy.mockRestore();
    });
  });
});
