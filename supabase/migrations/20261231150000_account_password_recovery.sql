-- Store recovery factors separately from user-visible auth metadata.
create table if not exists public.account_recovery_factors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_name_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.account_recovery_factors enable row level security;
revoke all on public.account_recovery_factors from public, anon, authenticated;
grant all on public.account_recovery_factors to service_role;

create table if not exists public.password_recovery_attempts (
  id bigserial primary key,
  ip_hash text not null,
  email_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists password_recovery_attempts_ip_created_idx
  on public.password_recovery_attempts (ip_hash, created_at desc);
create index if not exists password_recovery_attempts_email_created_idx
  on public.password_recovery_attempts (email_hash, created_at desc);
alter table public.password_recovery_attempts enable row level security;
revoke all on public.password_recovery_attempts from public, anon, authenticated;
grant all on public.password_recovery_attempts to service_role;

create or replace function public.reserve_password_recovery_attempt(
  p_ip_hash text,
  p_email_hash text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  ip_attempts integer;
  email_attempts integer;
begin
  -- Serialize recovery reservations so parallel requests cannot race past limits.
  perform pg_advisory_xact_lock(hashtextextended('rayanaqua-password-recovery-rate-limit', 0));
  if p_ip_hash is null or length(p_ip_hash) <> 64
     or p_email_hash is null or length(p_email_hash) <> 64 then
    return false;
  end if;
  delete from public.password_recovery_attempts
    where created_at < now() - interval '24 hours';
  select count(*) into ip_attempts
    from public.password_recovery_attempts
    where ip_hash = p_ip_hash and created_at > now() - interval '1 hour';
  select count(*) into email_attempts
    from public.password_recovery_attempts
    where email_hash = p_email_hash and created_at > now() - interval '1 hour';
  if ip_attempts >= 10 or email_attempts >= 5 then
    return false;
  end if;
  insert into public.password_recovery_attempts (ip_hash, email_hash)
    values (p_ip_hash, p_email_hash);
  return true;
end;
$$;
revoke all on function public.reserve_password_recovery_attempt(text, text) from public, anon, authenticated;
grant execute on function public.reserve_password_recovery_attempt(text, text) to service_role;

create or replace function public.get_account_recovery_factor(p_email text)
returns table(user_id uuid, last_name_hash text)
language sql
security definer
set search_path = public, auth
as $$
  select u.id, f.last_name_hash
  from auth.users u
  join public.account_recovery_factors f on f.user_id = u.id
  where lower(u.email) = lower(trim(p_email))
  limit 1;
$$;
revoke all on function public.get_account_recovery_factor(text) from public, anon, authenticated;
grant execute on function public.get_account_recovery_factor(text) to service_role;
