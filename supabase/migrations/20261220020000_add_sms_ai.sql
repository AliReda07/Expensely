-- AI fallback for SMS parsing (premium, opt-in).
--
-- sms_ai_enabled is a consent switch the user flips themselves, so it lives on `profiles`
-- (self-updatable) -- unlike a plan flag, flipping it gains nothing: the sms-webhook still
-- requires is_premium() on every message and enforces the daily cap below.

alter table public.profiles add column sms_ai_enabled boolean not null default false;

-- Messages sent to the model per day, counted next to the Ask assistant's usage.
alter table public.ai_usage add column sms_count integer not null default 0 check (sms_count >= 0);

-- Atomically takes one unit of today's SMS-AI allowance; false once the cap is reached. Only
-- the service role (the edge function) may call it, so a user can't reset or read their way
-- around the cap.
create function public.consume_sms_ai(p_user uuid, p_daily_cap integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Africa/Cairo')::date;
  used integer;
begin
  insert into public.ai_usage (user_id, day, count) values (p_user, today, 0)
    on conflict (user_id, day) do nothing;
  select sms_count into used from public.ai_usage where user_id = p_user and day = today for update;
  if used >= p_daily_cap then
    return false;
  end if;
  update public.ai_usage set sms_count = sms_count + 1 where user_id = p_user and day = today;
  return true;
end;
$$;

-- Gives the unit back when the model call itself failed, so an outage isn't billed to the user.
create function public.refund_sms_ai(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_usage
    set sms_count = greatest(sms_count - 1, 0)
    where user_id = p_user and day = (now() at time zone 'Africa/Cairo')::date;
$$;

revoke execute on function public.consume_sms_ai(uuid, integer) from public, anon, authenticated;
revoke execute on function public.refund_sms_ai(uuid) from public, anon, authenticated;
grant execute on function public.consume_sms_ai(uuid, integer) to service_role;
grant execute on function public.refund_sms_ai(uuid) to service_role;
