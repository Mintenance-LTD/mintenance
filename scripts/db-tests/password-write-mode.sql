begin;
do $$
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
  begin
    update password_guard.policy set enforced=true where singleton;
    raise exception 'Conflicting policy allowed';
  exception when check_violation then null; end;
  insert into password_guard.pending values ('signup:test@example.invalid',extensions.crypt('synthetic',extensions.gen_salt('bf',12)),now()+interval '60 seconds');
  if public.password_write_mode() is distinct from 'unavailable' then raise exception 'Pending ticket accepted'; end if;
  update password_guard.policy set enforced=true, compatibility=false where singleton;
  if public.password_write_mode() is distinct from 'strict' then raise exception 'Strict mode'; end if;
end $$;
rollback;
