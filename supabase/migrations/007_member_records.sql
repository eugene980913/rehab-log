begin;

alter table public.member_doc_feedback add column next_focus text not null default ''
  check(char_length(next_focus)<=1500);
grant select(next_focus) on public.member_doc_feedback to authenticated;

create table public.member_private_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  noted_on date not null,
  observation text not null check(char_length(observation) between 1 and 4000),
  next_check text not null check(char_length(next_check)<=2500),
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create index member_private_notes_client on public.member_private_notes(client_id,noted_on desc,created_at desc);
alter table public.member_private_notes enable row level security;
revoke all on public.member_private_notes from public,anon,authenticated;
grant select on public.member_private_notes to authenticated;
create policy trainer_reads_member_notes on public.member_private_notes
  for select to authenticated using(public.owns_client(client_id));

create function public.add_member_private_note(n uuid,c uuid,d date,o text,p text) returns uuid
language plpgsql security definer set search_path='' as $$
declare saved_id uuid;
begin
  if not public.owns_client(c) then raise exception 'forbidden' using errcode='42501'; end if;
  if n is null or d is null or not isfinite(d) or d>(now() at time zone 'Asia/Seoul')::date
     or char_length(btrim(coalesce(o,''))) not between 1 and 4000 or char_length(coalesce(p,''))>2500 then
    raise exception 'invalid note' using errcode='22023';
  end if;
  insert into public.member_private_notes(id,client_id,noted_on,observation,next_check,created_by)
    values(n,c,d,btrim(o),btrim(coalesce(p,'')),auth.uid())
    on conflict(id) do nothing returning id into saved_id;
  if saved_id is null and not exists(
    select 1 from public.member_private_notes x where x.id=n and x.client_id=c
      and x.noted_on=d and x.observation=btrim(o) and x.next_check=btrim(coalesce(p,''))
  ) then raise exception 'request mismatch' using errcode='23505'; end if;
  return n;
end;
$$;

create function public.import_member_record_bundle(w uuid,bundle jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare
  person jsonb;
  source jsonb;
  name text;
  client_uuid uuid;
  matched uuid[];
  added integer := 0;
begin
  if not public.is_trainer(w) then raise exception 'forbidden' using errcode='42501'; end if;
  if jsonb_typeof(bundle) is distinct from 'array' or octet_length(bundle::text)>1500000 then
    raise exception 'invalid bundle' using errcode='22023';
  end if;
  if jsonb_array_length(bundle) not between 1 and 30 then raise exception 'invalid bundle size' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(w::text,407));
  for person in select value from jsonb_array_elements(bundle) loop
    name := btrim(coalesce(person->>'name',''));
    if char_length(name) not between 1 and 100 or jsonb_typeof(person->'sources') is distinct from 'array' then
      raise exception 'invalid member bundle' using errcode='22023';
    end if;
    if jsonb_array_length(person->'sources') not between 1 and 20 then
      raise exception 'invalid number of sources' using errcode='22023';
    end if;
    select array_agg(x.id) into matched from public.clients x
      where x.workspace_id=w and x.trainer_id=auth.uid() and x.display_name=name;
    client_uuid := (person->>'clientId')::uuid;
    if client_uuid is not null then
      if not exists(select 1 from public.clients x where x.id=client_uuid and x.id=any(matched)) then
        raise exception 'member mapping unavailable' using errcode='42501';
      end if;
    elsif cardinality(matched)>1 then
      raise exception 'ambiguous member mapping' using errcode='22023';
    elsif cardinality(matched)=1 then
      client_uuid := matched[1];
    else
      client_uuid := public.create_phone_client(w,name,null);
    end if;
    for source in select value from jsonb_array_elements(person->'sources') loop
      added := added+public.stage_member_source(client_uuid,source->>'sourceType',source->>'sourceKey',source->'records');
    end loop;
  end loop;
  return added;
end;
$$;

create function public.publish_member_doc_feedback(c uuid,i uuid,d date,s text,e text,future text) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  previous public.member_doc_feedback;
  source_id uuid;
  feedback_id uuid;
  summary_text text := btrim(coalesce(s,''));
  focus_text text := btrim(coalesce(future,''));
  exercises_text text := btrim(coalesce(e,''));
begin
  if not public.owns_client(c) then raise exception 'forbidden' using errcode='42501'; end if;
  if d is null or not isfinite(d) or d>(now() at time zone 'Asia/Seoul')::date
     or char_length(summary_text) not between 1 and 1500 or char_length(exercises_text)>2000 or char_length(focus_text)>1500 then
    raise exception 'invalid feedback' using errcode='22023';
  end if;
  perform 1 from public.member_source_imports m
    where m.id=i and m.client_id=c and m.source_type='google_doc' for update;
  if not found then raise exception 'source unavailable' using errcode='42501'; end if;
  select r.id into source_id from public.member_source_records r
    where r.import_id=i and r.client_id=c order by (r.locator='원본 전체') desc,r.imported_at desc,r.id desc limit 1;
  if not found then raise exception 'source unavailable' using errcode='42501'; end if;

  select f.* into previous from public.member_doc_feedback f
    where f.import_id=i and f.session_date=d and f.hidden_at is null;
  if previous.id is not null and previous.source_record_id=source_id and previous.summary=summary_text
     and previous.home_exercises=exercises_text and previous.next_focus=focus_text then
    return previous.id;
  end if;
  update public.member_doc_feedback set hidden_at=now() where id=previous.id and hidden_at is null;
  insert into public.member_doc_feedback(import_id,source_record_id,client_id,session_date,summary,home_exercises,next_focus,published_by)
    values(i,source_id,c,d,summary_text,exercises_text,focus_text,auth.uid()) returning id into feedback_id;
  return feedback_id;
end;
$$;

revoke all on function public.add_member_private_note(uuid,uuid,date,text,text),
  public.import_member_record_bundle(uuid,jsonb), public.publish_member_doc_feedback(uuid,uuid,date,text,text,text)
  from public,anon,authenticated;
grant execute on function public.add_member_private_note(uuid,uuid,date,text,text),
  public.import_member_record_bundle(uuid,jsonb), public.publish_member_doc_feedback(uuid,uuid,date,text,text,text)
  to authenticated;

commit;
