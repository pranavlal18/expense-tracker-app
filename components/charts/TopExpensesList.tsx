import React, { memo } from 'react';
import { View, Text } from 'react-native';
import type { Expense } from '@/types/expense';
import { formatINR } from '@/lib/currency';
import { useKit } from '@/context/ThemeContext';

export const CATEGORY_COLORS: Record<string, string> = {
  Food: '#10B8A0',
  Transport: '#3B82F6',
  Shopping: '#F59E0B',
  Bills: '#8B5CF6',
  Health: '#EF4444',
  'Loan Repayment': '#EC4899',
  Other: '#6B7280',
};

type TopExpensePropItem = Expense & {
  personalAmount?: number;
  originalAmount?: number;
  isShared?: boolean;
};

type Props = {
  expenses: TopExpensePropItem[];
};

function TopExpensesList({ expenses }: Props) {
  const { tokens: t } = useKit();
  if (!expenses || expenses.length === 0) {
    return <Text style={{ fontSize: 14, color: t.sub }}>No expenses this month</Text>;
  }

  const items = expenses.slice(0, 5);
  const maxAmount = Math.max(...items.map((e) => e.personalAmount ?? e.amount), 0) || 1;

  return (
    <View>
      {items.map((exp, i) => {
        const personalAmount = exp.personalAmount ?? exp.amount;
        const originalAmount = exp.originalAmount ?? exp.amount;
        const isShared = Boolean(exp.isShared && originalAmount !== personalAmount);
        const pct = Math.min(100, Math.max(0, (personalAmount / maxAmount) * 100));
        const categoryColor = CATEGORY_COLORS[exp.category] ?? CATEGORY_COLORS.Other ?? '#6B7280';
        const hasNote = Boolean(exp.note && exp.note.trim());
        const noteText = hasNote ? exp.note : 'No note';

        return (
          <View
            key={exp.id}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingVertical: 8,
              borderBottomWidth: i < items.length - 1 ? 1 : 0,
              borderColor: t.rule,
            }}
          >
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                backgroundColor: t.field,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#10B8A0' }}>{i + 1}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 }}>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={{
                    fontSize: 13,
                    fontWeight: '600',
                    color: hasNote ? t.text : t.sub,
                    flex: 1,
                    marginRight: 8,
                  }}
                >
                  {noteText}
                </Text>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>
                    {formatINR(personalAmount)}
                  </Text>
                  {isShared && (
                    <Text style={{ fontSize: 10, color: t.sub }}>
                      Bill: {formatINR(originalAmount)}
                    </Text>
                  )}
                </View>
              </View>
              <Text style={{ fontSize: 11, fontWeight: '600', color: categoryColor, marginBottom: 4 }}>
                {exp.category}
              </Text>
              <View style={{ height: 6, backgroundColor: t.rule, borderRadius: 3, overflow: 'hidden' }}>
                <View
                  style={{
                    height: 6,
                    width: `${pct}%`,
                    backgroundColor: categoryColor,
                    borderRadius: 3,
                  }}
                />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

export default memo(TopExpensesList);
