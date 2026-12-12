begin;

-- Members can be recorded by name before they have an online account.
alter table public.clients drop constraint clients_contact_required;

create or replace function public.create_phone_client(w uuid,n text,p text) returns uuid
language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
  if not public.is_trainer(w) then raise exception 'forbidden' using errcode='42501'; end if;
  if (p is not null and p !~ '^\+8210[0-9]{8}$') or length(coalesce(trim(n),'')) not between 1 and 100 then
    raise exception 'invalid member' using errcode='22023';
  end if;
  insert into public.clients(workspace_id,trainer_id,display_name,phone)
    values(w,auth.uid(),trim(n),p) returning id into c;
  return c;
end;
$$;

create function public.my_member_phone(c uuid) returns text
language sql stable security definer set search_path='' as $$
  select x.phone from public.clients x where x.id=c and public.is_member(x.id);
$$;

create table app_private.member_phone_changes (
  client_id uuid primary key references public.clients(id) on delete cascade,
  requested_by uuid not null,
  old_phone text not null,
  new_phone text not null,
  expires_at timestamptz not null
);
create table app_private.member_phone_audit (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);
alter table app_private.member_phone_changes enable row level security;
alter table app_private.member_phone_audit enable row level security;
revoke all on app_private.member_phone_changes, app_private.member_phone_audit from public, anon, authenticated;

create function public.prepare_member_phone_change(c uuid,p text) returns uuid
language plpgsql security definer set search_path='' as $$
declare x public.clients;
begin
  if p is null or p !~ '^\+8210[0-9]{8}$' then
    raise exception 'invalid phone' using errcode='22023';
  end if;
  select * into x from public.clients where id=c and active for update;
  if not found or not (public.owns_client(c) or public.is_member(c)) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if x.phone=p then
    delete from app_private.member_phone_changes where client_id=c;
    return null;
  end if;
  if exists (select 1 from public.clients b where b.workspace_id=x.workspace_id and b.phone=p) then
    raise exception 'number in use' using errcode='23505';
  end if;

  if x.phone is not null and exists (
    select 1 from auth.users u where u.id=x.auth_user_id
      and u.raw_app_meta_data ? 'rehab_member_invite'
  ) then
    insert into app_private.member_phone_changes(client_id,requested_by,old_phone,new_phone,expires_at)
    values(c,auth.uid(),x.phone,p,now()+interval '2 minutes')
    on conflict(client_id) do update set requested_by=excluded.requested_by,old_phone=excluded.old_phone,
      new_phone=excluded.new_phone,expires_at=excluded.expires_at;
    return x.auth_user_id;
  end if;

  -- Unenrolled profiles and legacy email accounts only change their contact number.
  update public.clients set phone=p where id=c;
  delete from app_private.member_invites where client_id=c;
  insert into app_private.member_phone_audit(client_id,changed_by) values(c,auth.uid());
  return null;
end;
$$;

create function app_private.apply_member_phone_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare ch app_private.member_phone_changes;
begin
  if old.email is not distinct from new.email or not coalesce(old.raw_app_meta_data ? 'rehab_member_invite',false) then
    return new;
  end if;

  -- Commit the profile update and the Auth identifier change in the same transaction.
  select p.* into ch from app_private.member_phone_changes p
  join public.clients c on c.id=p.client_id
  join public.memberships m on m.workspace_id=c.workspace_id and m.user_id=p.requested_by and m.active
  where c.auth_user_id=new.id and c.active and c.phone=p.old_phone and p.expires_at>now()
    and ((m.role='member' and m.user_id=c.auth_user_id) or (m.role='trainer' and m.user_id=c.trainer_id))
    and old.email=left(encode(sha256(convert_to(p.old_phone,'UTF8')),'hex'),48) || '@members.rehablog.example.com'
    and new.email=left(encode(sha256(convert_to(p.new_phone,'UTF8')),'hex'),48) || '@members.rehablog.example.com'
  for update of c;
  if not found then raise exception 'phone change unavailable' using errcode='42501'; end if;

  delete from app_private.member_phone_changes where client_id=ch.client_id
    and requested_by=ch.requested_by and old_phone=ch.old_phone and new_phone=ch.new_phone and expires_at=ch.expires_at;
  if not found then raise exception 'phone change unavailable' using errcode='42501'; end if;
  update public.clients set phone=ch.new_phone where id=ch.client_id;
  delete from app_private.member_invites where client_id=ch.client_id;
  insert into app_private.member_phone_audit(client_id,changed_by) values(ch.client_id,ch.requested_by);
  return new;
end;
$$;

create trigger rehab_apply_member_phone_change after update of email on auth.users
for each row execute function app_private.apply_member_phone_change();

revoke all on function public.my_member_phone(uuid), public.prepare_member_phone_change(uuid,text),
  app_private.apply_member_phone_change() from public, anon, authenticated;
grant execute on function public.my_member_phone(uuid), public.prepare_member_phone_change(uuid,text) to authenticated;

commit;
