/**
 * Builds a premium user's monthly report: where the money went, how it compares with the
 * user's own norm, a health score, a concrete plan for next month, and a check on whether last
 * month's advice worked. Pure and dependency-free so the same code runs in the monthly-reports
 * edge function (which stores the result) and in the app (for a free user's preview) and tests.
 *
 * The numbers and tips are rule-based on purpose: deterministic and never invented. The
 * optional written summary (see reportSummary.ts) is only ever layered on top of these figures.
 */

export interface ReportTransaction {
  type: 'expense' | 'income';
  amount: number;
  category_id: string | null;
  /** YYYY-MM-DD */
  date: string;
  note?: string | null;
  /** null / undefined = cash. */
  card_id?: string | null;
}

export interface ReportCategory {
  id: string;
  name: string;
  color: string;
}

export interface ReportInput {
  /** The month being reported, YYYY-MM. */
  month: string;
  currency: string;
  /** Transactions of `month` and up to five months before it (anything else is ignored). */
  transactions: ReportTransaction[];
  categories: ReportCategory[];
  /** category_id -> monthly limit. */
  budgets: Record<string, number>;
  overallBudget: number | null;
  /** What the user's active installment plans cost per month. */
  installmentMonthly: number;
  /** The report for the month before, if one exists: drives the score change and follow-up. */
  previousReport?: MonthlyReport | null;
}

export interface CategoryLine {
  name: string;
  /** Null for the catch-all "Other" (uncategorised) line. */
  categoryId: string | null;
  color: string;
  amount: number;
  /** Share of the month's spending, 0-1. */
  share: number;
  /** Spending in the same category the month before. */
  previous: number;
  /** Fractional change vs the month before (0.25 = +25%); null when there was no spending before. */
  change: number | null;
  /** Average monthly spending in this category over up to three earlier months; null with no history. */
  typical: number | null;
  /** Fractional change vs `typical`; null when there is no history. */
  vsTypical: number | null;
  budget: number | null;
}

export type TipTone = 'warn' | 'info' | 'good';

export interface ReportTip {
  id: string;
  tone: TipTone;
  title: string;
  body: string;
}

export interface HealthScore {
  /** 0-100. */
  score: number;
  parts: { savings: number; budgets: number; trend: number; installments: number };
  /** Last month's score, when that report had one. */
  previousScore: number | null;
}

export interface RecurringCharge {
  name: string;
  amount: number;
  months: number;
  yearly: number;
}

export interface SmallPurchaseLeak {
  category: string;
  count: number;
  total: number;
  average: number;
}

export interface SuggestedBudget {
  categoryId: string;
  name: string;
  current: number | null;
  suggested: number;
  /** True when the suggestion is lower than what was typically spent. */
  trimmed: boolean;
}

export interface NextMonthPlan {
  expectedIncome: number;
  targetSavings: number;
  installmentMonthly: number;
  /** Income left after installments and the savings target. */
  freeToSpend: number;
  suggestedBudgets: SuggestedBudget[];
  /** Income minus installments minus every suggested budget. */
  projectedSavings: number;
}

export interface FollowUpLine {
  name: string;
  /** What last month's plan suggested for this category. */
  suggested: number;
  before: number;
  actual: number;
  /** Fractional change from `before` to `actual`. */
  change: number;
}

export interface MonthlyReport {
  month: string;
  currency: string;
  income: number;
  expenses: number;
  net: number;
  /** (income - expenses) / income, or null when no income was recorded. */
  savingsRate: number | null;
  previousExpenses: number;
  /** Fractional change in total spending vs the month before; null with no prior spending. */
  expenseChange: number | null;
  dailyAverage: number;
  transactionCount: number;
  categories: CategoryLine[];
  topExpenses: { date: string; category: string; amount: number }[];
  /** Day (YYYY-MM-DD) with the most spending, if any. */
  peakDay: { date: string; amount: number } | null;
  budget: { limit: number; used: number } | null;
  installmentMonthly: number;
  tips: ReportTip[];

