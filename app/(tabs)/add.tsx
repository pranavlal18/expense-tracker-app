import { useMemo } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useExpenses } from '../../context/ExpensesContext';
import { ExpenseForm } from '../../components/ExpenseForm';
import type { Expense } from '../../types/expense';

export default function AddScreen() {
  const { addExpense, categories } = useExpenses();
  const router = useRouter();
  const { date } = useLocalSearchParams<{ date?: string }>();

  const prefillISO = useMemo(() => {
    const nowISO = new Date().toISOString();
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      // ISO noon-anchor convention: pin to noon UTC to keep the calendar day stable.
      return `${date}T12:00:00.000Z`;
    }
    return nowISO;
  }, [date]);

  const handleSubmit = async (v: { amount: number; category: string; date: string; note: string }) => {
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
    router.back();
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#F2F4F7', padding: 16 }}>
      <ExpenseForm initial={{ date: prefillISO }} categories={categories} onSubmit={handleSubmit} submitLabel="Save Expense" />
    </View>
  );
}
