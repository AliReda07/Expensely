/**
 * Mid-month "on pace to overspend" check, used by the monthly-pace edge function. Projects each
 * budget linearly from the spending so far and flags those heading meaningfully over. Pure, so
 * the projection rules are testable without a database.
 */

export interface PaceInput {
  /** Day of the month, 1-based, and the month's length. */
  day: number;
  daysInMonth: number;
  /** Spending so far this month, by category name. */
  spentByCategory: Record<string, number>;
  /** Monthly limit by category name. */
  budgetByCategory: Record<string, number>;
  /** Total spending so far, with the overall monthly budget (null when none is set). */
  totalSpent: number;
  overallBudget: number | null;
}

export interface PaceWarning {
  name: string;
  spent: number;
  projected: number;
  limit: number;
}

/** A projection must beat the limit by this much before it is worth a notification. */
export const PACE_TOLERANCE = 0.05;
/** Too early in the month a projection is mostly noise (one big bill on the 2nd). */
export const MIN_DAY_FOR_PACE = 7;

function project(spent: number, day: number, daysInMonth: number): number {
  return (spent / day) * daysInMonth;
}

/** Categories (and the overall budget, named "Overall") heading over their limit, worst first. */
export function paceWarnings(input: PaceInput): PaceWarning[] {
  if (input.day < MIN_DAY_FOR_PACE) return [];
  const warnings: PaceWarning[] = [];

  const consider = (name: string, spent: number, limit: number) => {
    if (limit <= 0) return;
    const projected = project(spent, input.day, input.daysInMonth);
    if (projected > limit * (1 + PACE_TOLERANCE)) {
      warnings.push({ name, spent, projected: Math.round(projected), limit });
    }
  };

  if (input.overallBudget) consider('Overall', input.totalSpent, input.overallBudget);
  for (const [name, limit] of Object.entries(input.budgetByCategory)) {
    consider(name, input.spentByCategory[name] ?? 0, limit);
  }
  return warnings.sort((a, b) => b.projected / b.limit - a.projected / a.limit);
}

/** Lock-screen text: names only, never amounts. */
export function paceNotificationText(warnings: PaceWarning[]): { title: string; body: string } {
  const names = warnings.map((w) => (w.name === 'Overall' ? 'your monthly budget' : w.name));
  const shown = names.slice(0, 2).join(' and ');
  const more = names.length > 2 ? ` and ${names.length - 2} more` : '';
  return {
    title: "You're on pace to overspend",
    body: `At this rate you'll go over on ${shown}${more}. Open Expensely to see where to ease off.`,
  };
}
