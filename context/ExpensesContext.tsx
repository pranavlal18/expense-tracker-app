import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { loadJSON, saveJSON } from '../lib/storage';
import { buildSettledExpense } from './settleHelper';
import { DEFAULT_CATEGORIES, addCategoryToList, isCategoryList } from '../lib/categories';
import type { Expense, Loan } from '../types/expense';
import type { FinancialState } from '../types/ledger';
import {
  loadFinancialState,
  recoverFinancialStorage,
  createEmptyFinancialState,
  type TransactionResult,
} from '../lib/financialStorage';
import {
  createSharedExpense as serviceCreateSharedExpense,
  updateSharedExpense as serviceUpdateSharedExpense,
  deleteSharedExpense as serviceDeleteSharedExpense,
  type CreateSharedExpenseParams,
  type UpdateSharedExpenseParams,
  type DeleteSharedExpenseParams,
} from '../lib/sharedExpenseService';
import {
  confirmLoanMapping as serviceConfirmLoanMapping,
  migrateLegacyLoans,
  initializeFinancialSystem,
} from '../lib/loanMigration';
import {
  recordSettlement as serviceRecordSettlement,
  type RecordSettlementParams,
} from '../lib/settlementService';
import {
  restoreBackup,
  type ValidatedBackup,
} from '../lib/backup';
import { minorUnits } from '../lib/expenses';
import type { CounterpartyRef, SettlementDirection } from '../types/ledger';

const EXP = '@expense-tracker:expenses-v1',
  LOAN = '@expense-tracker:loans-v1',
  CAT = '@expense-tracker:categories-v1';

type Ctx = {
  expenses: Expense[];
  loans: Loan[];
  categories: string[];
  financialState: FinancialState;
  loaded: boolean;
  addExpense(e: Expense): Promise<void>;
  updateExpense(e: Expense): Promise<void>;
  removeExpense(id: string): Promise<void>;
  addLoan(l: Loan): Promise<void>;
  settleLoan(id: string, settledISO: string): Promise<void>;
  addCategory(name: string): Promise<boolean>;
  importAll(
    backupOrExpenses: ValidatedBackup | Expense[],
    loans?: Loan[],
    categories?: string[]
  ): Promise<void>;
  createSharedExpense(params: CreateSharedExpenseParams): Promise<TransactionResult>;
  updateSharedExpense(params: UpdateSharedExpenseParams): Promise<TransactionResult>;
  deleteSharedExpense(params: DeleteSharedExpenseParams): Promise<TransactionResult>;
  confirmLoanMapping(
    loanId: string,
    personId: string,
    options?: { allowArchived?: boolean }
  ): Promise<TransactionResult>;
  recordSettlement(params: RecordSettlementParams): Promise<TransactionResult>;
  refreshFinancialState(): Promise<void>;
};

const C = createContext<Ctx | null>(null);

