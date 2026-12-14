-- Run only in isolated local/staging Supabase database AFTER migration. All fixtures rolled back.
begin;
insert into auth.users(id,email) values
 ('10000000-0000-0000-0000-000000000001','trainer-a@example.invalid'),
 ('10000000-0000-0000-0000-000000000002','trainer-b@example.invalid'),
 ('10000000-0000-0000-0000-000000000003','member-a@example.invalid'),
 ('10000000-0000-0000-0000-000000000004','member-b@example.invalid');
insert into public.workspaces(id,name) values('20000000-0000-0000-0000-000000000001','test');
insert into public.memberships(workspace_id,user_id,role) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','trainer'),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','trainer'),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003','member'),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','member');
insert into public.clients(id,workspace_id,trainer_id,auth_user_id,display_name,email) values
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003','A','member-a@example.invalid'),
 ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000004','B','member-b@example.invalid');
insert into app_private.consent_notices(version,privacy,health) values ('v2','fixture privacy','fixture health');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
do $$declare p uuid;a uuid;s uuid;c uuid:='30000000-0000-0000-0000-000000000001';r uuid:='40000000-0000-0000-0000-000000000001';begin
 if (select count(*) from public.clients)<>1 then raise exception 'trainer isolation failed';end if;
 p:=public.grant_package(c,1,r); if p<>public.grant_package(c,1,r) then raise exception 'duplicate purchase';end if;
 perform public.add_appointments(c,p,array[now()-interval '2 hours'],60);
 perform public.add_appointments(c,null,array[now()-interval '4 hours'],60);
 select id into a from public.appointments order by start_at limit 1;
 if public.complete_appointment(a)<>'package_missing' then raise exception 'missing package';end if;
 if public.link_and_complete(a,p)<>'completed' or public.link_and_complete(a,p)<>'completed' then raise exception 'complete failed';end if;
 if (select sum(delta) from public.session_ledger where package_id=p)<>0 then raise exception 'duplicate debit';end if;
 if public.complete_appointment((select id from public.appointments where id<>a limit 1))<>'insufficient' then raise exception 'negative balance';end if;
 perform public.add_settlement(a,'card',80000,13000,3.3);
 perform public.add_payment(c,p,current_date,'card',80000,'test',r);
 s:=public.save_session(a,jsonb_build_object('schema_version',1,'session_date',((select start_at from public.appointments where id=a) at time zone 'Asia/Seoul')::date::text,'observations',jsonb_build_array('private'),'exercises','[]'::jsonb,'symptoms','[]'::jsonb,'hypotheses','[]'::jsonb,'feedback',jsonb_build_array('public feedback'),'next_plan','[]'::jsonb));
 perform public.publish_feedback(s);
 perform public.stage_member_source(c,'google_sheet','care-fixture-source:1',jsonb_build_array(
   jsonb_build_object('locator','row 2','sourceDate','2026-11-07','raw',
   jsonb_build_object('type','care_draft','kind','exercise','name','Authorized exercise','priority','필수 후보','private','must not leak'))));
 perform public.review_member_care_item((select id from public.member_source_records where locator='row 2'),true);
 perform public.publish_program(c,'[{"name":"Squat","sets":3,"reps":10,"weight_kg":null,"target_rpe":null}]'::jsonb);
 perform public.cancel_appointment(a,false);perform public.cancel_appointment(a,false);
 if (select sum(delta) from public.session_ledger where package_id=p)<>1 then raise exception 'reverse failed';end if;
