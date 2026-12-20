import { useState, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronRight, FileText, Lightbulb, Lock, MessageCircle, Repeat, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useMonthlyReports } from '../hooks/useMonthlyReports';
import { useReportPreview } from '../hooks/useReportPreview';
import { useSubscription } from '../hooks/useSubscription';
import { ApplyBudgetsSheet } from '../components/ApplyBudgetsSheet';
import { CategoryDonut, PaceChart, ScoreHistory, TrendChart } from '../components/ReportCharts';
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
          <ReportView report={selected} history={reports} />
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
      <>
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
                ? 'On the 1st of each month you get a detailed breakdown of the month before, a plan for the next one, and tips on spending smarter. It appears here and we send a notification.'
                : 'Premium members get a detailed report on the 1st of every month: a money health score, where the money went, a plan for next month and whether last month\u2019s advice worked. Premium is launching soon.'}
            </p>
          </div>
        </div>
        {!isPremium && <BlurredPreview />}
      </>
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
              Spent {formatCurrency(r.expenses, r.currency)}
              {r.health ? ` · health ${r.health.score}` : ''} · {r.tips.length} {r.tips.length === 1 ? 'tip' : 'tips'}
            </p>
          </div>
          <ChevronRight size={18} className="shrink-0 text-stone-300 dark:text-stone-600" />
        </Link>
      ))}
    </div>
  );
}

