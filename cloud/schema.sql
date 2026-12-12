-- The cloud copy's one table: which computer holds the owner's desk, and the last saved snapshot.
-- The table lives in a schema the Data API does not expose; the signed-in owner reaches it only through the functions below,
-- each scoped to the caller's own row by auth.user_id() (the Neon Auth token the Data API checked).
-- Apply with: psql "$DATABASE_URL" -f cloud/schema.sql (idempotent).

create schema if not exists private;

create table if not exists private.desks (
  user_id      text primary key,
  holder_id    text,                       -- the computer that may act and save, null after a release
  holder_name  text,
  generation   bigint not null default 0,  -- one more on every save, a save names the generation it started from
  snapshot_key text,                       -- object key of the last saved snapshot, relative to the owner's folder
  saved_at     timestamptz,
  checked_at   timestamptz,                -- the holder's last check
  request_id   text,                       -- a computer that asked to take the work
  request_name text,
  requested_at timestamptz,
  vault_salt   text,                       -- salt of the key that encrypts the secrets copy, set once
  updated_at   timestamptz not null default now()
);

revoke all on schema private from public;

create or replace function private.me() returns text language sql stable as $$
  select coalesce(auth.user_id(), '')
$$;

create or replace function private.row_json(d private.desks) returns jsonb language sql stable as $$
  select case when d.user_id is null then null else jsonb_build_object(
    'holderId', d.holder_id, 'holderName', d.holder_name, 'generation', d.generation, 'snapshotKey', d.snapshot_key,
    'savedAt', d.saved_at, 'checkedAt', d.checked_at, 'requestId', d.request_id, 'requestName', d.request_name,
    'requestedAt', d.requested_at, 'vaultSalt', d.vault_salt, 'now', now()) end
$$;

-- The owner's desk, or null before the first claim.
create or replace function public.desk_state() returns jsonb language plpgsql security definer set search_path = '' as $$
declare d private.desks;
begin
  if private.me() = '' then raise exception 'signed_out'; end if;
  select * into d from private.desks where user_id = private.me();
  return private.row_json(d);
end $$;

-- Take the desk: the first time, after a release, or when this computer holds it already. "force" takes it from another
-- holder (the owner pressed "Take over now"); the other computer learns it at its next check and stops.
create or replace function public.desk_claim(computer_id text, computer_name text, force boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d private.desks;
begin
  if private.me() = '' then raise exception 'signed_out'; end if;
  insert into private.desks (user_id) values (private.me()) on conflict (user_id) do nothing;
  select * into d from private.desks where user_id = private.me() for update;
  if d.holder_id is null or d.holder_id = computer_id or force then
    update private.desks set holder_id = computer_id, holder_name = computer_name, checked_at = now(),
      request_id = case when request_id = computer_id or force then null else request_id end,
      request_name = case when request_id = computer_id or force then null else request_name end,
      requested_at = case when request_id = computer_id or force then null else requested_at end,
      updated_at = now()
    where user_id = private.me() returning * into d;
  end if;
  return private.row_json(d);
end $$;

-- The holder's periodic check: marks it alive and returns the desk (with any request to hand over).
create or replace function public.desk_check(computer_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d private.desks;
begin
  if private.me() = '' then raise exception 'signed_out'; end if;
  update private.desks set checked_at = now(), updated_at = now() where user_id = private.me() and holder_id = computer_id;
  select * into d from private.desks where user_id = private.me();
  return private.row_json(d);
end $$;

-- Record a snapshot already uploaded. Refused unless this computer holds the desk and nothing was saved since "base".
create or replace function public.desk_save(computer_id text, base bigint, key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d private.desks;
begin
  if private.me() = '' then raise exception 'signed_out'; end if;
  select * into d from private.desks where user_id = private.me() for update;
  if d.user_id is null or d.holder_id is distinct from computer_id then raise exception 'not_holder'; end if;
  if d.generation <> base then raise exception 'stale'; end if;
  update private.desks set generation = generation + 1, snapshot_key = key, saved_at = now(), checked_at = now(), updated_at = now()
  where user_id = private.me() returning * into d;
  return private.row_json(d);
end $$;

-- Another computer asks for the work; the holder sees it at its next check.
create or replace function public.desk_request(computer_id text, computer_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d private.desks;
begin
  if private.me() = '' then raise exception 'signed_out'; end if;
  update private.desks set request_id = computer_id, request_name = computer_name, requested_at = now(), updated_at = now()
  where user_id = private.me() and holder_id is distinct from computer_id returning * into d;
  if d.user_id is null then select * into d from private.desks where user_id = private.me(); end if;
  return private.row_json(d);
end $$;

-- The holder lets go (after its last save). Refused quietly when it no longer holds the desk.
create or replace function public.desk_release(computer_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d private.desks;
begin
  if private.me() = '' then raise exception 'signed_out'; end if;
  update private.desks set holder_id = null, holder_name = null, updated_at = now()
  where user_id = private.me() and holder_id = computer_id;
  select * into d from private.desks where user_id = private.me();
  return private.row_json(d);
end $$;

-- The salt of the secrets key is chosen once; a second call returns the stored one.
create or replace function public.desk_vault_salt(salt text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d private.desks;
begin
  if private.me() = '' then raise exception 'signed_out'; end if;
  insert into private.desks (user_id) values (private.me()) on conflict (user_id) do nothing;
  update private.desks set vault_salt = salt, updated_at = now() where user_id = private.me() and vault_salt is null;
  select * into d from private.desks where user_id = private.me();
  return private.row_json(d);
end $$;

revoke all on all functions in schema public from public;
revoke all on all functions in schema private from public;
grant execute on function public.desk_state(), public.desk_claim(text, text, boolean), public.desk_check(text),
  public.desk_save(text, bigint, text), public.desk_request(text, text), public.desk_release(text), public.desk_vault_salt(text)
  to authenticated;
