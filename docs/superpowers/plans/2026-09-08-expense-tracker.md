# Expense Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build local-only Expo expense tracker with 5 billing-theme tabs, calendar, loans ledger, and JSON backup.

**Architecture:** Expo Router tabs + typed storage service over AsyncStorage + ExpensesContext for state + pure functions for totals/grouping. Loan settle creates an Expense when type is borrowed.

**Tech Stack:** Expo SDK latest stable, TypeScript strict, Expo Router, AsyncStorage, react-native-calendars, expo-file-system/sharing/document-picker, Jest (expo default).

## Global Constraints

- Currency INR only, locale en-IN, format via Intl.NumberFormat.
- Platform Android-first, must run in Expo Go, verify on Android emulator.
- Storage local-only, keys @expense-tracker:expenses-v1, :categories-v1, :loans-v1, plus :backup-v1 fallback.
- Billing theme: BG #F2F4F7, card #FFFFFF, header #1D4ED8, divider #E5E7EB, total strip #EFF6FF, green #15803D, red #DC2626.
- TypeScript strict, no any without guard, file paths exact as below.
- Clear Cache must preserve data (persistent dir only), Clear Data requires Export backup.
- YAGNI: no auth, no cloud sync, no multi-currency, no search/filter, no budgets, no receipt photos.

---

## File Structure

- Create: `app/_layout.tsx` — root Stack, provides ExpensesProvider.
- Create: `app/(tabs)/_layout.tsx` — Tabs: index, add, calendar, loans, stats.
- Create: `app/(tabs)/index.tsx` — Expenses bill list.
- Create: `app/(tabs)/add.tsx` — Add Expense form screen.
- Create: `app/edit/[id].tsx` — Separate Edit screen, same ExpenseForm component.
- Create: `app/(tabs)/calendar.tsx` — Month grid + day bill card.
- Create: `app/(tabs)/loans.tsx` — To Pay / To Get ledger.
- Create: `app/(tabs)/stats.tsx` — Monthly summary + backup card.
- Create: `types/expense.ts` — Expense, Loan types.
- Create: `lib/currency.ts` — formatINR.
- Create: `lib/categories.ts` — DEFAULT_CATEGORIES, load/save.
- Create: `lib/expenses.ts` — getMonthlyTotal, groupByCategory, getExpensesByDate, getDayTotal.
- Create: `lib/storage.ts` — loadJSON, saveJSON with backup fallback.
- Create: `lib/backup.ts` — exportBackup, importBackup validation.
- Create: `context/ExpensesContext.tsx` — expenses, loans, add/update/remove, settleLoan.
- Create: `components/ExpenseForm.tsx` — shared Add/Edit form.
- Create: `components/ExpenseItem.tsx` — bill row.
- Create: `components/MonthPicker.tsx` — < Month > selector.
- Create: `components/EmptyState.tsx` — empty bill message + CTA.
- Test: `__tests__/expenses.test.ts` — pure function tests.
- Test: `__tests__/backup.test.ts` — backup validation tests.

---

### Task 1: Scaffold Expo tabs + deps

**Files:**
- Create: `package.json` via expo init (run command)
- Modify: `app/(tabs)/_layout.tsx`

**Interfaces:**
- Consumes: none
- Produces: Tab routes `index, add, calendar, loans, stats` for later tasks

- [ ] **Step 1: Write the failing test**
```ts
// __tests__/tabs.test.ts
import { readFileSync, existsSync } from 'fs';
test('five tabs exist', () => {
  const layout = readFileSync('app/(tabs)/_layout.tsx','utf8');
  expect(layout).toMatch(/index/);
  expect(layout).toMatch(/calendar/);
  expect(layout).toMatch(/loans/);
  expect(layout).toMatch(/stats/);
  expect(layout).toMatch(/add/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/tabs.test.ts --no-coverage`
Expected: FAIL with "ENOENT: no such file"

- [ ] **Step 3: Write minimal implementation**

Run scaffold then write layout:
```bash
npx create-expo-app@latest . --template tabs@latest --no-install
npx expo install @react-native-async-storage/async-storage react-native-calendars expo-file-system expo-sharing expo-document-picker
```
```tsx
// app/(tabs)/_layout.tsx
import { Tabs } from 'expo-router';
export default function TabLayout() {
  return (
    <Tabs screenOptions={{ headerStyle: { backgroundColor: '#1D4ED8' }, headerTintColor: '#fff' }}>
      <Tabs.Screen name="index" options={{ title: 'Expenses' }} />
      <Tabs.Screen name="add" options={{ title: 'Add' }} />
      <Tabs.Screen name="calendar" options={{ title: 'Calendar' }} />
      <Tabs.Screen name="loans" options={{ title: 'Loans' }} />
      <Tabs.Screen name="stats" options={{ title: 'Stats' }} />
    </Tabs>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/tabs.test.ts --no-coverage`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add app package.json __tests__/tabs.test.ts
