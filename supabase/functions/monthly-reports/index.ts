import { createClient } from 'jsr:@supabase/supabase-js@2.112.3';
import { buildMonthlyReport, previousMonth, type MonthlyReport, type ReportInput } from '../../../src/lib/monthlyReport.ts';
import { buildSummaryPrompt, validateSummary, type SummaryNote } from '../../../src/lib/reportSummary.ts';
import { cairoDateString } from '../../../src/lib/dueDate.ts';
import { isActive } from '../../../src/lib/installments.ts';
import { sendPushNotification } from '../_shared/push.ts';

// Triggered on the 1st of each month by pg_cron/pg_net (see supabase/monthly-reports-cron.sql).
// The shared secret in X-Reminder-Secret is the auth, the same one the reminder functions use.
// Body (all optional, for testing): { month: 'YYYY-MM', dryRun: true }.

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// The written summary uses the same OpenRouter setup as the Ask assistant, on the premium model.
// Trimmed and de-quoted like ask-proxy does, since `supabase secrets set` often keeps stray quotes.
const OPENROUTER_API_KEY = (Deno.env.get('OPENROUTER_API_KEY') ?? '').trim().replace(/^["']+|["']+$/g, '').trim();
const SUMMARY_MODEL =
  Deno.env.get('OPENROUTER_PREMIUM_MODEL') ?? Deno.env.get('OPENROUTER_MODEL') ?? 'openai/gpt-4o-mini';
const SUMMARY_TIMEOUT_MS = 25_000;
const PAGE_SIZE = 1000;
const TIME_BUDGET_MS = 100_000;

/** Asks the model for the summary text; null on any failure so the report still ships without it. */
async function writeSummary(report: MonthlyReport, notes: SummaryNote[]): Promise<string | null> {
  if (!OPENROUTER_API_KEY) return null;
  try {
    const { system, user } = buildSummaryPrompt(report, notes);
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: SUMMARY_MODEL,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: 0.4,
        max_tokens: 300,
      }),
      signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error(`OpenRouter ${res.status} while writing a report summary`);
      return null;
    }
    const json = await res.json();
    // Anything that quotes a figure the report doesn't contain is dropped, never shown.
    return validateSummary(json?.choices?.[0]?.message?.content, report);
  } catch (e) {
    console.error('Report summary failed', e instanceof Error ? e.message : e);
    return null;
  }
}

