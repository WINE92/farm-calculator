create extension if not exists pgcrypto;

create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  installation_id uuid not null unique,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  platform text check (platform in ('ios', 'android', 'desktop')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.remote_reminders (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.push_devices(id) on delete cascade,
  timeline_id text not null check (timeline_id in ('real', 'plant')),
  event_id text not null,
  crop_name text not null,
  action text not null,
  target_time timestamptz not null,
  lead_minutes smallint not null check (lead_minutes between 0 and 10),
  notify_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'acknowledged', 'cancelled', 'expired')),
  locked_at timestamptz,
  sent_at timestamptz,
  failure_count smallint not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index remote_reminders_due_idx on public.remote_reminders (notify_at)
where status = 'scheduled';

alter table public.push_devices enable row level security;
alter table public.remote_reminders enable row level security;

create or replace function public.claim_due_reminders(batch_size integer default 100)
returns setof public.remote_reminders
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.remote_reminders reminder
  set locked_at = now(), updated_at = now()
  where reminder.id in (
    select candidate.id
    from public.remote_reminders candidate
    where candidate.status = 'scheduled'
      and candidate.notify_at <= now()
      and (candidate.locked_at is null or candidate.locked_at < now() - interval '5 minutes')
    order by candidate.notify_at
    for update skip locked
    limit greatest(1, least(batch_size, 500))
  )
  returning reminder.*;
end;
$$;

revoke all on function public.claim_due_reminders(integer) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(integer) to service_role;
