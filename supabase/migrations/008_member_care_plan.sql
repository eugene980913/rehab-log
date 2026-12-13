begin;

create table public.member_care_items (
  source_record_id uuid primary key references public.member_source_records(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  kind text not null check (kind in ('goal','symptom','exercise')),
  observed_on date,
  details jsonb not null,
  approved_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index member_care_items_client on public.member_care_items(client_id,kind,observed_on);
alter table public.member_care_items enable row level security;
revoke all on public.member_care_items from public,anon,authenticated;
grant select on public.member_care_items to authenticated;
create policy member_read_care_items on public.member_care_items for select to authenticated
  using(public.owns_client(client_id) or (withdrawn_at is null and public.can_read_client(client_id)));

create function public.review_member_care_item(r uuid,approve boolean) returns void
language plpgsql security definer set search_path='' as $$
declare
  item public.member_source_records;
  kind_name text;
  safe jsonb;
begin
  select * into item from public.member_source_records x
    where x.id=r and public.owns_client(x.client_id) for update;
  if not found then raise exception 'forbidden' using errcode='42501'; end if;
  if not approve then
    update public.member_care_items set withdrawn_at=now() where source_record_id=r and withdrawn_at is null;
    return;
  end if;
  if item.date_status='conflict' or item.raw->>'type' is distinct from 'care_draft' then
    raise exception 'review source date or content' using errcode='22023';
  end if;
  kind_name := item.raw->>'kind';
  safe := case kind_name
    when 'goal' then jsonb_build_object('pain',item.raw->>'pain','function',item.raw->>'function',
      'painCheck',item.raw->>'painCheck','functionCheck',item.raw->>'functionCheck')
    when 'symptom' then jsonb_build_object('body',item.raw->>'body','side',item.raw->>'side',
      'condition',item.raw->>'condition','observation',item.raw->>'publicObservation',
      'before',case when jsonb_typeof(item.raw->'before')='number' then case when (item.raw->>'before')::numeric between 0 and 10 then (item.raw->>'before')::numeric end end,'after',case when jsonb_typeof(item.raw->'after')='number' then case when (item.raw->>'after')::numeric between 0 and 10 then (item.raw->>'after')::numeric end end,'followUp',case when jsonb_typeof(item.raw->'followUp')='number' then case when (item.raw->>'followUp')::numeric between 0 and 10 then (item.raw->>'followUp')::numeric end end)
    when 'exercise' then jsonb_build_object('name',item.raw->>'name','priority',case when item.raw->>'priority' like '필수%' then '필수' when item.raw->>'priority' like '선택%' then '선택' end,
      'load',item.raw->>'load','dose',item.raw->>'dose','purpose',item.raw->>'purpose',
      'cue',item.raw->>'cue','caution',item.raw->>'caution')
  end;
  if safe is null then raise exception 'invalid care item' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(item.import_id::text || ':' || item.locator,408));
  update public.member_care_items c set withdrawn_at=now()
    from public.member_source_records previous
    where previous.id=c.source_record_id and previous.import_id=item.import_id
      and previous.locator=item.locator and previous.id<>r and c.withdrawn_at is null;
  insert into public.member_care_items(source_record_id,client_id,kind,observed_on,details)
    values(r,item.client_id,kind_name,coalesce(item.verified_date,item.source_date),safe)
    on conflict(source_record_id) do update set withdrawn_at=null,approved_at=now();
end;
$$;

create table public.member_care_workouts (
  id uuid primary key, client_id uuid not null references public.clients(id) on delete cascade,
  item_id uuid not null references public.member_care_items(source_record_id) on delete cascade,
  performed_at timestamptz not null default now(),
  status text not null check(status in ('completed','partial','skipped')),
  actual text, rpe numeric check(rpe between 0 and 10), reaction text
);
create index member_care_workouts_client on public.member_care_workouts(client_id,performed_at desc);
alter table public.member_care_workouts enable row level security;
revoke all on public.member_care_workouts from public,anon,authenticated;
grant select on public.member_care_workouts to authenticated;
create policy read_care_workouts on public.member_care_workouts for select to authenticated
  using(public.can_read_client(client_id));

create function public.log_member_care_workout(q uuid,r uuid,s text,a text,p numeric,n text) returns void
language plpgsql security definer set search_path='' as $$
declare destination uuid;
begin
  select i.client_id into destination from public.member_care_items i where i.source_record_id=r
     and i.kind='exercise' and i.withdrawn_at is null and public.is_member(i.client_id)
     and public.can_read_client(i.client_id);
  if not found then raise exception 'forbidden' using errcode='42501'; end if;
  if char_length(coalesce(a,''))>500 or char_length(coalesce(n,''))>500 then
    raise exception 'invalid workout' using errcode='22023';
  end if;
  insert into public.member_care_workouts(id,client_id,item_id,status,actual,rpe,reaction)
    values(q,destination,r,s,nullif(btrim(a),''),p,nullif(btrim(n),'')) on conflict(id) do nothing;
end;
$$;

revoke all on function public.review_member_care_item(uuid,boolean), public.log_member_care_workout(uuid,uuid,text,text,numeric,text)
from public,anon,authenticated;
grant execute on function public.review_member_care_item(uuid,boolean), public.log_member_care_workout(uuid,uuid,text,text,numeric,text)
to authenticated;

commit;
