import { View, Text, Pressable } from 'react-native';
import { shiftMonth, toMonthKey } from '../lib/month';

export { shiftMonth, toMonthKey };

export function MonthPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#E5E7EB' }}>
      <Pressable onPress={() => onChange(shiftMonth(value, -1))} style={{ padding: 8 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#1D4ED8' }}>{'<'}</Text>
      </Pressable>
      <Text style={{ fontSize: 14, fontWeight: '600' }}>{value}</Text>
      <Pressable onPress={() => onChange(shiftMonth(value, 1))} style={{ padding: 8 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#1D4ED8' }}>{'>'}</Text>
      </Pressable>
    </View>
  );
}
