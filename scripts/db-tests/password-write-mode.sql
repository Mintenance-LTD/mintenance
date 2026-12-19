begin;
create temporary table legacy_fixture (id uuid primary key, email text, encrypted_password text, note text);
create trigger fixture_guard before insert or update on legacy_fixture
  for each row execute function password_guard.enforce_write();
do $$
declare
  uid uuid := gen_random_uuid();
  initial text := extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf',6));
  replacement text := extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf',6));
  actual text;
begin
  if exists(select from password_guard.pending) then raise exception 'Pending requests'; end if;
  if has_function_privilege('anon','public.password_write_mode()','execute')
      or has_function_privilege('authenticated','public.password_write_mode()','execute')
      or not has_function_privilege('service_role','public.password_write_mode()','execute')
    then raise exception 'Incorrect grants'; end if;
  update password_guard.policy set enforced=false, compatibility=false where singleton;
  if public.password_write_mode() is distinct from 'unavailable' then raise exception 'Dormant mode'; end if;
  update password_guard.policy set compatibility=true where singleton;
  if public.password_write_mode() is distinct from 'compatibility' or public.password_guard_ready()
    then raise exception 'Compatibility must not claim strict enforcement'; end if;
  -- Exercise the real trigger against disposable rows. No auth.users data.
  insert into legacy_fixture values (uid,'legacy@example.invalid',initial,'before');
  update legacy_fixture set note='signed in' where id=uid returning encrypted_password into actual;
  if actual is distinct from initial then raise exception 'Login modified the verifier'; end if;
  update legacy_fixture set encrypted_password=replacement where id=uid returning encrypted_password into actual;
  if actual is distinct from replacement then raise exception 'Legacy update failed'; end if;
  begin
    update password_guard.policy set enforced=true where singleton;
    raise exception 'Conflicting policy allowed';
  exception when check_violation then null; end;
  insert into password_guard.pending values ('signup:test@example.invalid',extensions.crypt('synthetic',extensions.gen_salt('bf',12)),now()+interval '60 seconds');
  if public.password_write_mode() is distinct from 'unavailable' then raise exception 'Pending ticket accepted'; end if;
  update password_guard.policy set enforced=true, compatibility=false where singleton;
  update legacy_fixture set note='signed in again' where id=uid returning encrypted_password into actual;
  if actual is distinct from replacement then raise exception 'Existing login affected by cutover'; end if;
  if public.password_write_mode() is distinct from 'strict' then raise exception 'Strict mode'; end if;
end $$;
rollback;
