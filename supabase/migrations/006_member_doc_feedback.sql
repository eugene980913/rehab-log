begin;

create table public.member_doc_feedback (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.member_source_imports(id) on delete cascade,
  source_record_id uuid not null references public.member_source_records(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  session_date date not null,
  summary text not null check (char_length(summary) between 1 and 1500),
  home_exercises text not null check (char_length(home_exercises) <= 2000),
  published_by uuid not null,
  published_at timestamptz not null default now(),
  hidden_at timestamptz
);
create unique index member_doc_feedback_current
  on public.member_doc_feedback(import_id,session_date) where hidden_at is null;
create index member_doc_feedback_client_date
  on public.member_doc_feedback(client_id,session_date desc) where hidden_at is null;

alter table public.member_doc_feedback enable row level security;
revoke all on public.member_doc_feedback from public,anon,authenticated;
grant select(id,client_id,session_date,summary,home_exercises,published_at)
  on public.member_doc_feedback to authenticated;
create policy read_published_doc_feedback on public.member_doc_feedback
  for select to authenticated using (hidden_at is null and public.can_read_client(client_id));

create function public.list_member_docs(c uuid)
returns table(id uuid, doc_key text)
language sql stable security definer set search_path='' as $$
  select i.id,i.source_key from public.member_source_imports i
  where i.client_id=c and i.source_type='google_doc' and public.owns_client(c)
  order by i.source_key;
$$;

create function public.publish_member_doc_feedback(c uuid,i uuid,d date,s text,e text) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  previous public.member_doc_feedback;
  source_id uuid;
  feedback_id uuid;
  summary_text text := btrim(coalesce(s,''));
  exercises_text text := btrim(coalesce(e,''));
begin
  if not public.owns_client(c) then raise exception 'forbidden' using errcode='42501'; end if;
  if d is null or not isfinite(d) or d>(now() at time zone 'Asia/Seoul')::date
     or char_length(summary_text) not between 1 and 1500 or char_length(exercises_text)>2000 then
    raise exception 'invalid feedback' using errcode='22023';
  end if;
  perform 1 from public.member_source_imports m
    where m.id=i and m.client_id=c and m.source_type='google_doc' for update;
  if not found then raise exception 'source unavailable' using errcode='42501'; end if;
  select r.id into source_id from public.member_source_records r
    where r.import_id=i and r.client_id=c order by r.imported_at desc,r.id desc limit 1;
  if not found then raise exception 'source unavailable' using errcode='42501'; end if;

  select f.* into previous from public.member_doc_feedback f
    where f.import_id=i and f.session_date=d and f.hidden_at is null;
  if previous.id is not null and previous.source_record_id=source_id and previous.summary=summary_text
     and previous.home_exercises=exercises_text then
    return previous.id;
  end if;
  update public.member_doc_feedback set hidden_at=now() where id=previous.id and hidden_at is null;
  insert into public.member_doc_feedback(import_id,source_record_id,client_id,session_date,summary,home_exercises,published_by)
    values(i,source_id,c,d,summary_text,exercises_text,auth.uid()) returning id into feedback_id;
  return feedback_id;
end;
$$;

create function public.hide_member_doc_feedback(c uuid,f uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.owns_client(c) then raise exception 'forbidden' using errcode='42501'; end if;
  perform 1 from public.member_source_imports m
    join public.member_doc_feedback x on x.import_id=m.id where x.id=f and x.client_id=c for update of m;
  if not found then raise exception 'feedback unavailable' using errcode='42501'; end if;
  update public.member_doc_feedback set hidden_at=now() where id=f and client_id=c and hidden_at is null;
end;
$$;

revoke all on function public.list_member_docs(uuid),
  public.publish_member_doc_feedback(uuid,uuid,date,text,text),
  public.hide_member_doc_feedback(uuid,uuid) from public,anon,authenticated;
grant execute on function public.list_member_docs(uuid),
  public.publish_member_doc_feedback(uuid,uuid,date,text,text),
  public.hide_member_doc_feedback(uuid,uuid) to authenticated;

commit;
