import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import { Kit } from '@/constants/KitTheme';

export function KitGear() {
  return (
    <Pressable
      accessibilityLabel="Settings"
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      onPress={() => router.push('/settings' as never)}
      style={styles.button}
    >
      <Ionicons name="settings-outline" size={23} color={Kit.white} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
