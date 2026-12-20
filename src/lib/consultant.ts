/**
 * Pure helpers behind the premium financial consultant in the ask-proxy edge function:
 * the what-if calculators (so the model never does arithmetic itself), conversation-history
 * sanitising, the "did the user just say yes?" gate for changes, and a check that a reply only
 * quotes figures that came from the user's data. Dependency-free so the same code runs in the
 * function (Deno) and in tests.
 */

export const MAX_HISTORY_TURNS = 12;
export const MAX_USER_TURN_CHARS = 1500;
export const MAX_ASSISTANT_TURN_CHARS = 2500;

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * The prior conversation the client sends. It is untrusted, so only plain user/assistant text
 * survives: no system or tool roles (which would let a client smuggle instructions in as the
 * system), no non-strings, bounded length and count, and it always starts on a user turn.
 */
export function sanitizeHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: ChatTurn[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { role, content } = item as { role?: unknown; content?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') continue;
    const text = content.trim();
    if (!text) continue;
    turns.push({ role, content: text.slice(0, role === 'user' ? MAX_USER_TURN_CHARS : MAX_ASSISTANT_TURN_CHARS) });
  }
  const recent = turns.slice(-MAX_HISTORY_TURNS);
  while (recent.length > 0 && recent[0].role !== 'user') recent.shift();
  return recent;
}

const YES = '(?:yes|yeah|yep|yup|y|ok|okay|sure|confirm|confirmed|do it|go ahead|apply it|apply|sounds good|ايوه|أيوه|ايوا|نعم|تمام|اكد|أكد|موافق|ماشي)';
const FILLER = '(?:please|do it|go ahead|confirm|thanks|thank you|sure|yes|ok|okay)';
// The whole message must be a yes (plus polite filler): "yes but make it 2000" is a change of plan.
const AFFIRMATIVE = new RegExp(`^\\s*${YES}(?:[\\s,.!]+${FILLER})*[\\s.!]*$`, 'i');

/**
 * True when the message is a plain "yes" to a question the assistant just asked. Changes to
 * budgets and installment plans only go through in such a turn, so the model can propose one
 * but never carry it out on its own initiative or from text hidden in a note or a receipt.
 */
export function isConfirmation(message: string, history: ChatTurn[]): boolean {
  if (history.length === 0 || history[history.length - 1].role !== 'assistant') return false;
  return message.length <= 80 && AFFIRMATIVE.test(message);
}

// ---------- what-if calculators ----------

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface SavingsGoalResult {
  neededPerMonth: number;
  /** How much more per month than the user currently saves; 0 when already on track. */
  extraPerMonth: number;
  onTrack: boolean;
}

/** What it takes to reach `target` in `months`, against what the user saves per month now. */
export function savingsGoal(target: number, months: number, currentMonthlySavings: number): SavingsGoalResult {
  const neededPerMonth = target / months;
  const extra = Math.max(0, neededPerMonth - Math.max(0, currentMonthlySavings));
  return { neededPerMonth: round2(neededPerMonth), extraPerMonth: round2(extra), onTrack: extra === 0 };
}

export interface PurchaseImpact {
  /** Room left in this month's overall budget after the purchase; null without a budget. */
  budgetLeftAfter: number | null;
  overBudgetBy: number | null;
  /** How many months of the user's projected savings the price equals; null without savings. */
  monthsOfSavings: number | null;
}

export function purchaseImpact(
  price: number,
  spentThisMonth: number,
  overallBudget: number | null,
  monthlySavings: number | null,
): PurchaseImpact {
  const left = overallBudget === null ? null : overallBudget - spentThisMonth - price;
  return {
    budgetLeftAfter: left === null ? null : round2(Math.max(0, left)),
    overBudgetBy: left !== null && left < 0 ? round2(-left) : null,
    monthsOfSavings: monthlySavings && monthlySavings > 0 ? round2(price / monthlySavings) : null,
  };
}

export function trimCategory(monthlySpend: number, percent: number): { perMonth: number; perYear: number } {
  const perMonth = monthlySpend * (percent / 100);
  return { perMonth: round2(perMonth), perYear: round2(perMonth * 12) };
}

/** Straight-line projection of this month's total from the spending so far. */
export function projectMonthEnd(spent: number, day: number, daysInMonth: number): number {
  return round2((spent / Math.max(1, day)) * daysInMonth);
}

// ---------- figure check ----------

/** Every number written in `text`, thousands separators removed. */
export function numbersIn(text: string): number[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((raw) => Number(raw.replace(/,/g, ''))).filter(Number.isFinite);
}

/**
 * Numbers in `reply` that don't appear in `sourceText` (the figures the model was given: the
 * snapshot, tool results, and what the user and assistant already said). A number matches within
 * 1%, or as a percentage of a fraction; counts up to 31 and four-digit years are always fine.
 */
export function unknownFigures(reply: string, sourceText: string): number[] {
  const known = numbersIn(sourceText).flatMap((n) => (n > 0 && n <= 5 ? [n, n * 100] : [n]));
  const unknown: number[] = [];
  for (const n of numbersIn(reply)) {
    if (n <= 31 || (n >= 2000 && n <= 2100)) continue;
    if (!known.some((k) => Math.abs(k - n) <= Math.max(1, Math.abs(k) * 0.01))) unknown.push(n);
  }
  return [...new Set(unknown)];
}
