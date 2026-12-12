begin;

alter table public.clients alter column email drop not null;
alter table public.clients add column phone text check (phone ~ '^\+8210[0-9]{8}$');
alter table public.clients add constraint clients_contact_required check (email is not null or phone is not null);
create unique index clients_workspace_phone on public.clients(workspace_id,phone) where phone is not null;

create table app_private.member_invites (
  client_id uuid primary key references public.clients(id) on delete cascade,
  token_hash bytea unique not null,
  expires_at timestamptz not null
);
alter table app_private.member_invites enable row level security;
revoke all on app_private.member_invites from public, anon, authenticated;

create function public.create_phone_client(w uuid,n text,p text) returns uuid
language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
  if not public.is_trainer(w) then raise exception 'forbidden'; end if;
  if p is null or p !~ '^\+8210[0-9]{8}$' or length(coalesce(trim(n),'')) not between 1 and 100 then
    raise exception 'invalid member';
  end if;
  insert into public.clients(workspace_id,trainer_id,display_name,phone)
    values(w,auth.uid(),trim(n),p) returning id into c;
  return c;
end;
$$;

create function public.issue_member_invite(c uuid) returns text
language plpgsql security definer set search_path='' as $$
declare token text;
begin
  perform 1 from public.clients x
    where x.id=c and x.active and x.phone is not null and x.auth_user_id is null
      and public.owns_client(x.id) for update;
  if not found then raise exception 'member is unavailable for enrollment'; end if;
  token := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
  insert into app_private.member_invites(client_id,token_hash,expires_at)
  values(c,sha256(convert_to(token,'UTF8')),now()+interval '30 minutes')
  on conflict (client_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
  return token;
end;
$$;

create function public.check_member_invite(p_phone text,p_token_hash text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from app_private.member_invites i join public.clients c on c.id=i.client_id
    where encode(i.token_hash,'hex')=p_token_hash and i.expires_at>now()
      and c.phone=p_phone and c.active and c.auth_user_id is null
  )
$$;

create function app_private.attach_phone_member() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  c public.clients;
  invite_hash text;
begin
  invite_hash := new.raw_app_meta_data->>'rehab_member_invite';
  if invite_hash is null then return new; end if;
  if tg_op='UPDATE' and (old.raw_app_meta_data->>'rehab_member_invite') is not distinct from invite_hash then
    return new;
  end if;
  -- Lock the client first, in the same order as invite issuance. Recheck the invite after locking.
  select x.* into c from public.clients x join app_private.member_invites i on i.client_id=x.id
    where i.token_hash=decode(invite_hash,'hex')
      and x.phone='+' || ltrim(new.phone,'+') and x.active and x.auth_user_id is null
    for update of x;
  if not found then raise exception 'member invite unavailable'; end if;
  delete from app_private.member_invites
    where client_id=c.id and token_hash=decode(invite_hash,'hex') and expires_at>now();
  if not found then raise exception 'member invite unavailable'; end if;
  insert into public.memberships(workspace_id,user_id,role) values(c.workspace_id,new.id,'member');
  update public.clients set auth_user_id=new.id where id=c.id;
  return new;
end;
$$;

-- Supabase Auth may set app metadata in an update within its create-user transaction.
create trigger rehab_attach_phone_member after insert or update of raw_app_meta_data on auth.users
for each row execute function app_private.attach_phone_member();

revoke all on function public.create_phone_client(uuid,text,text) from public, anon, authenticated;
revoke all on function public.issue_member_invite(uuid) from public, anon, authenticated;
revoke all on function public.check_member_invite(text,text) from public, anon, authenticated;
revoke all on function app_private.attach_phone_member() from public, anon, authenticated;
grant execute on function public.create_phone_client(uuid,text,text) to authenticated;
grant execute on function public.issue_member_invite(uuid) to authenticated;
grant execute on function public.check_member_invite(text,text) to service_role;

commit;
