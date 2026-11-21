import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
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
import { useKit } from '@/context/ThemeContext';
import {
  daysInMonth,
  getDailyTotals,
  getMonthlyTotals,
  getTrailingMonths,
  getTopExpenses,
  getWeekdayAverages,
  getCumulativeSpend,
} from '../../lib/chartHelpers';
import {
  buildMonthlyAnalyticsModel,
  groupByCategoryPersonal,
} from '../../lib/analytics';
import CategoryDonut from '../../components/charts/CategoryDonut';
import DailyBarChart from '../../components/charts/DailyBarChart';
import MonthlyTrendChart from '../../components/charts/MonthlyTrendChart';
import TopExpensesList from '../../components/charts/TopExpensesList';
import WeekdayChart from '../../components/charts/WeekdayChart';
import BudgetPaceChart from '../../components/charts/BudgetPaceChart';

export default function StatsScreen() {
  const { tokens: t } = useKit();
  const cardStyle = {
    backgroundColor: t.white,
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 16,
    borderRadius: 12,
    borderBottomWidth: 1,
    borderColor: t.rule,
  } as const;
  const titleStyle = {
    fontSize: 16,
    fontWeight: '700' as const,
    color: t.ink,
    marginBottom: 12,
  };
  const subtitleStyle = {
    fontSize: 12,
    color: t.sub,
    marginBottom: 8,
  };
  const { expenses, loans, categories, financialState, importAll } = useExpenses();
  const [month, setMonth] = useState(() => toMonthKey(new Date()));
  const { width: windowWidth } = useWindowDimensions();
  const [cardContentWidth, setCardContentWidth] = useState(() => Math.max(260, windowWidth - 64));

  const handleCardLayout = (e: { nativeEvent: { layout: { width: number } } }) => {
    const w = e.nativeEvent.layout.width;
    const inner = Math.max(200, Math.floor(w - 32));
    if (inner !== cardContentWidth) {
      setCardContentWidth(inner);
    }
  };

  const sharedExpensesMap = financialState?.sharedExpenses ?? {};

  const analytics = useMemo(
    () => buildMonthlyAnalyticsModel(expenses, sharedExpensesMap, month),
    [expenses, sharedExpensesMap, month]
  );

  const { personalTotal, grossOutflow, othersAllocated, dailyAveragePersonal, count } = analytics;

  const list = useMemo(() => expenses.filter((e) => e.date.startsWith(month)), [expenses, month]);
  const byCat = useMemo(
    () => groupByCategoryPersonal(list, sharedExpensesMap),
    [list, sharedExpensesMap]
  );

  // Chart data (unified personal spending)
  const dailyTotals = useMemo(
    () => getDailyTotals(expenses, month, sharedExpensesMap),
    [expenses, month, sharedExpensesMap]
  );
  const trailingMonths = useMemo(() => getTrailingMonths(month, 6), [month]);
  const monthlyTotals = useMemo(
    () => getMonthlyTotals(expenses, trailingMonths, sharedExpensesMap),
    [expenses, trailingMonths, sharedExpensesMap]
  );
  const topExpenses = useMemo(
    () => getTopExpenses(expenses, month, 5, sharedExpensesMap),
    [expenses, month, sharedExpensesMap]
  );
  const weekdayData = useMemo(
    () => getWeekdayAverages(expenses, month, sharedExpensesMap),
    [expenses, month, sharedExpensesMap]
  );
  const paceData = useMemo(
    () => getCumulativeSpend(expenses, month, sharedExpensesMap),
    [expenses, month, sharedExpensesMap]
  );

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
    <ScrollView style={{ flex: 1, backgroundColor: t.ground }}>
      <MonthPicker value={month} onChange={setMonth} />

      {/* Summary card */}
      <View style={{ backgroundColor: t.white, margin: 16, padding: 16, borderRadius: 12, borderBottomWidth: 1, borderColor: t.rule }}>
        <Text style={{ fontSize: 14, color: t.sub }}>{month}</Text>
        <Text style={{ fontSize: 26, fontWeight: '800', color: t.ink }}>{formatINR(personalTotal)}</Text>
        <Text style={{ fontSize: 12, color: t.sub, marginTop: 2 }}>Personal Spending</Text>

        <View style={{ height: 1, backgroundColor: t.rule, marginVertical: 12 }} />

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
          <Text style={{ fontSize: 14, color: t.ink }}>Bills: {count}</Text>
          <Text style={{ fontSize: 14, color: t.ink }}>
            Avg/day: {formatINR(Math.round(dailyAveragePersonal * 100) / 100)}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
          <Text style={{ fontSize: 13, color: t.sub }}>Gross Merchant Outflow:</Text>
          <Text style={{ fontSize: 13, fontWeight: '600', color: t.ink }}>{formatINR(grossOutflow)}</Text>
        </View>

        {othersAllocated > 0 && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
            <Text style={{ fontSize: 13, color: t.sub }}>Others' Allocated Shares:</Text>
            <Text style={{ fontSize: 13, fontWeight: '600', color: '#6366F1' }}>{formatINR(othersAllocated)}</Text>
          </View>
        )}
      </View>

      {/* Category Donut Chart */}
      <View style={cardStyle} onLayout={handleCardLayout}>
        <Text style={titleStyle}>By Category</Text>
        <CategoryDonut data={byCat} cardWidth={cardContentWidth} />
      </View>

      {/* Daily Spending Bar Chart */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Daily Spending</Text>
        <DailyBarChart data={dailyTotals} average={Math.round(dailyAveragePersonal)} cardWidth={cardContentWidth} />
      </View>

      {/* Monthly Trend Line */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Monthly Trend</Text>
        <Text style={subtitleStyle}>Last 6 months</Text>
        <MonthlyTrendChart data={monthlyTotals} activeMonth={month} cardWidth={cardContentWidth} />
      </View>

      {/* Top 5 Expenses */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Top 5 Expenses</Text>
        <TopExpensesList expenses={topExpenses} />
      </View>

      {/* Day-of-Week Pattern */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Spending by Day of Week</Text>
        <WeekdayChart data={weekdayData} cardWidth={cardContentWidth} />
      </View>

      {/* Budget Pace */}
      <View style={cardStyle}>
        <Text style={titleStyle}>Budget Pace</Text>
        <Text style={subtitleStyle}>Cumulative spend vs. even-pace line</Text>
        <BudgetPaceChart data={paceData} monthTotal={personalTotal} cardWidth={cardContentWidth} />
      </View>

      {/* Backup section */}
      <View style={{ backgroundColor: t.white, marginHorizontal: 16, marginBottom: 24, padding: 16, borderRadius: 12, borderBottomWidth: 1, borderColor: t.rule }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: t.ink, marginBottom: 12 }}>Bill Backup</Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Pressable
            onPress={handleExport}
            style={{ flex: 1, backgroundColor: t.green, padding: 12, borderRadius: 8, alignItems: 'center' }}
          >
            <Text style={{ color: t.white, fontWeight: '700' }}>Export</Text>
          </Pressable>
          <Pressable
            onPress={handleImport}
            style={{ flex: 1, backgroundColor: t.white, padding: 12, borderRadius: 8, alignItems: 'center', borderWidth: 1, borderColor: t.green }}
          >
            <Text style={{ color: t.green, fontWeight: '700' }}>Import</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}