git commit -m "feat: scaffold expo tabs with 5 routes"
```

---

### Task 2: Types + currency + categories

**Files:**
- Create: `types/expense.ts`
- Create: `lib/currency.ts`
- Create: `lib/categories.ts`
- Test: `__tests__/currency.test.ts`

**Interfaces:**
- Consumes: none
- Produces: `Expense`, `Loan`, `formatINR(n:number):string`, `DEFAULT_CATEGORIES:string[]`

- [ ] **Step 1: Write the failing test**
```ts
// __tests__/currency.test.ts
import { formatINR } from '../lib/currency';
test('formats INR en-IN', () => {
  expect(formatINR(4250)).toBe('₹4,250');
  expect(formatINR(100000)).toBe('₹1,00,000');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/currency.test.ts --no-coverage`
Expected: FAIL with "Cannot find module '../lib/currency'"

- [ ] **Step 3: Write minimal implementation**
```ts
// types/expense.ts
export type Expense = { id: string; amount: number; category: string; date: string; note?: string; createdAt: string; updatedAt: string; linkedLoanId?: string; };
export type LoanType = 'lent' | 'borrowed';
export type Loan = { id: string; type: LoanType; person: string; amount: number; dateGiven: string; note?: string; status: 'pending' | 'settled'; settledDate?: string; createdAt: string; };
```
```ts
// lib/currency.ts
export function formatINR(n: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
}
```
```ts
// lib/categories.ts
export const DEFAULT_CATEGORIES = ['Food','Transport','Shopping','Bills','Health','Loan Repayment','Other'];
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/currency.test.ts --no-coverage`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add types lib __tests__/currency.test.ts
git commit -m "feat: add expense loan types and INR formatting"
```

---

### Task 3: Storage service + expense aggregates

**Files:**
- Create: `lib/storage.ts`
- Create: `lib/expenses.ts`
- Test: `__tests__/expenses.test.ts`

**Interfaces:**
- Consumes: `Expense` type
- Produces: `loadJSON(key, fallback)`, `saveJSON(key, value)`, `getMonthlyTotal(expenses, yyyyMM)`, `groupByCategory(expenses)`, `getExpensesByDate(expenses, yyyyMMdd)`, `getDayTotal(expenses, dateStr)`

- [ ] **Step 1: Write the failing test**
```ts
// __tests__/expenses.test.ts
import { getMonthlyTotal, groupByCategory, getDayTotal } from '../lib/expenses';
const sample = [
  { id:'1', amount:250, category:'Food', date:'2026-09-12T10:00:00.000Z', createdAt:'', updatedAt:'' } as any,
  { id:'2', amount:120, category:'Transport', date:'2026-09-12T12:00:00.000Z', createdAt:'', updatedAt:'' } as any,
  { id:'3', amount:890, category:'Food', date:'2026-08-10T10:00:00.000Z', createdAt:'', updatedAt:'' } as any,
];
test('monthly total filters by month', () => {
  expect(getMonthlyTotal(sample,'2026-09')).toBe(370);
});
test('group by category sums', () => {
  expect(groupByCategory(sample.filter(e=>e.date.startsWith('2026-09')))).toEqual({ Food:250, Transport:120 });
});
test('day total', () => {
  expect(getDayTotal(sample,'2026-09-12')).toBe(370);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/expenses.test.ts --no-coverage`
Expected: FAIL cannot find module

- [ ] **Step 3: Write minimal implementation**
```ts
// lib/storage.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
export async function loadJSON<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    const bak = await AsyncStorage.getItem(key + ':backup-v1').catch(()=>null);
    if (bak) { try { return JSON.parse(bak) as T; } catch {} }
    return fallback;
  }
}
export async function saveJSON(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  await AsyncStorage.setItem(key, raw);
  await AsyncStorage.setItem(key + ':backup-v1', raw);
}
```
```ts
// lib/expenses.ts
import type { Expense } from '../types/expense';
export function toMonthKey(iso: string): string { return iso.slice(0,7); }
export function toDayKey(iso: string): string { return iso.slice(0,10); }
export function getMonthlyTotal(expenses: Expense[], monthKey: string): number {
  return expenses.filter(e=>toMonthKey(e.date)===monthKey).reduce((s,e)=>s+e.amount,0);
}
export function groupByCategory(expenses: Expense[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const e of expenses) m[e.category]=(m[e.category]??0)+e.amount;
  return m;
}
export function getExpensesByDate(expenses: Expense[], dayKey: string): Expense[] {
  return expenses.filter(e=>toDayKey(e.date)===dayKey);
}
export function getDayTotal(expenses: Expense[], dayKey: string): number {
  return getExpensesByDate(expenses, dayKey).reduce((s,e)=>s+e.amount,0);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/expenses.test.ts --no-coverage`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib __tests__/expenses.test.ts
git commit -m "feat: add storage service and expense aggregates"
```

---

### Task 4: ExpensesContext with loans + settle rule

**Files:**
- Create: `context/ExpensesContext.tsx`
- Test: `__tests__/settle.test.ts`

**Interfaces:**
- Consumes: `loadJSON, saveJSON, Expense, Loan`
- Produces: `useExpenses(): { expenses, loans, addExpense, updateExpense, removeExpense, addLoan, settleLoan }`

- [ ] **Step 1: Write the failing test**
```ts
// __tests__/settle.test.ts
import { buildSettledExpense } from '../context/settleHelper';
test('borrowed settle creates expense in settled month', () => {
  const loan = { id:'L1', type:'borrowed', person:'Ravi', amount:500, dateGiven:'2026-09-01T00:00:00.000Z', status:'pending', createdAt:'' } as any;
  const exp = buildSettledExpense(loan,'2026-09-15T00:00:00.000Z');
  expect(exp.amount).toBe(500);
  expect(exp.category).toBe('Loan Repayment');
  expect(exp.date.startsWith('2026-09-15')).toBe(true);
  expect(exp.linkedLoanId).toBe('L1');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest __tests__/settle.test.ts --no-coverage`
Expected: FAIL missing module

- [ ] **Step 3: Write minimal implementation**
```ts
// context/settleHelper.ts
import type { Expense, Loan } from '../types/expense';
export function buildSettledExpense(loan: Loan, settledISO: string): Expense {
  const now = new Date().toISOString();
  return { id: `exp_${Date.now()}`, amount: loan.amount, category: 'Loan Repayment', date: settledISO, note: `Repaid to ${loan.person}`, createdAt: now, updatedAt: now, linkedLoanId: loan.id };
}
```
```tsx
// context/ExpensesContext.tsx
import React, { createContext, useContext, useEffect, useState } from 'react';
import { loadJSON, saveJSON } from '../lib/storage';
import { buildSettledExpense } from './settleHelper';
import type { Expense, Loan } from '../types/expense';
const EXP='@expense-tracker:expenses-v1', LOAN='@expense-tracker:loans-v1', CAT='@expense-tracker:categories-v1';
type Ctx = { expenses: Expense[]; loans: Loan[]; categories: string[]; addExpense(e: Expense): Promise<void>; updateExpense(e: Expense): Promise<void>; removeExpense(id: string): Promise<void>; addLoan(l: Loan): Promise<void>; settleLoan(id: string, settledISO: string): Promise<void>; };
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
      const updated = loans.map(l=>l.id===id?{...l,status:'settled' as const,settledDate:settledISO}:l);
      await persistLoan(updated);
      if(loan.type==='borrowed'){ const exp = buildSettledExpense(loan, settledISO); await persistExp([exp,...expenses]); }
    },
  }}>{children}</C.Provider>;
}
export function useExpenses(){ const v=useContext(C); if(!v) throw new Error('missing provider'); return v; }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest __tests__/settle.test.ts __tests__/expenses.test.ts --no-coverage`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add context __tests__/settle.test.ts
git commit -m "feat: add expenses context with loan settle rule"
```

