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
import { Kit } from '@/constants/KitTheme';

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
  const [tab, setTab] = useState<'Spends'|'Categories'>('Spends');

  const markedDates = useMemo(() => buildMarkedDates(expenses, selected), [expenses, selected]);
  const dayExpenses = useMemo(() => getExpensesByDate(expenses, selected).sort((a, b) => b.date.localeCompare(a.date)), [expenses, selected]);
  const dayTotal = getDayTotal(expenses, selected);

  return (
    <View style={{ flex: 1, backgroundColor: Kit.ground }}>
      <Calendar
        markedDates={markedDates}
        onDayPress={(day) => setSelected(day.dateString)}
        theme={{
          backgroundColor: Kit.ground,
          calendarBackground: Kit.ground,
          dayTextColor: Kit.ink,
          monthTextColor: Kit.green,
          textMonthFontWeight: '700',
          selectedDayBackgroundColor: Kit.green,
          selectedDayTextColor: Kit.white,
          todayTextColor: Kit.blue,
          dotColor: Kit.green,
          arrowColor: Kit.green,
          textDisabledColor: Kit.dim,
          textDayFontSize: 15,
        }}
      />
      <View style={{ flexDirection:'row', backgroundColor:Kit.field, borderRadius:22, padding:4, marginHorizontal:16, marginBottom:12 }}>
        {(['Spends','Categories'] as const).map(t=>(
          <Pressable key={t} onPress={()=>setTab(t)} style={{flex:1,borderRadius:18,paddingVertical:8,backgroundColor:tab===t?Kit.green:'transparent'}}>
            <Text style={{textAlign:'center',fontSize:13,color:tab===t?Kit.white:Kit.sub,fontWeight:tab===t?'700':'400'}}>{t}</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ backgroundColor: Kit.white, marginHorizontal: 16, padding: 16, borderRadius: 16 }}>
        <Text style={{ fontSize: 13, color: Kit.sub }}>{selected}</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', color: Kit.ink, fontVariant: ['tabular-nums'] }}>
          {formatINR(dayTotal)}
        </Text>
      </View>
      {dayExpenses.length === 0 ? (
        <View>
          <EmptyState title="No expenses this day" cta={`Add for ${selected}`} />
          <Pressable
            onPress={() => router.push(`/add?date=${selected}`)}
            style={{ backgroundColor: Kit.green, marginHorizontal: 16, padding: 12, borderRadius: 12, alignItems: 'center' }}
          >
            <Text style={{ color: Kit.white, fontWeight: '700' }}>{`Add for ${selected}`}</Text>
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
