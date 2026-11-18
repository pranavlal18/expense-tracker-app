import { useState } from 'react';
import { View, Text, TextInput, Pressable } from 'react-native';
import type { Expense } from '../types/expense';
import { dayInputFromISO } from '../lib/month';
import { validateExpenseInput } from '../lib/expenseValidation';
import type { ExpenseFormInput } from '../lib/expenseValidation';

export { validateExpenseInput };
export type { ExpenseFormInput };

export type ExpenseFormValue = {
  amount: number;
  category: string;
  date: string;
  note: string;
};

export type ExpenseFormHighlight = 'amount' | 'date';

export type ExpenseFormProps = {
  initial?: Partial<Expense>;
  categories: string[];
  onSubmit(v: ExpenseFormValue): void;
  submitLabel: string;
  onAddCategory?: (name: string) => Promise<boolean>;
  /** Fields filled from a low-confidence scan; rendered with a check-me hint. */
  highlight?: ExpenseFormHighlight[];
};

export function ExpenseForm({ initial, categories, onSubmit, submitLabel, onAddCategory, highlight }: ExpenseFormProps) {
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [date, setDate] = useState(() => dayInputFromISO(initial?.date));
  const [note, setNote] = useState(initial?.note ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCat, setNewCat] = useState('');
  const [newCatError, setNewCatError] = useState('');

  const handleAddCategory = async () => {
    if (!onAddCategory) return;
    const ok = await onAddCategory(newCat);
    if (ok) {
      setCategory(newCat.trim());
      setNewCat('');
      setNewCatError('');
      setShowNewCat(false);
    } else {
      setNewCatError('Name is empty, too long (max 30), or already exists');
    }
  };

  const handleSubmit = () => {
    const parsed = Number(amount);
    const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T12:00:00.000Z` : date;
    const errs = validateExpenseInput({ amount: parsed, category, date: isoDate, note });
    setErrors(errs);
    if (errs.length === 0) {
      onSubmit({ amount: parsed, category: category.trim(), date: isoDate, note });
    }
  };

  const lowHint = (field: ExpenseFormHighlight) =>
    highlight?.includes(field) ? (
      <Text style={{ color: '#B45309', fontSize: 12, marginTop: 6 }}>Low confidence — please double-check</Text>
    ) : null;

  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', overflow: 'hidden' }}>
      <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
        <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Amount (₹)</Text>
        <TextInput
          value={amount}
          onChangeText={setAmount}
          placeholder="0"
          keyboardType="numeric"
          testID="amount-input"
          style={{ borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, padding: 10, fontSize: 16 }}
        />
        {lowHint('amount')}
      </View>
      <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
        <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Category</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {categories.map((c) => {
            const selected = c === category;
            return (
              <Pressable
                key={c}
                onPress={() => setCategory(c)}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: selected ? '#10B8A0' : '#E5E7EB',
                  backgroundColor: selected ? '#10B8A0' : '#fff',
                }}
              >
                <Text style={{ color: selected ? '#fff' : '#111827', fontSize: 13, fontWeight: '600' }}>{c}</Text>
              </Pressable>
            );
          })}
          {onAddCategory && !showNewCat && (
            <Pressable
              onPress={() => setShowNewCat(true)}
              testID="new-category-toggle"
              style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: '#9CA3AF' }}
            >
              <Text style={{ color: '#374151', fontSize: 13, fontWeight: '600' }}>+ New</Text>
            </Pressable>
          )}
        </View>
        {onAddCategory && showNewCat && (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <TextInput
              value={newCat}
              onChangeText={(t) => { setNewCat(t); setNewCatError(''); }}
              placeholder="Category name"
              maxLength={30}
              testID="new-category-input"
              style={{ flex: 1, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, padding: 10, fontSize: 16 }}
            />
            <Pressable
              onPress={handleAddCategory}
              testID="new-category-add"
              style={{ backgroundColor: '#10B8A0', borderRadius: 8, paddingHorizontal: 14, justifyContent: 'center' }}
            >
              <Text style={{ color: '#fff', fontWeight: '700' }}>Add</Text>
            </Pressable>
          </View>
        )}
        {newCatError ? <Text style={{ color: '#DC2626', fontSize: 13, marginTop: 6 }}>{newCatError}</Text> : null}
      </View>
      <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
        <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Date (yyyy-MM-dd)</Text>
        <TextInput
          value={date}
          onChangeText={setDate}
          placeholder="yyyy-MM-dd"
          testID="date-input"
          style={{ borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, padding: 10, fontSize: 16 }}
        />
        {lowHint('date')}
      </View>
      <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
        <Text style={{ fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 }}>Note (optional, max 140)</Text>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Add a note"
          multiline
          maxLength={140}
          testID="note-input"
          style={{ borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, padding: 10, fontSize: 16, minHeight: 48 }}
        />
      </View>
      {errors.length > 0 && (
        <View style={{ padding: 16, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
          {errors.map((e) => (
            <Text key={e} style={{ color: '#DC2626', fontSize: 13, marginBottom: 4 }}>
              {e}
            </Text>
          ))}
        </View>
      )}
      <View style={{ padding: 16 }}>
        <Pressable
          onPress={handleSubmit}
          style={{ backgroundColor: '#10B8A0', borderRadius: 8, padding: 14, alignItems: 'center' }}
        >
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{submitLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}
