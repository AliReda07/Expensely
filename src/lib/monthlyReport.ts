/**
 * Builds a premium user's monthly report: where the money went, how the month compares with
 * the one before, and concrete tips for spending better. Pure and dependency-free so the
 * same code runs in the monthly-reports edge function (which stores the result) and in tests.
 *
 * The tips are rule-based on purpose: they are free to run for every premium user each month,
 * deterministic (the same numbers always give the same advice), and never invent figures.
 */

export interface ReportTransaction {
  type: 'expense' | 'income';
  amount: number;
  category_id: string | null;
  /** YYYY-MM-DD */
  date: string;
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
  /** Transactions of `month` and of the month before it (anything else is ignored). */
  transactions: ReportTransaction[];
  categories: ReportCategory[];
  /** category_id -> monthly limit. */
  budgets: Record<string, number>;
  overallBudget: number | null;
  /** What the user's active installment plans cost per month. */
  installmentMonthly: number;
}

export interface CategoryLine {
  name: string;
  color: string;
  amount: number;
  /** Share of the month's spending, 0-1. */
  share: number;
  /** Spending in the same category the month before. */
  previous: number;
  /** Fractional change vs the month before (0.25 = +25%); null when there was no spending before. */
  change: number | null;
  budget: number | null;
}

export type TipTone = 'warn' | 'info' | 'good';

export interface ReportTip {
  id: string;
  tone: TipTone;
  title: string;
  body: string;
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
}

const OTHER = 'Other';
/** A category must be at least this share of spending before a rise in it is worth flagging. */
const MIN_SHARE_FOR_CHANGE_TIP = 0.08;
const BIG_RISE = 0.25;
const TOP_SHARE_LIMIT = 0.4;
const HEALTHY_SAVINGS_RATE = 0.2;
const LOW_SAVINGS_RATE = 0.1;
const INSTALLMENT_INCOME_LIMIT = 0.3;
const TRIM_FRACTION = 0.1;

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

function spendByCategory(txs: ReportTransaction[], names: Map<string, ReportCategory>): Map<string, number> {
  const totals = new Map<string, number>();
  for (const t of txs) {
    if (t.type !== 'expense') continue;
    const key = (t.category_id && names.get(t.category_id)?.name) || OTHER;
    totals.set(key, (totals.get(key) ?? 0) + Number(t.amount));
  }
  return totals;
}

export function buildMonthlyReport(input: ReportInput): MonthlyReport {
  const { month, currency } = input;
  const prev = previousMonth(month);
  const categoryById = new Map(input.categories.map((c) => [c.id, c]));
  const current = input.transactions.filter((t) => t.date.startsWith(month));
  const before = input.transactions.filter((t) => t.date.startsWith(prev));

  const income = sum(current.filter((t) => t.type === 'income').map((t) => Number(t.amount)));
  const expenseTxs = current.filter((t) => t.type === 'expense');
  const expenses = sum(expenseTxs.map((t) => Number(t.amount)));
  const previousExpenses = sum(before.filter((t) => t.type === 'expense').map((t) => Number(t.amount)));

  const nowByName = spendByCategory(current, categoryById);
  const beforeByName = spendByCategory(before, categoryById);
  const budgetByName = new Map<string, number>();
  const colorByName = new Map<string, string>();
  for (const c of input.categories) {
    colorByName.set(c.name, c.color);
    const limit = input.budgets[c.id];
    if (limit) budgetByName.set(c.name, limit);
  }

  const categories: CategoryLine[] = [...nowByName.entries()]
    .map(([name, amount]) => {
      const previous = beforeByName.get(name) ?? 0;
      return {
        name,
        color: colorByName.get(name) ?? '#a8a29e',
        amount: round2(amount),
        share: expenses > 0 ? amount / expenses : 0,
        previous: round2(previous),
        change: previous > 0 ? (amount - previous) / previous : null,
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
    .map((t) => ({
      date: t.date,
      category: (t.category_id && categoryById.get(t.category_id)?.name) || OTHER,
      amount: round2(Number(t.amount)),
    }));

  const savingsRate = income > 0 ? (income - expenses) / income : null;
  const expenseChange = previousExpenses > 0 ? (expenses - previousExpenses) / previousExpenses : null;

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
    budget: input.overallBudget ? { limit: input.overallBudget, used: round2(expenses) } : null,
    installmentMonthly: input.installmentMonthly,
    tips: [],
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
    if (c.change !== null && c.change >= BIG_RISE && c.share >= MIN_SHARE_FOR_CHANGE_TIP) {
      tips.push({
        id: `rise-${c.name}`,
        tone: 'warn',
        title: `${c.name} is up ${pct(c.change)}`,
        body: `You spent ${money(c.amount, cur)} on ${c.name}, versus ${money(c.previous, cur)} last month. Check whether it was a one-off or a new habit.`,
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

  if (r.peakDay && r.expenses > 0 && r.peakDay.amount / r.expenses > 0.25) {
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
  return tips.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, 8);
}
