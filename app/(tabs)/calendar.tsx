import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { Calendar } from 'react-native-calendars';
import { useRouter } from 'expo-router';
import { useExpenses } from '../../context/ExpensesContext';
import { getDayTotal, getExpensesByDate } from '../../lib/expenses';
import { formatINR } from '../../lib/currency';
import { buildMarkedDates } from '../../lib/calendar';
import { ExpenseItem } from '../../components/ExpenseItem';
import { EmptyState } from '../../components/EmptyState';

export { buildMarkedDates };

function toTodayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function CalendarScreen() {
  const { expenses } = useExpenses();
  const router = useRouter();
  const [selected, setSelected] = useState<string>(() => toTodayLocal());

  const markedDates = useMemo(() => buildMarkedDates(expenses, selected), [expenses, selected]);
  const dayExpenses = useMemo(() => getExpensesByDate(expenses, selected).sort((a, b) => b.date.localeCompare(a.date)), [expenses, selected]);
  const dayTotal = getDayTotal(expenses, selected);

  return (
    <View style={{ flex: 1, backgroundColor: '#F2F4F7' }}>
      <Calendar
        markedDates={markedDates}
        onDayPress={(day) => setSelected(day.dateString)}
        theme={{ selectedDayBackgroundColor: '#10B8A0', dotColor: '#10B8A0' }}
      />
      <View style={{ backgroundColor: '#fff', margin: 16, marginBottom: 0, padding: 16, borderRadius: 12 }}>
        <Text style={{ fontSize: 14, color: '#6B7280' }}>{selected}</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', color: '#111827', fontVariant: ['tabular-nums'] }}>
          {formatINR(dayTotal)}
        </Text>
      </View>
      {dayExpenses.length === 0 ? (
        <View>
          <EmptyState title="No expenses this day" cta={`Add for ${selected}`} />
          <Pressable
            onPress={() => router.push(`/add?date=${selected}`)}
            style={{ backgroundColor: '#10B8A0', marginHorizontal: 16, padding: 12, borderRadius: 8, alignItems: 'center' }}
          >
            <Text style={{ color: '#fff', fontWeight: '700' }}>{`Add for ${selected}`}</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={dayExpenses}
          keyExtractor={(e) => e.id}
          renderItem={({ item }) => <ExpenseItem {...item} />}
          contentContainerStyle={{ padding: 16 }}
        />
      )}
    </View>
  );
}