  // Added later: absent on reports stored before they existed, so the app must guard for them.
  health?: HealthScore;
  /** Spending per day of the month (index 0 = the 1st), and the same for the month before. */
  daily?: number[];
  previousDaily?: number[];
  /** Last six months, oldest first, ending with this one. */
  trend?: { month: string; income: number; expenses: number }[];
  recurring?: RecurringCharge[];
  leaks?: SmallPurchaseLeak[];
  /** Spending on cards vs cash, and the share that fell on Friday/Saturday. */
  split?: { card: number; cash: number; weekendShare: number };
  plan?: NextMonthPlan;
  followUp?: FollowUpLine[];
  /** A short written summary, when the AI step ran and passed validation. */
  summary?: string | null;
}

const OTHER = 'Other';
const MIN_SHARE_FOR_CHANGE_TIP = 0.08;
const BIG_RISE = 0.25;
const TOP_SHARE_LIMIT = 0.4;
const HEALTHY_SAVINGS_RATE = 0.2;
const LOW_SAVINGS_RATE = 0.1;
const INSTALLMENT_INCOME_LIMIT = 0.3;
const TRIM_FRACTION = 0.1;
const MAX_TRIM = 0.25;
/** Categories the plan never trims: bills and health aren't discretionary. */
const FIXED_CATEGORIES = new Set(['bills', 'health', 'transport', 'rent', 'education']);
const MAX_TIPS = 10;

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The month before `month` (YYYY-MM). */
export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function money(n: number, currency: string): string {
  return `${Math.round(n).toLocaleString('en-US')} ${currency}`;
}

function pct(fraction: number): string {
  return `${Math.round(Math.abs(fraction) * 100)}%`;
}

function roundStep(n: number): number {
  const step = n >= 1000 ? 50 : n >= 100 ? 10 : 1;
  return Math.max(step, Math.round(n / step) * step);
}

function categoryName(id: string | null, byId: Map<string, ReportCategory>): string {
  return (id && byId.get(id)?.name) || OTHER;
}

function expenseTotalsByName(txs: ReportTransaction[], byId: Map<string, ReportCategory>): Map<string, number> {
  const totals = new Map<string, number>();
  for (const t of txs) {
    if (t.type !== 'expense') continue;
    const name = categoryName(t.category_id, byId);
    totals.set(name, (totals.get(name) ?? 0) + Number(t.amount));
  }
  return totals;
}

function dailyTotals(txs: ReportTransaction[], month: string): number[] {
  const days = new Array<number>(daysInMonth(month)).fill(0);
  for (const t of txs) {
    if (t.type !== 'expense' || !t.date.startsWith(month)) continue;
    const day = Number(t.date.slice(8, 10));
    if (day >= 1 && day <= days.length) days[day - 1] += Number(t.amount);
  }
  return days.map(round2);
}

/** The six month keys ending with `month`, oldest first. */
function windowMonths(month: string): string[] {
  const months = [month];
  for (let i = 0; i < 5; i++) months.unshift(previousMonth(months[0]));
  return months;
}

/** Same note and amount in at least three different months, including this one. */
function findRecurring(txs: ReportTransaction[], month: string): RecurringCharge[] {
  const groups = new Map<string, { name: string; amount: number; months: Set<string> }>();
  for (const t of txs) {
    const note = (t.note ?? '').trim();
    if (t.type !== 'expense' || !note) continue;
    const key = `${note.toLowerCase()}|${Math.round(Number(t.amount))}`;
    const g = groups.get(key) ?? { name: note, amount: Number(t.amount), months: new Set<string>() };
    g.months.add(t.date.slice(0, 7));
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.months.size >= 3 && g.months.has(month))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6)
    .map((g) => ({ name: g.name, amount: round2(g.amount), months: g.months.size, yearly: round2(g.amount * 12) }));
}

/** Categories where lots of below-median purchases add up to a real chunk of the month. */
function findLeaks(expenseTxs: ReportTransaction[], expenses: number, byId: Map<string, ReportCategory>): SmallPurchaseLeak[] {
  if (expenseTxs.length < 10 || expenses <= 0) return [];
  const sorted = expenseTxs.map((t) => Number(t.amount)).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const byCategory = new Map<string, number[]>();
  for (const t of expenseTxs) {
    if (Number(t.amount) > median) continue;
    const name = categoryName(t.category_id, byId);
    byCategory.set(name, [...(byCategory.get(name) ?? []), Number(t.amount)]);
  }
  return [...byCategory.entries()]
    .map(([category, amounts]) => ({
      category,
      count: amounts.length,
      total: round2(sum(amounts)),
      average: round2(sum(amounts) / amounts.length),
    }))
    .filter((l) => l.count >= 8 && l.total / expenses >= 0.1)
    .sort((a, b) => b.total - a.total)
    .slice(0, 2);
}

