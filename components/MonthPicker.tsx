import { View, Text, Pressable } from 'react-native';
import { shiftMonth, toMonthKey } from '../lib/month';
import { useKit } from '@/context/ThemeContext';

export { shiftMonth, toMonthKey };

export function MonthPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  const { tokens: t } = useKit();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: t.surface, borderBottomWidth: 1, borderColor: t.rule }}>
      <Pressable onPress={() => onChange(shiftMonth(value, -1))} style={{ padding: 8 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: t.accent }}>{'<'}</Text>
      </Pressable>
      <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>{value}</Text>
      <Pressable onPress={() => onChange(shiftMonth(value, 1))} style={{ padding: 8 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: t.accent }}>{'>'}</Text>
      </Pressable>
    </View>
  );
}
