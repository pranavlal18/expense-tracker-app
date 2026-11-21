import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useExpenses } from '@/context/ExpensesContext';
import { Kit, kitRadius } from '@/constants/KitTheme';

const themes = [
  { name: 'Light', bg: '#FFFFFF', head: '#00C4A0', line: '#D9E8E0', active: true },
  { name: 'Midnight', bg: '#0E151F', head: '#2DD4BF', line: '#263342', active: false },
  { name: 'Warm', bg: '#F7F4ED', head: '#0F8F7E', line: '#E5E1D8', active: false },
];

function ThemeCard({ item }: { item: typeof themes[number] }) {
  return (
    <View style={{ width: 100, borderRadius: kitRadius.tile, borderWidth: item.active ? 2 : 1, borderColor: item.active ? Kit.green : Kit.rule, padding: 8, backgroundColor: item.active ? Kit.field : Kit.white }}>
      <View style={{ height: 58, borderRadius: 8, overflow: 'hidden', backgroundColor: item.bg }}>
        <View style={{ height: 13, backgroundColor: item.head }} />
        <View style={{ padding: 10, gap: 5 }}>
          <View style={{ height: 4, width: '65%', borderRadius: 2, backgroundColor: item.line }} />
          <View style={{ height: 4, width: '85%', borderRadius: 2, backgroundColor: item.line }} />
        </View>
      </View>
      <Text style={{ textAlign: 'center', marginTop: 10, fontSize: 12, color: item.active ? Kit.green : Kit.ink }}>{item.name}</Text>
      {item.active ? <Text style={{ textAlign: 'center', fontSize: 10, color: Kit.green }}>Active</Text> : null}
    </View>
  );
}

export default function SettingsScreen() {
  const { categories } = useExpenses();
  const [showCategories, setShowCategories] = useState(false);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: Kit.ground }}>
      <View style={{ backgroundColor: Kit.white, borderRadius: kitRadius.card, margin: 16, padding: 16 }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: Kit.ink }}>Theme</Text>
        <Text style={{ fontSize: 12, color: Kit.sub, marginTop: 4 }}>Pick the look that suits you</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 }}>
          {themes.map((item) => <ThemeCard key={item.name} item={item} />)}
        </View>
      </View>

      <Text style={{ fontSize: 14, fontWeight: '700', color: Kit.ink, marginHorizontal: 20, marginTop: 12, marginBottom: 8 }}>Data</Text>
      <View style={{ backgroundColor: Kit.white, borderRadius: kitRadius.card, marginHorizontal: 16 }}>
        <Pressable onPress={() => setShowCategories(v => !v)} style={{ padding: 16, borderBottomWidth: 1, borderBottomColor: Kit.rule }}>
          <Text style={{ fontSize: 14, color: Kit.ink }}>Categories</Text>
          {showCategories ? (
            <View style={{ marginTop: 10 }}>
              {categories.map(name => <Text key={name} style={{ fontSize: 13, color: Kit.sub, paddingVertical: 4 }}>{name}</Text>)}
            </View>
          ) : null}
        </Pressable>
        <Pressable onPress={() => router.push('/(tabs)/stats' as never)} style={{ padding: 16, borderBottomWidth: 1, borderBottomColor: Kit.rule }}>
          <Text style={{ fontSize: 14, color: Kit.ink }}>Backup & restore</Text>
        </Pressable>
        <View style={{ padding: 16, flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 14, color: Kit.ink }}>Currency</Text>
          <Text style={{ fontSize: 14, color: Kit.sub }}>INR</Text>
        </View>
      </View>

      <Text style={{ fontSize: 14, fontWeight: '700', color: Kit.ink, marginHorizontal: 20, marginTop: 24, marginBottom: 8 }}>About</Text>
      <View style={{ backgroundColor: Kit.white, borderRadius: kitRadius.card, marginHorizontal: 16, padding: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 14, color: Kit.ink }}>App version</Text>
          <Text style={{ fontSize: 14, color: Kit.sub }}>1.0.0</Text>
        </View>
      </View>
    </ScrollView>
  );
}