/** A free user's own last month, built on this device and blurred: a taste of what Premium shows. */
function BlurredPreview() {
  const { report } = useReportPreview();
  if (!report) return null;
  return (
    <div className="relative overflow-hidden rounded-2xl">
      <div className="pointer-events-none select-none space-y-3 blur-md" aria-hidden="true">
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Spent" value={formatCurrency(report.expenses, report.currency)} />
          <Stat label="Health score" value={`${report.health?.score ?? '–'} / 100`} />
        </div>
        {report.tips.slice(0, 2).map((t) => (
          <div key={t.id} className={`rounded-2xl border p-3.5 ${TIP_STYLES[t.tone]}`}>
            <p className="text-sm font-semibold text-stone-800">{t.title}</p>
            <p className="mt-1 text-xs text-stone-700">{t.body}</p>
          </div>
        ))}
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-stone-900/30 p-4 text-center">
        <Lock size={22} className="text-white" />
        <p className="text-sm font-semibold text-white">This is your {monthTitle(report.month)}</p>
        <p className="text-xs text-white/80">Premium unlocks the full report every month.</p>
      </div>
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

function Section({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-white dark:text-stone-200">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

function HealthCard({ report, history }: { report: MonthlyReport; history: MonthlyReport[] }) {
  const h = report.health;
  if (!h) return null;
  const color = h.score >= 70 ? '#10b981' : h.score >= 45 ? '#f59e0b' : '#ef4444';
  const circumference = 2 * Math.PI * 34;
  const delta = h.previousScore === null ? null : h.score - h.previousScore;
  const parts: [string, number, number][] = [
    ['Savings', h.parts.savings, 30],
    ['Budgets', h.parts.budgets, 25],
    ['Spending trend', h.parts.trend, 25],
    ['Installments', h.parts.installments, 20],
  ];
  const points = history
    .filter((r) => r.health)
    .map((r) => ({ month: r.month, score: r.health?.score ?? 0 }))
    .reverse();

  return (
    <div className={`${CARD} space-y-4`}>
      <div className="flex items-center gap-4">
        <svg width="84" height="84" viewBox="0 0 84 84" role="img" aria-label={`Money health score ${h.score} out of 100`}>
          <circle cx="42" cy="42" r="34" fill="none" stroke="currentColor" strokeWidth="8" className="text-stone-100 dark:text-stone-800" />
          <circle
            cx="42"
            cy="42"
            r="34"
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${(h.score / 100) * circumference} ${circumference}`}
            transform="rotate(-90 42 42)"
          />
          <text x="42" y="48" textAnchor="middle" className="fill-stone-900 text-[22px] font-bold dark:fill-stone-100">
            {h.score}
          </text>
        </svg>
        <div>
          <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">Money health</p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {delta === null ? 'First score. Next month shows the change.' : delta === 0 ? 'Same as last month.' : `${delta > 0 ? 'Up' : 'Down'} ${Math.abs(delta)} from last month.`}
          </p>
        </div>
      </div>
      <div className="space-y-2">
        {parts.map(([label, value, max]) => (
          <div key={label}>
            <div className="flex justify-between text-xs text-stone-600 dark:text-stone-400">
              <span>{label}</span>
              <span>
                {value} / {max}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
              <div className="h-full rounded-full bg-brand" style={{ width: `${(value / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
      <ScoreHistory points={points} />
    </div>
  );
}

function PlanCard({ report }: { report: MonthlyReport }) {
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const plan = report.plan;
  if (!plan) return null;
  const fmt = (n: number) => formatCurrency(n, report.currency);
  const changes = plan.suggestedBudgets.filter((s) => s.current !== s.suggested);

  return (
    <>
      <div className={`${CARD} space-y-3`}>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Expected income</p>
            <p className="font-semibold text-stone-900 dark:text-stone-100">{fmt(plan.expectedIncome)}</p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Free to spend</p>
            <p className="font-semibold text-stone-900 dark:text-stone-100">{fmt(plan.freeToSpend)}</p>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-stone-600 dark:text-stone-400">
          That is your income minus {plan.installmentMonthly > 0 ? `${fmt(plan.installmentMonthly)} of installments and ` : ''}a
          savings target of {fmt(plan.targetSavings)} (20%).
        </p>
        <div className="divide-y divide-stone-100 dark:divide-stone-700">
          {plan.suggestedBudgets.map((s) => (
            <div key={s.categoryId} className="flex items-center justify-between py-2 text-sm">
              <span className="text-stone-800 dark:text-stone-100">
                {s.name}
                {s.trimmed && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">trim</span>}
              </span>
              <span className="text-stone-600 dark:text-stone-300">
                {s.current ? `${fmt(s.current)} → ` : ''}
                <strong className="text-stone-900 dark:text-stone-100">{fmt(s.suggested)}</strong>
              </span>
            </div>
          ))}
        </div>
        <p className="text-xs text-stone-600 dark:text-stone-400">
          Staying within these would leave about <strong>{fmt(plan.projectedSavings)}</strong> in savings.
        </p>
        <button
          type="button"
          onClick={() => setApplying(true)}
          disabled={changes.length === 0 || applied}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-brand py-2.5 text-sm font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-60"
        >
          {applied ? (
            <>
              <Check size={16} /> Budgets applied
            </>
          ) : changes.length === 0 ? (
            'Your budgets already match'
          ) : (
            'Apply these budgets'
          )}
        </button>
      </div>
      {applying && (
        <ApplyBudgetsSheet
          suggestions={plan.suggestedBudgets}
          currency={report.currency}
          onClose={() => setApplying(false)}
          onApplied={() => setApplied(true)}
        />
      )}
    </>
  );
}

function ReportView({ report: r, history }: { report: MonthlyReport; history: MonthlyReport[] }) {
  const fmt = (n: number) => formatCurrency(n, r.currency);
  const maxAmount = r.categories[0]?.amount ?? 0;

  return (
    <>
      {r.summary && (
        <div className="rounded-2xl border border-white/20 bg-white/90 p-4 dark:border-stone-700 dark:bg-stone-900">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-brand">
            <Sparkles size={14} /> Your month in short
          </p>
          <p className="text-sm leading-relaxed text-stone-800 dark:text-stone-200">{r.summary}</p>
        </div>
      )}

      <Link
        to="/ask"
        state={{ prefill: `Go through my ${monthTitle(r.month)} report and tell me the three most important things to change next month.` }}
        className="flex items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/90 py-3 text-sm font-semibold text-brand transition-transform active:scale-[0.99] dark:border-stone-700 dark:bg-stone-900"
      >
        <MessageCircle size={16} /> Ask the consultant about this report
      </Link>

      <HealthCard report={r} history={history} />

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
            {r.expenseChange > 0 ? <TrendingUp size={15} className="text-red-500" /> : <TrendingDown size={15} className="text-emerald-500" />}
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
        {r.split && (
          <p>
            {fmt(r.split.card)} on cards, {fmt(r.split.cash)} in cash; {Math.round(r.split.weekendShare * 100)}% fell on Fri/Sat.
          </p>
        )}
      </div>

      {r.followUp && r.followUp.length > 0 && (
        <Section title="Did last month's advice work?">
          <div className={`${CARD} space-y-2`}>
            {r.followUp.map((f) => (
              <div key={f.name} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-stone-800 dark:text-stone-100">{f.name}</span>
                <span className={f.actual <= f.suggested ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-stone-600 dark:text-stone-300'}>
                  {fmt(f.before)} → {fmt(f.actual)} ({percent(f.change)})
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {r.tips.length > 0 && (
        <Section title="Tips for next month" icon={<Lightbulb size={16} />}>
          {r.tips.map((tip) => (
            <div key={tip.id} className={`rounded-2xl border p-3.5 ${TIP_STYLES[tip.tone]}`}>
              <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">{tip.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-700 dark:text-stone-300">{tip.body}</p>
            </div>
          ))}
        </Section>
      )}

      {r.plan && (
        <Section title="Plan for next month">
          <PlanCard report={r} />
        </Section>
      )}

      {r.categories.length > 0 && (
        <Section title="Where it went">
          <div className={`${CARD} space-y-3`}>
            <CategoryDonut report={r} />
            {r.categories.map((c) => (
              <div key={c.name}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium text-stone-800 dark:text-stone-100">{c.name}</span>
                  <span className="text-stone-600 dark:text-stone-300">
                    {fmt(c.amount)} · {Math.round(c.share * 100)}%
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                  <div className="h-full rounded-full" style={{ width: `${maxAmount > 0 ? (c.amount / maxAmount) * 100 : 0}%`, background: c.color }} />
                </div>
                {(c.change !== null || c.vsTypical != null || c.budget) && (
                  <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                    {[
                      c.change !== null && `${percent(c.change)} vs last month`,
                      c.vsTypical != null && c.typical != null && `${percent(c.vsTypical)} vs usual (${fmt(c.typical)})`,
                      c.budget && `budget ${fmt(c.budget)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      {r.daily && (
        <Section title="Spending through the month">
          <div className={CARD}>
            <PaceChart report={r} />
            <p className="mt-1 text-center text-xs text-stone-500 dark:text-stone-400">Running total: this month vs last</p>
          </div>
        </Section>
      )}

      {r.trend && (
        <Section title="Last six months">
          <div className={CARD}>
            <TrendChart report={r} />
          </div>
        </Section>
      )}

      {r.recurring && r.recurring.length > 0 && (
        <Section title="Recurring charges" icon={<Repeat size={16} />}>
          <div className="divide-y divide-stone-100 overflow-hidden rounded-2xl bg-white shadow-sm shadow-stone-200/60 dark:divide-stone-700 dark:bg-stone-900 dark:shadow-black/40">
            {r.recurring.map((c) => (
              <div key={`${c.name}-${c.amount}`} className="flex items-center justify-between p-3.5 text-sm">
                <span className="text-stone-700 dark:text-stone-200">{c.name}</span>
                <span className="text-right">
                  <span className="block font-semibold text-stone-900 dark:text-stone-100">{fmt(c.amount)}/mo</span>
                  <span className="block text-xs text-stone-500 dark:text-stone-400">{fmt(c.yearly)} a year</span>
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {r.topExpenses.length > 0 && (
        <Section title="Biggest expenses">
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
        </Section>
      )}
    </>
  );
}
