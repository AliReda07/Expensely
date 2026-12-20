import { createClient } from 'jsr:@supabase/supabase-js@2.112.3';
import { buildMonthlyReport, previousMonth, type ReportInput } from '../../../src/lib/monthlyReport.ts';
import { cairoDateString } from '../../../src/lib/dueDate.ts';
import { isActive } from '../../../src/lib/installments.ts';
import { sendPushNotification } from '../_shared/push.ts';

// Triggered on the 1st of each month by pg_cron/pg_net (see supabase/monthly-reports-cron.sql).
// The shared secret in X-Reminder-Secret is the auth, the same one the reminder functions use.
// Body (all optional, for testing): { month: 'YYYY-MM', dryRun: true }.

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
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
  const [y, m] = month.split('-').map(Number);
  const monthEnd = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const { data: subs, error: subsError } = await admin.from('subscriptions').select('user_id').eq('plan', 'premium');
  if (subsError) return jsonResponse({ error: subsError.message }, 500);

  const results: { userId: string; status: string }[] = [];

  for (const { user_id: userId } of subs ?? []) {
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

      const [profile, txs, cats, budgets, plans] = await Promise.all([
        admin.from('profiles').select('currency, overall_budget').eq('id', userId).maybeSingle(),
        admin
          .from('transactions')
          .select('type, amount, category_id, date')
          .eq('user_id', userId)
          .gte('date', `${prev}-01`)
          .lte('date', monthEnd),
        admin.from('categories').select('id, name, color').or(`user_id.is.null,user_id.eq.${userId}`),
        admin.from('budgets').select('category_id, amount').eq('user_id', userId),
        admin
          .from('installment_plans')
          .select('id, name, monthly_amount, months_total, first_due_date, paid_count, cash_price')
          .eq('user_id', userId),
      ]);

      const transactions = (txs.data ?? []).map((t) => ({ ...t, amount: Number(t.amount) }));
      if (!transactions.some((t) => (t.date as string).startsWith(month))) {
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
      };
      const report = buildMonthlyReport(input);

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

  return jsonResponse({ month, dryRun, results });
});
