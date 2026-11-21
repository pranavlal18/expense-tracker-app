import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Kit, kitRadius } from '@/constants/KitTheme';

type Props = {
  children: ReactNode;
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function KitSheet({ children, scroll = false, style }: Props) {
  if (scroll) {
    return (
      <ScrollView
        style={[styles.flex, styles.sheet]}
        contentContainerStyle={[styles.content, style]}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    );
  }
  return <View style={[styles.flex, styles.sheet, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: {
    backgroundColor: Kit.ground,
    borderTopLeftRadius: kitRadius.sheet,
    borderTopRightRadius: kitRadius.sheet,
    marginTop: -18,
    paddingTop: 22,
  },
  content: { paddingBottom: 32 },
});
