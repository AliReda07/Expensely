import { describe, expect, it } from 'vitest';
import { buildMonthlyReport, previousMonth, type ReportInput } from './monthlyReport';

const food = { id: 'food', name: 'Food', color: '#f00' };
const fun = { id: 'fun', name: 'Fun', color: '#0f0' };

function input(over: Partial<ReportInput> = {}): ReportInput {
  return {
    month: '2026-11',
    currency: 'EGP',
    categories: [food, fun],
    budgets: {},
    overallBudget: null,
    installmentMonthly: 0,
    transactions: [],
    ...over,
  };
}

describe('previousMonth', () => {
  it('wraps over the year boundary', () => {
    expect(previousMonth('2026-01')).toBe('2025-12');
    expect(previousMonth('2026-11')).toBe('2026-10');
  });
});

describe('buildMonthlyReport', () => {
  it('totals the month and ignores other months', () => {
    const r = buildMonthlyReport(
      input({
        transactions: [
          { type: 'income', amount: 10000, category_id: null, date: '2026-11-01' },
          { type: 'expense', amount: 400, category_id: 'food', date: '2026-11-03' },
          { type: 'expense', amount: 100, category_id: 'fun', date: '2026-11-04' },
          { type: 'expense', amount: 999, category_id: 'fun', date: '2026-09-04' },
        ],
      }),
    );
    expect(r.income).toBe(10000);
    expect(r.expenses).toBe(500);
    expect(r.net).toBe(9500);
    expect(r.savingsRate).toBeCloseTo(0.95);
    expect(r.categories.map((c) => c.name)).toEqual(['Food', 'Fun']);
    expect(r.categories[0].share).toBeCloseTo(0.8);
  });

  it('flags a category that went over its budget and one that rose sharply', () => {
    const r = buildMonthlyReport(
      input({
        budgets: { food: 300 },
        transactions: [
          { type: 'income', amount: 5000, category_id: null, date: '2026-11-01' },
          { type: 'expense', amount: 400, category_id: 'food', date: '2026-11-03' },
          { type: 'expense', amount: 200, category_id: 'food', date: '2026-10-03' },
        ],
      }),
    );
    const ids = r.tips.map((t) => t.id);
    expect(ids).toContain('budget-Food');
    expect(ids).toContain('rise-Food');
    expect(r.categories[0].change).toBeCloseTo(1);
  });

  it('warns about a deficit before anything else', () => {
    const r = buildMonthlyReport(
      input({
        transactions: [
          { type: 'income', amount: 1000, category_id: null, date: '2026-11-01' },
          { type: 'expense', amount: 1500, category_id: 'food', date: '2026-11-03' },
        ],
      }),
    );
    expect(r.tips.some((t) => t.id === 'deficit')).toBe(true);
    expect(r.tips[0].tone).toBe('warn');
  });

  it('flags installments that eat too much income', () => {
    const r = buildMonthlyReport(
      input({
        installmentMonthly: 4000,
        transactions: [
          { type: 'income', amount: 10000, category_id: null, date: '2026-11-01' },
          { type: 'expense', amount: 100, category_id: 'food', date: '2026-11-03' },
        ],
      }),
    );
    expect(r.tips.some((t) => t.id === 'installments-heavy')).toBe(true);
  });

  it('copes with an empty month', () => {
    const r = buildMonthlyReport(input());
    expect(r.expenses).toBe(0);
    expect(r.savingsRate).toBeNull();
    expect(r.tips.map((t) => t.id)).toEqual(['no-spending']);
  });
});

