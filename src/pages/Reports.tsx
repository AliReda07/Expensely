import { ArrowLeft, ChevronRight, FileText, Lightbulb, Lock, TrendingDown, TrendingUp } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useMonthlyReports } from '../hooks/useMonthlyReports';
import { useSubscription } from '../hooks/useSubscription';
import { formatCurrency } from '../lib/format';
import type { MonthlyReport, TipTone } from '../lib/monthlyReport';

const CARD = 'rounded-2xl bg-white p-4 shadow-sm shadow-stone-200/60 dark:bg-stone-900 dark:shadow-black/40';

const TIP_STYLES: Record<TipTone, string> = {
  warn: 'border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10',
  info: 'border-sky-200 bg-sky-50 dark:border-sky-500/30 dark:bg-sky-500/10',
  good: 'border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10',
};

function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function percent(fraction: number): string {
  return `${fraction > 0 ? '+' : fraction < 0 ? '-' : ''}${Math.round(Math.abs(fraction) * 100)}%`;
}

export function Reports() {
  const { month } = useParams();
  const { isPremium, loading: planLoading } = useSubscription();
  const { reports, loading, error } = useMonthlyReports();
  const selected = month ? reports.find((r) => r.month === month) : undefined;

  return (
    <div className="mesh-bg h-full space-y-5 overflow-y-auto px-4 pb-28 pt-[calc(env(safe-area-inset-top)+1.5rem)]">
      <div className="flex items-center gap-3">
        {month && (
          <Link to="/reports" aria-label="All reports" className="text-white dark:text-stone-200">
            <ArrowLeft size={22} />
          </Link>
        )}
        <h1 className="text-xl font-bold text-white dark:text-stone-100">
          {selected ? monthTitle(selected.month) : 'Monthly reports'}
        </h1>
      </div>

      {loading || planLoading ? (
        <div className="h-24 animate-pulse rounded-2xl bg-stone-200 dark:bg-stone-800" aria-hidden="true" />
      ) : error ? (
        <p className={`${CARD} text-sm text-red-600 dark:text-red-400`}>{error}</p>
      ) : month ? (
        selected ? (
          <ReportView report={selected} />
        ) : (
          <p className={`${CARD} text-sm text-stone-600 dark:text-stone-400`}>That report doesn&apos;t exist.</p>
        )
      ) : (
        <ReportList reports={reports} isPremium={isPremium} />
      )}
    </div>
  );
}

function ReportList({ reports, isPremium }: { reports: MonthlyReport[]; isPremium: boolean }) {
  if (reports.length === 0) {
    return (
      <div className={`${CARD} flex gap-3`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
          {isPremium ? <FileText size={17} /> : <Lock size={17} />}
        </span>
        <div>
          <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">
            {isPremium ? 'Your first report is on its way' : 'Monthly reports are a Premium feature'}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-stone-600 dark:text-stone-400">
            {isPremium
              ? 'On the 1st of each month you get a detailed breakdown of the month before, with tips on spending smarter. It appears here and we send a notification.'
              : 'Premium members get a detailed report on the 1st of every month: where the money went, how it compares with last month, and tips to spend more wisely.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="divide-y divide-stone-100 overflow-hidden rounded-2xl bg-white shadow-sm shadow-stone-200/60 dark:divide-stone-700 dark:bg-stone-900 dark:shadow-black/40">
      {reports.map((r) => (
        <Link key={r.month} to={`/reports/${r.month}`} className="flex items-center gap-3 p-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <FileText size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">{monthTitle(r.month)}</p>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Spent {formatCurrency(r.expenses, r.currency)} · {r.tips.length} {r.tips.length === 1 ? 'tip' : 'tips'}
            </p>
          </div>
          <ChevronRight size={18} className="shrink-0 text-stone-300 dark:text-stone-600" />
        </Link>
      ))}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  const color =
    tone === 'good'
      ? 'text-emerald-600 dark:text-emerald-400'
      : tone === 'bad'
        ? 'text-red-600 dark:text-red-400'
        : 'text-stone-900 dark:text-stone-100';
  return (
    <div className={CARD}>
      <p className="text-xs text-stone-500 dark:text-stone-400">{label}</p>
      <p className={`mt-1 text-lg font-bold ${color}`}>{value}</p>
    </div>
  );
}

function ReportView({ report: r }: { report: MonthlyReport }) {
  const fmt = (n: number) => formatCurrency(n, r.currency);
  const maxAmount = r.categories[0]?.amount ?? 0;

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Spent" value={fmt(r.expenses)} />
        <Stat label="Income" value={fmt(r.income)} />
        <Stat label="Net" value={fmt(r.net)} tone={r.net >= 0 ? 'good' : 'bad'} />
        <Stat
          label="Savings rate"
          value={r.savingsRate === null ? '–' : `${Math.round(r.savingsRate * 100)}%`}
          tone={r.savingsRate === null ? undefined : r.savingsRate >= 0.1 ? 'good' : 'bad'}
        />
      </div>

      <div className={`${CARD} space-y-1 text-sm text-stone-600 dark:text-stone-400`}>
        {r.expenseChange !== null && (
          <p className="flex items-center gap-1.5">
            {r.expenseChange > 0 ? (
              <TrendingUp size={15} className="text-red-500" />
            ) : (
              <TrendingDown size={15} className="text-emerald-500" />
            )}
            Spending {percent(r.expenseChange)} vs last month ({fmt(r.previousExpenses)})
          </p>
        )}
        <p>
          About {fmt(r.dailyAverage)} a day across {r.transactionCount} transactions.
        </p>
        {r.budget && (
          <p>
            Budget: {fmt(r.budget.used)} of {fmt(r.budget.limit)} used.
          </p>
        )}
      </div>

      {r.tips.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-white dark:text-stone-200">
            <Lightbulb size={16} /> Tips for next month
          </h2>
          {r.tips.map((tip) => (
            <div key={tip.id} className={`rounded-2xl border p-3.5 ${TIP_STYLES[tip.tone]}`}>
              <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">{tip.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-700 dark:text-stone-300">{tip.body}</p>
            </div>
          ))}
        </section>
      )}

      {r.categories.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-white dark:text-stone-200">Where it went</h2>
          <div className={`${CARD} space-y-3`}>
            {r.categories.map((c) => (
              <div key={c.name}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium text-stone-800 dark:text-stone-100">{c.name}</span>
                  <span className="text-stone-600 dark:text-stone-300">
                    {fmt(c.amount)} · {Math.round(c.share * 100)}%
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${maxAmount > 0 ? (c.amount / maxAmount) * 100 : 0}%`, background: c.color }}
                  />
                </div>
                {(c.change !== null || c.budget) && (
                  <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                    {c.change !== null && `${percent(c.change)} vs last month`}
                    {c.change !== null && c.budget ? ' · ' : ''}
                    {c.budget && `budget ${fmt(c.budget)}`}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {r.topExpenses.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-white dark:text-stone-200">Biggest expenses</h2>
          <div className="divide-y divide-stone-100 overflow-hidden rounded-2xl bg-white shadow-sm shadow-stone-200/60 dark:divide-stone-700 dark:bg-stone-900 dark:shadow-black/40">
            {r.topExpenses.map((t, i) => (
              <div key={i} className="flex items-center justify-between p-3.5 text-sm">
                <span className="text-stone-700 dark:text-stone-200">
                  {t.category} <span className="text-xs text-stone-400">· {t.date.slice(8)}</span>
                </span>
                <span className="font-semibold text-stone-900 dark:text-stone-100">{fmt(t.amount)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
