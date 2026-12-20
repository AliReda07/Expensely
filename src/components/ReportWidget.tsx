import { FileText, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useMonthlyReports } from '../hooks/useMonthlyReports';
import { useReportPreview } from '../hooks/useReportPreview';
import { useSubscription } from '../hooks/useSubscription';
import { formatCurrency } from '../lib/format';

const WIDGET =
  'flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm shadow-stone-200/60 transition-transform active:scale-[0.99] dark:bg-stone-900 dark:shadow-black/40';

function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long' });
}

/** Home-page card: premium users get their latest report, free users a blurred taste of theirs. */
export function ReportWidget() {
  const { isPremium, loading } = useSubscription();
  if (loading) return null;
  return isPremium ? <LatestReport /> : <ReportTeaser />;
}

function LatestReport() {
  const { reports } = useMonthlyReports();
  const latest = reports[0];
  if (!latest) return null;
  // The most urgent thing to act on: the first tip (warnings sort first).
  const action = latest.tips[0];
  const score = latest.health?.score;
  const delta = latest.health?.previousScore == null || score == null ? null : score - latest.health.previousScore;

  return (
    <Link to={`/reports/${latest.month}`} className={WIDGET}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-500/10">
        <FileText size={18} className="text-indigo-600 dark:text-indigo-400" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-stone-800 dark:text-stone-100">
          {monthName(latest.month)} report
          {score != null && (
            <span className="ml-2 text-xs font-medium text-stone-500 dark:text-stone-400">
              health {score}
              {delta ? ` (${delta > 0 ? '+' : ''}${delta})` : ''}
            </span>
          )}
        </span>
        <span className="block truncate text-xs text-stone-600 dark:text-stone-400">
          {action ? action.title : `Spent ${formatCurrency(latest.expenses, latest.currency)}`}
        </span>
      </span>
    </Link>
  );
}

function ReportTeaser() {
  const { report } = useReportPreview();
  if (!report) return null;
  return (
    <Link to="/reports" className={WIDGET}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-500/10">
        <Lock size={17} className="text-indigo-600 dark:text-indigo-400" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-stone-800 dark:text-stone-100">
          Your {monthName(report.month)} report
        </span>
        <span className="block truncate text-xs text-stone-600 dark:text-stone-400">
          Health score <span className="blur-sm">{report.health?.score ?? 72}</span> · {report.tips.length} tips ·{' '}
          <span className="blur-sm">{formatCurrency(report.expenses, report.currency)}</span> spent. Unlock with Premium.
        </span>
      </span>
    </Link>
  );
}
