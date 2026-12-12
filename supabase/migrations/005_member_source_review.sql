begin;

create table public.member_source_imports (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source_type text not null check (source_type in ('google_doc','google_sheet')),
  source_key text not null,
  unique (workspace_id,source_type,source_key)
);

create table public.member_source_records (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.member_source_imports(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  locator text not null,
  source_date date,
  reported_date date,
  verified_date date,
  raw jsonb not null,
  content_hash bytea not null,
  date_status text not null check(date_status in ('missing','conflict','unverified','verified')),
  imported_by uuid not null,
  imported_at timestamptz not null default now(),
  unique(import_id,locator,content_hash)
);

create index member_source_records_client on public.member_source_records(client_id,imported_at desc);
alter table public.member_source_imports enable row level security;
alter table public.member_source_records enable row level security;
revoke all on public.member_source_imports, public.member_source_records from public, anon, authenticated;
grant select on public.member_source_records to authenticated;
create policy trainer_reads_source_records on public.member_source_records for select to authenticated
  using (public.owns_client(client_id));

create function public.stage_member_source(c uuid,t text,k text,batch jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare
  w uuid;
  source_row public.member_source_imports;
  item jsonb;
  record_locator text;
  content jsonb;
  src_date date;
  reported date;
  verified date;
  inserted integer;
  total integer := 0;
begin
  if not public.owns_client(c) then raise exception 'forbidden' using errcode='42501'; end if;
  select workspace_id into w from public.clients where id=c;
  if t is null or t not in ('google_doc','google_sheet') or k is null
     or k !~ '^[A-Za-z0-9_-]{10,160}(:[0-9]{1,20})?$'
     or jsonb_typeof(batch) is distinct from 'array' then
    raise exception 'invalid source' using errcode='22023';
  end if;
  if jsonb_array_length(batch) not between 1 and 200 or octet_length(batch::text)>524288 then
    raise exception 'invalid batch size' using errcode='22023';
  end if;

  insert into public.member_source_imports (client_id,workspace_id,source_type,source_key)
    values (c,w,t,k) on conflict (workspace_id,source_type,source_key) do nothing;
  select * into source_row from public.member_source_imports
    where workspace_id=w and source_type=t and source_key=k;
  if source_row.client_id is distinct from c then
    raise exception 'source already mapped' using errcode='23505';
  end if;

  for item in select value from jsonb_array_elements(batch) loop
    record_locator := item->>'locator';
    content := item->'raw';
    if jsonb_typeof(item) is distinct from 'object' or record_locator is null or length(trim(record_locator)) not between 1 and 160
       or coalesce(jsonb_typeof(content),'null') not in ('object','array','string') then
      raise exception 'invalid source record' using errcode='22023';
    end if;
    if (item->>'sourceDate' is not null and item->>'sourceDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       or (item->>'reportedDate' is not null and item->>'reportedDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}
      raise exception 'invalid source date' using errcode='22023';
    end if;
    src_date := (item->>'sourceDate')::date;
    reported := (item->>'reportedDate')::date;
    verified := (item->>'verifiedDate')::date;
    insert into public.member_source_records (
      import_id,client_id,locator,source_date,reported_date,verified_date,raw,content_hash,date_status,imported_by
    ) values (
      source_row.id,c,record_locator,src_date,reported,verified,content,
      sha256(convert_to(jsonb_build_array(src_date,reported,verified,content)::text,'UTF8')),
      case when verified is not null then 'verified'
           when src_date is null then 'missing'
           when reported is not null and src_date<>reported then 'conflict' else 'unverified' end,
      auth.uid()
    ) on conflict (import_id,locator,content_hash) do nothing;
    get diagnostics inserted = row_count;
    total := total+inserted;
  end loop;
  return total;
end;
$$;

revoke all on function public.stage_member_source(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.stage_member_source(uuid,text,text,jsonb) to authenticated;

commit;
)
       or (item->>'verifiedDate' is not null and item->>'verifiedDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}
      raise exception 'invalid source date' using errcode='22023';
    end if;
    src_date := (item->>'sourceDate')::date;
    reported := (item->>'reportedDate')::date;
    insert into public.member_source_records (
      import_id,client_id,locator,source_date,reported_date,raw,content_hash,date_status,imported_by
    ) values (
      source_row.id,c,record_locator,src_date,reported,content,
      sha256(convert_to(jsonb_build_array(src_date,reported,content)::text,'UTF8')),
      case when src_date is null then 'missing'
           when reported is not null and src_date<>reported then 'conflict' else 'unverified' end,
      auth.uid()
    ) on conflict (import_id,locator,content_hash) do nothing;
    get diagnostics inserted = row_count;
    total := total+inserted;
  end loop;
  return total;
end;
$$;

revoke all on function public.stage_member_source(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.stage_member_source(uuid,text,text,jsonb) to authenticated;

commit;
) then
      raise exception 'invalid source date' using errcode='22023';
    end if;
    src_date := (item->>'sourceDate')::date;
    reported := (item->>'reportedDate')::date;
    insert into public.member_source_records (
      import_id,client_id,locator,source_date,reported_date,raw,content_hash,date_status,imported_by
    ) values (
      source_row.id,c,record_locator,src_date,reported,content,
      sha256(convert_to(jsonb_build_array(src_date,reported,content)::text,'UTF8')),
      case when src_date is null then 'missing'
           when reported is not null and src_date<>reported then 'conflict' else 'unverified' end,
      auth.uid()
    ) on conflict (import_id,locator,content_hash) do nothing;
    get diagnostics inserted = row_count;
    total := total+inserted;
  end loop;
  return total;
end;
$$;

revoke all on function public.stage_member_source(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.stage_member_source(uuid,text,text,jsonb) to authenticated;

commit;
