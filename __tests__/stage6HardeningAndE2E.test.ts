import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  FINANCIAL_STORAGE_KEYS,
  loadFinancialState,
  recoverFinancialStorage,
  resetFinancialStorageForTesting,
  executeFinancialTransaction,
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
  addPerson,
  loadPeople,
} from '../lib/people';
import {
  calculateNetBalance,
} from '../lib/ledger';
import {
  getPersonalSpendingAmount,
  getPersonalSpendingMinor,
} from '../lib/analytics';
import { rupees, minorUnits } from '../lib/expenses';
import type { Expense, Loan, Person } from '../types/expense';
import type { CounterpartyRef } from '../types/ledger';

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

async function createPersonHelper(name: string, rawPhone = '9876543210'): Promise<Person> {
  const res = await addPerson(name, [{ raw: rawPhone }]);
  if (!res.person) throw new Error(`Failed to create person: ${name}`);
  return res.person;
}

describe('Stage 6: Final Hardening, Settlement Accounting, and End-to-End Lifecycles', () => {
  beforeEach(() => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
    resetFinancialStorageForTesting();
  });

  describe('1. Settlement Accounting Validation', () => {
    test('enforces strict integer paise, allocation sum matching, and source/counterparty identity checks', async () => {
      const person = await createPersonHelper('Amit', '9876543201');
      const personRef: CounterpartyRef = { type: 'person', personId: person.id };

      // Invalid amount (non-positive / non-integer)
      await expect(
        recordSettlement({
          counterparty: personRef,
          amountMinor: -100,
          direction: 'received',
          date: '2026-11-19T12:00:00.000Z',
        })
      ).rejects.toThrow(/positive integer in minor units/);

      await expect(
        recordSettlement({
          counterparty: personRef,
          amountMinor: 100.5,
          direction: 'received',
          date: '2026-11-19T12:00:00.000Z',
        })
      ).rejects.toThrow(/positive integer in minor units/);

      // Invalid counterparty
      await expect(
        recordSettlement({
          counterparty: { type: 'person', personId: '' } as any,
          amountMinor: 1000,
          direction: 'received',
          date: '2026-11-19T12:00:00.000Z',
        })
      ).rejects.toThrow(/Valid personId is required/);

      // Allocation sum mismatch (amountMinor 5000 vs allocated 4000)
      await expect(
        recordSettlement({
          counterparty: personRef,
          amountMinor: 5000,
          direction: 'received',
          date: '2026-11-19T12:00:00.000Z',
          allocations: [
            {
              sourceType: 'shared_expense',
              sourceId: 'se_some_id',
              allocatedAmountMinor: 4000,
            },
          ],
        })
      ).rejects.toThrow(/allocations sum \(4000 paise\) does not match total settlement amount \(5000 paise\)/);

      // Empty sourceId
      await expect(
        recordSettlement({
          counterparty: personRef,
          amountMinor: 5000,
          direction: 'received',
          date: '2026-11-19T12:00:00.000Z',
          allocations: [
            {
              sourceType: 'shared_expense',
              sourceId: '',
              allocatedAmountMinor: 5000,
            },
          ],
        })
      ).rejects.toThrow(/must specify a valid sourceId/);
    });

    test('overpayments become explicit credits / refund obligations via signed arithmetic', async () => {
      const person = await createPersonHelper('Priya', '9876543202');
      const personRef: CounterpartyRef = { type: 'person', personId: person.id };

      // User owes Priya ₹500 from a borrowed loan
      const now = new Date().toISOString();
      const loans: Loan[] = [
        {
          id: 'loan_priya_borrowed',
          type: 'borrowed',
          person: 'Priya',
          amount: 500,
          dateGiven: '2026-11-01T12:00:00.000Z',
          status: 'pending',
          createdAt: now,
        },
      ];
      mockStorage['@expense-tracker:loans-v1'] = JSON.stringify(loans);
      await migrateLegacyLoans();
      await confirmLoanMapping('loan_priya_borrowed', person.id);

      let state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, personRef)).toBe(-50000); // -₹500 (user owes Priya)

      // User pays Priya ₹600 cash (overpayment by ₹100 = 10000 paise)
      const settleRes = await recordSettlement({
        counterparty: personRef,
        amountMinor: 60000,
        direction: 'sent', // User paid Priya
        date: '2026-11-19T12:00:00.000Z',
        note: 'User paid ₹600 (includes ₹100 advance/credit)',
        allocations: [
          {
            sourceType: 'general_net',
            sourceId: 'general_net',
            allocatedAmountMinor: 60000,
          },
        ],
      });
      expect(settleRes.success).toBe(true);

      state = await loadFinancialState();
      // Net balance is now +10000 paise (+₹100) -> Priya owes user ₹100 credit!
      const balance = calculateNetBalance(state.ledgerEntries, personRef);
      expect(balance).toBe(10000);
      expect(rupees(balance)).toBe(100);
    });

    test('general_net settlements follow a deterministic FIFO allocation policy', async () => {
      const person = await createPersonHelper('Sneha', '9876543203');
      const personRef: CounterpartyRef = { type: 'person', personId: person.id };

      // Two loans lent to Sneha:
      // Loan 1: ₹300 lent on Nov 1
      // Loan 2: ₹200 lent on Nov 5
      const now = new Date().toISOString();
      const loans: Loan[] = [
        {
          id: 'loan_sneha_1',
          type: 'lent',
          person: 'Sneha',
          amount: 300,
          dateGiven: '2026-11-01T12:00:00.000Z',
          status: 'pending',
          createdAt: '2026-11-01T12:00:00.000Z',
        },
        {
          id: 'loan_sneha_2',
          type: 'lent',
          person: 'Sneha',
          amount: 200,
          dateGiven: '2026-11-05T12:00:00.000Z',
          status: 'pending',
          createdAt: '2026-11-05T12:00:00.000Z',
        },
      ];
      mockStorage['@expense-tracker:loans-v1'] = JSON.stringify(loans);
      await migrateLegacyLoans();
      await confirmLoanMapping('loan_sneha_1', person.id);
      await confirmLoanMapping('loan_sneha_2', person.id);

      // Sneha makes general payment of ₹350 without explicit allocations (defaults to FIFO)
      const stl = await recordSettlement({
        counterparty: personRef,
        amountMinor: 35000,
        direction: 'received',
        date: '2026-11-19T12:00:00.000Z',
        note: 'General UPI repayment',
      });
      expect(stl.success).toBe(true);

      const state = await loadFinancialState();
      const obligations = getReconciledObligations(personRef, state);

      const ob1 = obligations.find((o) => o.sourceId === 'loan_sneha_1');
      const ob2 = obligations.find((o) => o.sourceId === 'loan_sneha_2');

      // Older Loan 1 (₹300) is fully settled
      expect(ob1!.settledAmountMinor).toBe(30000);
      expect(ob1!.remainingAmountMinor).toBe(0);
      expect(ob1!.isFullySettled).toBe(true);

      // Newer Loan 2 (₹200) receives remaining ₹50
      expect(ob2!.settledAmountMinor).toBe(5000);
      expect(ob2!.remainingAmountMinor).toBe(15000); // ₹150 remaining
      expect(ob2!.isFullySettled).toBe(false);

      // Total net balance: 500 - 350 = ₹150 (15000 paise)
      expect(calculateNetBalance(state.ledgerEntries, personRef)).toBe(15000);
    });
  });

  describe('2. Edit and Void After Settlement (Explicit Scenarios A & B)', () => {
    test('Scenario A: Rahul owes ₹170, pays ₹100, user edits share to ₹80 -> user owes Rahul ₹20', async () => {
      // 1. Rahul owes the user ₹170 from a shared expense
      const rahul = await createPersonHelper('Rahul', '9876543204');
      const rahulRef: CounterpartyRef = { type: 'person', personId: rahul.id };
      const expId = 'exp_rahul_a';

      // Shared bill: Total ₹340 (User ₹170, Rahul ₹170 = 17000 paise)
      const createRes = await createSharedExpense({
        expense: {
          id: expId,
          amount: 340,
          category: 'Food',
          date: '2026-11-15T12:00:00.000Z',
          note: 'Dinner with Rahul',
          createdAt: '2026-11-15T12:00:00.000Z',
          updatedAt: '2026-11-15T12:00:00.000Z',
        },
        splitMethod: 'equal',
        participantPersonIds: [rahul.id],
      });
      expect(createRes.success).toBe(true);

      let state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, rahulRef)).toBe(17000); // Rahul owes ₹170

      // 2. Rahul pays ₹100 (10000 paise)
      const settleRes = await recordSettlement({
        counterparty: rahulRef,
        amountMinor: 10000,
        direction: 'received',
        date: '2026-11-16T12:00:00.000Z',
        note: 'Rahul paid ₹100 via UPI',
        allocations: [
          {
            sourceType: 'shared_expense',
            sourceId: `se_${expId}`,
            allocatedAmountMinor: 10000,
          },
        ],
      });
      expect(settleRes.success).toBe(true);

      state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, rahulRef)).toBe(7000); // Rahul owes ₹70

      // 3. The user edits Rahul's share to ₹80 (8000 paise). Total expense becomes ₹250 (User ₹170, Rahul ₹80)
      const editRes = await updateSharedExpense({
        expense: {
          id: expId,
          amount: 250,
          category: 'Food',
          date: '2026-11-15T12:00:00.000Z',
          note: 'Dinner with Rahul (adjusted discount)',
          createdAt: '2026-11-15T12:00:00.000Z',
          updatedAt: '2026-11-19T12:00:00.000Z',
        },
        expectedRevision: 1,
        splitMethod: 'custom',
        customAllocations: [
          { participantId: 'self', shareMinor: 17000 },
          { participantId: rahul.id, shareMinor: 8000 },
        ],
      });
      expect(editRes.success).toBe(true);

      state = await loadFinancialState();
      // Expected result: User owes Rahul ₹20 (-2000 paise)!
      // Math: +17000 (orig share) - 10000 (repayment) - 17000 (reversal) + 8000 (new share) = -2000
      const finalBalance = calculateNetBalance(state.ledgerEntries, rahulRef);
      expect(finalBalance).toBe(-2000);
      expect(rupees(finalBalance)).toBe(-20);

      // Verify every original entry, settlement, and reversal is preserved:
      const rahulEntries = state.ledgerEntries.filter(
        (e) => e.counterparty.type === 'person' && e.counterparty.personId === rahul.id
      );
      expect(rahulEntries).toHaveLength(4);
      expect(rahulEntries[0].eventType).toBe('shared_expense_share'); // +17000
      expect(rahulEntries[1].eventType).toBe('repayment_received');   // -10000
      expect(rahulEntries[2].eventType).toBe('reversal');             // -17000
      expect(rahulEntries[3].eventType).toBe('shared_expense_share'); // +8000

      // Verify persistence across restart and crash recovery
      const rec = await recoverFinancialStorage();
      expect(rec.actionTaken).toBe('none'); // Already clean
      const stateAfterRestart = await loadFinancialState();
      expect(calculateNetBalance(stateAfterRestart.ledgerEntries, rahulRef)).toBe(-2000);
    });

    test('Scenario B: Rahul owes ₹170, pays ₹100, shared expense is voided -> user owes Rahul ₹100 pending refund', async () => {
      // 1. Rahul owes user ₹170
      const rahulB = await createPersonHelper('Rahul B', '9876543205');
      const rahulBRef: CounterpartyRef = { type: 'person', personId: rahulB.id };
      const expId = 'exp_rahul_b';

      await createSharedExpense({
        expense: {
          id: expId,
          amount: 340,
          category: 'Food',
          date: '2026-11-15T12:00:00.000Z',
          note: 'Event booking',
          createdAt: '2026-11-15T12:00:00.000Z',
          updatedAt: '2026-11-15T12:00:00.000Z',
        },
        splitMethod: 'equal',
        participantPersonIds: [rahulB.id],
      });

      let state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, rahulBRef)).toBe(17000); // +₹170

      // 2. Rahul pays ₹100
      await recordSettlement({
        counterparty: rahulBRef,
        amountMinor: 10000,
        direction: 'received',
        date: '2026-11-16T12:00:00.000Z',
        note: 'Advance paid',
        allocations: [
          {
            sourceType: 'shared_expense',
            sourceId: `se_${expId}`,
            allocatedAmountMinor: 10000,
          },
        ],
      });

      state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, rahulBRef)).toBe(7000); // +₹70

      // 3. The shared expense is voided
      const voidRes = await deleteSharedExpense({ expenseId: expId });
      expect(voidRes.success).toBe(true);

      state = await loadFinancialState();
      // Expected result: User owes Rahul ₹100 (-10000 paise) pending refund!
      // Math: +17000 (orig share) - 10000 (repayment) - 17000 (reversal) = -10000
      const finalBalance = calculateNetBalance(state.ledgerEntries, rahulBRef);
      expect(finalBalance).toBe(-10000);
      expect(rupees(finalBalance)).toBe(-100);

      // Verify every original entry is preserved:
      const rahulBEntries = state.ledgerEntries.filter(
        (e) => e.counterparty.type === 'person' && e.counterparty.personId === rahulB.id
      );
      expect(rahulBEntries).toHaveLength(3);
      expect(rahulBEntries[0].eventType).toBe('shared_expense_share'); // +17000
      expect(rahulBEntries[1].eventType).toBe('repayment_received');   // -10000
      expect(rahulBEntries[2].eventType).toBe('reversal');             // -17000

      // Shared expense status is voided
      expect(state.sharedExpenses[expId].status).toBe('voided');

      // Verify persistence across restart and recovery
      await recoverFinancialStorage();
      const stateAfterRestart = await loadFinancialState();
      expect(calculateNetBalance(stateAfterRestart.ledgerEntries, rahulBRef)).toBe(-10000);
    });
  });

  describe('3. Full 13-Step End-to-End Application Lifecycle', () => {
    test('executes complete 13-step lifecycle from creation through migration, settlements, and restart', async () => {
      // Step 1: Add a Person
      const vikram = await createPersonHelper('Vikram', '9876543206');
      expect(vikram.name).toBe('Vikram');

      // Step 2: Create a normal expense (unsplit)
      const normalExpense: Expense = {
        id: 'exp_normal_grocery',
        amount: 450,
        category: 'Food',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Weekly Grocery',
        createdAt: '2026-11-19T12:00:00.000Z',
        updatedAt: '2026-11-19T12:00:00.000Z',
      };
      mockStorage[FINANCIAL_STORAGE_KEYS.EXPENSES] = JSON.stringify([normalExpense]);

      // Step 3: Create an equal shared expense (₹600 Dinner with Vikram -> ₹300 each)
      const dinnerExp: Expense = {
        id: 'exp_dinner_vikram',
        amount: 600,
        category: 'Food',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Team Dinner',
        createdAt: '2026-11-19T12:00:00.000Z',
        updatedAt: '2026-11-19T12:00:00.000Z',
      };
      const dinnerRes = await createSharedExpense({
        expense: dinnerExp,
        splitMethod: 'equal',
        participantPersonIds: [vikram.id],
      });
      expect(dinnerRes.success).toBe(true);

      const vikramRef: CounterpartyRef = { type: 'person', personId: vikram.id };
      let state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, vikramRef)).toBe(30000); // +₹300

      // Step 4: Create a custom shared expense (₹1000 Hotel -> User ₹600, Vikram ₹400)
      const hotelExp: Expense = {
        id: 'exp_hotel_vikram',
        amount: 1000,
        category: 'Bills',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Hotel Booking',
        createdAt: '2026-11-19T12:00:00.000Z',
        updatedAt: '2026-11-19T12:00:00.000Z',
      };
      const hotelRes = await createSharedExpense({
        expense: hotelExp,
        splitMethod: 'custom',
        customAllocations: [
          { participantId: 'self', shareMinor: 60000 },
          { participantId: vikram.id, shareMinor: 40000 },
        ],
      });
      expect(hotelRes.success).toBe(true);

      state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, vikramRef)).toBe(70000); // 300 + 400 = +₹700

      // Step 5: Edit a shared expense (Hotel updated: User ₹700, Vikram ₹300)
      const hotelEditRes = await updateSharedExpense({
        expense: { ...hotelExp, amount: 1000 },
        expectedRevision: 1,
        splitMethod: 'custom',
        customAllocations: [
          { participantId: 'self', shareMinor: 70000 },
          { participantId: vikram.id, shareMinor: 30000 },
        ],
      });
      expect(hotelEditRes.success).toBe(true);

      state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, vikramRef)).toBe(60000); // 300 + 300 = +₹600

      // Step 6: Void a shared expense (Dinner voided)
      const voidDinnerRes = await deleteSharedExpense({ expenseId: dinnerExp.id });
      expect(voidDinnerRes.success).toBe(true);

      state = await loadFinancialState();
      expect(calculateNetBalance(state.ledgerEntries, vikramRef)).toBe(30000); // Only Hotel remaining = +₹300

      // Step 7: Migrate an existing loan (Legacy loan: ₹800 lent to "Vikram")
      const legacyLoans: Loan[] = [
        {
          id: 'loan_vikram_800',
          type: 'lent',
          person: 'Vikram',
          amount: 800,
          dateGiven: '2026-11-01T12:00:00.000Z',
          status: 'pending',
          createdAt: '2026-11-01T12:00:00.000Z',
        },
      ];
      mockStorage['@expense-tracker:loans-v1'] = JSON.stringify(legacyLoans);
      const migRes = await migrateLegacyLoans();
      expect(migRes.migratedCount).toBe(1);

      // Step 8: Review and confirm a loan-to-Person match
      const confirmRes = await confirmLoanMapping('loan_vikram_800', vikram.id);
      expect(confirmRes.success).toBe(true);

      state = await loadFinancialState();
      // Vikram balance: Shared bill (+300) + Migrated loan (+800) = +₹1100 (110000 paise)
      expect(calculateNetBalance(state.ledgerEntries, vikramRef)).toBe(110000);

      // Step 9: Record partial repayment (Vikram pays ₹500 cash)
      const partialStl = await recordSettlement({
        counterparty: vikramRef,
        amountMinor: 50000,
        direction: 'received',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Partial cash payment',
      });
      expect(partialStl.success).toBe(true);

      state = await loadFinancialState();
      // Balance is now 1100 - 500 = +₹600 (60000 paise)
      expect(calculateNetBalance(state.ledgerEntries, vikramRef)).toBe(60000);

      // Step 10: Complete repayment (Vikram pays remaining ₹600)
      const completeStl = await recordSettlement({
        counterparty: vikramRef,
        amountMinor: 60000,
        direction: 'received',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Final settlement',
      });
      expect(completeStl.success).toBe(true);

      state = await loadFinancialState();
      // Step 11: Verify People balances (Settled = ₹0)
      const finalVikramBalance = calculateNetBalance(state.ledgerEntries, vikramRef);
      expect(finalVikramBalance).toBe(0);

      // Step 12: Verify Dues totals
      // Check that migrated loan is not double-counted
      expect(state.migratedLoanIds).toContain('loan_vikram_800');
      const mapping = state.loanMappings['loan_vikram_800'];
      expect(mapping.status).toBe('linked');
      expect(mapping.resolvedPersonId).toBe(vikram.id);

      // Step 13: Restart the application and verify persistence
      const boot = await initializeFinancialSystem();
      expect(boot.recovery.actionTaken).toBe('none');
      const stateAfterBoot = boot.financialState;
      expect(calculateNetBalance(stateAfterBoot.ledgerEntries, vikramRef)).toBe(0);
      expect(stateAfterBoot.sharedExpenses[hotelExp.id].status).toBe('active');
      expect(stateAfterBoot.sharedExpenses[dinnerExp.id].status).toBe('voided');
      expect(stateAfterBoot.settlements).toHaveLength(2);
    });
  });

  describe('4. Personal Consumption & Analytics Integrity Audit', () => {
    test('settlements and loan repayments do NOT inflate personal consumption', async () => {
      const person = await createPersonHelper('Tanvi', '9876543207');
      const personRef: CounterpartyRef = { type: 'person', personId: person.id };

      // Shared expense: Total ₹1000 merchant cash outflow
      // Personal share: User ₹400 (40000 paise), Tanvi ₹600 (60000 paise)
      const exp: Expense = {
        id: 'exp_tanvi_lunch',
        amount: 1000,
        category: 'Food',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Luxury Lunch',
        createdAt: '2026-11-19T12:00:00.000Z',
        updatedAt: '2026-11-19T12:00:00.000Z',
      };
      await createSharedExpense({
        expense: exp,
        splitMethod: 'custom',
        customAllocations: [
          { participantId: 'self', shareMinor: 40000 },
          { participantId: person.id, shareMinor: 60000 },
        ],
      });

      const state = await loadFinancialState();
      const se = state.sharedExpenses[exp.id];

      // Personal consumption is user's share (₹400), NOT merchant outflow (₹1000)
      const personalShareMinor = getPersonalSpendingMinor(exp, se);
      expect(personalShareMinor).toBe(40000);
      expect(rupees(personalShareMinor)).toBe(400);

      // Tanvi settles her ₹600 share via cash repayment
      await recordSettlement({
        counterparty: personRef,
        amountMinor: 60000,
        direction: 'received',
        date: '2026-11-19T12:00:00.000Z',
        note: 'Tanvi share repayment',
        allocations: [
          {
            sourceType: 'shared_expense',
            sourceId: `se_${exp.id}`,
            allocatedAmountMinor: 60000,
          },
        ],
      });

      const stateAfterSettle = await loadFinancialState();

      // Ensure that recording settlement did NOT alter personal share!
      const seAfter = stateAfterSettle.sharedExpenses[exp.id];
      expect(getPersonalSpendingMinor(exp, seAfter)).toBe(40000);

      // Settlement is tracked on ledger, never adding a synthetic expense
      const ledgerSettlement = stateAfterSettle.ledgerEntries.find((e) => e.eventType === 'repayment_received');
      expect(ledgerSettlement).toBeDefined();
      expect(ledgerSettlement?.amountMinor).toBe(60000);

      // Net balance is settled
      expect(calculateNetBalance(stateAfterSettle.ledgerEntries, personRef)).toBe(0);
    });
  });
});
