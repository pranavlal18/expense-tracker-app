import { Alert, Pressable, ScrollView, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useExpenses } from '../../context/ExpensesContext';
import { ExpenseForm } from '../../components/ExpenseForm';
import type { ExpenseFormValue } from '../../components/ExpenseForm';
import { EmptyState } from '../../components/EmptyState';

export default function EditExpenseScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { expenses, categories, updateExpense, removeExpense, addCategory, loaded } = useExpenses();
  const router = useRouter();

  const expense = typeof id === 'string' ? expenses.find((e) => e.id === id) : undefined;

  if (!loaded) {
    return (
      <>
        <Stack.Screen options={{ title: 'Edit Expense' }} />
        <EmptyState title="Loading…" cta="Please wait" />
      </>
    );
  }

  if (!expense) {
    return (
      <>
        <Stack.Screen options={{ title: 'Edit Expense' }} />
        <EmptyState title="Expense not found" cta="Go back and try again" />
      </>
    );
  }

  const handleSave = async (v: ExpenseFormValue) => {
    await updateExpense({
      ...expense,
      amount: v.amount,
      category: v.category,
      date: v.date,
      note: v.note ? v.note : undefined,
    });
    router.back();
  };

  const handleDelete = () => {
    Alert.alert(`Delete \u20B9${expense.amount} ${expense.category}?`, 'This action cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await removeExpense(expense.id);
          router.back();
        },
      },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Edit Expense' }} />
      <ScrollView style={{ flex: 1, backgroundColor: '#F2F4F7' }} contentContainerStyle={{ padding: 16, gap: 16 }}>
        <ExpenseForm
          key={expense.id}
          initial={expense}
          categories={categories}
          onSubmit={handleSave}
          submitLabel="Save Changes"
          onAddCategory={addCategory}
        />
        <Pressable
          onPress={handleDelete}
          accessibilityRole="button"
          style={{ backgroundColor: '#fff', borderRadius: 8, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: '#FECACA' }}
        >
          <Text style={{ color: '#DC2626', fontSize: 16, fontWeight: '700' }}>Delete Expense</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}
