begin;
-- Run inside a transaction and roll back. No real user is created or modified.
update password_guard.policy set enforced = true, compatibility = false;
create temporary table guard_fixture (id uuid primary key, email text, encrypted_password text, note text);
create trigger fixture_guard before insert or update on guard_fixture
  for each row execute function password_guard.enforce_write();
do $test$
declare
  uid uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  address text := uid::text || '@example.invalid';
  secret text := gen_random_uuid()::text;
  verifier text := extensions.crypt(secret, extensions.gen_salt('bf',12));
  ticket text;
  candidate text;
  actual text;
begin
  if public.password_guard_ready() is not true or
     not has_function_privilege('service_role','public.prepare_checked_password(text,uuid,text)','execute') then
    raise exception 'guard or permissions incorrect';
  end if;
  insert into guard_fixture values (other_id,'another@example.invalid',null);
  begin
    insert into guard_fixture values (uid,address,verifier);
    raise exception 'direct insert permitted';
  exception when insufficient_privilege then null; end;
  ticket := public.prepare_checked_password(upper(address),null,verifier);
  candidate := extensions.crypt(ticket, extensions.gen_salt('bf',6));
  begin
    insert into guard_fixture values (uid,'wrong@example.invalid',candidate);
    raise exception 'wrong email permitted';
  exception when insufficient_privilege then null; end;
  begin
    insert into guard_fixture values (uid,address,verifier);
    raise exception 'substitution permitted';
  exception when insufficient_privilege then null; end;
  insert into guard_fixture values (uid,address,candidate) returning encrypted_password into actual;
  if actual is distinct from verifier or extensions.crypt(secret,actual) is distinct from actual then
    raise exception 'wrong password persisted';
  end if;
  update guard_fixture set note='metadata' where id=uid;
  begin
    update guard_fixture set encrypted_password=candidate where id=uid;
    raise exception 'direct change permitted';
  exception when insufficient_privilege then null; end;
  verifier := extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf',12));
  ticket := public.prepare_checked_password(null, uid, verifier);
  candidate := extensions.crypt(ticket, extensions.gen_salt('bf',10));
  begin
    update guard_fixture set encrypted_password=candidate where id=other_id;
    raise exception 'wrong account permitted';
  exception when insufficient_privilege then null; end;
  update guard_fixture set encrypted_password=candidate where id=uid returning encrypted_password into actual;
  if actual is distinct from verifier then raise exception 'update failed'; end if;
  begin
    update guard_fixture set encrypted_password=candidate where id=uid;
    raise exception 'replay permitted';
  exception when insufficient_privilege then null; end;
  perform public.prepare_checked_password(null, uid, verifier);
  update password_guard.pending set expires_at=now()-interval '1 second' where subject='user:'||uid;
  begin
    update guard_fixture set encrypted_password=candidate where id=uid;
    raise exception 'expired approval permitted';
  exception when insufficient_privilege then null; end;
end
$test$;
select 'passed' as password_guard_tests;
rollback;
