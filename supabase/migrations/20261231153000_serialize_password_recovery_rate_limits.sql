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
