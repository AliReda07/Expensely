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
