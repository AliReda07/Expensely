import { createClient } from 'jsr:@supabase/supabase-js@2.112.3';
import { paceNotificationText, paceWarnings } from '../../../src/lib/pace.ts';
import { cairoDateString } from '../../../src/lib/dueDate.ts';
import { sendPushNotification } from '../_shared/push.ts';

// Triggered mid-month by pg_cron/pg_net (see supabase/monthly-pace-cron.sql). Warns premium
// users who are on pace to overspend a budget. Same shared-secret auth as the other cron
// functions. Body (optional, for testing): { date: 'YYYY-MM-DD', dryRun: true }.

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

  let body: { date?: string; dryRun?: boolean } = {};
  const raw = await req.text();
  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
  }
  if (body.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    return jsonResponse({ error: 'date must be YYYY-MM-DD' }, 400);
  }

  const today = body.date ?? cairoDateString(new Date());
  const dryRun = body.dryRun === true;
  const month = today.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = Number(today.slice(8, 10));

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const { data: subs, error: subsError } = await admin.from('subscriptions').select('user_id').eq('plan', 'premium');
  if (subsError) return jsonResponse({ error: subsError.message }, 500);

  const results: { userId: string; status: string }[] = [];

  for (const { user_id: userId } of subs ?? []) {
    try {
      const { data: premium } = await admin.rpc('is_premium', { p_user: userId });
      if (premium !== true) continue;

      const [profile, budgets, cats, txs] = await Promise.all([
        admin.from('profiles').select('overall_budget').eq('id', userId).maybeSingle(),
        admin.from('budgets').select('category_id, amount').eq('user_id', userId),
        admin.from('categories').select('id, name').or(`user_id.is.null,user_id.eq.${userId}`),
        admin
          .from('transactions')
          .select('amount, category_id')
          .eq('user_id', userId)
          .eq('type', 'expense')
          .gte('date', `${month}-01`)
          .lte('date', today)
          .limit(5000),
      ]);

      const nameById = new Map((cats.data ?? []).map((c) => [c.id, c.name]));
      const budgetByCategory: Record<string, number> = {};
      for (const b of budgets.data ?? []) {
        const name = nameById.get(b.category_id);
        if (name) budgetByCategory[name] = Number(b.amount);
      }
      const spentByCategory: Record<string, number> = {};
      let totalSpent = 0;
      for (const t of txs.data ?? []) {
        const name = nameById.get(t.category_id ?? '') ?? 'Other';
        spentByCategory[name] = (spentByCategory[name] ?? 0) + Number(t.amount);
        totalSpent += Number(t.amount);
      }

      const warnings = paceWarnings({
        day,
        daysInMonth,
        spentByCategory,
        budgetByCategory,
        totalSpent,
        overallBudget: profile.data?.overall_budget ? Number(profile.data.overall_budget) : null,
      });
      if (warnings.length === 0) continue;

      if (dryRun) {
        results.push({ userId, status: `would-warn: ${warnings.map((w) => w.name).join(', ')}` });
        continue;
      }

      // Insert-before-send: at most one pace notice per user per month, even if the job reruns.
      const { error: claimError } = await admin.from('pace_notices').insert({ user_id: userId, month: `${month}-01` });
      if (claimError) {
        results.push({ userId, status: claimError.code === '23505' ? 'already-sent' : `error: ${claimError.message}` });
        continue;
      }

      const { data: pushSubs } = await admin
        .from('push_subscriptions')
        .select('endpoint, p256dh, auth')
        .eq('user_id', userId);
      if (pushSubs && pushSubs.length > 0) {
        await sendPushNotification(admin, pushSubs, { ...paceNotificationText(warnings), url: '/' });
      }
      results.push({ userId, status: 'warned' });
    } catch (e) {
      results.push({ userId, status: `error: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  return jsonResponse({ date: today, dryRun, results });
});
