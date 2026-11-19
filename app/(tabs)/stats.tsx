import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { useExpenses } from '../../context/ExpensesContext';
import { getMonthlyTotal, groupByCategory } from '../../lib/expenses';
import { buildBackup, validateBackup } from '../../lib/backup';
import { loadPeople } from '../../lib/people';
import { formatINR } from '../../lib/currency';
import { MonthPicker } from '../../components/MonthPicker';
import { toMonthKey } from '../../lib/month';
import {
  daysInMonth,
  getDailyTotals,
  getMonthlyTotals,
  getTrailingMonths,
  getTopExpenses,
  getWeekdayAverages,
  getCumulativeSpend,
} from '../../lib/chartHelpers';
import CategoryDonut from '../../components/charts/CategoryDonut';
import DailyBarChart from '../../components/charts/DailyBarChart';
import MonthlyTrendChart from '../../components/charts/MonthlyTrendChart';
import TopExpensesList from '../../components/charts/TopExpensesList';
import WeekdayChart from '../../components/charts/WeekdayChart';
import BudgetPaceChart from '../../components/charts/BudgetPaceChart';

const cardStyle = {
  backgroundColor: '#fff',
  marginHorizontal: 16,
  marginBottom: 16,
  padding: 16,
  borderRadius: 12,
  borderBottomWidth: 1,
  borderColor: '#E5E7EB',
} as const;

const titleStyle = {
  fontSize: 16,
  fontWeight: '700' as const,
  color: '#111827',
  marginBottom: 12,
};

const subtitleStyle = {
  fontSize: 12,
  color: '#6B7280',
  marginBottom: 8,
};

export default function StatsScreen() {
  const { expenses, loans, categories, financialState, importAll } = useExpenses();
  const [month, setMonth] = useState(() => toMonthKey(new Date()));

  const list = useMemo(() => expenses.filter((e) => e.date.startsWith(month)), [expenses, month]);
  const total = getMonthlyTotal(expenses, month);
  const count = list.length;
  const dim = daysInMonth(month);
  const avg = dim > 0 ? total / dim : 0;
  const byCat = useMemo(() => groupByCategory(list), [list]);

  // Chart data
  const dailyTotals = useMemo(() => getDailyTotals(expenses, month), [expenses, month]);
  const trailingMonths = useMemo(() => getTrailingMonths(month, 6), [month]);
  const monthlyTotals = useMemo(() => getMonthlyTotals(expenses, trailingMonths), [expenses, trailingMonths]);
  const topExpenses = useMemo(() => getTopExpenses(expenses, month), [expenses, month]);
  const weekdayData = useMemo(() => getWeekdayAverages(expenses, month), [expenses, month]);
  const paceData = useMemo(() => getCumulativeSpend(expenses, month), [expenses, month]);

  const handleExport = async () => {
    try {
      const people = await loadPeople();
      const backup = buildBackup(expenses, loans, categories, {
        people,
        financialState,
      });
      const json = JSON.stringify(backup, null, 2);
      const dir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
      if (!dir) {
        Alert.alert('Export failed', 'No writable directory available');
        return;
      }
      const uri = `${dir}expense-backup-${month}.json`;
      await FileSystem.writeAsStringAsync(uri, json);
      await Sharing.shareAsync(uri);
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'Unknown error');
    }
  };

  const handleImport = async () => {
    try {
      const res = (await DocumentPicker.getDocumentAsync({
        type: 'application/json',
        copyToCacheDirectory: true,
      })) as unknown as Record<string, unknown>;
      // New API: { canceled, assets: [{ uri }] } ; legacy: { type: 'success'|'cancel', uri }
      if (res.canceled === true || (res as { type?: string }).type === 'cancel') return;
      let uri: string | undefined;
      const assets = (res as { assets?: { uri: string }[] }).assets;
      if (Array.isArray(assets) && assets.length > 0) {
        uri = assets[0].uri;
      } else {
        uri = (res as { uri?: string }).uri;
      }
      if (!uri) return;
      const raw = await FileSystem.readAsStringAsync(uri);
      const parsed: unknown = JSON.parse(raw);
      const data = validateBackup(parsed);
      Alert.alert(
        'Import backup?',
        `Replace with ${data.expenses.length} expenses, ${data.loans.length} loans, ${data.people.length} contacts and ${data.categories.length} categories?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Replace',
            style: 'destructive',
            onPress: async () => {
              try {
                await importAll(data);
                Alert.alert('Imported', 'Backup restored successfully');
              } catch (err) {
                Alert.alert('Import failed', err instanceof Error ? err.message : 'Unknown error');
              }
            },
          },
        ]
      );
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : 'Invalid backup file');
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#F2F4F7' }}>
      <MonthPicker value={month} onChange={setMonth} />

      {/* Summary card */}
      <View style={{ backgroundColor: '#fff', margin: 16, padding: 16, borderRadius: 12, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
        <Text style={{ fontSize: 14, color: '#6B7280' }}>{month}</Text>
        <Text style={{ fontSize: 26, fontWeight: '800', color: '#111827' }}>{formatINR(total)}</Text>
        <View style={{ height: 1, backgroundColor: '#E5E7EB', marginVertical: 12 }} />
        <Text style={{ fontSize: 14, color: '#111827' }}>Bills: {count}</Text>
        <Text style={{ fontSize: 14, color: '#111827' }}>
          Avg/day: {formatINR(Math.round(avg * 100) / 100)}
        </Text>
      </View>

      {/* Category Donut Chart */}
      <View style={cardStyle}>
        <Text style={titleStyle}>By Category</Text>
        <CategoryDonut data={byCat} />
      </View>

      {/* Daily Spending Bar Chart */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Daily Spending</Text>
        <DailyBarChart data={dailyTotals} average={Math.round(avg)} />
      </View>

      {/* Monthly Trend Line */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Monthly Trend</Text>
        <Text style={subtitleStyle}>Last 6 months</Text>
        <MonthlyTrendChart data={monthlyTotals} activeMonth={month} />
      </View>

      {/* Top 5 Expenses */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Top 5 Expenses</Text>
        <TopExpensesList expenses={topExpenses} />
      </View>

      {/* Day-of-Week Pattern */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Spending by Day of Week</Text>
        <WeekdayChart data={weekdayData} />
      </View>

      {/* Budget Pace */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Budget Pace</Text>
        <Text style={subtitleStyle}>Cumulative spend vs. even-pace line</Text>
        <BudgetPaceChart data={paceData} monthTotal={total} />
      </View>

      {/* Backup section */}
      <View style={{ backgroundColor: '#fff', marginHorizontal: 16, marginBottom: 24, padding: 16, borderRadius: 12, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#111827', marginBottom: 12 }}>Bill Backup</Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Pressable
            onPress={handleExport}
            style={{ flex: 1, backgroundColor: '#10B8A0', padding: 12, borderRadius: 8, alignItems: 'center' }}
          >
            <Text style={{ color: '#fff', fontWeight: '700' }}>Export</Text>
          </Pressable>
          <Pressable
            onPress={handleImport}
            style={{ flex: 1, backgroundColor: '#fff', padding: 12, borderRadius: 8, alignItems: 'center', borderWidth: 1, borderColor: '#10B8A0' }}
          >
            <Text style={{ color: '#10B8A0', fontWeight: '700' }}>Import</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}