export function ExpensesProvider({ children }: { children: React.ReactNode }) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [categories, setCategories] = useState<string[]>([...DEFAULT_CATEGORIES]);
  const [financialState, setFinancialState] = useState<FinancialState>(createEmptyFinancialState());
  const [loaded, setLoaded] = useState(false);

  const expensesRef = useRef<Expense[]>([]);
  const loansRef = useRef<Loan[]>([]);
  const categoriesRef = useRef<string[]>([...DEFAULT_CATEGORIES]);
  const financialStateRef = useRef<FinancialState>(createEmptyFinancialState());

  const setExp = (v: Expense[]) => {
    expensesRef.current = v;
    setExpenses(v);
  };
  const setLoan = (v: Loan[]) => {
    loansRef.current = v;
    setLoans(v);
  };
  const setCat = (v: string[]) => {
    categoriesRef.current = v;
    setCategories(v);
  };
  const setFin = (v: FinancialState) => {
    financialStateRef.current = v;
    setFinancialState(v);
  };

  const refreshFinancialState = async () => {
    const fin = await loadFinancialState();
    setFin(fin);
  };

  useEffect(() => {
    (async () => {
      // 1. Startup financial boot: WAL crash recovery, validate state, run/resume legacy migration
      try {
        const { financialState: bootedFin } = await initializeFinancialSystem();
        setFin(bootedFin);
      } catch (finErr) {
        console.warn('Startup financial initialization warning:', finErr);
        try {
          const fin = await loadFinancialState();
          setFin(fin);
        } catch {}
      }

      // 2. Load primary expenses, loans, and categories
      const e = await loadJSON<unknown>(EXP, []);
      setExp(Array.isArray(e) ? (e as Expense[]) : []);
      const l = await loadJSON<unknown>(LOAN, []);
      const loadedLoans = Array.isArray(l) ? (l as Loan[]) : [];
      setLoan(loadedLoans);
      const c = await loadJSON<unknown>(CAT, [...DEFAULT_CATEGORIES]);
      setCat(isCategoryList(c) ? c : [...DEFAULT_CATEGORIES]);

      setLoaded(true);
    })();
  }, []);

  const handleCreateSharedExpense = async (
    params: CreateSharedExpenseParams
  ): Promise<TransactionResult> => {
    const res = await serviceCreateSharedExpense(params);
    if (res.success && res.expense && res.financialState) {
      setExp([res.expense, ...expensesRef.current.filter((x) => x.id !== res.expense!.id)]);
      setFin(res.financialState);
    }
    return res;
  };

  const handleUpdateSharedExpense = async (
    params: UpdateSharedExpenseParams
  ): Promise<TransactionResult> => {
    const res = await serviceUpdateSharedExpense(params);
    if (res.success && res.expense && res.financialState) {
      setExp(expensesRef.current.map((x) => (x.id === res.expense!.id ? res.expense! : x)));
      setFin(res.financialState);
    }
    return res;
  };

  const handleDeleteSharedExpense = async (
    params: DeleteSharedExpenseParams
  ): Promise<TransactionResult> => {
    const res = await serviceDeleteSharedExpense(params);
    if (res.success && res.financialState) {
      setExp(expensesRef.current.filter((x) => x.id !== params.expenseId));
      setFin(res.financialState);
    }
    return res;
  };

  const handleConfirmLoanMapping = async (
    loanId: string,
    personId: string,
    options?: { allowArchived?: boolean }
  ): Promise<TransactionResult> => {
    const res = await serviceConfirmLoanMapping(loanId, personId, options);
    if (res.success && res.financialState) {
      setFin(res.financialState);
    } else {
      await refreshFinancialState();
    }
    return res;
  };

  const handleRecordSettlement = async (
    params: RecordSettlementParams
  ): Promise<TransactionResult> => {
    const res = await serviceRecordSettlement(params);
    if (res.success && res.financialState) {
      setFin(res.financialState);
    } else {
      await refreshFinancialState();
    }
    return res;
  };

  return (
    <C.Provider
      value={{
        expenses,
        loans,
        categories,
        financialState,
        loaded,
        addExpense: async (e) => {
          const next = [e, ...expensesRef.current];
          setExp(next);
          await saveJSON(EXP, next);
        },
        updateExpense: async (e) => {
          const next = expensesRef.current.map((x) =>
            x.id === e.id ? { ...e, updatedAt: new Date().toISOString() } : x
          );
          setExp(next);
          await saveJSON(EXP, next);
        },
        removeExpense: async (id) => {
          // If this expense is split, route through handleDeleteSharedExpense for compensating reversals
          const se = financialStateRef.current.sharedExpenses[id];
          if (se && se.status === 'active') {
            await handleDeleteSharedExpense({ expenseId: id });
          } else {
            const next = expensesRef.current.filter((x) => x.id !== id);
            setExp(next);
            await saveJSON(EXP, next);
          }
        },
        addLoan: async (l) => {
          const next = [l, ...loansRef.current];
          setLoan(next);
          await saveJSON(LOAN, next);
          try {
            await migrateLegacyLoans();
            await refreshFinancialState();
          } catch (migErr) {
            console.warn('Failed to migrate new loan to ledger:', migErr);
          }
        },
        settleLoan: async (id, settledISO) => {
          const loan = loansRef.current.find((l) => l.id === id);
          if (!loan) return;
          if (loan.status === 'settled') return;
          const updated = loansRef.current.map((l) =>
            l.id === id ? { ...l, status: 'settled' as const, settledDate: settledISO } : l
          );
          setLoan(updated);
          await saveJSON(LOAN, updated);
          if (loan.type === 'borrowed') {
            const exp = buildSettledExpense(loan, settledISO);
            const next = [exp, ...expensesRef.current];
            setExp(next);
            await saveJSON(EXP, next);
          }

          // If this loan has a ledger mapping, record settlement on the ledger
          const mapping = financialStateRef.current.loanMappings[id];
          if (mapping) {
            const counterparty: CounterpartyRef =
              mapping.status === 'linked' && mapping.resolvedPersonId
                ? { type: 'person', personId: mapping.resolvedPersonId }
                : {
                    type: 'legacy_counterparty',
                    counterpartyId: mapping.counterpartyId || `prov_${id}`,
                  };

            const direction: SettlementDirection = loan.type === 'lent' ? 'received' : 'sent';
            try {
              await serviceRecordSettlement({
                counterparty,
                amountMinor: minorUnits(loan.amount),
                direction,
                date: settledISO,
                note: `Settlement for loan to ${loan.person}`,
                linkedLoanId: loan.id,
                allocations: [
                  {
                    sourceType: 'loan',
                    sourceId: loan.id,
                    allocatedAmountMinor: minorUnits(loan.amount),
                  },
                ],
              });
              await refreshFinancialState();
            } catch (stlErr) {
              console.warn('Failed to record ledger settlement for loan:', stlErr);
            }
          }
        },
        importAll: async (
          backupOrExpenses: ValidatedBackup | Expense[],
          l?: Loan[],
          c?: string[]
        ) => {
          if (Array.isArray(backupOrExpenses)) {
            const e = backupOrExpenses;
            const loansToImport = l || [];
            const backupV1 = {
              version: 1 as const,
              exportedAt: new Date().toISOString(),
              expenses: e,
              loans: loansToImport,
              categories: c && isCategoryList(c) && c.length > 0 ? c : [...DEFAULT_CATEGORIES],
            };
            const res = await restoreBackup(backupV1);
            setExp(res.expenses);
            setLoan(res.loans);
            setCat(res.categories);
            setFin(res.financialState);
          } else {
            const res = await restoreBackup(backupOrExpenses);
            setExp(res.expenses);
            setLoan(res.loans);
            setCat(res.categories);
            setFin(res.financialState);
          }
        },
        addCategory: async (name) => {
          const { list, added } = addCategoryToList(categoriesRef.current, name);
          if (!added) return false;
          setCat(list);
          await saveJSON(CAT, list);
          return true;
        },
        createSharedExpense: handleCreateSharedExpense,
        updateSharedExpense: handleUpdateSharedExpense,
        deleteSharedExpense: handleDeleteSharedExpense,
        confirmLoanMapping: handleConfirmLoanMapping,
        recordSettlement: handleRecordSettlement,
        refreshFinancialState,
      }}
    >
      {children}
    </C.Provider>
  );
}

export function useExpenses() {
  const v = useContext(C);
  if (!v) throw new Error('missing provider');
  return v;
}
