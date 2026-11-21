import { View, Text } from 'react-native';
import { useKit } from '@/context/ThemeContext';

export function EmptyState({ title, cta }: { title: string; cta: string }) {
  const { tokens: t } = useKit();
  return (
    <View style={{ padding: 24, alignItems: 'center' }}>
      <Text style={{ fontSize: 16, fontWeight: '600', color: t.text }}>{title}</Text>
      <Text style={{ marginTop: 8, fontSize: 14, color: t.sub }}>{cta}</Text>
    </View>
  );
}
