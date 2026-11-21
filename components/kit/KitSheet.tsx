import type { ReactNode } from 'react';
import { ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { useKit } from '@/context/ThemeContext';

type Props = {
  children: ReactNode;
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function KitSheet({ children, scroll = false, style }: Props) {
  const { tokens: t } = useKit();
  const sheetStyle: ViewStyle = {
    flex: 1,
    backgroundColor: t.ground,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    marginTop: -18,
    paddingTop: 22,
  };
  if (scroll) {
    return (
      <ScrollView style={sheetStyle} contentContainerStyle={[{ paddingBottom: 32 }, style]} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    );
  }
  return <View style={[sheetStyle, style]}>{children}</View>;
}
