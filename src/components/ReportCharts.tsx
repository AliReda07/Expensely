import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTheme } from '../contexts/ThemeContext';
import type { MonthlyReport } from '../lib/monthlyReport';

/** Recharts' defaults don't match the app's navy dark mode, so the chrome is themed by hand. */
function useChartTheme() {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return {
    grid: dark ? '#2e355c' : '#f5f5f4',
    tick: dark ? '#a8a29e' : '#78716c',
    tooltip: {
      background: dark ? '#1c2140' : '#ffffff',
      border: `1px solid ${dark ? '#3c456f' : '#e7e5e4'}`,
      borderRadius: 8,
      color: dark ? '#f5f5f4' : '#1c1917',
      fontSize: 13,
    },
  };
}

function compact(n: number): string {
  return n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n));
}

function monthShort(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short' });
}

export function CategoryDonut({ report }: { report: MonthlyReport }) {
  const theme = useChartTheme();
  const slices = report.categories.map((c) => ({ name: c.name, value: c.amount, color: c.color }));
  if (slices.length === 0) return null;
  return (
    <div className="h-52">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={slices} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="88%" paddingAngle={2} stroke="none">
            {slices.map((s) => (
              <Cell key={s.name} fill={s.color} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={theme.tooltip}
            formatter={(v) => `${Math.round(Number(v)).toLocaleString('en-US')} ${report.currency}`}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Running total of spending through the month against the month before. */
export function PaceChart({ report }: { report: MonthlyReport }) {
  const theme = useChartTheme();
  if (!report.daily || !report.previousDaily) return null;
  const days = report.daily;
  const previous = report.previousDaily;
  const length = Math.max(days.length, previous.length);
  // Running totals; a month shorter than the other simply stops its line.
  const cumulative = (values: number[]) => values.reduce<number[]>((acc, v) => [...acc, (acc.at(-1) ?? 0) + v], []);
  const thisTotals = cumulative(days);
  const lastTotals = cumulative(previous);
  const data = Array.from({ length }, (_, i) => ({
    day: i + 1,
    thisMonth: i < days.length ? Math.round(thisTotals[i]) : undefined,
    lastMonth: i < previous.length ? Math.round(lastTotals[i]) : undefined,
  }));
  return (
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid stroke={theme.grid} vertical={false} />
          <XAxis dataKey="day" tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} interval={4} />
          <YAxis tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={compact} width={44} />
          <Tooltip contentStyle={theme.tooltip} labelFormatter={(d) => `Day ${d}`} />
          <Line type="monotone" dataKey="lastMonth" name="Last month" stroke="#a8a29e" strokeDasharray="4 4" dot={false} strokeWidth={2} />
          <Line type="monotone" dataKey="thisMonth" name="This month" stroke="#3b6cf6" dot={false} strokeWidth={2.5} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TrendChart({ report }: { report: MonthlyReport }) {
  const theme = useChartTheme();
  if (!report.trend || report.trend.every((t) => t.income === 0 && t.expenses === 0)) return null;
  const data = report.trend.map((t) => ({ name: monthShort(t.month), Income: t.income, Spent: t.expenses }));
  return (
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barGap={2}>
          <CartesianGrid stroke={theme.grid} vertical={false} />
          <XAxis dataKey="name" tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={compact} width={44} />
          <Tooltip contentStyle={theme.tooltip} cursor={{ fill: 'transparent' }} />
          <Bar dataKey="Income" fill="#34d399" radius={[4, 4, 0, 0]} />
          <Bar dataKey="Spent" fill="#3b6cf6" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ScoreHistory({ points }: { points: { month: string; score: number }[] }) {
  const theme = useChartTheme();
  if (points.length < 2) return null;
  const data = points.map((p) => ({ name: monthShort(p.month), Score: p.score }));
  return (
    <div className="h-36">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
          <CartesianGrid stroke={theme.grid} vertical={false} />
          <XAxis dataKey="name" tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} />
          <YAxis domain={[0, 100]} tick={{ fill: theme.tick, fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
          <Tooltip contentStyle={theme.tooltip} />
          <Line type="monotone" dataKey="Score" stroke="#8b5cf6" strokeWidth={2.5} dot={{ r: 3 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
