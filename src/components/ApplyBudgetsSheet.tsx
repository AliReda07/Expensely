import { useState } from 'react';
import { Sheet } from './Sheet';
import { useBudgets } from '../hooks/useBudgets';
import { formatCurrency } from '../lib/format';
import type { SuggestedBudget } from '../lib/monthlyReport';

/**
 * Shows the old and new limit for each suggested category and, on confirm, replaces the user's
 * budgets with the suggestions. Nothing is written until the user taps the button.
 */
export function ApplyBudgetsSheet({
  suggestions,
  currency,
  onClose,
  onApplied,
}: {
  suggestions: SuggestedBudget[];
  currency: string;
  onClose: () => void;
  onApplied: () => void;
}) {
  const { setBudget } = useBudgets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changes = suggestions.filter((s) => s.current !== s.suggested);

  const apply = async (close: () => void) => {
    setBusy(true);
    setError(null);
    for (const s of changes) {
      const { error: failed } = await setBudget(s.categoryId, s.suggested);
      if (failed) {
        setBusy(false);
        setError('Could not save every budget. Please try again.');
        return;
      }
    }
    setBusy(false);
    onApplied();
    close();
  };

  return (
    <Sheet onClose={onClose}>
      {(close) => (
        <>
          <h2 className="mb-1 text-base font-bold text-stone-900 dark:text-stone-100">Use these budgets?</h2>
          <p className="mb-4 text-sm text-stone-600 dark:text-stone-400">
            This replaces your current limits for these categories. You can change any of them later.
          </p>
          <ul className="mb-4 divide-y divide-stone-100 dark:divide-stone-700">
            {changes.map((s) => (
              <li key={s.categoryId} className="flex items-center justify-between py-2 text-sm">
                <span className="text-stone-800 dark:text-stone-100">{s.name}</span>
                <span className="text-stone-600 dark:text-stone-300">
                  {s.current ? `${formatCurrency(s.current, currency)} → ` : 'new → '}
                  <strong className="text-stone-900 dark:text-stone-100">{formatCurrency(s.suggested, currency)}</strong>
                </span>
              </li>
            ))}
          </ul>
          {error && <p className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={close}
              disabled={busy}
              className="flex-1 rounded-xl border border-stone-200 py-2.5 font-semibold text-stone-700 transition-transform active:scale-[0.98] dark:border-stone-600 dark:text-stone-200"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void apply(close)}
              disabled={busy || changes.length === 0}
              className="flex-1 rounded-xl bg-brand py-2.5 font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              {busy ? 'Saving…' : 'Apply budgets'}
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}
