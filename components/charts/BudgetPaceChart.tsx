import React, { memo, useMemo, useState } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import { LineChart } from 'react-native-gifted-charts';
import { useKit } from '@/context/ThemeContext';
import { formatINR } from '@/lib/currency';

type PaceData = { day: number; cumulative: number; pace: number };
type Props = { data: PaceData[]; monthTotal: number; cardWidth?: number };

function BudgetPaceChart({ data, monthTotal, cardWidth }: Props) {
  const { tokens: t } = useKit();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const { width: windowWidth } = useWindowDimensions();
  const availableWidth = cardWidth ?? Math.max(260, windowWidth - 64);
  const yAxisLabelWidth = 32;
  const initialSpacing = 6;
  const endSpacing = 6;
  const plotWidth = Math.max(100, availableWidth - yAxisLabelWidth - 4);

  const dim = data.length;
  const spacing = Math.max(2, (plotWidth - initialSpacing - endSpacing) / Math.max(1, dim - 1));

  const showLabel = useMemo(() => {
    if (dim === 0) return new Set<number>();
    return new Set([1, Math.round(dim / 4), Math.round(dim / 2), Math.round((dim * 3) / 4), dim]);
  }, [dim]);

  const actualData = useMemo(
    () =>
      data.map(({ day, cumulative }) => ({
        value: cumulative,
        label: showLabel.has(day) ? String(day) : '',
      })),
    [data, showLabel],
  );

  const paceData = useMemo(
    () =>
      data.map(({ pace }) => ({
        value: pace,
      })),
    [data],
  );

  if (data.length === 0) {
    return <Text style={{ fontSize: 14, color: t.sub }}>No data</Text>;
  }

  const maxCumulative = data[data.length - 1]?.cumulative ?? 0;
  const maxVal = Math.max(monthTotal * 1.1, maxCumulative * 1.05, 1);
  const niceMax = Math.ceil(maxVal / 1000) * 1000;

  return (
    <View style={{ width: '100%', overflow: 'hidden' }}>
      <LineChart
        data={actualData}
        data2={paceData}
        height={140}
        width={plotWidth}
        rulesLength={plotWidth}
        initialSpacing={initialSpacing}
        endSpacing={endSpacing}
        spacing={spacing}
        yAxisLabelWidth={yAxisLabelWidth}
        disableScroll
        areaChart
        areaChart2={false}
        color1={t.accent}
        color2={t.dim}
        thickness1={2.5}
        thickness2={1.5}
        strokeDashArray2={[4, 4]}
        startFillColor1="rgba(16,184,160,0.15)"
        endFillColor1="rgba(16,184,160,0.02)"
        startOpacity1={0.15}
        endOpacity1={0.02}
        startOpacity2={0}
        endOpacity2={0}
        hideDataPoints1
        hideDataPoints2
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
                Day {point.day}  ·  Spent {formatINR(point.cumulative)}  ·  Pace {formatINR(point.pace)}
              </Text>
            </View>
          );
        }}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
        <View style={{ width: 16, height: 3, backgroundColor: '#10B8A0', borderRadius: 1 }} />
        <Text style={{ fontSize: 10, color: t.sub }}>Actual</Text>
        <View
          style={{
            width: 16,
            height: 0,
            borderTopWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: t.dim,
            marginLeft: 8,
          }}
        />
        <Text style={{ fontSize: 10, color: t.sub }}>Even pace</Text>
      </View>
    </View>
  );
}

export default memo(BudgetPaceChart);
