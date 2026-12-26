-- Issue #810: somebody signs up with an address that already has an account. Supabase then sends nothing and the screen says the same either way,
-- so the owner of the address waits for an email that never comes. The app now emails them that the account exists. This function decides whether to:
-- only a confirmed account, and at most one email per person in 12 hours, so the form cannot be used to flood somebody. Server only: its answer
-- says whether an address has an account. No address is stored.
create table identity.existing_account_notices (
  user_id uuid primary key references auth.users (id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table identity.existing_account_notices enable row level security; -- no policies: only the definer function below uses it
revoke all on identity.existing_account_notices from public, anon, authenticated;
grant all on identity.existing_account_notices to service_role;

-- True when the email should go out now; taking the turn and answering are one step, so two requests at once send one email.
create function public.claim_existing_account_notice(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  select u.id into v_user from auth.users u where u.email = lower(btrim(coalesce(p_email, ''))) and u.email_confirmed_at is not null limit 1;
  if v_user is null then return false; end if;
  insert into identity.existing_account_notices as n (user_id) values (v_user)
    on conflict (user_id) do update set sent_at = now() where n.sent_at < now() - interval '12 hours';
  return found;
end $$;
revoke all on function public.claim_existing_account_notice(text) from public, anon, authenticated;
grant execute on function public.claim_existing_account_notice(text) to service_role;
