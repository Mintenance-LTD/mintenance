-- Explicit rollout state, independent of the strict guard. No changes to
-- auth.users, the write trigger, verifier table or existing password hashes.
alter table password_guard.policy
  add column compatibility boolean not null default false,
  add constraint password_modes_exclusive check (not (enforced and compatibility));

create function public.password_write_mode()
returns text language sql stable security definer set search_path = '' as $$
  select case
    when public.password_guard_ready() then 'strict'
    when exists(select from password_guard.policy
                where singleton and compatibility and not enforced)
      and not exists(select from password_guard.pending)
      and exists(select from pg_catalog.pg_trigger where tgrelid = 'auth.users'::regclass
        and tgname = 'mintenance_password_guard' and tgenabled in ('O','A')
        and tgfoid = 'password_guard.enforce_write()'::regprocedure and tgtype = 23
        and tgqual is null and tgattr = ''::int2vector)
      and not exists(select from (values ('anon'),('authenticated')) roles(role_name)
        where has_function_privilege(role_name,'public.prepare_checked_password(text,uuid,text)','execute')
           or has_schema_privilege(role_name,'password_guard','usage'))
    then 'compatibility'
    else 'unavailable'
  end
$$;
revoke all on function public.password_write_mode() from public, anon, authenticated;
grant execute on function public.password_write_mode() to service_role;
