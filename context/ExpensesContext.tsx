import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { loadJSON, saveJSON } from '../lib/storage';
import { buildSettledExpense } from './settleHelper';
import { DEFAULT_CATEGORIES, addCategoryToList, isCategoryList } from '../lib/categories';
import type { Expense, Loan } from '../types/expense';
const EXP='@expense-tracker:expenses-v1', LOAN='@expense-tracker:loans-v1', CAT='@expense-tracker:categories-v1';
type Ctx = { expenses: Expense[]; loans: Loan[]; categories: string[]; loaded: boolean; addExpense(e: Expense): Promise<void>; updateExpense(e: Expense): Promise<void>; removeExpense(id: string): Promise<void>; addLoan(l: Loan): Promise<void>; settleLoan(id: string, settledISO: string): Promise<void>; addCategory(name: string): Promise<boolean>; importAll(expenses: Expense[], loans: Loan[], categories?: string[]): Promise<void>; };
const C = createContext<Ctx | null>(null);
export function ExpensesProvider({ children }: { children: React.ReactNode }) {
  const [expenses,setExpenses]=useState<Expense[]>([]);
  const [loans,setLoans]=useState<Loan[]>([]);
  const [categories,setCategories]=useState<string[]>([...DEFAULT_CATEGORIES]);
  const [loaded,setLoaded]=useState(false);
  const expensesRef=useRef<Expense[]>([]);
  const loansRef=useRef<Loan[]>([]);
  const categoriesRef=useRef<string[]>([...DEFAULT_CATEGORIES]);
  const setExp=(v: Expense[])=>{ expensesRef.current=v; setExpenses(v); };
  const setLoan=(v: Loan[])=>{ loansRef.current=v; setLoans(v); };
  const setCat=(v: string[])=>{ categoriesRef.current=v; setCategories(v); };
  useEffect(()=>{ (async()=>{
    const e = await loadJSON<unknown>(EXP,[]);
    setExp(Array.isArray(e) ? (e as Expense[]) : []);
    const l = await loadJSON<unknown>(LOAN,[]);
    setLoan(Array.isArray(l) ? (l as Loan[]) : []);
    const c = await loadJSON<unknown>(CAT,[...DEFAULT_CATEGORIES]);
    setCat(isCategoryList(c) ? c : [...DEFAULT_CATEGORIES]);
    setLoaded(true);
  })(); },[]);
  return <C.Provider value={{
    expenses, loans, categories, loaded,
    addExpense: async e=>{ const next=[e,...expensesRef.current]; setExp(next); await saveJSON(EXP,next); },
    updateExpense: async e=>{ const next=expensesRef.current.map(x=>x.id===e.id?{...e,updatedAt:new Date().toISOString()}:x); setExp(next); await saveJSON(EXP,next); },
    removeExpense: async id=>{ const next=expensesRef.current.filter(x=>x.id!==id); setExp(next); await saveJSON(EXP,next); },
    addLoan: async l=>{ const next=[l,...loansRef.current]; setLoan(next); await saveJSON(LOAN,next); },
    settleLoan: async (id, settledISO)=>{
      const loan = loansRef.current.find(l=>l.id===id); if(!loan) return;
      if(loan.status==='settled') return;
      const updated = loansRef.current.map(l=>l.id===id?{...l,status:'settled' as const,settledDate:settledISO}:l);
      setLoan(updated); await saveJSON(LOAN,updated);
      if(loan.type==='borrowed'){ const exp = buildSettledExpense(loan, settledISO); const next=[exp,...expensesRef.current]; setExp(next); await saveJSON(EXP,next); }
    },
    importAll: async (e, l, c)=>{
      setExp(e); setLoan(l);
      await saveJSON(EXP, e); await saveJSON(LOAN, l);
      if (c !== undefined && isCategoryList(c) && c.length > 0) {
        setCat(c); await saveJSON(CAT, c);
      }
    },
    addCategory: async (name)=>{
      const { list, added } = addCategoryToList(categoriesRef.current, name);
      if (!added) return false;
      setCat(list); await saveJSON(CAT, list);
      return true;
    },
  }}>{children}</C.Provider>;
}
export function useExpenses(){ const v=useContext(C); if(!v) throw new Error('missing provider'); return v; }
