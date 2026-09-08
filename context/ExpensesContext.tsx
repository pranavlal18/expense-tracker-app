import React, { createContext, useContext, useEffect, useState } from 'react';
import { loadJSON, saveJSON } from '../lib/storage';
import { buildSettledExpense } from './settleHelper';
import type { Expense, Loan } from '../types/expense';
const EXP='@expense-tracker:expenses-v1', LOAN='@expense-tracker:loans-v1', CAT='@expense-tracker:categories-v1';
type Ctx = { expenses: Expense[]; loans: Loan[]; categories: string[]; addExpense(e: Expense): Promise<void>; updateExpense(e: Expense): Promise<void>; removeExpense(id: string): Promise<void>; addLoan(l: Loan): Promise<void>; settleLoan(id: string, settledISO: string): Promise<void>; importAll(expenses: Expense[], loans: Loan[]): Promise<void>; };
const C = createContext<Ctx | null>(null);
export function ExpensesProvider({ children }: { children: React.ReactNode }) {
  const [expenses,setExpenses]=useState<Expense[]>([]);
  const [loans,setLoans]=useState<Loan[]>([]);
  const [categories,setCategories]=useState<string[]>(['Food','Transport','Shopping','Bills','Health','Loan Repayment','Other']);
  useEffect(()=>{ (async()=>{ setExpenses(await loadJSON<Expense[]>(EXP,[])); setLoans(await loadJSON<Loan[]>(LOAN,[])); setCategories(await loadJSON<string[]>(CAT,['Food','Transport','Shopping','Bills','Health','Loan Repayment','Other'])); })(); },[]);
  const persistExp = async (v: Expense[])=>{ setExpenses(v); await saveJSON(EXP,v); };
  const persistLoan = async (v: Loan[])=>{ setLoans(v); await saveJSON(LOAN,v); };
  return <C.Provider value={{
    expenses, loans, categories,
    addExpense: async e=>persistExp([e,...expenses]),
    updateExpense: async e=>persistExp(expenses.map(x=>x.id===e.id?{...e,updatedAt:new Date().toISOString()}:x)),
    removeExpense: async id=>persistExp(expenses.filter(x=>x.id!==id)),
    addLoan: async l=>persistLoan([l,...loans]),
    settleLoan: async (id, settledISO)=>{
      const loan = loans.find(l=>l.id===id); if(!loan) return;
      if(loan.status==='settled') return;
      const updated = loans.map(l=>l.id===id?{...l,status:'settled' as const,settledDate:settledISO}:l);
      await persistLoan(updated);
      if(loan.type==='borrowed'){ const exp = buildSettledExpense(loan, settledISO); await persistExp([exp,...expenses]); }
    },
    importAll: async (e, l)=>{
      setExpenses(e); setLoans(l);
      await saveJSON(EXP, e); await saveJSON(LOAN, l);
    },
  }}>{children}</C.Provider>;
}
export function useExpenses(){ const v=useContext(C); if(!v) throw new Error('missing provider'); return v; }
