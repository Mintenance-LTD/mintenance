-- The control is installed dormant. Enable only at a coordinated client cutover.
-- No Auth tables or password columns are writable through the broker.
create schema password_guard;
revoke all on schema password_guard from public, anon, authenticated, service_role;

create table password_guard.policy (
  singleton boolean primary key default true check (singleton),
  enforced boolean not null default false
);
insert into password_guard.policy default values;

-- Losing pending writes on restart is intentional. Never store plaintext, SHA-1
-- digests, login passwords or client-supplied metadata as approvals.
create unlogged table password_guard.pending (
  subject text primary key,
  verifier text not null check (verifier ~ '^\$2a\$12\$[./A-Za-z0-9]{53}$'),
  expires_at timestamptz not null
);
create index on password_guard.pending (expires_at);
revoke all on all tables in schema password_guard from public, anon, authenticated, service_role;
alter table password_guard.policy enable row level security;
alter table password_guard.pending enable row level security;

-- Each verifier has a fresh random bcrypt salt. The transport value is bound
-- to that specific verifier and is never the account's login password.
create function password_guard.transport(verifier text)
returns text language sql immutable strict set search_path = '' as $$
  select 'Mw1!' || encode(extensions.digest(verifier, 'sha256'), 'hex')
$$;

create function password_guard.enforce_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target text;
  approved password_guard.pending%rowtype;
begin
  if tg_op = 'UPDATE' and new.encrypted_password is not distinct from old.encrypted_password then
    return new;
  end if;
  -- Passwordless users and removal of a password establish no password.
  if coalesce(new.encrypted_password, '') = '' then return new; end if;
  target := case when tg_op = 'INSERT' then 'signup:' || lower(btrim(new.email))
                 else 'user:' || old.id::text end;
  if (select enforced from password_guard.policy where singleton) is false
     and not exists(select 1 from password_guard.pending where subject = target) then
    return new;
  end if;
  -- Delete and credential write commit atomically. A mismatch rolls both back.
  delete from password_guard.pending where subject = target
    returning * into approved;
  if not found or approved.expires_at <= clock_timestamp()
     or new.encrypted_password !~ '^\$2a\$(0[6-9]|1[0-2])\$[./A-Za-z0-9]{53}$'
     or extensions.crypt(password_guard.transport(approved.verifier), new.encrypted_password)
        is distinct from new.encrypted_password then
    raise exception 'Password approval required' using errcode = '42501';
  end if;
  new.encrypted_password := approved.verifier;
  return new;
end
$$;
revoke all on all functions in schema password_guard from public, anon, authenticated, service_role;
create trigger mintenance_password_guard before insert or update on auth.users
  for each row execute function password_guard.enforce_write();

create function public.password_guard_ready()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from password_guard.policy where singleton and enforced)
    and exists(select 1 from pg_catalog.pg_trigger where tgrelid = 'auth.users'::regclass
      and tgname = 'mintenance_password_guard' and tgenabled in ('O','A')
      and tgfoid = 'password_guard.enforce_write()'::regprocedure and tgtype = 23
      and tgqual is null and tgattr = ''::int2vector)
    and not exists(select 1 from (values ('anon'),('authenticated')) roles(role_name)
      where has_function_privilege(role_name, 'public.prepare_checked_password(text,uuid,text)', 'execute')
         or has_schema_privilege(role_name, 'password_guard', 'usage'))
$$;

create function public.prepare_checked_password(p_email text, p_user_id uuid, p_verifier text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  target text;
begin
  if not public.password_guard_ready() or num_nonnulls(p_email,p_user_id) <> 1
     or btrim(p_email) = '' or length(p_email) > 320 then
    raise exception 'Password protection unavailable';
  end if;
  target := case when p_user_id is null then 'signup:' || lower(btrim(p_email))
                 else 'user:' || p_user_id::text end;
  delete from password_guard.pending where expires_at <= clock_timestamp();
  insert into password_guard.pending(subject, verifier, expires_at)
    values (target, p_verifier, clock_timestamp() + interval '60 seconds')
    on conflict (subject) do update set verifier = excluded.verifier, expires_at = excluded.expires_at;
  return password_guard.transport(p_verifier);
end
$$;
revoke all on function public.password_guard_ready(), public.prepare_checked_password(text,uuid,text)
  from public, anon, authenticated;
grant execute on function public.password_guard_ready(), public.prepare_checked_password(text,uuid,text)
  to service_role;

-- Also sweep idle projects via the existing password-change recovery schedule.
create function public.expire_password_approvals()
returns void language sql security definer set search_path = '' as $$
  delete from password_guard.pending where expires_at <= clock_timestamp()
$$;
revoke all on function public.expire_password_approvals() from public, anon, authenticated;
grant execute on function public.expire_password_approvals() to service_role;