describe('deeper analysis', () => {
  const tx = (type: 'expense' | 'income', amount: number, category_id: string | null, date: string, note?: string) => ({
    type,
    amount,
    category_id,
    date,
    note,
  });

  it('compares against the usual month, not just last month', () => {
    const r = buildMonthlyReport(
      input({
        transactions: [
          tx('income', 5000, null, '2026-11-01'),
          tx('expense', 500, 'food', '2026-11-03'),
          tx('expense', 100, 'food', '2026-10-03'), // an unusually quiet month...
          tx('expense', 500, 'food', '2026-09-03'),
          tx('expense', 500, 'food', '2026-08-03'),
        ],
      }),
    );
    const line = r.categories[0];
    expect(line.change).toBeCloseTo(4); // +400% vs last month
    expect(line.typical).toBeCloseTo(366.67, 1);
    expect(line.vsTypical).toBeCloseTo(0.36, 1); // but only +36% vs usual
  });

  it('finds recurring charges and small-purchase leaks', () => {
    const txs = [
      tx('income', 20000, null, '2026-11-01'),
      ...['2026-09', '2026-10', '2026-11'].map((m) => tx('expense', 599, 'fun', `${m}-05`, 'Netflix + Spotify')),
      ...Array.from({ length: 12 }, (_, i) => tx('expense', 40, 'food', `2026-11-${String(i + 6).padStart(2, '0')}`, 'coffee')),
    ];
    const r = buildMonthlyReport(input({ transactions: txs }));
    expect(r.recurring?.[0]).toMatchObject({ name: 'Netflix + Spotify', amount: 599, months: 3, yearly: 7188 });
    expect(r.leaks?.[0].category).toBe('Food');
    expect(r.leaks?.[0].count).toBe(12);
  });

  it('scores health higher for a saver than for someone in deficit', () => {
    const saver = buildMonthlyReport(
      input({ transactions: [tx('income', 10000, null, '2026-11-01'), tx('expense', 2000, 'food', '2026-11-02')] }),
    );
    const spender = buildMonthlyReport(
      input({ transactions: [tx('income', 1000, null, '2026-11-01'), tx('expense', 2000, 'food', '2026-11-02')] }),
    );
    expect(saver.health!.score).toBeGreaterThan(spender.health!.score);
    expect(saver.health!.score).toBeLessThanOrEqual(100);
    expect(spender.health!.score).toBeGreaterThanOrEqual(0);
  });

  it('plans next month: trims flexible categories, never bills, to reach the savings target', () => {
    const bills = { id: 'bills', name: 'Bills', color: '#00f' };
    const r = buildMonthlyReport(
      input({
        categories: [food, fun, bills],
        installmentMonthly: 1000,
        transactions: [
          tx('income', 10000, null, '2026-11-01'),
          tx('expense', 3000, 'food', '2026-11-02'),
          tx('expense', 3000, 'fun', '2026-11-03'),
          tx('expense', 2000, 'bills', '2026-11-04'),
        ],
      }),
    );
    const plan = r.plan!;
    expect(plan.freeToSpend).toBe(7000); // 10000 - 1000 installments - 2000 savings target
    const byName = Object.fromEntries(plan.suggestedBudgets.map((s) => [s.name, s]));
    expect(byName.Bills.suggested).toBe(2000);
    expect(byName.Bills.trimmed).toBe(false);
    expect(byName.Food.suggested).toBeLessThan(3000);
    expect(byName.Food.trimmed).toBe(true);
    expect(plan.projectedSavings).toBeGreaterThan(0);
  });

  it('follows up on last month\'s advice and carries the score forward', () => {
    const lastMonth = buildMonthlyReport(
      input({
        month: '2026-10',
        transactions: [
          tx('income', 10000, null, '2026-10-01'),
          tx('expense', 5000, 'food', '2026-10-02'),
          tx('expense', 4000, 'fun', '2026-10-03'),
        ],
      }),
    );
    const thisMonth = buildMonthlyReport(
      input({
        previousReport: lastMonth,
        transactions: [
          tx('income', 10000, null, '2026-11-01'),
          tx('expense', 3000, 'food', '2026-11-02'),
          tx('expense', 3000, 'fun', '2026-11-03'),
          tx('expense', 5000, 'food', '2026-10-02'),
          tx('expense', 4000, 'fun', '2026-10-03'),
        ],
      }),
    );
    const food = thisMonth.followUp?.find((f) => f.name === 'Food');
    expect(food).toBeDefined();
    expect(food!.change).toBeCloseTo(-0.4);
    expect(thisMonth.health!.previousScore).toBe(lastMonth.health!.score);
  });
});
