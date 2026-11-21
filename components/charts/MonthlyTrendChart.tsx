import React, { memo, useMemo, useState } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import { LineChart } from 'react-native-gifted-charts';
import { useKit } from '@/context/ThemeContext';
import { formatINR } from '@/lib/currency';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type MonthData = { month: string; total: number };
type Props = { data: MonthData[]; activeMonth: string; cardWidth?: number };

function MonthlyTrendChart({ data, activeMonth, cardWidth }: Props) {
  const { tokens: t } = useKit();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const { width: windowWidth } = useWindowDimensions();
  const availableWidth = cardWidth ?? Math.max(260, windowWidth - 64);
  const yAxisLabelWidth = 32;
  const initialSpacing = 16;
  const endSpacing = 16;
  const plotWidth = Math.max(100, availableWidth - yAxisLabelWidth - 4);
  const numPoints = data.length || 6;
  const spacing = Math.max(20, Math.floor((plotWidth - initialSpacing - endSpacing) / Math.max(1, numPoints - 1)));

  const lineData = useMemo(
    () =>
      data.map(({ month, total }) => {
        const monthIdx = parseInt(month.slice(5), 10) - 1;
        const isActive = month === activeMonth;
        return {
          value: total,
          label: MONTH_NAMES[monthIdx] ?? month.slice(5),
          dataPointColor: isActive ? t.accent : t.text,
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
                      borderColor: t.text,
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
    return <Text style={{ fontSize: 14, color: t.sub }}>No data</Text>;
  }

  const values = data.map((d) => d.total);
  const maxVal = Math.max(...values, 1) * 1.1;
  const niceMax = Math.ceil(maxVal / 1000) * 1000;

  return (
    <View style={{ width: '100%', overflow: 'hidden' }}>
      <LineChart
        data={lineData}
        height={140}
        width={plotWidth}
        rulesLength={plotWidth}
        initialSpacing={initialSpacing}
        endSpacing={endSpacing}
        spacing={spacing}
        yAxisLabelWidth={yAxisLabelWidth}
        disableScroll
        curved
        areaChart
        color={t.accent}
        thickness={2.5}
        startFillColor="rgba(16,184,160,0.2)"
        endFillColor="rgba(16,184,160,0.02)"
        startOpacity={0.2}
        endOpacity={0.02}
        noOfSections={3}
        maxValue={niceMax}
        yAxisTextStyle={{ color: t.dim, fontSize: 10 }}
        xAxisLabelTextStyle={{ color: t.dim, fontSize: 10 }}
        formatYLabel={(v: string) => {
          const n = Number(v);
          return n >= 1000 ? `${Math.round(n / 1000)}k` : v;
        }}
        hideRules={false}
        rulesColor={t.rule}
        yAxisColor="transparent"
        xAxisColor={t.rule}
        dataPointsColor={t.accent}
        isAnimated
        animationDuration={600}
        onPress={(_item: unknown, index: number) => setSelectedIndex(index)}
        focusedDataPointIndex={selectedIndex ?? undefined}
        focusedDataPointLabelComponent={() => {
          if (selectedIndex === null) return null;
          const point = data[selectedIndex];
          if (!point) return null;
          return (
            <View style={{ backgroundColor: t.surface, borderColor: t.accent, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 }}>
              <Text style={{ color: t.text, fontSize: 11, fontWeight: '700' }}>
                {point.month}  ·  {formatINR(point.total)}
              </Text>
            </View>
          );
        }}
      />
    </View>
  );
}

export default memo(MonthlyTrendChart);
