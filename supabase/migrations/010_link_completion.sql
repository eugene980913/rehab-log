begin;
create function public.link_and_complete(a uuid,p uuid) returns text
language plpgsql security definer set search_path='' as $$
declare x public.appointments;
begin
 select * into x from public.appointments where id=a for update;
 if not found or public.owns_client(x.client_id) is not true then raise exception 'forbidden'; end if;
 if x.status='completed' and x.package_id=p then return 'completed'; end if;
 if x.status<>'scheduled' or x.end_at>now() then return 'not_due'; end if;
 if x.package_id is not null then return 'already_linked'; end if;
 perform 1 from public.session_packages where id=p and client_id=x.client_id for update;
 if not found then raise exception 'invalid package'; end if;
 if (select coalesce(sum(delta),0) from public.session_ledger where package_id=p)<1 then return 'insufficient'; end if;
 update public.appointments set package_id=p where id=a;
 if public.complete_appointment(a)<>'completed' then raise exception 'completion failed'; end if;
 return 'completed';
end$$;
revoke all on function public.link_and_complete(uuid,uuid) from public,anon;
grant execute on function public.link_and_complete(uuid,uuid) to authenticated;
commit;
