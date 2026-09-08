import { View, Text } from 'react-native';
export function EmptyState({ title, cta }: { title: string; cta: string }) {
  return (
    <View style={{ padding: 24, alignItems: 'center' }}>
      <Text style={{ fontSize: 16, fontWeight: '600', color: '#111827' }}>{title}</Text>
      <Text style={{ marginTop: 8, fontSize: 14, color: '#6B7280' }}>{cta}</Text>
    </View>
  );
}
