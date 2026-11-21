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
import { useKit } from '@/context/ThemeContext';

export { buildMarkedDates };

function toTodayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function CalendarScreen() {
  const { tokens: t } = useKit();
  const { expenses } = useExpenses();
  const router = useRouter();
  const [selected, setSelected] = useState<string>(() => toTodayLocal());
  const [tab, setTab] = useState<'Spends'|'Categories'>('Spends');

  const markedDates = useMemo(() => buildMarkedDates(expenses, selected), [expenses, selected]);
  const dayExpenses = useMemo(() => getExpensesByDate(expenses, selected).sort((a, b) => b.date.localeCompare(a.date)), [expenses, selected]);
  const dayTotal = getDayTotal(expenses, selected);

  return (
    <View style={{ flex: 1, backgroundColor: t.ground }}>
      <Calendar
        markedDates={markedDates}
        onDayPress={(day) => setSelected(day.dateString)}
        theme={{
          backgroundColor: t.ground,
          calendarBackground: t.ground,
          dayTextColor: t.ink,
          monthTextColor: t.green,
          textMonthFontWeight: '700',
          selectedDayBackgroundColor: t.green,
          selectedDayTextColor: t.white,
          todayTextColor: t.blue,
          dotColor: t.green,
          arrowColor: t.green,
          textDisabledColor: t.dim,
          textDayFontSize: 15,
        }}
      />
      <View style={{ flexDirection:'row', backgroundColor:t.field, borderRadius:22, padding:4, marginHorizontal:16, marginBottom:12 }}>
        {(['Spends','Categories'] as const).map(seg=>(
          <Pressable key={seg} onPress={()=>setTab(seg)} style={{flex:1,borderRadius:18,paddingVertical:8,backgroundColor:tab===seg?t.green:'transparent'}}>
            <Text style={{textAlign:'center',fontSize:13,color:tab===seg?t.white:t.sub,fontWeight:tab===seg?'700':'400'}}>{seg}</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ backgroundColor: t.white, marginHorizontal: 16, padding: 16, borderRadius: 16 }}>
        <Text style={{ fontSize: 13, color: t.sub }}>{selected}</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', color: t.ink, fontVariant: ['tabular-nums'] }}>
          {formatINR(dayTotal)}
        </Text>
      </View>
      {dayExpenses.length === 0 ? (
        <View>
          <EmptyState title="No expenses this day" cta={`Add for ${selected}`} />
          <Pressable
            onPress={() => router.push(`/add?date=${selected}`)}
            style={{ backgroundColor: t.green, marginHorizontal: 16, padding: 12, borderRadius: 12, alignItems: 'center' }}
          >
            <Text style={{ color: t.white, fontWeight: '700' }}>{`Add for ${selected}`}</Text>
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
