import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable } from 'react-native';
import { useKit } from '@/context/ThemeContext';

export function KitGear() {
  const { tokens: t } = useKit();
  return (
    <Pressable
      accessibilityLabel="Settings"
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      onPress={() => router.push('/settings' as never)}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name="settings-outline" size={23} color={t.text} />
    </Pressable>
  );
}
