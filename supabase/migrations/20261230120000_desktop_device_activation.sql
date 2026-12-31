-- Per-device activation tickets and revocation state for RayanAqua Tool.
create table if not exists public.desktop_activation_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ticket_hash text not null unique,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists desktop_activation_tickets_user_idx on public.desktop_activation_tickets(user_id, created_at desc);
create table if not exists public.desktop_devices (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_secret_hash text not null,
  status text not null default 'active' check (status in ('active','revoked')),
  revoked_at timestamptz,
  revoke_reason text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique(user_id, id)
);
create index if not exists desktop_devices_user_status_idx on public.desktop_devices(user_id, status);
alter table public.desktop_activation_tickets enable row level security;
alter table public.desktop_devices enable row level security;
revoke all on public.desktop_activation_tickets from public, anon, authenticated;
revoke all on public.desktop_devices from public, anon, authenticated;
grant all on public.desktop_activation_tickets to service_role;
grant all on public.desktop_devices to service_role;
