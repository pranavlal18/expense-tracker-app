import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View, type DimensionValue } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { useExpenses } from '../../context/ExpensesContext';
import { getMonthlyTotal, groupByCategory } from '../../lib/expenses';
import { buildBackup, validateBackup } from '../../lib/backup';
import { formatINR } from '../../lib/currency';
import { MonthPicker } from '../../components/MonthPicker';
import { toMonthKey } from '../../lib/month';

function daysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export default function StatsScreen() {
  const { expenses, loans, categories, importAll } = useExpenses();
  const [month, setMonth] = useState(() => toMonthKey(new Date()));

  const list = useMemo(() => expenses.filter((e) => e.date.startsWith(month)), [expenses, month]);
  const total = getMonthlyTotal(expenses, month);
  const count = list.length;
  const dim = daysInMonth(month);
  const avg = dim > 0 ? total / dim : 0;
  const byCat = useMemo(() => groupByCategory(list), [list]);
  const entries = useMemo(() => Object.entries(byCat).sort((a, b) => b[1] - a[1]), [byCat]);

  const handleExport = async () => {
    try {
      const backup = buildBackup(expenses, loans, categories);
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
        `Replace with ${data.expenses.length} expenses, ${data.loans.length} loans and ${data.categories.length} categories?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Replace',
            style: 'destructive',
            onPress: async () => {
              try {
                await importAll(data.expenses, data.loans, data.categories);
                Alert.alert('Imported', 'Backup restored');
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
      <View style={{ backgroundColor: '#fff', margin: 16, padding: 16, borderRadius: 12, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
        <Text style={{ fontSize: 14, color: '#6B7280' }}>{month}</Text>
        <Text style={{ fontSize: 26, fontWeight: '800', color: '#111827' }}>{formatINR(total)}</Text>
        <View style={{ height: 1, backgroundColor: '#E5E7EB', marginVertical: 12 }} />
        <Text style={{ fontSize: 14, color: '#111827' }}>Bills: {count}</Text>
        <Text style={{ fontSize: 14, color: '#111827' }}>
          Avg/day: {formatINR(Math.round(avg * 100) / 100)}
        </Text>
      </View>

      <View style={{ backgroundColor: '#fff', marginHorizontal: 16, marginBottom: 16, padding: 16, borderRadius: 12, borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#111827', marginBottom: 12 }}>By category</Text>
        {entries.length === 0 ? (
          <Text style={{ fontSize: 14, color: '#6B7280' }}>No expenses this month</Text>
        ) : (
          entries.map(([cat, value]) => {
            const pct = total > 0 ? Math.round((value / total) * 100) : 0;
            return (
              <View key={cat} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text style={{ fontSize: 14, color: '#111827', fontWeight: '600' }}>{cat}</Text>
                  <Text style={{ fontSize: 12, color: '#6B7280' }}>
                    {formatINR(value)} · {pct}%
                  </Text>
                </View>
                <View style={{ height: 10, backgroundColor: '#E5E7EB', borderRadius: 5, overflow: 'hidden' }}>
                  <View style={{ height: 10, width: `${pct}%` as DimensionValue, backgroundColor: '#10B8A0', borderRadius: 5 }} />
                </View>
              </View>
            );
          })
        )}
      </View>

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
