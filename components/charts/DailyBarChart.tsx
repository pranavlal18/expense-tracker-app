import React, { memo, useMemo } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import { BarChart } from 'react-native-gifted-charts';
import { useKit } from '@/context/ThemeContext';

type DailyData = { day: number; total: number; dayKey: string };
type Props = { data: DailyData[]; average: number; cardWidth?: number };

function DailyBarChart({ data, average, cardWidth }: Props) {
  const { tokens: t } = useKit();
  const { width: windowWidth } = useWindowDimensions();
  const availableWidth = cardWidth ?? Math.max(260, windowWidth - 64);
  const yAxisLabelWidth = 32;
  const initialSpacing = 4;
  const endSpacing = 6;
  const plotWidth = Math.max(100, availableWidth - yAxisLabelWidth - endSpacing);

  const numDays = data.length || 30;
  const availableSpan = Math.max(numDays * 4, plotWidth - initialSpacing - 4);
  const slotWidth = availableSpan / numDays;
  const barWidth = Math.max(3, Math.min(8, Math.floor(slotWidth * 0.65)));
  const spacing = Math.max(1, Math.min(4, Math.floor(slotWidth - barWidth)));

  const barData = useMemo(() => {
    const showLabel = new Set([1, 5, 10, 15, 20, 25, 30]);
    return data.map(({ day, total }) => ({
      value: total,
      label: showLabel.has(day) ? String(day) : '',
      frontColor: total > average * 1.5 ? t.danger : t.accent,
      barBorderTopLeftRadius: 3,
      barBorderTopRightRadius: 3,
    }));
  }, [data, average]);

  if (data.length === 0) {
    return <Text style={{ fontSize: 14, color: t.sub }}>No data</Text>;
  }

  const maxVal = Math.max(...data.map((d) => d.total), 1);
  const niceMax = Math.ceil(maxVal / 1000) * 1000;

  return (
    <View style={{ width: '100%', overflow: 'hidden' }}>
      <BarChart
        data={barData}
        height={160}
        width={plotWidth}
        rulesLength={plotWidth}
        barWidth={barWidth}
        spacing={spacing}
        initialSpacing={initialSpacing}
        endSpacing={endSpacing}
        yAxisLabelWidth={yAxisLabelWidth}
        noOfSections={4}
        maxValue={niceMax}
        disableScroll
        yAxisTextStyle={{ color: t.dim, fontSize: 10 }}
        xAxisLabelTextStyle={{ color: t.dim, fontSize: 9 }}
        formatYLabel={(v: string) => {
          const n = Number(v);
          return n >= 1000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : v;
        }}
        showReferenceLine1
        referenceLine1Position={average}
        referenceLine1Config={{
          color: '#F59E0B',
          dashWidth: 4,
          dashGap: 4,
          thickness: 1.5,
        }}
        hideRules={false}
        rulesColor={t.rule}
        yAxisColor="transparent"
        xAxisColor={t.rule}
        isAnimated
        animationDuration={600}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
        <View style={{ width: 16, height: 2, backgroundColor: '#F59E0B' }} />
        <Text style={{ fontSize: 10, color: '#F59E0B' }}>Avg/day</Text>
        <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: '#EF4444', marginLeft: 12 }} />
        <Text style={{ fontSize: 10, color: t.sub }}>&gt;1.5× avg</Text>
      </View>
    </View>
  );
}

export default memo(DailyBarChart);
