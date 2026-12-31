-- Replace fixed last-name recovery with a customer-selected security question.
alter table public.account_recovery_factors
  alter column last_name_hash drop not null,
  add column if not exists question_id text,
  add column if not exists answer_hash text;
alter table public.account_recovery_factors
  add constraint account_recovery_question_id_check
  check (question_id is null or question_id in ('first_school','first_pet','birth_city','childhood_friend','favourite_teacher'));
alter table public.account_recovery_factors
  add constraint account_recovery_answer_hash_check
  check (answer_hash is null or answer_hash ~ '^[0-9a-f]{64}$');
drop function if exists public.get_account_recovery_factor(text);
create function public.get_account_recovery_factor(p_email text)
returns table(user_id uuid, question_id text, answer_hash text)
language sql security definer set search_path = public, auth
as $$
  select u.id, f.question_id, f.answer_hash
  from auth.users u join public.account_recovery_factors f on f.user_id = u.id
  where lower(u.email) = lower(trim(p_email)) limit 1;
$$;
revoke all on function public.get_account_recovery_factor(text) from public, anon, authenticated;
grant execute on function public.get_account_recovery_factor(text) to service_role;
