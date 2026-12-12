begin;

-- Hosted password login uses an internal reserved-domain identity. No email is delivered.
create or replace function app_private.attach_phone_member() returns trigger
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
      and new.email=left(encode(sha256(convert_to(x.phone,'UTF8')),'hex'),48) || '@members.rehablog.example.com' and x.active and x.auth_user_id is null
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

commit;
