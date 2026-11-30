import type { ReactElement } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { REDUCED_MOTION } from "./ui";

type ChartProps = {
  data: Array<{ label: string; value: number }>;
  min: number;
  max: number;
  padding: number;
  stroke: string;
  tooltip: ReactElement;
};

export function OverviewChart({ data, min, max, padding, stroke, tooltip }: ChartProps) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 12, right: 0, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity={0.35} />
            <stop offset="100%" stopColor={stroke} stopOpacity={0.0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--chart-grid, #E2E8F0)" vertical={false} />
        <XAxis hide dataKey="label" />
        <YAxis hide type="number" domain={[min - padding, max + padding]} />
        <Tooltip
          content={tooltip}
          isAnimationActive={false}
          allowEscapeViewBox={{ x: true, y: true }}
          wrapperStyle={{ pointerEvents: "none", zIndex: 100 }}
          cursor={{ stroke, strokeWidth: 1.2, strokeDasharray: "3 3" }}
        />
        <Area
          isAnimationActive={!REDUCED_MOTION}
          animationBegin={0}
          animationDuration={520}
          animationEasing="ease-out"
          type="monotone"
          dataKey="value"
          stroke={stroke}
          strokeWidth={2.5}
          fill="url(#equityFill)"
          activeDot={{ r: 5, fill: stroke, stroke: "var(--chart-dot-stroke, #191A23)", strokeWidth: 2 }}
          className="pnl-base-curve"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function HistoryChart({ data, min, max, padding, stroke, tooltip, tooltipDismissed, chartKey, hideYAxisTicks = false }: ChartProps & {
  tooltipDismissed: boolean;
  chartKey: string;
  hideYAxisTicks?: boolean;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart key={chartKey} data={data} margin={{ top: 10, right: 8, bottom: 0, left: hideYAxisTicks ? 8 : -10 }}>
        <defs>
          <linearGradient id="historyFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity={0.25} />
            <stop offset="100%" stopColor={stroke} stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--chart-grid, #E2E8F0)" vertical={false} />
        <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={16} tick={{ fill: "var(--chart-tick, #64748b)", fontSize: 8 }} axisLine={false} tickLine={false} />
        {hideYAxisTicks ? (
          <YAxis hide type="number" domain={[min - padding, max + padding]} />
        ) : (
          <YAxis domain={[min - padding, max + padding]} tick={{ fill: "var(--chart-tick, #64748b)", fontSize: 8 }} axisLine={false} tickLine={false} tickFormatter={(value) => Number(value).toFixed(3)} />
        )}
        <Tooltip
          active={tooltipDismissed ? false : undefined}
          content={tooltip}
          isAnimationActive={false}
          allowEscapeViewBox={{ x: true, y: true }}
          wrapperStyle={{ pointerEvents: "none", zIndex: 100 }}
          cursor={{ stroke, strokeWidth: 1.2, strokeDasharray: "3 3" }}
        />
        <Area
          isAnimationActive={!REDUCED_MOTION}
          animationBegin={0}
          animationDuration={700}
          animationEasing="ease-out"
          type="monotone"
          dataKey="value"
          stroke={stroke}
          strokeWidth={2}
          fill="url(#historyFill)"
          activeDot={{ r: 4, fill: stroke, stroke: "var(--chart-dot-stroke, #191A23)", strokeWidth: 1.5 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