function secretsMatch(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const expectedSecret = Deno.env.get('REMINDER_CRON_SECRET');
  if (!expectedSecret || !secretsMatch(req.headers.get('X-Reminder-Secret') ?? '', expectedSecret)) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  let body: { month?: string; dryRun?: boolean } = {};
  const raw = await req.text();
  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
  }
  if (body.month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.month)) {
    return jsonResponse({ error: 'month must be YYYY-MM' }, 400);
  }

  // Default: the month before the current Cairo-local month.
  const month = body.month ?? previousMonth(cairoDateString(new Date()).slice(0, 7));
  const prev = previousMonth(month);
  const dryRun = body.dryRun === true;
  const monthStart = `${month}-01`;
  let historyStart = month;
  for (let i = 0; i < 5; i++) historyStart = previousMonth(historyStart);
  historyStart = `${historyStart}-01`;
  const [y, m] = month.split('-').map(Number);
  const monthEnd = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const { data: subs, error: subsError } = await admin.from('subscriptions').select('user_id').eq('plan', 'premium');
  if (subsError) return jsonResponse({ error: subsError.message }, 500);

  const results: { userId: string; status: string }[] = [];

  // Edge functions have a wall-clock limit, and each summary can take a few seconds. Stop
  // starting new users before it, and report `partial`; the cron runs again shortly after and
  // skips everyone who already has a report, so the rest are picked up.
  const deadline = Date.now() + TIME_BUDGET_MS;
  let partial = false;

  for (const { user_id: userId } of subs ?? []) {
    if (Date.now() > deadline) {
      partial = true;
      break;
    }
    try {
      // The database's own premium rule (status, period end, grace) is the single source of truth.
      const { data: premium } = await admin.rpc('is_premium', { p_user: userId });
      if (premium !== true) {
        results.push({ userId, status: 'not-premium' });
        continue;
      }

      const { data: existing } = await admin
        .from('monthly_reports')
        .select('id')
        .eq('user_id', userId)
        .eq('month', monthStart)
        .maybeSingle();
      if (existing) {
        results.push({ userId, status: 'exists' });
        continue;
      }

      // Six months of history feed the "usual month" comparison, recurring charges and the trend.
      // PostgREST caps a response (1000 rows by default), so page until a short page comes back.
      const transactions: { type: 'expense' | 'income'; amount: number; category_id: string | null; date: string; note: string | null; card_id: string | null }[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data: page, error: pageError } = await admin
          .from('transactions')
          .select('type, amount, category_id, date, note, card_id')
          .eq('user_id', userId)
          .gte('date', historyStart)
          .lte('date', monthEnd)
          .order('date')
          .order('id')
          .range(from, from + PAGE_SIZE - 1);
        if (pageError) throw new Error(pageError.message);
        for (const t of page ?? []) transactions.push({ ...t, amount: Number(t.amount) });
        if (!page || page.length < PAGE_SIZE) break;
      }

      const [profile, cats, budgets, plans, previous] = await Promise.all([
        admin.from('profiles').select('currency, overall_budget').eq('id', userId).maybeSingle(),
        admin.from('categories').select('id, name, color').or(`user_id.is.null,user_id.eq.${userId}`),
        admin.from('budgets').select('category_id, amount').eq('user_id', userId),
        admin
          .from('installment_plans')
          .select('id, name, monthly_amount, months_total, first_due_date, paid_count, cash_price')
          .eq('user_id', userId),
        admin.from('monthly_reports').select('data').eq('user_id', userId).eq('month', `${prev}-01`).maybeSingle(),
      ]);

      if (!transactions.some((t) => t.date.startsWith(month))) {
        results.push({ userId, status: 'no-activity' });
        continue;
      }

      const input: ReportInput = {
        month,
        currency: profile.data?.currency ?? 'EGP',
        transactions,
        categories: cats.data ?? [],
        budgets: Object.fromEntries((budgets.data ?? []).map((b) => [b.category_id, Number(b.amount)])),
        overallBudget: profile.data?.overall_budget ? Number(profile.data.overall_budget) : null,
        installmentMonthly: (plans.data ?? [])
          .filter((p) => isActive(p))
          .reduce((s, p) => s + Number(p.monthly_amount), 0),
        previousReport: (previous.data?.data as MonthlyReport | undefined) ?? null,
      };
      const report = buildMonthlyReport(input);

      // The model sees this user's own figures and their larger expenses' notes (the user chose
      // to include notes for more personal advice); nothing about any other user.
      const categoryName = new Map((cats.data ?? []).map((c) => [c.id, c.name]));
      const notes: SummaryNote[] = transactions
        .filter((t) => t.type === 'expense' && t.date.startsWith(month) && t.note?.trim())
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 12)
        .map((t) => ({
          note: (t.note as string).trim().slice(0, 60),
          category: categoryName.get(t.category_id ?? '') ?? 'Other',
          amount: t.amount,
        }));
      if (!dryRun) report.summary = await writeSummary(report, notes);

      if (dryRun) {
        results.push({ userId, status: 'would-create' });
        continue;
      }

      // The unique (user_id, month) key makes a concurrent or repeated run harmless.
      const { error: insertError } = await admin
        .from('monthly_reports')
        .insert({ user_id: userId, month: monthStart, data: report });
      if (insertError) {
        results.push({ userId, status: insertError.code === '23505' ? 'exists' : `error: ${insertError.message}` });
        continue;
      }

      const { data: pushSubs } = await admin
        .from('push_subscriptions')
        .select('endpoint, p256dh, auth')
        .eq('user_id', userId);
      if (pushSubs && pushSubs.length > 0) {
        // No amounts: this text shows on the lock screen.
        await sendPushNotification(admin, pushSubs, {
          title: 'Your monthly report is ready',
          body: 'See how last month went and tips for the next.',
          url: `/reports/${month}`,
        });
      }
      results.push({ userId, status: 'created' });
    } catch (e) {
      // One user's failure must not stop everyone else's report.
      results.push({ userId, status: `error: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  return jsonResponse({ month, dryRun, partial, results });
});
