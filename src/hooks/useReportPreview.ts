import { useMemo } from 'react';
import { useProfile } from './useProfile';
import { useCategories } from './useCategories';
import { useBudgets } from './useBudgets';
import { useInstallments } from './useInstallments';
import { useTransactions } from './useTransactions';
import { isActive } from '../lib/installments';
import { buildMonthlyReport, previousMonth, type MonthlyReport } from '../lib/monthlyReport';
import { monthKey, monthRange } from '../lib/format';

/**
 * Last month's report, built on this device from the user's own data. Free accounts see it
 * blurred as a taste of Premium; it is never stored and carries no AI summary. The real,
 * stored reports (with the summary and follow-up) come from useMonthlyReports.
 */
export function useReportPreview(): { report: MonthlyReport | null; loading: boolean } {
  const { profile } = useProfile();
  const { categories } = useCategories();
  const { budgets } = useBudgets();
  const { plans } = useInstallments();

  const lastMonth = previousMonth(monthKey(new Date()));
  const [y, m] = lastMonth.split('-').map(Number);
  let first = lastMonth;
  for (let i = 0; i < 5; i++) first = previousMonth(first);
  const { transactions, loading } = useTransactions(categories, {
    start: `${first}-01`,
    end: monthRange(new Date(y, m - 1, 1)).end,
  });

  const report = useMemo(() => {
    if (loading || !transactions.some((t) => t.date.startsWith(lastMonth))) return null;
    return buildMonthlyReport({
      month: lastMonth,
      currency: profile?.currency ?? 'EGP',
      transactions: transactions.map((t) => ({
        type: t.type,
        amount: Number(t.amount),
        category_id: t.category_id,
        date: t.date,
        note: t.note,
        card_id: t.card_id,
      })),
      categories: categories.map((c) => ({ id: c.id, name: c.name, color: c.color })),
      budgets: Object.fromEntries(budgets.map((b) => [b.category_id, Number(b.amount)])),
      overallBudget: profile?.overall_budget ? Number(profile.overall_budget) : null,
      installmentMonthly: plans.filter(isActive).reduce((s, p) => s + Number(p.monthly_amount), 0),
    });
  }, [loading, transactions, lastMonth, profile, categories, budgets, plans]);

  return { report, loading };
}
