begin;
create table app_private.consent_notices (
  sequence_id bigint generated always as identity primary key,
  version text unique not null check (btrim(version)<>'' and version<>'v1'),
  privacy text not null check (privacy ~ '[^[:space:]]'),
  health text not null check (health ~ '[^[:space:]]'),
  published_at timestamptz not null default clock_timestamp()
);
alter table public.consents add column withdrawn_at timestamptz,
  add column revision integer not null default 1;
create table app_private.consent_events (
  client_id uuid not null, version text not null, kind text not null,
  revision integer not null, accepted boolean not null, decided_at timestamptz not null,
  actor uuid, primary key(client_id,version,kind,revision)
);
alter table app_private.consent_events enable row level security;
alter table app_private.consent_notices enable row level security;
revoke all on app_private.consent_events,app_private.consent_notices from public,anon,authenticated;
insert into app_private.consent_events(client_id,version,kind,revision,accepted,decided_at)
  select client_id,version,kind,revision,true,accepted_at from public.consents;

create function app_private.current_consent_version() returns text
language sql stable security definer set search_path='' as $$
 select coalesce((select version from app_private.consent_notices order by sequence_id desc limit 1),'v1')
$$;
revoke all on function app_private.current_consent_version() from public,anon,authenticated;

create or replace function public.can_read_client(c uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.owns_client(c) or (public.is_member(c) and
   (select count(*)=2 from public.consents where client_id=c
    and version=app_private.current_consent_version() and withdrawn_at is null))
$$;

create function public.member_consent_state(c uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v text:=app_private.current_consent_version();
begin
 if not public.is_member(c) then raise exception 'forbidden'; end if;
 return jsonb_build_object('version',v,
   'notice',(select jsonb_build_object('privacy',privacy,'health',health)
             from app_private.consent_notices where version=v),
   'decisions',coalesce((select jsonb_agg(to_jsonb(d)) from public.consents d
       where client_id=c and version=v),'[]'::jsonb));
end$$;

create function public.decide_consent(c uuid,k text,v text,accept boolean,expected integer)
returns void language plpgsql security definer set search_path='' as $$
declare prior public.consents; stamp timestamptz; next_revision integer;
begin
 if not public.is_member(c) then raise exception 'forbidden'; end if;
 if k is null or k not in ('privacy','health') or accept is null or expected is null then
   raise exception 'invalid decision';
 end if;
 lock table app_private.consent_notices in share mode;
 perform 1 from public.clients where id=c for update;
 if v is distinct from app_private.current_consent_version() or (accept and v='v1') then
   raise exception 'notice unavailable or changed' using errcode='40001';
 end if;
 select * into prior from public.consents where client_id=c and version=v and kind=k;
 if prior.revision is not null and (prior.withdrawn_at is null)=accept then return; end if;
 if coalesce(prior.revision,0)<>expected or (prior.revision is null and not accept) then
   raise exception 'decision changed' using errcode='40001';
 end if;
 stamp:=clock_timestamp();
 next_revision:=expected+1;
 insert into public.consents(client_id,version,kind,accepted_at,withdrawn_at,revision)
 values(c,v,k,case when accept then stamp else prior.accepted_at end,
        case when not accept then stamp end,next_revision)
 on conflict(client_id,version,kind) do update set accepted_at=excluded.accepted_at,
   withdrawn_at=excluded.withdrawn_at,revision=excluded.revision;
 insert into app_private.consent_events values(c,v,k,next_revision,accept,stamp,auth.uid());
end$$;

revoke all on function public.accept_consent(uuid,text) from public,anon,authenticated;
revoke all on function public.member_consent_state(uuid),public.decide_consent(uuid,text,text,boolean,integer)
 from public,anon,authenticated;
grant execute on function public.member_consent_state(uuid),public.decide_consent(uuid,text,text,boolean,integer)
 to authenticated;
commit;
