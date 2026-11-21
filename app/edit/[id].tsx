import { useRef } from 'react';
import { Alert, Pressable, ScrollView, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useExpenses } from '../../context/ExpensesContext';
import { ExpenseForm } from '../../components/ExpenseForm';
import type { ExpenseFormValue, SplitConfig } from '../../components/ExpenseForm';
import { EmptyState } from '../../components/EmptyState';
import { voidSharedExpenseSplit } from '../../lib/sharedExpenseService';
import type { Expense } from '../../types/expense';
import { useKeyboardAware } from '../../hooks/useKeyboardAware';
import { useKit } from '@/context/ThemeContext';

export default function EditExpenseScreen() {
  const { tokens: t } = useKit();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const scrollViewRef = useRef<ScrollView>(null);
  const { bottomPadding } = useKeyboardAware({ basePadding: 40, extraPadding: 60 });
  const {
    expenses,
    categories,
    updateExpense,
    removeExpense,
    addCategory,
    loaded,
    financialState,
    createSharedExpense,
    updateSharedExpense,
    deleteSharedExpense,
  } = useExpenses();
  const router = useRouter();

  const expense = typeof id === 'string' ? expenses.find((e) => e.id === id) : undefined;
  const existingSE = expense ? financialState.sharedExpenses[expense.id] : undefined;

  const initialSplitConfig: SplitConfig | undefined =
    existingSE && existingSE.status === 'active'
      ? existingSE.method === 'equal'
        ? {
            method: 'equal',
            participantPersonIds: existingSE.participants
              .filter((p) => p.type === 'person')
              .map((p) => p.participantId),
          }
        : {
            method: 'custom',
            allocations: existingSE.participants.map((p) => ({
              participantId: p.participantId,
              shareMinor: p.shareMinor,
            })),
          }
      : undefined;

  if (!loaded) {
    return (
      <>
        <Stack.Screen options={{ title: 'Edit Expense', headerStyle: { backgroundColor: t.head }, headerTintColor: t.text }} />
        <EmptyState title="Loading…" cta="Please wait" />
      </>
    );
  }

  if (!expense) {
    return (
      <>
        <Stack.Screen options={{ title: 'Edit Expense', headerStyle: { backgroundColor: t.head }, headerTintColor: t.text }} />
        <EmptyState title="Expense not found" cta="Go back and try again" />
      </>
    );
  }

  const handleSave = async (v: ExpenseFormValue) => {
    const updatedExpense: Expense = {
      ...expense,
      amount: v.amount,
      category: v.category,
      date: v.date,
      note: v.note ? v.note : undefined,
    };

    if (v.splitConfig) {
      if (existingSE && existingSE.status === 'active') {
        await updateSharedExpense({
          expense: updatedExpense,
          splitMethod: v.splitConfig.method,
          participantPersonIds:
            v.splitConfig.method === 'equal' ? v.splitConfig.participantPersonIds : undefined,
          customAllocations:
            v.splitConfig.method === 'custom' ? v.splitConfig.allocations : undefined,
          expectedRevision: existingSE.revision,
        });
      } else {
        await createSharedExpense({
          expense: updatedExpense,
          splitMethod: v.splitConfig.method,
          participantPersonIds:
            v.splitConfig.method === 'equal' ? v.splitConfig.participantPersonIds : undefined,
          customAllocations:
            v.splitConfig.method === 'custom' ? v.splitConfig.allocations : undefined,
        });
      }
    } else {
      if (existingSE && existingSE.status === 'active') {
        await voidSharedExpenseSplit(expense.id);
      }
      await updateExpense(updatedExpense);
    }
    router.back();
  };

  const handleDelete = () => {
    Alert.alert(`Delete \u20B9${expense.amount} ${expense.category}?`, 'This action cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (existingSE && existingSE.status === 'active') {
            await deleteSharedExpense({ expenseId: expense.id });
          } else {
            await removeExpense(expense.id);
          }
          router.back();
        },
      },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Edit Expense', headerStyle: { backgroundColor: t.head }, headerTintColor: t.text }} />
      <ScrollView
        ref={scrollViewRef}
        style={{ flex: 1, backgroundColor: t.ground }}
        contentContainerStyle={{ padding: 16, paddingBottom: bottomPadding, gap: 16 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <ExpenseForm
          key={expense.id}
          initial={expense}
          initialSplitConfig={initialSplitConfig}
          categories={categories}
          onSubmit={handleSave}
          submitLabel="Save Changes"
          onAddCategory={addCategory}
          scrollViewRef={scrollViewRef}
        />
        <Pressable
          onPress={handleDelete}
          accessibilityRole="button"
          style={{ backgroundColor: t.surface, borderRadius: 8, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: t.danger }}
        >
          <Text style={{ color: t.danger, fontSize: 16, fontWeight: '700' }}>Delete Expense</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}