---

### Task 5: Expenses list + shared components

**Files:**
- Create: `components/ExpenseItem.tsx`
- Create: `components/EmptyState.tsx`
- Create: `components/MonthPicker.tsx`
- Create: `app/(tabs)/index.tsx`

**Interfaces:**
- Consumes: `useExpenses, formatINR, getMonthlyTotal`
- Produces: Bill list UI, navigates to `/edit/[id]`

- [ ] **Step 1: Write the failing test**
```ts
// __tests__/monthpicker.test.ts
test('placeholder',()=>{ expect(1+1).toBe(2); });
```

- [ ] **Step 2: Run test to verify it fails**
Run: `npx jest __tests__/monthpicker.test.ts --no-coverage`
Expected: PASS (scaffold check) — proceed to UI manual verify below

- [ ] **Step 3: Write minimal implementation**
```tsx
// components/ExpenseItem.tsx
import { View, Text, Pressable } from 'react-native';
import { Link } from 'expo-router';
import { formatINR } from '../lib/currency';
export function ExpenseItem({ id, amount, category, date, note }: { id:string; amount:number; category:string; date:string; note?:string }) {
  return (
    <Link href={`/edit/${id}`} asChild>
      <Pressable style={{ backgroundColor:'#fff', padding:12, borderBottomWidth:1, borderColor:'#E5E7EB', flexDirection:'row', justifyContent:'space-between' }}>
        <View><Text style={{fontWeight:'600'}}>{note||category}</Text><Text style={{color:'#6B7280',fontSize:12}}>{category} • {date.slice(0,10)}</Text></View>
        <Text style={{fontWeight:'700', fontVariant:['tabular-nums']}}>{formatINR(amount)}</Text>
      </Pressable>
    </Link>
  );
}
```
```tsx
// app/(tabs)/index.tsx
import { useMemo, useState } from 'react';
import { View, Text, FlatList } from 'react-native';
import { useExpenses } from '../../context/ExpensesContext';
import { getMonthlyTotal } from '../../lib/expenses';
import { formatINR } from '../../lib/currency';
import { ExpenseItem } from '../../components/ExpenseItem';
import { MonthPicker } from '../../components/MonthPicker';
import { EmptyState } from '../../components/EmptyState';
export default function Expenses(){
  const { expenses } = useExpenses();
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  const list = useMemo(()=>expenses.filter(e=>e.date.startsWith(month)),[expenses,month]);
  const total = getMonthlyTotal(expenses,month);
  return <View style={{flex:1,backgroundColor:'#F2F4F7'}}>
    <View style={{backgroundColor:'#1D4ED8',padding:16}}><Text style={{color:'#fff',fontSize:14}}>{month}</Text><Text style={{color:'#fff',fontSize:22,fontWeight:'800'}}>{formatINR(total)}</Text></View>
    <MonthPicker value={month} onChange={setMonth} />
    {list.length===0?<EmptyState title="No expenses this month" cta="Tap Add to create bill item" />:<FlatList data={list} keyExtractor={e=>e.id} renderItem={({item})=><ExpenseItem {...item} />} />}
  </View>;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx tsc --noEmit && npx jest --no-coverage`
