import React, { memo, useMemo } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import { BarChart } from 'react-native-gifted-charts';
import { useKit } from '@/context/ThemeContext';

export type WeekdayData = {
  weekday: number;
  label: string;
  average: number;
};

export type WeekdayChartProps = {
  data: WeekdayData[];
  cardWidth?: number;
};

function formatK(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
  }
  return String(Math.round(n));
}

function WeekdayChart({ data, cardWidth }: WeekdayChartProps) {
  const { tokens: t } = useKit();
  const { width: windowWidth } = useWindowDimensions();
  const availableWidth = cardWidth ?? Math.max(260, windowWidth - 64);
  const yAxisLabelWidth = 32;
  const initialSpacing = 8;
  const endSpacing = 8;
  const plotWidth = Math.max(100, availableWidth - yAxisLabelWidth - 4);

  const numBars = data.length || 7;
  const availableSpan = Math.max(numBars * 10, plotWidth - initialSpacing - endSpacing);
  const slotWidth = availableSpan / numBars;
  const barWidth = Math.max(12, Math.min(28, Math.floor(slotWidth * 0.7)));
  const spacing = Math.max(4, Math.floor((availableSpan - numBars * barWidth) / Math.max(1, numBars - 1)));

  const barData = useMemo(() => {
    if (!data || data.length === 0) return [];
    return data.map(({ weekday, label, average }) => {
      const isWeekend = weekday === 0 || weekday === 6;
      return {
        value: average,
        label,
        frontColor: isWeekend ? t.warn : t.accent,
        barBorderTopLeftRadius: 4,
        barBorderTopRightRadius: 4,
        labelTextStyle: isWeekend
          ? { color: '#F59E0B', fontWeight: 'bold' as const, fontSize: 10 }
          : { color: t.sub, fontSize: 10 },
        topLabelComponent: () => (
          <Text style={{ fontSize: 9, color: t.sub, textAlign: 'center', marginBottom: 2 }}>
            {average > 0 ? formatK(average) : ''}
          </Text>
        ),
      };
    });
  }, [data]);

  if (!data || data.length === 0 || data.every((d) => d.average === 0)) {
    return <Text style={{ fontSize: 14, color: t.sub }}>No data</Text>;
  }

  const maxVal = Math.max(...data.map((d) => d.average), 1);
  const niceMax = Math.ceil(maxVal / 1000) * 1000;

  return (
    <View style={{ width: '100%', overflow: 'hidden' }}>
      <BarChart
        data={barData}
        height={110}
        width={plotWidth}
        rulesLength={plotWidth}
        barWidth={barWidth}
        spacing={spacing}
        initialSpacing={initialSpacing}
        endSpacing={endSpacing}
        yAxisLabelWidth={yAxisLabelWidth}
        disableScroll
        noOfSections={3}
        maxValue={niceMax}
        barBorderTopLeftRadius={4}
        barBorderTopRightRadius={4}
        yAxisTextStyle={{ color: t.dim, fontSize: 10 }}
        xAxisLabelTextStyle={{ color: t.sub, fontSize: 10 }}
        topLabelTextStyle={{ color: t.sub, fontSize: 9 }}
        formatYLabel={(v: string) => {
          const n = Number(v);
          if (Number.isNaN(n)) return v;
          return n >= 1000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : v;
        }}
        hideRules={false}
        rulesColor={t.rule}
        yAxisColor="transparent"
        xAxisColor={t.rule}
        isAnimated
        animationDuration={600}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
        <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: '#10B8A0' }} />
        <Text style={{ fontSize: 10, color: t.sub }}>Weekday</Text>
        <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: '#F59E0B', marginLeft: 8 }} />
        <Text style={{ fontSize: 10, color: t.sub }}>Weekend</Text>
      </View>
    </View>
  );
}

export default memo(WeekdayChart);
