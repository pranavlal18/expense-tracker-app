import { useMemo, useState, useCallback } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useExpenses } from '../../context/ExpensesContext';
import { ExpenseForm } from '../../components/ExpenseForm';
import { toNoonISO, toTodayLocalKey } from '../../lib/month';
import type { Expense } from '../../types/expense';

export default function AddScreen() {
  const { addExpense, categories, addCategory } = useExpenses();
  const { date } = useLocalSearchParams<{ date?: string }>();
  const [resetKey, setResetKey] = useState(0);

  const prefillISO = useMemo(() => {
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      // ISO noon-anchor convention: pin to noon UTC to keep the calendar day stable.
      return toNoonISO(date);
    }
    return toNoonISO(toTodayLocalKey());
  }, [date]);

  const handleSubmit = useCallback(async (v: { amount: number; category: string; date: string; note: string }) => {
    const now = new Date().toISOString();
    const expense: Expense = {
      id: `exp_${Date.now()}`,
      amount: v.amount,
      category: v.category,
      date: v.date,
      note: v.note ? v.note : undefined,
      createdAt: now,
      updatedAt: now,
    };
    await addExpense(expense);
    // Reset the form to blank state for the next entry
    setResetKey((k) => k + 1);
  }, [addExpense]);

  return (
    <View style={{ flex: 1, backgroundColor: '#F2F4F7', padding: 16 }}>
        <ExpenseForm key={resetKey} initial={{ date: prefillISO }} categories={categories} onSubmit={handleSubmit} submitLabel="Save Expense" onAddCategory={addCategory} />
    </View>
  );
}
