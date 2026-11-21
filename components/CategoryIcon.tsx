import { Ionicons } from '@expo/vector-icons';
import { useKit } from '@/context/ThemeContext';

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  Food: 'restaurant-outline',
  Transport: 'car-sport-outline',
  Shopping: 'cart-outline',
  Bills: 'receipt-outline',
  Health: 'fitness-outline',
  Entertainment: 'film-outline',
  'Loan Repayment': 'cash-outline',
  Other: 'ellipsis-horizontal',
  Groceries: 'basket-outline',
  Rent: 'home-outline',
  Gifts: 'gift-outline',
  Savings: 'wallet-outline',
  Travel: 'airplane-outline',
  Medicine: 'medkit-outline',
};

export function categoryIconName(category: string): keyof typeof Ionicons.glyphMap {
  return ICONS[category] ?? 'pricetag-outline';
}

export function CategoryIcon({ category, size = 20 }: { category: string; size?: number }) {
  const { tokens: t } = useKit();
  return <Ionicons name={categoryIconName(category)} size={size} color={t.accent} />;
}