function healthScore(
  r: Pick<MonthlyReport, 'savingsRate' | 'expenseChange' | 'income' | 'installmentMonthly' | 'categories' | 'budget'>,
  previousScore: number | null,
): HealthScore {
  const savings = r.savingsRate === null ? 15 : Math.max(0, Math.min(1, r.savingsRate / HEALTHY_SAVINGS_RATE)) * 30;

  const checks: boolean[] = r.categories.filter((c) => c.budget).map((c) => c.amount <= (c.budget ?? 0));
  if (r.budget) checks.push(r.budget.used <= r.budget.limit);
  const budgets = checks.length === 0 ? 15 : (checks.filter(Boolean).length / checks.length) * 25;

  const c = r.expenseChange;
  const trend = c === null ? 15 : c <= -0.1 ? 25 : c <= 0 ? 20 : c <= 0.1 ? 15 : c <= 0.25 ? 8 : 0;

  const load = r.income > 0 ? r.installmentMonthly / r.income : r.installmentMonthly > 0 ? 1 : 0;
  const installments = load <= 0.1 ? 20 : load <= 0.2 ? 15 : load <= 0.3 ? 10 : 0;

  const parts = {
    savings: Math.round(savings),
    budgets: Math.round(budgets),
    trend,
    installments,
  };
  return { score: Math.round(parts.savings + parts.budgets + parts.trend + parts.installments), parts, previousScore };
}

function buildPlan(
  r: Pick<MonthlyReport, 'categories' | 'installmentMonthly' | 'income'>,
  trend: { income: number }[],
  budgets: Record<string, number>,
): NextMonthPlan {
  // Expected income: the average of the recent months that had any, so one odd month doesn't skew it.
  const incomes = trend.slice(-3).map((t) => t.income).filter((n) => n > 0);
  const expectedIncome = incomes.length > 0 ? sum(incomes) / incomes.length : r.income;
  const targetSavings = expectedIncome * HEALTHY_SAVINGS_RATE;
  const freeToSpend = Math.max(0, expectedIncome - r.installmentMonthly - targetSavings);

  const candidates = r.categories.filter((c) => c.categoryId && c.amount > 0 && c.share >= 0.03);
  // Blend this month with the usual so a single odd month doesn't set next month's limit.
  const base = candidates.map((c) => ({ c, base: c.typical !== null ? (c.typical + c.amount) / 2 : c.amount }));
  const totalBase = sum(base.map((b) => b.base));

  const flexible = base.filter((b) => !FIXED_CATEGORIES.has(b.c.name.toLowerCase()));
  const flexibleBase = sum(flexible.map((b) => b.base));
  const needed = expectedIncome > 0 ? Math.max(0, totalBase - freeToSpend) : 0;
  const trimRatio = flexibleBase > 0 ? Math.min(MAX_TRIM, needed / flexibleBase) : 0;

  const suggestedBudgets: SuggestedBudget[] = base.map(({ c, base: b }) => {
    const isFlexible = !FIXED_CATEGORIES.has(c.name.toLowerCase());
    const target = isFlexible ? b * (1 - trimRatio) : b;
    return {
      categoryId: c.categoryId as string,
      name: c.name,
      current: budgets[c.categoryId as string] ?? null,
      suggested: roundStep(target),
      trimmed: isFlexible && trimRatio > 0.005,
    };
  });

  const projectedSavings = expectedIncome - r.installmentMonthly - sum(suggestedBudgets.map((s) => s.suggested));
  return {
    expectedIncome: round2(expectedIncome),
    targetSavings: round2(targetSavings),
    installmentMonthly: r.installmentMonthly,
    freeToSpend: round2(freeToSpend),
    suggestedBudgets,
    projectedSavings: round2(projectedSavings),
  };
}

function buildFollowUp(prev: MonthlyReport | null | undefined, categories: CategoryLine[]): FollowUpLine[] {
  if (!prev?.plan) return [];
  const lines: FollowUpLine[] = [];
  for (const s of prev.plan.suggestedBudgets) {
    if (!s.trimmed) continue;
    const before = prev.categories.find((c) => c.name === s.name)?.amount ?? 0;
    if (before <= 0) continue;
    const actual = categories.find((c) => c.name === s.name)?.amount ?? 0;
    lines.push({ name: s.name, suggested: s.suggested, before, actual, change: (actual - before) / before });
  }
  return lines.sort((a, b) => Math.abs(b.actual - b.before) - Math.abs(a.actual - a.before)).slice(0, 4);
}

