import React, { memo, useMemo } from 'react';
import { View, Text } from 'react-native';
import { LineChart } from 'react-native-gifted-charts';
import { formatINR } from '@/lib/currency';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type MonthData = { month: string; total: number };
type Props = { data: MonthData[]; activeMonth: string };

function MonthlyTrendChart({ data, activeMonth }: Props) {
  const lineData = useMemo(
    () =>
      data.map(({ month, total }) => {
        const monthIdx = parseInt(month.slice(5), 10) - 1;
        const isActive = month === activeMonth;
        return {
          value: total,
          label: MONTH_NAMES[monthIdx] ?? month.slice(5),
          dataPointColor: isActive ? '#10B8A0' : '#fff',
          dataPointRadius: isActive ? 6 : 4,
          customDataPoint: isActive
            ? () => (
                <View style={{ alignItems: 'center' }}>
                  <View
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 6,
                      backgroundColor: '#10B8A0',
                      borderWidth: 2,
                      borderColor: '#fff',
                    }}
                  />
                </View>
              )
            : undefined,
          dataPointText: isActive ? formatINR(total) : '',
          textShiftY: -14,
          textColor: '#10B8A0',
          textFontSize: 11,
        };
      }),
    [data, activeMonth],
  );

  if (data.length === 0) {
    return <Text style={{ fontSize: 14, color: '#6B7280' }}>No data</Text>;
  }

  const values = data.map((d) => d.total);
  const maxVal = Math.max(...values) * 1.1;
  const minVal = Math.min(...values) * 0.85;
  const niceMax = Math.ceil(maxVal / 1000) * 1000;

  return (
    <View>
      <LineChart
        data={lineData}
        height={140}
        curved
        areaChart
        color="#10B8A0"
        thickness={2.5}
        startFillColor="rgba(16,184,160,0.2)"
        endFillColor="rgba(16,184,160,0.02)"
        startOpacity={0.2}
        endOpacity={0.02}
        noOfSections={3}
        maxValue={niceMax}
        yAxisTextStyle={{ color: '#9CA3AF', fontSize: 10 }}
        xAxisLabelTextStyle={{ color: '#9CA3AF', fontSize: 10 }}
        formatYLabel={(v: string) => {
          const n = Number(v);
          return n >= 1000 ? `${Math.round(n / 1000)}k` : v;
        }}
        hideRules={false}
        rulesColor="#F3F4F6"
        yAxisColor="transparent"
        xAxisColor="#E5E7EB"
        dataPointsColor="#10B8A0"
        isAnimated
        animationDuration={600}
      />
    </View>
  );
}

export default memo(MonthlyTrendChart);