end$$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
do $$declare c uuid:='30000000-0000-0000-0000-000000000001';p uuid;r uuid:='50000000-0000-0000-0000-000000000001';w uuid;begin
 if (select count(*) from public.appointments)<>0 or exists(select 1 from public.member_care_items) then raise exception 'consent gate failed';end if;
 perform public.decide_consent(c,'privacy','v2',true,0);
 perform public.decide_consent(c,'privacy','v2',true,0);
 if (select count(*) from public.consents where client_id=c)<>1 or public.can_read_client(c)
    or exists(select 1 from public.program_versions) or exists(select 1 from public.appointments)
    or exists(select 1 from public.shared_feedback) or exists(select 1 from public.member_care_items)
 then raise exception 'partial consent gate failed'; end if;
 begin
   perform public.decide_consent('30000000-0000-0000-0000-000000000002','health','v2',true,0);
   raise exception 'foreign consent accepted';
 exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
 perform public.decide_consent(c,'health','v2',true,0);
 if (select count(*) from public.appointments)<>2 then raise exception 'member own data missing';end if;
 if exists(select 1 from public.payments) or exists(select 1 from public.settlement_entries) or exists(select 1 from public.sessions) or exists(select 1 from public.clients) then raise exception 'private data leak';end if;
 if (select count(*) from public.shared_feedback)<>1 then raise exception 'feedback missing';end if;
 if (select count(*) from public.member_care_items)<>1 or exists(select 1 from public.member_care_items where details ? 'private') then raise exception 'care disclosure mismatch';end if;
 perform public.log_member_care_workout('50000000-0000-0000-0000-000000000002',(select source_record_id from public.member_care_items limit 1),'completed','test',null,null);
 if (select count(*) from public.member_care_workouts where rpe is null)<>1 then raise exception 'care workout missing';end if;
 begin perform public.grant_package(c,8,r);raise exception 'member unauthorized RPC succeeded';exception when others then if sqlerrm<>'forbidden' then raise;end if;end;
 select id into p from public.program_versions limit 1;
 w:=public.save_workout(c,p,r,'[{"index":0,"status":"completed","sets":3,"reps":10,"weight_kg":null,"rpe":null,"same_as_prescribed":true}]',null,'','',null,null);
 if w<>public.save_workout(c,p,r,'[{"index":0,"status":"completed","sets":3,"reps":10,"weight_kg":null,"rpe":null,"same_as_prescribed":true}]',null,'','',null,null) then raise exception 'duplicate workout';end if;
 perform public.decide_consent(c,'health','v2',false,1);
 if public.can_read_client(c) or exists(select 1 from public.workouts) then raise exception 'withdrawal failed'; end if;
 begin
   perform public.save_workout(c,p,r,'[]',null,'','',null,null);
   raise exception 'withdrawn write';
 exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
 begin
   perform public.decide_consent(c,'health','v2',true,0);
   raise exception 'stale request accepted';
 exception when sqlstate '40001' then null; end;
 perform public.decide_consent(c,'health','v2',true,2);
 if not public.can_read_client(c) then raise exception 'renewal failed'; end if;
end$$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true);
do $$begin perform public.decide_consent('30000000-0000-0000-0000-000000000002','privacy','v2',true,0);perform public.decide_consent('30000000-0000-0000-0000-000000000002','health','v2',true,0);if exists(select 1 from public.appointments) or exists(select 1 from public.shared_feedback) or exists(select 1 from public.workouts) or exists(select 1 from public.program_versions) or exists(select 1 from public.member_care_items) or exists(select 1 from public.member_care_workouts) then raise exception 'cross-member leak';end if;end$$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
do $$begin if exists(select 1 from public.payments) or exists(select 1 from public.settlement_entries) or exists(select 1 from public.sessions) or exists(select 1 from public.appointments) then raise exception 'cross-trainer leak';end if;end$$;
reset role;
do $$begin
 if (select count(*) from app_private.consent_events where client_id='30000000-0000-0000-0000-000000000001')<>4 then raise exception 'audit mismatch'; end if;
end$$;
insert into app_private.consent_notices(version,privacy,health) values ('v3','new privacy','new health');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
do $$begin
 if exists(select 1 from public.appointments) then raise exception 'stale notice'; end if;
end$$;
reset role;
rollback;
