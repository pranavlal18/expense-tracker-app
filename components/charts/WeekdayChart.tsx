import React, { memo, useMemo } from 'react';
import { View, Text } from 'react-native';
import { BarChart } from 'react-native-gifted-charts';

export type WeekdayData = {
  weekday: number;
  label: string;
  average: number;
};

export type WeekdayChartProps = {
  data: WeekdayData[];
};

function formatK(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
  }
  return String(Math.round(n));
}

function WeekdayChart({ data }: WeekdayChartProps) {
  const barData = useMemo(() => {
    if (!data || data.length === 0) return [];
    return data.map(({ weekday, label, average }) => {
      const isWeekend = weekday === 0 || weekday === 6;
      return {
        value: average,
        label,
        frontColor: isWeekend ? '#F59E0B' : '#10B8A0',
        barBorderTopLeftRadius: 4,
        barBorderTopRightRadius: 4,
        labelTextStyle: isWeekend
          ? { color: '#F59E0B', fontWeight: 'bold' as const, fontSize: 10 }
          : { color: '#6B7280', fontSize: 10 },
        topLabelComponent: () => (
          <Text style={{ fontSize: 9, color: '#6B7280', textAlign: 'center', marginBottom: 2 }}>
            {average > 0 ? formatK(average) : ''}
          </Text>
        ),
      };
    });
  }, [data]);

  if (!data || data.length === 0 || data.every((d) => d.average === 0)) {
    return <Text style={{ fontSize: 14, color: '#6B7280' }}>No data</Text>;
  }

  const maxVal = Math.max(...data.map((d) => d.average), 1);
  const niceMax = Math.ceil(maxVal / 1000) * 1000;

  return (
    <View>
      <BarChart
        data={barData}
        height={110}
        barWidth={32}
        spacing={8}
        noOfSections={3}
        maxValue={niceMax}
        barBorderTopLeftRadius={4}
        barBorderTopRightRadius={4}
        yAxisTextStyle={{ color: '#9CA3AF', fontSize: 10 }}
        xAxisLabelTextStyle={{ color: '#6B7280', fontSize: 10 }}
        topLabelTextStyle={{ color: '#6B7280', fontSize: 9 }}
        formatYLabel={(v: string) => {
          const n = Number(v);
          if (Number.isNaN(n)) return v;
          return n >= 1000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : v;
        }}
        hideRules={false}
        rulesColor="#F3F4F6"
        yAxisColor="transparent"
        xAxisColor="#E5E7EB"
        isAnimated
        animationDuration={600}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
        <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: '#10B8A0' }} />
        <Text style={{ fontSize: 10, color: '#6B7280' }}>Weekday</Text>
        <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: '#F59E0B', marginLeft: 8 }} />
        <Text style={{ fontSize: 10, color: '#6B7280' }}>Weekend</Text>
      </View>
    </View>
  );
}

export default memo(WeekdayChart);
