import React, { memo, useMemo } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import { PieChart, type pieDataItem } from 'react-native-gifted-charts';
import { formatINR } from '@/lib/currency';
import { useKit } from '@/context/ThemeContext';

export const COLOR_PALETTE = [
  '#10B8A0',
  '#3B82F6',
  '#F59E0B',
  '#8B5CF6',
  '#EF4444',
  '#EC4899',
  '#6B7280',
] as const;

export interface CategoryDonutProps {
  data: Record<string, number>;
  cardWidth?: number;
}

function CategoryDonut({ data, cardWidth }: CategoryDonutProps) {
  const { tokens: t } = useKit();
  const { width: windowWidth } = useWindowDimensions();
  const availableWidth = cardWidth ?? Math.max(260, windowWidth - 64);
  const radius = Math.min(100, Math.max(75, Math.floor(availableWidth * 0.28)));
  const innerRadius = Math.round(radius * 0.6);

  const entries = useMemo(() => {
    if (!data || typeof data !== 'object') return [];
    return Object.entries(data)
      .filter(([, value]) => typeof value === 'number' && value > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [data]);

  const total = useMemo(() => entries.reduce((s, [, v]) => s + v, 0), [entries]);

  const pieData: pieDataItem[] = useMemo(() => {
    return entries.map(([, value], index) => {
      const percentage = total > 0 ? Math.round((value / total) * 100) : 0;
      return {
        value,
        color: COLOR_PALETTE[index % COLOR_PALETTE.length],
        text: `${percentage}%`,
        focused: false,
      };
    });
  }, [entries, total]);

  if (entries.length === 0 || total === 0) {
    return (
      <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 16 }}>
        <Text style={{ fontSize: 14, color: t.sub }}>No expense data</Text>
      </View>
    );
  }

  const renderCenterLabel = () => (
    <View style={{ alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 12, color: t.sub }}>Total</Text>
      <Text style={{ fontSize: radius < 90 ? 15 : 18, fontWeight: '800', color: t.text }}>
        {formatINR(total)}
      </Text>
    </View>
  );

  return (
    <View style={{ backgroundColor: t.surface, width: '100%', overflow: 'hidden' }}>
      <View style={{ alignItems: 'center', justifyContent: 'center' }}>
        <PieChart
          data={pieData}
          donut
          radius={radius}
          innerRadius={innerRadius}
          innerCircleColor={t.surface}
          showText
          textColor={t.text}
          textSize={radius < 90 ? 10 : 11}
          fontWeight="600"
          centerLabelComponent={renderCenterLabel}
        />
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 8,
          marginTop: 16,
          justifyContent: 'center',
        }}
      >
        {entries.map(([category, value], index) => {
          const color = COLOR_PALETTE[index % COLOR_PALETTE.length];
          return (
            <View
              key={category}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                marginRight: 8,
                marginBottom: 4,
              }}
            >
              <View
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 5,
                  backgroundColor: color,
                }}
              />
              <Text style={{ fontSize: 12, color: t.sub }}>
                {category}{' '}
                <Text style={{ fontWeight: '600', color: t.text }}>
                  {formatINR(value)}
                </Text>
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export default memo(CategoryDonut);