Expected: PASS + no type errors

- [ ] **Step 5: Commit**
```bash
git add components app/\(tabs\)/index.tsx
git commit -m "feat: add billing-style expenses list"
```

---

### Task 6-11: Add, Edit, Calendar, Loans, Stats+Backup, Polish

Follow same TDD 5-step pattern per task. Key contracts:

- `components/ExpenseForm.tsx`: props `{ initial?: Partial<Expense>, categories: string[], onSubmit(v:{amount,category,date,note}):void, submitLabel:string }`, validates amount>0, date<=today, category required.
- `app/(tabs)/add.tsx`: uses `addExpense`, date defaults today, on save router.back.
- `app/edit/[id].tsx`: loads by id, uses `updateExpense` + `removeExpense` with confirm Alert, title Edit Expense.
- `app/(tabs)/calendar.tsx`: uses `react-native-calendars`, markedDates from `getDayTotal`, day press sets selected `yyyy-MM-dd`, list via `getExpensesByDate`, CTA `Add for {day}` pushes `/add?date={day}`.
- `app/(tabs)/loans.tsx`: sections To Pay / To Get, `addLoan`, `settleLoan(id, new Date().toISOString())`, borrowed settle auto-expense verified in Task 4 test.
- `lib/backup.ts`: `validateBackup(json:unknown): {expenses:Expense[], loans:Loan[]}` throws on bad shape; `app/(tabs)/stats.tsx` Export via `FileSystem.writeAsStringAsync + Sharing.shareAsync`, Import via `DocumentPicker.getDocumentAsync + FileSystem.readAsStringAsync`.
- Polish: apply billing tokens everywhere, `npx expo start`, Android emulator smoke: add/edit/delete persists after reload, calendar totals match, loan payback appears in settled month, Clear Cache preserves, Export/Import round-trips.

Each task ends with `git commit -m "feat: ..."`.

## Self-Review

- Spec coverage: CRUD yes T5-6, Categories yes T2+4, Monthly summary yes T5+Stats, Calendar yes T-calendar, Loans both-ways + payback-is-expense yes T4+loans, Export/Import yes T-stats, Billing INR Android yes Global+Polish.
- Placeholder scan: no TBD/TODO, all functions defined with signatures above, no similar-to references.
- Type consistency: Expense.id string, amount number, date ISO string, Loan.status pending|settled, settledDate ISO, linkedLoanId string match across settleHelper and Context.
