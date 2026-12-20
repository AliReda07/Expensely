import { describe, expect, it } from 'vitest';
import { paceNotificationText, paceWarnings } from './pace';

const base = {
  day: 15,
  daysInMonth: 30,
  spentByCategory: {} as Record<string, number>,
  budgetByCategory: {} as Record<string, number>,
  totalSpent: 0,
  overallBudget: null as number | null,
};

describe('paceWarnings', () => {
  it('projects linearly and flags a category heading over its limit', () => {
    const w = paceWarnings({ ...base, spentByCategory: { Food: 900 }, budgetByCategory: { Food: 1500 } });
    expect(w).toEqual([{ name: 'Food', spent: 900, projected: 1800, limit: 1500 }]);
  });

  it('stays quiet within tolerance or under the limit', () => {
    const w = paceWarnings({ ...base, spentByCategory: { Food: 740 }, budgetByCategory: { Food: 1500 } });
    expect(w).toEqual([]);
  });

  it('checks the overall budget too and ranks the worst first', () => {
    const w = paceWarnings({
      ...base,
      totalSpent: 9000,
      overallBudget: 12000,
      spentByCategory: { Food: 900 },
      budgetByCategory: { Food: 1500 },
    });
    expect(w.map((x) => x.name)).toEqual(['Overall', 'Food']);
  });

  it('does not project from the first few days of the month', () => {
    const w = paceWarnings({ ...base, day: 3, spentByCategory: { Food: 900 }, budgetByCategory: { Food: 1500 } });
    expect(w).toEqual([]);
  });
});

describe('paceNotificationText', () => {
  it('names categories but never amounts', () => {
    const t = paceNotificationText([
      { name: 'Food', spent: 900, projected: 1800, limit: 1500 },
      { name: 'Overall', spent: 9000, projected: 18000, limit: 12000 },
      { name: 'Fun', spent: 1, projected: 99, limit: 10 },
    ]);
    expect(t.body).toContain('Food and your monthly budget and 1 more');
    expect(t.body).not.toMatch(/\d{2,}|EGP/);
  });
});
