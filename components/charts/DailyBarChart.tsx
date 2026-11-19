import React, { memo, useMemo } from 'react';
import { View, Text } from 'react-native';
import { BarChart } from 'react-native-gifted-charts';

type DailyData = { day: number; total: number; dayKey: string };
type Props = { data: DailyData[]; average: number };

function DailyBarChart({ data, average }: Props) {
  const barData = useMemo(() => {
    const showLabel = new Set([1, 5, 10, 15, 20, 25, 30]);
    return data.map(({ day, total }) => ({
      value: total,
      label: showLabel.has(day) ? String(day) : '',
      frontColor: total > average * 1.5 ? '#EF4444' : '#10B8A0',
      barBorderTopLeftRadius: 3,
      barBorderTopRightRadius: 3,
    }));
  }, [data, average]);

  if (data.length === 0) {
    return <Text style={{ fontSize: 14, color: '#6B7280' }}>No data</Text>;
  }

  const maxVal = Math.max(...data.map((d) => d.total), 1);
  const niceMax = Math.ceil(maxVal / 1000) * 1000;

  return (
    <View>
      <BarChart
        data={barData}
        height={160}
        barWidth={Math.max(4, Math.min(8, 280 / data.length - 2))}
        spacing={Math.max(1, Math.min(3, 280 / data.length - 6))}
        noOfSections={4}
        maxValue={niceMax}
        yAxisTextStyle={{ color: '#9CA3AF', fontSize: 10 }}
        xAxisLabelTextStyle={{ color: '#9CA3AF', fontSize: 9 }}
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
        rulesColor="#F3F4F6"
        yAxisColor="transparent"
        xAxisColor="#E5E7EB"
        isAnimated
        animationDuration={600}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
        <View style={{ width: 16, height: 2, backgroundColor: '#F59E0B' }} />
        <Text style={{ fontSize: 10, color: '#F59E0B' }}>Avg/day</Text>
        <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: '#EF4444', marginLeft: 12 }} />
        <Text style={{ fontSize: 10, color: '#6B7280' }}>&gt;1.5× avg</Text>
      </View>
    </View>
  );
}

export default memo(DailyBarChart);
