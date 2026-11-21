import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useKit } from '@/context/ThemeContext';

export function KitCard({
  children,
  style,
  padded = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
}) {
  const { tokens: t } = useKit();
  return (
    <View style={[{ backgroundColor: t.surface, borderRadius: 16 }, padded && { padding: 16 }, style]}>
      {children}
    </View>
  );
}
