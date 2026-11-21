import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useExpenses } from '@/context/ExpensesContext';
import { useKit } from '@/context/ThemeContext';
import { kitRadius } from '@/constants/KitTheme';
import type { ThemeName } from '@/constants/Themes';

const cards: { key: ThemeName; label: string; bg: string; head: string; line: string }[] = [
  { key: 'light', label: 'Light', bg: '#FFFFFF', head: '#00C4A0', line: '#D9E8E0' },
  { key: 'midnight', label: 'Midnight', bg: '#0E151F', head: '#7FFE8C', line: '#263342' },
  { key: 'warm', label: 'Warm', bg: '#F7F4ED', head: '#0F8F7E', line: '#E5E1D8' },
];

function ThemeCard({ item, active, onPress }: {
  item: typeof cards[number];
  active: boolean;
  onPress: () => void;
}) {
  const { tokens: t } = useKit();
  return (
    <Pressable
      accessibilityLabel={`${item.label} theme`}
      onPress={onPress}
      style={{
        width: 100,
        borderRadius: kitRadius.tile,
        borderWidth: active ? 2 : 1,
        borderColor: active ? t.green : t.rule,
        padding: 8,
        backgroundColor: active ? t.field : t.surface,
      }}
    >
      <View style={{ height: 58, borderRadius: 8, overflow: 'hidden', backgroundColor: item.bg }}>
        <View style={{ height: 13, backgroundColor: item.head }} />
        <View style={{ padding: 10, gap: 5 }}>
          <View style={{ height: 4, width: '65%', borderRadius: 2, backgroundColor: item.line }} />
          <View style={{ height: 4, width: '85%', borderRadius: 2, backgroundColor: item.line }} />
        </View>
      </View>
      <Text style={{ textAlign: 'center', marginTop: 10, fontSize: 12, color: active ? t.green : t.ink }}>{item.label}</Text>
      {active ? <Text style={{ textAlign: 'center', fontSize: 10, color: t.green }}>Active</Text> : null}
    </Pressable>
  );
}

export default function SettingsScreen() {
  const { theme, setTheme, tokens: t } = useKit();
  const { categories } = useExpenses();
  const [showCategories, setShowCategories] = useState(false);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.ground }}>
      <View style={{ backgroundColor: t.surface, borderRadius: kitRadius.card, margin: 16, padding: 16 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: t.ink }}>Theme</Text>
        <Text style={{ fontSize: 12, color: t.sub, marginTop: 4 }}>Pick the look that suits you</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 }}>
          {cards.map((item) => (
            <ThemeCard key={item.key} item={item} active={theme === item.key} onPress={() => setTheme(item.key)} />
          ))}
        </View>
      </View>

      <Pressable
        onPress={() => router.push('/people' as never)}
        accessibilityLabel="People Directory"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: t.surface,
          borderRadius: 16,
          marginHorizontal: 16,
          marginTop: 8,
          padding: 16,
          borderWidth: 1,
          borderColor: t.rule,
        }}
      >
        <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: t.field, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
          <Ionicons name="people-outline" size={22} color={t.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: t.text }}>People Directory</Text>
          <Text style={{ fontSize: 12, color: t.sub, marginTop: 3 }}>Manage contacts & balances</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={t.dim} />
      </Pressable>

      <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink, marginHorizontal: 20, marginTop: 20, marginBottom: 8 }}>Data</Text>
      <View style={{ backgroundColor: t.surface, borderRadius: kitRadius.card, marginHorizontal: 16 }}>
        <Pressable onPress={() => setShowCategories(v => !v)} style={{ padding: 16, borderBottomWidth: 1, borderBottomColor: t.rule }}>
          <Text style={{ fontSize: 14, color: t.ink }}>Categories</Text>
          {showCategories ? (
            <View style={{ marginTop: 10 }}>
              {categories.map(name => <Text key={name} style={{ fontSize: 13, color: t.sub, paddingVertical: 4 }}>{name}</Text>)}
            </View>
          ) : null}
        </Pressable>
        <Pressable onPress={() => router.push('/(tabs)/stats' as never)} style={{ padding: 16, borderBottomWidth: 1, borderBottomColor: t.rule }}>
          <Text style={{ fontSize: 14, color: t.ink }}>Backup & restore</Text>
        </Pressable>
        <View style={{ padding: 16, flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 14, color: t.ink }}>Currency</Text>
          <Text style={{ fontSize: 14, color: t.sub }}>INR</Text>
        </View>
      </View>

      <Text style={{ fontSize: 14, fontWeight: '700', color: t.ink, marginHorizontal: 20, marginTop: 24, marginBottom: 8 }}>About</Text>
      <View style={{ backgroundColor: t.surface, borderRadius: kitRadius.card, marginHorizontal: 16, padding: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 14, color: t.ink }}>App version</Text>
          <Text style={{ fontSize: 14, color: t.sub }}>1.0.0</Text>
        </View>
      </View>
    </ScrollView>
  );
}
