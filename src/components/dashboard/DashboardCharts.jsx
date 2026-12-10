import React from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

export function FabricPieChart({ fabricStats, colors, hideAmounts, onSelectFabric }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie
          data={fabricStats}
          cx="50%"
          cy="50%"
          innerRadius={60}
          outerRadius={80}
          paddingAngle={5}
          dataKey="count"
          stroke="none"
          animationBegin={200}
          animationDuration={800}
        >
          {fabricStats.map((entry, index) => (
            <Cell
              key={`cell-${index}`}
              fill={colors[index % colors.length]}
              style={{ cursor: 'pointer', outline: 'none' }}
              onClick={() => onSelectFabric(entry)}
            />
          ))}
        </Pie>
        <RechartsTooltip
          formatter={(value, name, props) => [
            `${value} Lots (${hideAmounts ? '****' : `₨${props.payload.revenue.toLocaleString()}`})`,
            name,
          ]}
          contentStyle={{
            borderRadius: 8,
            border: '1px solid var(--border)',
            background: 'var(--card-bg)',
            color: 'var(--text-primary)',
            boxShadow: 'var(--shadow-md)',
          }}
          itemStyle={{ color: 'var(--text-primary)' }}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function RevenueLineChart({ revenueTrendData, hideAmounts }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={revenueTrendData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border, #e2e8f0)" />
        <XAxis
          dataKey="name"
          axisLine={false}
          tickLine={false}
          tick={{ fill: 'var(--text-muted, #64748b)', fontSize: 12 }}
          dy={10}
        />
        <YAxis
          width={52}
          axisLine={false}
          tickLine={false}
          tick={{ fill: 'var(--text-muted, #64748b)', fontSize: 12 }}
          tickFormatter={(value) => {
            if (hideAmounts) return '***';
            if (value >= 1000000) return `${(value / 1000000).toFixed(value % 1000000 === 0 ? 0 : 1)}M`;
            if (value >= 1000) return `${(value / 1000).toFixed(0)}k`;
            return value;
          }}
        />
        <RechartsTooltip
          contentStyle={{
            borderRadius: 8,
            border: '1px solid var(--border)',
            background: 'var(--card-bg)',
            color: 'var(--text-primary)',
            boxShadow: 'var(--shadow-md)',
          }}
          itemStyle={{ color: 'var(--text-primary)' }}
          formatter={(value) => [hideAmounts ? '****' : `₨ ${value.toLocaleString()}`, 'Revenue']}
          labelStyle={{ color: 'var(--text-primary, #0f172a)', fontWeight: 600, marginBottom: 4 }}
        />
        <Line
          type="monotone"
          dataKey="revenue"
          stroke="var(--primary-light, #3b82f6)"
          strokeWidth={4}
          dot={{
            r: 4,
            fill: 'var(--primary-light, #3b82f6)',
            strokeWidth: 2,
            stroke: 'var(--card-bg, #fff)',
          }}
          activeDot={{ r: 6 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