export function buildMonthlyReport(input: ReportInput): MonthlyReport {
  const { month, currency } = input;
  const prev = previousMonth(month);
  const months = windowMonths(month);
  const byId = new Map(input.categories.map((c) => [c.id, c]));
  const inWindow = input.transactions.filter((t) => months.includes(t.date.slice(0, 7)));
  const monthOf = (m: string) => inWindow.filter((t) => t.date.startsWith(m));
  const current = monthOf(month);
  const before = monthOf(prev);

  const income = sum(current.filter((t) => t.type === 'income').map((t) => Number(t.amount)));
  const expenseTxs = current.filter((t) => t.type === 'expense');
  const expenses = sum(expenseTxs.map((t) => Number(t.amount)));
  const previousExpenses = sum(before.filter((t) => t.type === 'expense').map((t) => Number(t.amount)));

  const trend = months.map((m) => {
    const txs = monthOf(m);
    return {
      month: m,
      income: round2(sum(txs.filter((t) => t.type === 'income').map((t) => Number(t.amount)))),
      expenses: round2(sum(txs.filter((t) => t.type === 'expense').map((t) => Number(t.amount)))),
    };
  });

  // "Typical" = the average of up to three earlier months that actually have data.
  const priorWithData = months
    .slice(0, -1)
    .reverse()
    .filter((m) => monthOf(m).length > 0)
    .slice(0, 3);
  const priorTotals = priorWithData.map((m) => expenseTotalsByName(monthOf(m), byId));

  const nowByName = expenseTotalsByName(current, byId);
  const beforeByName = expenseTotalsByName(before, byId);
  const budgetByName = new Map<string, number>();
  const colorByName = new Map<string, string>();
  const idByName = new Map<string, string>();
  for (const c of input.categories) {
    colorByName.set(c.name, c.color);
    idByName.set(c.name, c.id);
    const limit = input.budgets[c.id];
    if (limit) budgetByName.set(c.name, limit);
  }

  const categories: CategoryLine[] = [...nowByName.entries()]
    .map(([name, amount]) => {
      const previous = beforeByName.get(name) ?? 0;
      const typical = priorTotals.length > 0 ? sum(priorTotals.map((t) => t.get(name) ?? 0)) / priorTotals.length : null;
      return {
        name,
        categoryId: name === OTHER ? null : (idByName.get(name) ?? null),
        color: colorByName.get(name) ?? '#a8a29e',
        amount: round2(amount),
        share: expenses > 0 ? amount / expenses : 0,
        previous: round2(previous),
        change: previous > 0 ? (amount - previous) / previous : null,
        typical: typical === null ? null : round2(typical),
        vsTypical: typical !== null && typical > 0 ? (amount - typical) / typical : null,
        budget: budgetByName.get(name) ?? null,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  const byDay = new Map<string, number>();
  for (const t of expenseTxs) byDay.set(t.date, (byDay.get(t.date) ?? 0) + Number(t.amount));
  const peak = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];

  const topExpenses = [...expenseTxs]
    .sort((a, b) => Number(b.amount) - Number(a.amount))
    .slice(0, 5)
    .map((t) => ({ date: t.date, category: categoryName(t.category_id, byId), amount: round2(Number(t.amount)) }));

  const savingsRate = income > 0 ? (income - expenses) / income : null;
  const expenseChange = previousExpenses > 0 ? (expenses - previousExpenses) / previousExpenses : null;
  const budget = input.overallBudget ? { limit: input.overallBudget, used: round2(expenses) } : null;

  const hasCardInfo = expenseTxs.some((t) => t.card_id !== undefined);
  const cardSpend = sum(expenseTxs.filter((t) => t.card_id).map((t) => Number(t.amount)));
  const weekend = sum(
    expenseTxs
      .filter((t) => [5, 6].includes(new Date(`${t.date}T00:00:00Z`).getUTCDay()))
      .map((t) => Number(t.amount)),
  );

  const core = { savingsRate, expenseChange, income, installmentMonthly: input.installmentMonthly, categories, budget };
  const plan = expenses > 0 ? buildPlan({ categories, installmentMonthly: input.installmentMonthly, income }, trend, input.budgets) : undefined;

  const report: MonthlyReport = {
    month,
    currency,
    income: round2(income),
    expenses: round2(expenses),
    net: round2(income - expenses),
    savingsRate,
    previousExpenses: round2(previousExpenses),
    expenseChange,
    dailyAverage: round2(expenses / daysInMonth(month)),
    transactionCount: current.length,
    categories,
    topExpenses,
    peakDay: peak ? { date: peak[0], amount: round2(peak[1]) } : null,
    budget,
    installmentMonthly: input.installmentMonthly,
    tips: [],
    health: healthScore(core, input.previousReport?.health?.score ?? null),
    daily: dailyTotals(current, month),
    previousDaily: dailyTotals(before, prev),
    trend,
    recurring: findRecurring(inWindow, month),
    leaks: findLeaks(expenseTxs, expenses, byId),
    split: hasCardInfo
      ? { card: round2(cardSpend), cash: round2(expenses - cardSpend), weekendShare: expenses > 0 ? weekend / expenses : 0 }
      : undefined,
    plan,
    followUp: buildFollowUp(input.previousReport, categories),
    summary: null,
  };
  report.tips = buildTips(report);
  return report;
}

/** Ordered most-urgent first; capped so the report stays readable. */
export function buildTips(r: MonthlyReport): ReportTip[] {
  const tips: ReportTip[] = [];
  const cur = r.currency;

  if (r.expenses === 0) {
    return [
      {
        id: 'no-spending',
        tone: 'info',
        title: 'Nothing logged this month',
        body: 'No expenses were recorded, so there is nothing to analyse. Logging every purchase, even small ones, is what makes these reports useful.',
      },
    ];
  }

  if (r.budget && r.budget.used > r.budget.limit) {
    const over = r.budget.used - r.budget.limit;
    tips.push({
      id: 'overall-over',
      tone: 'warn',
      title: 'You went over your monthly budget',
      body: `You spent ${money(r.budget.used, cur)} against a budget of ${money(r.budget.limit, cur)}, which is ${money(over, cur)} over. Next month, pick one or two categories to cap rather than trying to cut everywhere.`,
    });
  }

  for (const c of r.categories) {
    if (c.budget && c.amount > c.budget) {
      tips.push({
        id: `budget-${c.name}`,
        tone: 'warn',
        title: `${c.name} went over budget`,
        body: `${money(c.amount, cur)} spent on ${c.name} against a limit of ${money(c.budget, cur)} (${money(c.amount - c.budget, cur)} over). Either the limit is unrealistic or this category needs attention; decide which, and adjust one of them.`,
      });
    }
  }

  if (r.savingsRate !== null && r.savingsRate < 0) {
    tips.push({
      id: 'deficit',
      tone: 'warn',
      title: 'You spent more than you earned',
      body: `Expenses were ${money(-r.net, cur)} higher than recorded income. If this happens again, the gap comes out of savings or into debt. Start with your largest flexible category below.`,
    });
  } else if (r.savingsRate !== null && r.savingsRate < LOW_SAVINGS_RATE) {
    tips.push({
      id: 'low-savings',
      tone: 'warn',
      title: 'Your savings rate is thin',
      body: `You kept ${pct(r.savingsRate)} of your income. A common target is ${pct(HEALTHY_SAVINGS_RATE)}. Moving a fixed amount to savings the day income arrives works better than saving what is left.`,
    });
  } else if (r.savingsRate !== null && r.savingsRate >= HEALTHY_SAVINGS_RATE) {
    tips.push({
      id: 'good-savings',
      tone: 'good',
      title: 'Strong savings month',
      body: `You kept ${pct(r.savingsRate)} of your income (${money(r.net, cur)}). Consider moving it somewhere it will not be spent, such as a separate savings account.`,
    });
  }

  const top = r.categories[0];
  if (top && top.share > TOP_SHARE_LIMIT && r.categories.length > 1) {
    tips.push({
      id: 'concentrated',
      tone: 'info',
      title: `${top.name} is ${pct(top.share)} of your spending`,
      body: `One category taking more than ${pct(TOP_SHARE_LIMIT)} of the month is where savings are easiest to find. Even a ${pct(TRIM_FRACTION)} trim would free about ${money(top.amount * TRIM_FRACTION, cur)} a month.`,
    });
  }

  for (const c of r.categories) {
    // Compare with the user's own norm when there is one; one odd month last time shouldn't set the bar.
    const baseline = c.typical ?? (c.previous > 0 ? c.previous : null);
    const rise = c.vsTypical ?? c.change;
    if (baseline !== null && rise !== null && rise >= BIG_RISE && c.share >= MIN_SHARE_FOR_CHANGE_TIP) {
      tips.push({
        id: `rise-${c.name}`,
        tone: 'warn',
        title: `${c.name} is up ${pct(rise)}`,
        body: `You spent ${money(c.amount, cur)} on ${c.name}, versus ${money(baseline, cur)} on a usual month. Check whether it was a one-off or a new habit.`,
      });
    }
  }

  const drop = r.categories.find((c) => c.change !== null && c.change <= -BIG_RISE && c.previous > 0);
  if (drop && drop.change !== null) {
    tips.push({
      id: `drop-${drop.name}`,
      tone: 'good',
      title: `${drop.name} spending fell ${pct(drop.change)}`,
      body: `Down from ${money(drop.previous, cur)} to ${money(drop.amount, cur)}. Whatever you changed here is working.`,
    });
  }

  if (r.income > 0 && r.installmentMonthly / r.income > INSTALLMENT_INCOME_LIMIT) {
    tips.push({
      id: 'installments-heavy',
      tone: 'warn',
      title: 'Installments take a large share of income',
      body: `Your active plans cost ${money(r.installmentMonthly, cur)} a month, ${pct(r.installmentMonthly / r.income)} of this month's income. Avoid adding new plans until one finishes.`,
    });
  }

  for (const f of r.followUp ?? []) {
    if (f.actual <= f.suggested) {
      tips.push({
        id: `followup-${f.name}`,
        tone: 'good',
        title: `You hit the ${f.name} target`,
        body: `Last month's plan suggested ${money(f.suggested, cur)} for ${f.name}. You spent ${money(f.actual, cur)}, ${pct(f.change)} ${f.change <= 0 ? 'less' : 'more'} than the month before.`,
      });
    }
  }

  if ((r.recurring?.length ?? 0) >= 2) {
    const monthly = sum((r.recurring ?? []).map((x) => x.amount));
    tips.push({
      id: 'recurring',
      tone: 'info',
      title: `${r.recurring?.length} recurring charges add up`,
      body: `${(r.recurring ?? []).map((x) => x.name).join(', ')} cost ${money(monthly, cur)} every month, ${money(monthly * 12, cur)} a year. Cancel anything you no longer use.`,
    });
  }

  for (const l of r.leaks ?? []) {
    tips.push({
      id: `leak-${l.category}`,
      tone: 'info',
      title: `Small ${l.category} purchases add up`,
      body: `${l.count} small purchases averaging ${money(l.average, cur)} came to ${money(l.total, cur)} this month. Batching them or setting a weekly cap is usually easier than skipping each one.`,
    });
  }

  if (r.peakDay && r.peakDay.amount / r.expenses > 0.25) {
    tips.push({
      id: 'peak-day',
      tone: 'info',
      title: 'One day made up a quarter of the month',
      body: `${money(r.peakDay.amount, cur)} was spent on ${r.peakDay.date}. Large single days are usually planned purchases or bills; if it was neither, that is worth a look.`,
    });
  }

  const flexible = r.categories.filter((c) => c.share >= 0.05).slice(0, 3);
  if (flexible.length > 0 && r.savingsRate !== null && r.savingsRate < HEALTHY_SAVINGS_RATE) {
    const freed = sum(flexible.map((c) => c.amount)) * TRIM_FRACTION;
    tips.push({
      id: 'trim-plan',
      tone: 'info',
      title: `A simple plan: trim ${pct(TRIM_FRACTION)} from your top categories`,
      body: `Cutting ${pct(TRIM_FRACTION)} from ${flexible.map((c) => c.name).join(', ')} would free about ${money(freed, cur)} a month, ${money(freed * 12, cur)} over a year.`,
    });
  }

  const order: Record<TipTone, number> = { warn: 0, info: 1, good: 2 };
  return tips.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, MAX_TIPS);
}
