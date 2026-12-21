import React, { useMemo } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import type { TimeseriesPoint } from "../api/client";

interface StatsChartProps {
  series: TimeseriesPoint[];
  /** Giá trị thời gian liên tục (2016.0 → 2024.0) để vẽ ReferenceLine đồng bộ. */
  timelineValue?: number;
  /** Giữ tương thích ngược nếu chỉ truyền mốc năm rời rạc. */
  selectedYear?: number;
  /** Các năm đang so sánh (Compare Mode). */
  highlightYears?: number[];
  theme?: "light" | "dark";
}

const fmtPop = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 0 })}k` : `${v}`);

function pctChange(a?: number, b?: number) {
  if (a === undefined || b === undefined || a === 0) return null;
  return ((b - a) / a) * 100;
}

export const StatsChart: React.FC<StatsChartProps> = ({
  series,
  timelineValue,
  selectedYear,
  highlightYears = [],
  theme = "light"
}) => {
  const isDark = theme === "dark";
  const waterColor = isDark ? "#6FB3DE" : "#1B4F72";
  const popColor = isDark ? "#E09458" : "#B4652A";
  const refColor = isDark ? "#57B8CA" : "#1F7A8C";
  const gridColor = isDark ? "#233340" : "#E6E1D6";
  const tickColor = isDark ? "#8FA2B2" : "#5C6B77";

  const { data, ticks, first, last, waterDelta, popDelta } = useMemo(() => {
    const sorted = [...series].sort((a, b) => a.year - b.year);
    const f = sorted[0];
    const l = sorted[sorted.length - 1];
    return {
      data: sorted,
      ticks: sorted.map((d) => d.year),
      first: f,
      last: l,
      waterDelta: pctChange(f?.water_area_km2, l?.water_area_km2),
      popDelta: pctChange(f?.pop_in_buffer_500m, l?.pop_in_buffer_500m)
    };
  }, [series]);

  const activeTime = timelineValue ?? selectedYear;
  const refValues = highlightYears.length > 0 ? highlightYears : activeTime !== undefined ? [activeTime] : [];

  return (
    <div className="atlas-card">
      <div className="atlas-card-kicker">Biến động chuỗi thời gian</div>
      <div className="atlas-card-title">Mặt nước vs Dân cư vùng đệm 500m</div>
      {data.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--fg-muted)" }}>Đang tải chuỗi thời gian…</p>
      ) : (
        <>
          <div style={{ width: "100%", height: 248, marginTop: 10 }}>
            <ResponsiveContainer>
              <LineChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis
                  dataKey="year"
                  type="number"
                  domain={[first.year, last.year]}
                  ticks={ticks}
                  tick={{ fontSize: 11, fill: tickColor }}
                  stroke={gridColor}
                  padding={{ left: 8, right: 8 }}
                />
                <YAxis
                  yAxisId="water"
                  orientation="left"
                  stroke={waterColor}
                  tick={{ fontSize: 11, fill: waterColor }}
                  domain={[(min: number) => Math.floor(min - 0.5), (max: number) => Math.ceil(max + 0.5)]}
                  label={{ value: "km²", angle: -90, position: "insideLeft", offset: 18, fontSize: 11, fill: waterColor }}
                />
                <YAxis
                  yAxisId="pop"
                  orientation="right"
                  stroke={popColor}
                  tick={{ fontSize: 11, fill: popColor }}
                  tickFormatter={fmtPop}
                  domain={["auto", "auto"]}
                  label={{ value: "người", angle: 90, position: "insideRight", offset: 10, fontSize: 11, fill: popColor }}
                />
                <Tooltip
                  contentStyle={{
                    background: isDark ? "#15202A" : "#FFFFFF",
                    border: `1px solid ${isDark ? "#324758" : "#D2CBB9"}`,
                    borderRadius: 6,
                    fontSize: 12,
                    color: isDark ? "#EEF2F5" : "#18222B"
                  }}
                  labelFormatter={(y) => `Năm ${y}`}
                  formatter={(value: number, name: string) =>
                    name.startsWith("Diện tích")
                      ? [`${value.toLocaleString("vi-VN")} km²`, name]
                      : [`${value.toLocaleString("vi-VN")} người`, name]
                  }
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {refValues.map((xVal, i) => (
                  <ReferenceLine
                    key={highlightYears.length > 0 ? xVal : `cursor-${i}`}
                    x={xVal}
                    yAxisId="water"
                    stroke={refColor}
                    strokeWidth={highlightYears.length > 0 ? 1.5 : 2}
                    strokeDasharray="4 2"
                  />
                ))}
                <Line
                  yAxisId="water"
                  type="monotone"
                  dataKey="water_area_km2"
                  name="Diện tích mặt nước (km²)"
                  stroke={waterColor}
                  strokeWidth={2.4}
                  dot={{ r: 3.8 }}
                  activeDot={{ r: 5.5 }}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="pop"
                  type="monotone"
                  dataKey="pop_in_buffer_500m"
                  name="Dân số vùng đệm 500m"
                  stroke={popColor}
                  strokeWidth={2.4}
                  dot={{ r: 3.8 }}
                  activeDot={{ r: 5.5 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          {first && last && waterDelta !== null && popDelta !== null && (
            <div className="atlas-chart-delta">
              {first.year} → {last.year}: mặt nước{" "}
              <b style={{ color: waterColor }}>
                {waterDelta >= 0 ? "+" : ""}
                {waterDelta.toFixed(1)}%
              </b>{" "}
              ({first.water_area_km2} → {last.water_area_km2} km²), dân số vùng đệm{" "}
              <b style={{ color: popColor }}>
                {popDelta >= 0 ? "+" : ""}
                {popDelta.toFixed(1)}%
              </b>
              .
            </div>
          )}
        </>
      )}
    </div>
  );
};
