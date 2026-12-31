create table if not exists public.desktop_registration_attempts (
  id bigserial primary key,
  ip_hash text not null,
  email_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists desktop_registration_attempts_ip_created_idx
  on public.desktop_registration_attempts (ip_hash, created_at desc);
create index if not exists desktop_registration_attempts_email_created_idx
  on public.desktop_registration_attempts (email_hash, created_at desc);

alter table public.desktop_registration_attempts enable row level security;
revoke all on table public.desktop_registration_attempts from public, anon, authenticated;
grant all on table public.desktop_registration_attempts to service_role;

create or replace function public.reserve_desktop_registration(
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
  if p_ip_hash is null or length(p_ip_hash) <> 64
     or p_email_hash is null or length(p_email_hash) <> 64 then
    return false;
  end if;

  delete from public.desktop_registration_attempts
    where created_at < now() - interval '24 hours';

  select count(*) into ip_attempts
    from public.desktop_registration_attempts
    where ip_hash = p_ip_hash and created_at > now() - interval '1 hour';

  select count(*) into email_attempts
    from public.desktop_registration_attempts
    where email_hash = p_email_hash and created_at > now() - interval '1 hour';

  if ip_attempts >= 5 or email_attempts >= 3 then
    return false;
  end if;

  insert into public.desktop_registration_attempts (ip_hash, email_hash)
    values (p_ip_hash, p_email_hash);
  return true;
end;
$$;

revoke all on function public.reserve_desktop_registration(text, text) from public, anon, authenticated;
grant execute on function public.reserve_desktop_registration(text, text) to service_role;
