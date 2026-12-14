import React,{useState,useEffect,useCallback,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {createClient,type Session} from '@supabase/supabase-js';
import {consentState,balance,settlement,recurring,kstDate,parseImport,numberOrNull,csv} from './domain';
import { ClassCalendar } from './class-calendar';
import { MemberAuth, useMemberLogin } from './member-auth';
import { recordText, koreanMobile } from './domain';
import { CarePlan } from './member-care-plan';
import { MemberRecords, RecordsImport } from './member-records';
import { MemberSourceImport } from './member-source-import';
import { MemberDocFeedback, TrainerDocFeedback } from './member-doc-feedback';
import './style.css';
const url=import.meta.env.VITE_SUPABASE_URL,key=import.meta.env.VITE_SUPABASE_ANON_KEY;
const db=url&&key?createClient(url,key):null;
type Row=Record<string,any>; // DB JSON shape; runtime checks on user inputs. Generated DB types pending.
const fmt=(n:number)=>n.toLocaleString('ko-KR');
const reason=(result:string)=>({
  package_missing:'이 일정에 수업권이 연결되지 않았습니다.',
  insufficient:'연결한 수업권의 잔여 횟수가 0회입니다.',
  not_due:'아직 종료 시각 전이거나 예정 상태가 아닙니다.',
  already_linked:'이미 연결된 수업권이 있습니다. 새로고침해 주세요.'
} as Record<string,string>)[result]??'완료 결과를 확인할 수 없습니다. 새로고침해 주세요.';
const dt=(s:string)=>new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'});
const stateLabel:Record<string,string>={scheduled:'예정',completed:'완료',cancelled:'취소',no_show:'노쇼',partial:'부분 완료',skipped:'미수행',before:'운동 전',after:'운동 후',followup:'추적'};
const initialRecord=(date:string)=>JSON.stringify({schema_version:1,session_date:date,observations:[],exercises:[],symptoms:[],hypotheses:[],feedback:[],next_plan:[]},null,2);
async function rows(table:string){const result:Row[]=[];for(let offset=0;;offset+=500){const q=db!.from(table).select('*');const order=table==='consents'?q.order('client_id').order('version').order('kind'):q.order('id');const {data,error}=await order.range(offset,offset+499);if(error)throw Error('조회 실패: '+table);result.push(...((data??[]) as Row[]));if(!data||data.length<500)return result}}
async function rpc(name:string,args:Row={}){const {data,error}=await db!.rpc(name,args);if(error)throw Error('저장/처리 실패 ('+name+'). 입력값·권한·연결을 확인해 주세요.');return data}
function Field({label,children}:{label:string,children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
function Empty({text='등록된 데이터가 없습니다.'}:{text?:string}){return <p className="muted empty">{text}</p>}
function Card({title,children}:{title:string,children:React.ReactNode}){return <section className="card"><h2>{title}</h2>{children}</section>}
function SelectScore({value,onChange}:{value:string,onChange:(v:string)=>void}){return <select value={value} onChange={e=>onChange(e.target.value)}><option value="">미입력</option>{Array.from({length:11},(_,i)=><option key={i} value={i}>{i}</option>)}</select>}
function Login(){
  const useEmailLink=import.meta.env.VITE_TRAINER_AUTH_LINK==='true';
  const [useEmailVerification,setUseEmailVerification]=useState(false);
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[code,setCode]=useState('');
  const [sent,setSent]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');

  async function submit(event:React.FormEvent){
    event.preventDefault();
    if(busy)return;
    setBusy(true);
    setMessage('');
    try{
      if(!useEmailVerification){
        const {error}=await db!.auth.signInWithPassword({email:email.trim(),password});
        if(error)setMessage('로그인에 실패했습니다. 이메일과 비밀번호를 확인해 주세요.');
        return;
      }
      if(sent){
        const {error}=await db!.auth.verifyOtp({email:email.trim(),token:code.trim(),type:'email'});
        if(error)setMessage('인증에 실패했습니다. 번호 및 만료 시간을 확인하세요.');
        return;
      }
      const emailRedirectTo=new URL('?login=trainer',location.href).href;
      const {error}=await db!.auth.signInWithOtp({email:email.trim(),options:{
        shouldCreateUser:false,...(useEmailLink?{emailRedirectTo}:{}),
      }});
      if(error?.status===429){
        setMessage('인증 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }
      if(error?.status && error.status>=500){
        setMessage('이메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }
      setSent(true);
      setMessage(useEmailLink?'등록된 계정이라면 로그인 링크가 발송됩니다. 수신함을 확인하세요.':'등록된 계정이라면 인증번호가 발송됩니다. 수신함을 확인하세요.');
    }catch{
      setMessage('연결에 실패했습니다. 다시 시도하세요.');
    }finally{
      setBusy(false);
    }
  }

  function switchMethod(){
    setUseEmailVerification(value=>!value);
    setSent(false);
    setCode('');
    setPassword('');
    setMessage('');
  }

  return <main className="login">
    <div className="brand">REHAB LOG</div>
    <h1>트레이너 로그인</h1>
    <p className="muted">{useEmailVerification?'이메일 인증으로 로그인한 뒤 설정에서 비밀번호를 저장하세요.':'이메일과 비밀번호로 로그인하세요.'}</p>
    <form onSubmit={submit}>
      <Field label="이메일"><input type="email" required autoComplete="username" disabled={sent||busy} value={email} onChange={e=>setEmail(e.target.value)}/></Field>
      {!useEmailVerification&&<Field label="비밀번호"><input type="password" required autoComplete="current-password" disabled={busy} value={password} onChange={e=>setPassword(e.target.value)}/></Field>}
      {sent&&!useEmailLink&&<Field label="인증번호"><input required inputMode="numeric" autoComplete="one-time-code" disabled={busy} value={code} onChange={e=>setCode(e.target.value)}/></Field>}
      {(!sent||!useEmailLink)&&<button disabled={busy}>{busy?'처리 중':!useEmailVerification?'로그인':sent?'인증 확인':useEmailLink?'로그인 링크 보내기':'인증번호 보내기'}</button>}
      {sent&&<button type="button" className="secondary" disabled={busy} onClick={()=>{setSent(false);setCode('');setMessage('')}}>이메일 변경 / 재전송</button>}
      <button type="button" className="secondary" disabled={busy} onClick={switchMethod}>{useEmailVerification?'비밀번호로 로그인':'첫 로그인 / 비밀번호 재설정'}</button>
      <p role="status">{message}</p>
    </form>
    <p><a href="?login=member">회원 전화번호로 로그인</a></p>
  </main>;
}

function TrainerPassword(){
  const [password,setPassword]=useState(''),[confirmation,setConfirmation]=useState('');
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');

  async function save(event:React.FormEvent){
    event.preventDefault();
    if(busy)return;
    if(password!==confirmation){
      setMessage('두 비밀번호가 일치하지 않습니다.');
      return;
    }
    setBusy(true);
    setMessage('');
    try{
      const {error}=await db!.auth.updateUser({password});
      if(error?.code==='reauthentication_needed'){
        setMessage('로그아웃 후 이메일 인증으로 다시 로그인한 뒤 저장해 주세요.');
      }else if(error?.code==='weak_password'){
        setMessage('보안 기준을 충족하는 새 비밀번호를 입력해 주세요.');
      }else if(error?.code==='same_password'){
        setMessage('현재와 다른 비밀번호를 입력해 주세요.');
      }else if(error){
        setMessage('비밀번호를 저장하지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.');
      }else{
        setPassword('');
        setConfirmation('');
        setMessage('비밀번호를 저장했습니다. 다음부터 이메일과 비밀번호로 로그인할 수 있습니다.');
      }
    }catch{
      setMessage('연결에 실패했습니다. 다시 시도하세요.');
    }finally{
      setBusy(false);
    }
  }

  return <Card title="트레이너 비밀번호">
    <p className="muted">사용할 비밀번호를 12자 이상으로 설정하세요.</p>
    <form onSubmit={save}>
      <Field label="새 비밀번호"><input type="password" required minLength={12} autoComplete="new-password" disabled={busy} value={password} onChange={e=>setPassword(e.target.value)}/></Field>
      <Field label="새 비밀번호 확인"><input type="password" required minLength={12} autoComplete="new-password" disabled={busy} value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></Field>
      <button disabled={busy}>{busy?'저장 중':'비밀번호 저장'}</button>
      <p role="status">{message}</p>
    </form>
  </Card>;
}
const trainerTabs=[['home','대시보드'],['clients','회원'],['calendar','일정'],['session','수업 기록'],['program','운동 처방'],['finance','정산'],['settings','설정']];
const memberTabs=[['home','홈'],['workout','운동'],['progress','변화'],['schedule','일정'],['feedback','피드백'],['settings','설정']];
const tableNames=['clients','appointments','session_packages','session_ledger','sessions','shared_feedback','program_versions','workouts','symptom_logs','payments','settlement_entries','consents'];
function Workspace({session}:{session:Session}){const [role,R]=useState(''),[workspace,W]=useState(''),[member,MC]=useState<Row|null>(null),[tab,T]=useState('home'),[data,D]=useState<Record<string,Row[]>>({}),[cid,CI]=useState(''),[aid,AI]=useState(''),[busy,B]=useState(false),[msg,M]=useState(''),[ready,Ready]=useState(false);const inflight=useRef(false);const [pending,Pending]=useState<Row[]>([]);const packageRequest=useRef(crypto.randomUUID());const [refreshCount,refreshFeedback]=useState(0);
const load=useCallback(async()=>{
  try {
    const {data:memberships,error}=await db!.from('memberships').select('workspace_id,role')
      .eq('user_id',session.user.id).eq('active',true);
    if(error)throw Error('권한 조회 실패');
    const trainer=memberships?.find(row=>row.role==='trainer');
    const client=trainer ? null : (await rpc('my_client'))?.[0];
    const role=trainer?'trainer':client?'member':'blocked';
    R(role);
    W(trainer?.workspace_id??'');
    if(!trainer&&!client){
      D({});
      MC(null);
      Ready(true);
      return;
    }

    const result:Record<string,Row[]>={};
    let names=tableNames;
    if(!trainer){
      const state=await rpc('member_consent_state',{c:client.id});
      result.consents=state.decisions;
      result.policy=[{version:state.version,notice:state.notice}];
      if(!consentState(client.id,result.consents,state.version).complete){
        MC(client);
        D(result);
        Ready(true);
        return;
      }
      names=tableNames.filter(name=>!['consents','clients','sessions','payments','settlement_entries'].includes(name));
      MC({...client,phone:await rpc('my_member_phone',{c:client.id})});
    }else{
      MC(null);
      const reconciled=await rpc('reconcile_appointments') as Row[];
      Pending(reconciled.filter(row=>row.result!=='completed'));
    }
    const entries=await Promise.all(names.map(async name=>[name,await rows(name)] as const));
    Object.assign(result,Object.fromEntries(entries));
    D(result);
    refreshFeedback(value=>value+1);
    CI(old=>client?.id??(result.clients?.some(row=>row.id===old)?old:result.clients?.[0]?.id??''));
    Ready(true);
  }catch(error){
    Ready(false);
    D({});
    MC(null);
    throw error;
  }
},[session.user.id]);
useEffect(()=>{let active=true;load().catch(()=>{if(active)M('데이터 조회에 실패했습니다. 연결 및 권한을 확인한 뒤 새로고침하세요.')});return()=>{active=false}},[load]);
// No Realtime, no storage of health data. Manual refresh or refetch after writes; refetch on focus only when no edit is in progress.
async function action(fn:()=>Promise<any>,success='저장했습니다.'){if(inflight.current)return;inflight.current=true;B(true);M('');try{await fn();M(success);try{await load()}catch{M('저장은 처리되었으나 최신 조회에 실패했습니다. 새로고침하세요.')}}catch(e){M(e instanceof Error?e.message:'처리 실패. 다시 시도하세요.')}finally{inflight.current=false;B(false)}}
async function logout(){
  if(inflight.current)return;
  inflight.current=true;
  B(true);
  M('');
  try{
    const {error}=await db!.auth.signOut({scope:'local'});
    if(error)throw error;
    D({});
    MC(null);
  }catch{
    M('로그아웃하지 못했습니다. 연결 상태를 확인하고 다시 시도하세요.');
  }finally{
    inflight.current=false;
    B(false);
  }
}
const list=(n:string)=>(data[n]??[]).filter(x=>n==='session_ledger'||!('client_id' in x)||x.client_id===cid);const clients=data.clients??[];const client=role==='member'?member:clients.find(c=>c.id===cid);const appts=list('appointments').sort((a,b)=>a.start_at.localeCompare(b.start_at));const pkgs=list('session_packages');const ids=new Set(pkgs.map(p=>p.id));const rem=balance((data.session_ledger??[]).filter(l=>ids.has(l.package_id)) as {delta:number}[]);const total=pkgs.reduce((s,p)=>s+p.granted_count,0);const programs=list('program_versions').sort((a,b)=>b.version-a.version);const prog=programs[0];const next=appts.find(x=>x.status==='scheduled'&&new Date(x.start_at)>new Date());const latestSessions=new Map<string,Row>();for(const s of (role==='trainer'?list('sessions'):list('shared_feedback'))){const old=latestSessions.get(s.appointment_id);if(!old||old.revision<s.revision)latestSessions.set(s.appointment_id,s)}const currentSessionIds=new Set([...latestSessions.values()].map(s=>role==='trainer'?s.id:s.session_id));const currentSymptoms=list('symptom_logs').filter(s=>!s.session_id||currentSessionIds.has(s.session_id));const policy=data.policy?.[0];
const consent=consentState(member?.id,data.consents??[],policy?.version);
const nav=(n:string,a?:string)=>{if(a)AI(a);T(n);M('')};
if(!ready)return <main className="login"><h1>연결 중</h1><p role="status">{msg||'계정 및 권한 확인 중'}</p><button onClick={()=>action(load,'조회 완료')}>다시 조회</button><button className="secondary" disabled={busy} onClick={logout}>로그아웃</button></main>;
if(role==='blocked')return <main className="login"><h1>등록 연결 필요</h1><p>트레이너에게 계정 연결 상태를 확인해 주세요.</p><p role="status">{msg}</p><button disabled={busy} onClick={logout}>로그아웃</button></main>;
function consentCard(kind:'privacy'|'health',title:string){
  const decision=data.consents.find(row=>row.kind===kind);
  const body=policy.notice?.[kind];
  function save(accept:boolean){
    if(!accept&&!window.confirm('동의를 철회하면 다시 동의할 때까지 수업과 운동 기록을 이용할 수 없습니다. 철회할까요?'))return;
    action(async()=>{
      await rpc('decide_consent',{c:member!.id,k:kind,v:policy.version,accept,expected:decision?.revision??0});
      if(!accept){T('home');D({consents:[],policy:[policy]})}
    },accept?'동의했습니다.':'동의를 철회했습니다.');
  }
  return <Card title={title}>
    <small>{policy.version}</small>
    {body&&<p className="preserve">{body}</p>}
    {consent[kind]?<>
      <p>동의 완료</p>
      <small>{dt(decision!.accepted_at)}</small>
      <button className="secondary" disabled={busy} onClick={()=>save(false)}>{title} 동의 철회</button>
    </>:body&&<button disabled={busy} onClick={()=>save(true)}>별도 동의</button>}
  </Card>;
}
const consentCards=role==='member'&&<>
  {consentCard('privacy','개인정보 수집 및 이용')}
  {consentCard('health','건강정보 처리')}
</>;
if(role==='member'&&!consent.complete){
  return <main className="login">
    <h1>개인정보 동의</h1>
    {!policy.notice&&<p>운영자가 실제 동의 문구를 설정하기 전에는 서비스를 사용할 수 없습니다.</p>}
    {consentCards}
    <p role="status">{msg}</p>
    <button className="secondary" disabled={busy} onClick={logout}>로그아웃</button>
  </main>;
}
const tabs=role==='trainer'?trainerTabs:memberTabs;
return <div className={'app '+role}><aside><div className="brand">REHAB LOG<small>{role==='trainer'?'TRAINER WORKSPACE':'MEMBER'}</small></div><nav>{tabs.map(([k,v])=><button key={k} className={tab===k?'active':''} onClick={()=>nav(k)}>{v}</button>)}</nav></aside><main><header><div><span className="eyebrow">{kstDate()}</span><h1>{tabs.find(x=>x[0]===tab)?.[1]}</h1></div><div className="header-actions"><button className="secondary" disabled={busy} onClick={()=>action(load,'최신 데이터 조회 완료')}>새로고침</button><button className="secondary" disabled={busy} onClick={logout}>로그아웃</button></div></header>{!navigator.onLine&&<p className="notice">오프라인입니다. 저장되지 않습니다.</p>}{msg&&<p className="notice" role="status">{msg}</p>}{role==='trainer'&&pending.length>0&&<details className="notice" open={tab==='calendar'}>
<summary>완료 보류 {pending.length}건 · 사유 확인</summary>
{pending.map(r=>{
 const a=data.appointments?.find(x=>x.id===r.appointment_id);
 if(!a)return <p key={r.appointment_id}>{reason(r.result)}</p>;
 const title=clients.find(x=>x.id===a.client_id)?.display_name+' · '+dt(a.start_at);
 const passes:Row[]=(data.session_packages??[]).filter(x=>x.client_id===a.client_id).map(x=>({...x,left:(data.session_ledger??[]).filter(l=>l.package_id===x.id).reduce((n,l)=>n+l.delta,0)})).filter(x=>x.left>0);
 return <section key={a.id}><strong>{title}</strong><p>{reason(r.result)}</p>
 {r.result==='package_missing'&&(passes.length?passes.map(p=><button key={p.id} disabled={busy} onClick={()=>{
 if(confirm(title+' 수업을 '+kstDate(p.created_at)+' 등록 수업권으로 완료할까요? 1회 차감됩니다.'))
 action(async()=>{const result=await rpc('link_and_complete',{a:a.id,p:p.id});if(result!=='completed')throw Error(reason(result))},'수업 완료 · 1회 차감')
 }}>{kstDate(p.created_at)} 등록 · 잔여 {p.left}회로 연결하고 1회 차감</button>):<p>해당 회원의 사용 가능한 수업권을 등록해 주세요.</p>)}</section>
})}</details>}{role==='trainer'&&<><div className="context"><Field label="작업 회원"><select value={cid} onChange={e=>{CI(e.target.value);AI('')}}><option value="">선택</option>{clients.map(c=><option key={c.id} value={c.id}>{c.display_name}{c.active?'':' (비활성)'}</option>)}</select></Field></div>
{tab==='home'&&<><div className="metrics"><Card title="오늘 수업"><strong>{(data.appointments??[]).filter(a=>kstDate(a.start_at)===kstDate()).length}건</strong></Card><Card title="등록 회원"><strong>{clients.filter(c=>c.active).length}명</strong></Card><Card title="선택 회원 잔여"><strong>{rem}회</strong></Card></div><Card title="오늘 일정"><AppointmentList appts={(data.appointments??[]).filter(a=>kstDate(a.start_at)===kstDate()).sort((a,b)=>a.start_at.localeCompare(b.start_at))} clients={clients} onOpen={a=>{CI(a.client_id);nav('session',a.id)}}/></Card></>}
{tab==='clients'&&<><RecordsImport db={db!} workspace={workspace} clients={clients.map(c=>({id:c.id,display_name:c.display_name}))} refresh={load}/><ClientForm busy={busy} submit={(n,e)=>action(()=>rpc('create_phone_client',{w:workspace,n,p:e}),'회원 등록 완료.')}/><Card title="등록 회원">{clients.map(c=><div className="line" key={c.id}><div><b>{c.display_name}</b><small>{c.phone??c.email??'연락처 미등록'} · {c.auth_user_id?'연결됨':c.phone?'초대 필요':'전화번호 추가 후 초대 가능'}</small></div><button className="secondary" onClick={()=>CI(c.id)}>상세</button><button disabled={busy} className="secondary" onClick={()=>{if(confirm('회원 활성 상태를 변경할까요?'))action(()=>rpc('set_client_active',{c:c.id,v:!c.active}))}}>{c.active?'비활성화':'활성화'}</button></div>)}{!clients.length&&<Empty/>}</Card>{client&&<><MemberRecords key={cid} db={db!} clientId={cid} name={client.display_name} refreshVersion={refreshCount} sessions={[...latestSessions.values()].map(s=>({id:s.id,revision:s.revision,payload:s.payload}))} sharing={<><CarePlan key={cid} db={db!} clientId={cid} trainer refresh={refreshCount}/><TrainerDocFeedback db={db!} clientId={cid} memberName={client.display_name}/></>} privateHistory={<><Card title="원본 기록"><MemberSourceImport key={cid} db={db!} memberId={cid} memberName={client.display_name}/></Card><Card title="수업 이력 및 내부 가설">{list('sessions').sort((a,b)=>b.created_at.localeCompare(a.created_at)).map(s=><details key={s.id}><summary>{s.payload.session_date} · 개정 {s.revision}</summary><pre>{JSON.stringify(s.payload,null,2)}</pre></details>)}</Card><Progress symptoms={currentSymptoms} workouts={list('workouts')}/></>}/>{client.active&&<MemberPhoneEditor key={JSON.stringify([cid,client.phone])} clientId={cid} phone={client.phone} busy={busy} action={action}/>} {client.phone&&client.active&&!client.auth_user_id&&<MemberInvite key={JSON.stringify([cid,client.phone])} clientId={cid} busy={busy} action={action}/>}<Card title={`${client.display_name} · 수업권`}><p className="large">{rem} / {total}회 남음</p><button disabled={busy} onClick={()=>{if(confirm('8회권을 등록할까요?'))action(async()=>{await rpc('grant_package',{c:cid,n:8,r:packageRequest.current});packageRequest.current=crypto.randomUUID()})}}>8회권 추가</button></Card></>}</>}
{tab==='calendar'&&<>{client&&<ScheduleForm key={cid} busy={busy} packages={pkgs.map(p=>({...p,remaining:balance((data.session_ledger??[]).filter(l=>l.package_id===p.id) as {delta:number}[])}))} submit={(p,starts,duration_minutes)=>action(()=>rpc('add_appointments',{c:cid,p,starts,duration_minutes}))}/>}<ClassCalendar appointments={data.appointments??[]} memberNames={Object.fromEntries(clients.map(c=>[c.id,c.display_name]))}
renderActions={a=><>{a.status==='scheduled'&&<><button disabled={busy} onClick={()=>action(async()=>{const result=await rpc('complete_appointment',{a:a.id});if(result!=='completed')throw Error(reason(result))})}>완료</button><button className="secondary" disabled={busy} onClick={()=>{if(confirm('노쇼 처리? 차감·정산은 보류됩니다.'))action(()=>rpc('cancel_appointment',{a:a.id,no_show:true}))}}>노쇼</button></>}{['scheduled','completed'].includes(a.status)&&<button className="secondary" disabled={busy} onClick={()=>{if(confirm('수업 취소 및 필요한 횟수 복구를 진행할까요?'))action(()=>rpc('cancel_appointment',{a:a.id,no_show:false}))}}>취소 / 복구</button>}{a.status==='completed'&&<><button onClick={()=>{CI(a.client_id);nav('session',a.id)}}>기록</button><button className="secondary" disabled={busy} onClick={()=>{if(confirm('자동 완료를 노쇼로 정정할까요? 차감은 복구되고 정산은 보류됩니다.'))action(()=>rpc('cancel_appointment',{a:a.id,no_show:true}))}}>노쇼로 정정</button></>}</>}/></>}
{tab==='session'&&<><Field label="완료 수업 선택"><select value={aid} onChange={e=>AI(e.target.value)}><option value="">선택</option>{appts.filter(a=>a.status==='completed').map(a=><option key={a.id} value={a.id}>{dt(a.start_at)}</option>)}</select></Field>{appts.some(a=>a.id===aid&&a.status==='completed')?<SessionEditor key={aid} appt={appts.find(a=>a.id===aid)!} records={list('sessions')} busy={busy} action={action}/>:<Empty text="완료한 수업을 선택하세요."/>}</>}
{tab==='program'&&(client?<ProgramEditor key={cid} client={client} sessions={[...latestSessions.values()]} program={prog} busy={busy} publish={items=>action(()=>rpc('publish_program',{c:cid,program_items:items}),'새 프로그램 버전 발행 완료')}/>:<Empty text="회원부터 등록하세요."/>)}
{tab==='finance'&&<Finance cid={cid} clients={clients} appts={data.appointments??[]} payments={data.payments??[]} entries={data.settlement_entries??[]} busy={busy} action={action}/>}</>}
{role==='member'&&<>{tab==='home'&&<><Card title={`${member?.display_name}님, 오늘의 운동`}><p className="large">{prog?.items.length??0}개</p><button onClick={()=>nav('workout')}>운동 시작</button></Card><Card title="다음 수업"><p>{next?dt(next.start_at):'미정'}</p><p className="large">{rem} / {total}회 남음</p><button className="secondary" onClick={()=>nav('schedule')}>내 수업 달력</button></Card><CarePlan key={cid} db={db!} clientId={cid} mode="home" refresh={refreshCount}/><MemberDocFeedback key={refreshCount} db={db!} clientId={cid} latest/><Card title="최근 피드백"><Feedback items={[...latestSessions.values()].sort((a,b)=>b.published_at.localeCompare(a.published_at)).slice(0,1)}/></Card></>}{tab==='workout'&&<><CarePlan key={cid} db={db!} clientId={cid} mode="workout" refresh={refreshCount}/>{prog?<Workout key={prog.id} p={prog} c={cid} busy={busy} action={action}/>:<Empty text="기존 운동 프로그램이 없습니다."/>}</>}{tab==='progress'&&<><CarePlan key={cid} db={db!} clientId={cid} mode="progress" refresh={refreshCount}/><Progress symptoms={currentSymptoms} workouts={list('workouts')}/></>} {tab==='schedule'&&<><div className="two"><Card title="다음 수업"><strong>{next?dt(next.start_at):'예정된 수업 없음'}</strong></Card><Card title="수업권 잔여"><strong className="large">{rem} / {total}회</strong></Card></div><ClassCalendar appointments={appts} renderActions={a=>{const feedback=latestSessions.get(a.id);return a.status==='completed'&&feedback?<details><summary>수업 피드백 보기</summary><Feedback items={[feedback]}/></details>:null}}/></>}{tab==='feedback'&&<><MemberDocFeedback key={refreshCount} db={db!} clientId={cid}/><Card title="공개 수업 피드백"><Feedback items={[...latestSessions.values()]}/></Card></>}</>}
{tab==='settings'&&<>{consentCards}{role==='member'&&member&&<MemberPhoneEditor key={JSON.stringify([member.id,member.phone])} clientId={member.id} phone={member.phone} busy={busy} action={action}/>}<Card title="계정"><p>{session.user.email?.endsWith('@members.rehablog.example.com')?'전화번호 계정':session.user.email??session.user.phone}</p><p className="muted">개인정보 열람 및 정정·삭제 요청은 운영자에게 문의하세요.</p><button className="secondary" disabled={busy} onClick={logout}>로그아웃</button></Card>{role==='trainer'&&<TrainerPassword/>}{role==='trainer'&&<Card title="CSV 내보내기"><p className="muted">민감정보 포함. 암호화 저장소에만 보관하세요. CSV는 완전한 복구 백업이 아닙니다.</p>{tableNames.map(t=><button key={t} className="secondary" onClick={()=>download(t,data[t]??[])}>{t}.csv</button>)}</Card>}</>}
</main></div>}
function download(name:string,data:Row[]){const a=document.createElement('a');const u=URL.createObjectURL(new Blob([csv(data)],{type:'text/csv;charset=utf-8'}));a.href=u;a.download=name+'.csv';a.click();URL.revokeObjectURL(u)}
function AppointmentList({appts,clients=[],onOpen}:{appts:Row[],clients?:Row[],onOpen?:(a:Row)=>void}){return <>{appts.map(a=><div className="line" key={a.id}><div><b>{dt(a.start_at)}</b><small>{clients.find(c=>c.id===a.client_id)?.display_name??''} {stateLabel[a.status]}</small></div>{onOpen&&a.status==='completed'&&<button onClick={()=>onOpen(a)}>기록</button>}</div>)}{!appts.length&&<Empty/>}</>}
function ClientForm({busy,submit}:{busy:boolean,submit:(name:string,phone:string|null)=>void}){
  const [name,setName]=useState('');
  const [phone,setPhone]=useState('');
  const [error,setError]=useState('');
  return <Card title="회원 등록"><form onSubmit={event=>{
    event.preventDefault();
    const normalized=phone.trim()?koreanMobile(phone):null;
    if(phone.trim()&&!normalized){setError('010으로 시작하는 휴대전화 번호를 입력해 주세요.');return;}
    setError('');
    if(!name.trim()){setError('이름을 입력해 주세요.');return;}
    submit(name.trim(),normalized);
  }}>
    <Field label="이름"><input required autoComplete="off" placeholder="예: 김민서" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></Field>
    <Field label="휴대전화 번호 (선택)"><input type="tel" value={phone} placeholder="010-1234-5678"
      onChange={e=>setPhone(e.target.value)}/></Field>
    <p role="status">{error}</p>
    <button disabled={busy}>등록</button>
  </form></Card>;
}

function MemberPhoneEditor({clientId,phone,busy,action}:{clientId:string,phone?:string|null,busy:boolean,action:Action}){
  const [draft,setDraft]=useState('');
  const [error,setError]=useState('');
  const heading=phone?'전화번호 변경':'전화번호 추가';
  return <Card title={heading}>
    {phone&&<p>현재 번호 {phone.replace(/^\+8210(\d{4})(\d{4})$/,'010-$1-$2')}</p>}
    <form onSubmit={event=>{
      event.preventDefault();
      const normalized=koreanMobile(draft);
      if(!normalized){setError('010으로 시작하는 휴대전화 번호를 입력해 주세요.');return;}
      if(normalized===phone){setError('현재 번호와 같습니다.');return;}
      setError('');
      void action(async()=>{
        const {data,error}=await db!.functions.invoke('member-enroll',{body:{
          action:'change-phone',clientId,phone:normalized,
        }});
        if(error){
          const details=await error.context?.json?.().catch(()=>null);
          if(details?.code==='phone_in_use')throw Error('이미 등록된 전화번호입니다.');
          throw Error('전화번호를 저장하지 못했습니다. 권한과 연결을 확인한 뒤 다시 시도해 주세요.');
        }
        if(!data?.ok)throw Error('전화번호를 저장하지 못했습니다.');
      },'전화번호를 저장했습니다.');
    }}>
      <Field label="새 휴대전화 번호"><input required type="tel" value={draft} placeholder="010-1234-5678"
        onChange={event=>{setDraft(event.target.value);setError('');}}/></Field>
      <p className="muted">전화번호로 로그인하는 회원은 저장한 번호와 기존 비밀번호로 로그인합니다.</p>
      {error&&<p role="status">{error}</p>}
      <button disabled={busy}>전화번호 저장</button>
    </form>
  </Card>;
}

function MemberInvite({clientId,busy,action}:{clientId:string,busy:boolean,action:Action}){
  const [link,setLink]=useState('');
  const [message,setMessage]=useState('');
  return <Card title="회원 로그인 초대">
    <p className="muted">수업 때 본인을 확인한 뒤 링크를 전달하세요. 링크는 한 번만 사용할 수 있고 30분 후 만료됩니다.</p>
    <button disabled={busy} onClick={()=>action(async()=>{
      const token=await rpc('issue_member_invite',{c:clientId});
      setLink(location.origin+location.pathname+'#member-invite='+token);
      setMessage('');
    },'등록 링크를 만들었습니다.')}>{link?'새 링크 만들기':'초대 링크 만들기'}</button>
    {link&&<div className="member-invite">
      <Field label="회원 등록 링크"><input type="text" readOnly value={link} onFocus={e=>e.target.select()}/></Field>
      <button className="secondary" onClick={async()=>{
        try{await navigator.clipboard.writeText(link);setMessage('복사했습니다.');}
        catch{setMessage('위 링크를 선택해 복사해 주세요.');}
      }}>링크 복사</button>
      <p role="status">{message}</p>
    </div>}
  </Card>;
}

function ScheduleForm({packages,busy,submit}:{packages:Row[],busy:boolean,submit:(p:string|null,s:string[],d:number)=>void}){const [p,P]=useState(''),[start,S]=useState(''),[duration,D]=useState('60'),[count,C]=useState('1'),[interval,I]=useState('7'),[err,E]=useState('');return <Card title="일정 추가 (한국 시간)"><form onSubmit={e=>{e.preventDefault();try{submit(p||null,recurring(start,+count,+interval),+duration);E('')}catch(x){E(String(x))}}}><Field label="수업권"><select value={p} onChange={e=>P(e.target.value)}><option value="">미연결 (완료 보류)</option>{packages.map(x=><option key={x.id} value={x.id}>{kstDate(x.created_at)} · {x.remaining}/{x.granted_count}회</option>)}</select></Field><div className="two"><Field label="시작"><input required type="datetime-local" value={start} onChange={e=>S(e.target.value)}/></Field><Field label="분"><input required type="number" min="1" max="480" value={duration} onChange={e=>D(e.target.value)}/></Field><Field label="반복 횟수"><input required type="number" min="1" max="52" value={count} onChange={e=>C(e.target.value)}/></Field><Field label="반복 주기"><select value={interval} onChange={e=>I(e.target.value)}><option value="7">매주</option><option value="14">격주</option></select></Field></div><p role="status">{err}</p><button disabled={busy}>일정 등록</button></form></Card>}
type Action=(fn:()=>Promise<any>,success?:string)=>Promise<void>;
function SessionEditor({appt,records,busy,action}:{appt:Row,records:Row[],busy:boolean,action:Action}){const existing=records.filter(x=>x.appointment_id===appt.id).sort((a,b)=>b.revision-a.revision);const [raw,R]=useState(existing[0]?JSON.stringify(existing[0].payload,null,2):initialRecord(kstDate(appt.start_at))),[parsed,P]=useState<Row|null>(null),[error,E]=useState(''),[review,V]=useState(false);const check=()=>{try{P(parseImport(raw,kstDate(appt.start_at)));E('');V(false)}catch(e){P(null);E(e instanceof Error?e.message:'형식 오류')}};return <><Card title="수업 기록 · JSON 가져오기"><p className="muted">기존 ChatGPT에서 분석한 결과를 붙여넣으세요. 이름·연락처·식별 가능한 원문은 제거하세요. 아래 양식으로 직접 작성할 수도 있습니다.</p><button className="secondary" onClick={async()=>{const prior=records.filter(x=>x.appointment_id!==appt.id).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,5).map(x=>x.payload);if(confirm('내용에 식별 정보가 없는지 확인했나요?'))try{await navigator.clipboard.writeText(JSON.stringify(prior,null,2));E('복사 완료. 외부 서비스 전송 전 민감정보를 재검토하세요.')}catch{E('복사 실패')}}}>최근 기록 복사</button><textarea rows={15} aria-label="수업 JSON" value={raw} onChange={e=>{R(e.target.value);P(null);V(false)}}/><button className="secondary" onClick={check}>형식 검사 및 미리보기</button><p role="status">{error}</p>{parsed&&<><p>운동 {parsed.exercises.length}개 · 통증 {parsed.symptoms.length}건 · 가설 {parsed.hypotheses.length}개</p><pre>{JSON.stringify(parsed,null,2)}</pre><label className="check"><input type="checkbox" checked={review} onChange={e=>V(e.target.checked)}/>수치·운동명·사실과 가설·피드백을 확인했습니다.</label><button disabled={!review||busy} onClick={()=>action(()=>rpc('save_session',{a:appt.id,data:parsed}),'기록 확정 (회원 비공개)')}>기록 확정</button></>}</Card><Card title="저장 이력 및 피드백 공개">{existing.map(s=><div className="line" key={s.id}><div><b>개정 {s.revision}</b><ul>{s.payload.feedback.map((f:string,i:number)=><li key={i}>{f}</li>)}</ul></div><button disabled={busy} onClick={()=>{if(confirm('위 피드백과 해당 수업의 통증 측정값을 회원에게 공개할까요?'))action(()=>rpc('publish_feedback',{s:s.id}),'회원 피드백 공개 완료')}}>공개</button></div>)}</Card></>}
const blankItem=()=>({name:'',sets:null,reps:null,weight_kg:null as number|null,hold_sec:null as number|null,rest_sec:null,target_rpe:null as number|null,cue:'',caution:''});
function ProgramEditor({client,sessions,program,busy,publish}:{client:Row,sessions:Row[],program?:Row,busy:boolean,publish:(items:Row[])=>void}){
 const [items,S]=useState<Row[]>(program?.items??[blankItem()]);
 const [names,setNames]=useState<string[]>([]);
 const [query,search]=useState('');
 const [failed,fail]=useState(false);
 useEffect(()=>{
   let active=true;
   db!.from('member_source_records').select('import_id,locator,raw,source_date,verified_date,date_status')
    .eq('client_id',client.id).order('imported_at',{ascending:false}).order('id',{ascending:false}).limit(500)
    .then(({data,error})=>{
      if(!active)return;
      fail(!!error);
      const seen=new Set<string>();
      const exercises:string[]=[];
      for(const r of data??[]){
        const key=JSON.stringify([r.import_id,r.locator]);
        if(seen.has(key))continue;
        seen.add(key);
        if(Array.isArray(r.raw)&&r.date_status!=='conflict'&&(r.verified_date||r.source_date))exercises.push(recordText(r.raw[1]));
      }
      setNames(exercises);
    });
   return ()=>{active=false};
 },[client.id]);
 const suggestions=[...new Set([...sessions.flatMap(s=>(s.payload?.exercises??[]).map((x:Row)=>recordText(x.name))),...names])]
   .filter(n=>n&&n.toLowerCase().includes(query.trim().toLowerCase()));
 const set=(i:number,k:string,v:unknown)=>S(old=>old.map((x,j)=>j===i?{...x,[k]:v}:x));
 const numbers=(i:number,fields:string[][],required=false)=>fields.map(([k,l])=>
   <Field key={k} label={l}><input type="number" min={required?1:0} max={k==='target_rpe'?10:undefined} step={k==='weight_kg'?'any':1} required={required} value={items[i][k]??''} onChange={e=>set(i,k,numberOrNull(e.target.value))}/></Field>);
 return <Card title={client.display_name+' · 운동 처방'+(program?' · v'+program.version:'')}>
 {failed&&<p>이전 기록을 불러오지 못했습니다. 운동명을 직접 입력할 수 있습니다.</p>}
 <Field label="수업에서 한 운동 찾기"><input type="search" placeholder="운동명 검색" value={query} onChange={e=>search(e.target.value)}/></Field>
 <div style={{display:'flex',flexWrap:'wrap',gap:6,maxHeight:155,overflowY:'auto'}}>
 {suggestions.map(name=><button key={name} type="button" className="secondary" style={{width:'auto'}} disabled={items.some(x=>x.name===name)} onClick={()=>{
   const i=items.findIndex(x=>!x.name&&Object.values(x).every(v=>v===null||v===''));
   if(i<0)S([...items,{...blankItem(),name}]);else set(i,'name',name);
   search('');
 }}>{name}</button>)}</div>
 <p>운동명을 누르면 아래에 추가됩니다. 세트와 횟수를 정해 주세요.</p>
 <form onSubmit={e=>{e.preventDefault();if(confirm(client.display_name+' 회원에게 다음 처방을 공개할까요?\n'+items.map(x=>x.name+' · '+x.sets+'세트 × '+x.reps+'회').join('\n')))publish(items)}}>
 {items.map((x,i)=><div className="exercise" key={i}><Field label="운동명"><input required value={x.name} onChange={e=>set(i,'name',e.target.value)}/></Field><div className="two">{numbers(i,[['sets','세트'],['reps','횟수']],true)}</div>
<details><summary>무게 · 시간 · 운동 강도</summary><div className="two">{numbers(i,[['weight_kg','kg'],['hold_sec','유지 초'],['rest_sec','휴식 초'],['target_rpe','목표 RPE']])}</div></details><Field label="핵심 큐잉"><input value={x.cue??''} onChange={e=>set(i,'cue',e.target.value)}/></Field><Field label="주의사항"><input value={x.caution??''} onChange={e=>set(i,'caution',e.target.value)}/></Field><button type="button" className="secondary" disabled={items.length===1} onClick={()=>S(old=>old.filter((_,j)=>j!==i))}>삭제</button></div>)}<button type="button" className="secondary" onClick={()=>S(old=>[...old,blankItem()])}>운동 추가</button>
 <button disabled={busy}>처방 확인 후 발행</button></form></Card>
}
function Workout({p,c,busy,action}:{p:Row,c:string,busy:boolean,action:Action}){const make=()=>p.items.map((x:Row,i:number)=>({index:i,status:'skipped',sets:null,reps:null,weight_kg:null,hold_sec:null,rest_sec:null,rpe:null,same_as_prescribed:false}));const [items,S]=useState<Row[]>(make),[before,B]=useState(''),[after,A]=useState(''),[rpe,R]=useState(''),[site,SI]=useState(''),[task,TA]=useState(''),[saved,SV]=useState(false);const req=useRef(crypto.randomUUID());const edit=(i:number,k:string,v:unknown)=>S(old=>old.map((x,j)=>j===i?{...x,[k]:v,same_as_prescribed:false}:x));return <Card title={`오늘의 운동 · v${p.version}`}><p>{items.filter(x=>x.status==='completed').length}/{items.length} 완료</p><form onSubmit={e=>{e.preventDefault();action(async()=>{await rpc('save_workout',{c,p:p.id,r:req.current,data:items,rpe:numberOrNull(rpe),site,task_name:task,before_nrs:numberOrNull(before),after_nrs:numberOrNull(after)});SV(true)},'운동 기록 저장 완료')}}>{p.items.map((x:Row,i:number)=><div className="exercise" key={i}><label className="check"><input type="checkbox" disabled={saved} checked={items[i].status==='completed'} onChange={e=>S(old=>old.map((v,j)=>j===i?{...make()[i],...(e.target.checked?{status:'completed',sets:x.sets,reps:x.reps,weight_kg:x.weight_kg,hold_sec:x.hold_sec,rest_sec:x.rest_sec,same_as_prescribed:true}:{})}:v))}/><b>{x.name}</b></label><p>{x.weight_kg==null?'':`${x.weight_kg} kg · `}{x.sets}세트 × {x.reps}회 {x.hold_sec?`· 유지 ${x.hold_sec}초`:''} {x.rest_sec?`· 휴식 ${x.rest_sec}초`:''}</p><p>{x.cue}</p><p className="muted">{x.caution}</p><details><summary>실제 수행 수정</summary><Field label="상태"><select disabled={saved} value={items[i].status} onChange={e=>edit(i,'status',e.target.value)}><option value="skipped">미수행</option><option value="partial">부분완료</option><option value="completed">완료</option></select></Field><div className="two">{[['sets','실제 세트'],['reps','실제 횟수'],['weight_kg','실제 kg'],['rpe','실제 RPE']].map(([k,l])=><Field key={k} label={l}><input disabled={saved} type="number" min="0" max={k==='rpe'?10:undefined} step={k==='weight_kg'?'any':1} value={items[i][k]??''} onChange={e=>edit(i,k,numberOrNull(e.target.value))}/></Field>)}</div></details></div>)}<div className="two"><Field label="통증 부위"><input disabled={saved} required={before!==''||after!==''} value={site} onChange={e=>SI(e.target.value)}/></Field><Field label="측정 동작"><input disabled={saved} required={before!==''||after!==''} value={task} onChange={e=>TA(e.target.value)}/></Field><Field label="운동 전 통증"><SelectScore value={before} onChange={B}/></Field><Field label="운동 후 통증"><SelectScore value={after} onChange={A}/></Field><Field label="전체 RPE"><SelectScore value={rpe} onChange={R}/></Field></div><button disabled={busy||saved}>{saved?'저장 완료':'운동 기록 저장'}</button></form>{saved&&<button className="secondary" onClick={()=>{req.current=crypto.randomUUID();S(make());B('');A('');R('');SV(false)}}>새 운동 기록</button>}</Card>}
function Feedback({items}:{items:Row[]}){return items.length?<>{items.sort((a,b)=>b.published_at.localeCompare(a.published_at)).map(x=><div key={x.id}><small>{kstDate(x.published_at)}</small><ul>{x.bullets.map((b:string,i:number)=><li key={i}>{b}</li>)}</ul></div>)}</>:<Empty/>}
function Progress({symptoms,workouts}:{symptoms:Row[],workouts:Row[]}){const groups=[...new Set(symptoms.map(s=>JSON.stringify([s.body_site,s.task])))];const [g,G]=useState('');const selected=groups.includes(g)?g:groups[0];const ss=symptoms.filter(s=>JSON.stringify([s.body_site,s.task])===selected).sort((a,b)=>a.measured_at.localeCompare(b.measured_at));const pre=ss.filter(x=>x.timing==='before'&&x.session_id);return <><Card title="통증 변화"><Field label="부위 · 측정 과제"><select value={selected??''} onChange={e=>G(e.target.value)}>{groups.map(k=><option key={k} value={k}>{JSON.parse(k).join(' · ')}</option>)}</select></Field>{pre.length>0&&<svg viewBox="0 0 320 130" role="img" aria-label="수업 전 NRS 추이">{[0,2,4,6,8,10].map(v=><g key={v}><line x1="24" x2="310" y1={110-v*10} y2={110-v*10} stroke="#dce4e0"/><text x="0" y={114-v*10} fontSize="10">{v}</text></g>)}{pre.map((x,i)=>{const x1=30+i*270/Math.max(1,pre.length-1),y=110-x.nrs*10;return x.nrs==null?null:<g key={x.id}>{i>0&&pre[i-1].nrs!=null&&<line x1={30+(i-1)*270/Math.max(1,pre.length-1)} y1={110-pre[i-1].nrs*10} x2={x1} y2={y} stroke="#145e50" strokeWidth="2"/>}<circle cx={x1} cy={y} r="4" fill="#145e50"/></g>})}</svg>}{ss.filter(s=>s.nrs!=null).map(s=><div className="line" key={s.id}><span>{kstDate(s.measured_at)} · {stateLabel[s.timing]}</span><b>{s.nrs}</b></div>)}{!ss.length&&<Empty/>}<p className="muted">측정값 변화이며 치료 효과나 인과관계를 확정하지 않습니다.</p></Card><Card title="개인 운동 수행 이력">{workouts.sort((a,b)=>b.performed_at.localeCompare(a.performed_at)).map(w=><details key={w.id}><summary>{dt(w.performed_at)}{w.session_rpe!=null&&' · RPE '+w.session_rpe}</summary><p>완료 {w.items.filter((x:Row)=>x.status==='completed').length}/{w.items.length}</p><pre>{JSON.stringify(w.items,null,2)}</pre></details>)}{!workouts.length&&<Empty/>}</Card></>}
function Finance({cid,clients,appts,payments,entries,busy,action}:{cid:string,clients:Row[],appts:Row[],payments:Row[],entries:Row[],busy:boolean,action:Action}){const [month,MO]=useState(kstDate().slice(0,7)),[date,DA]=useState(kstDate()),[method,ME]=useState('card'),[amount,AM]=useState(''),[a,AP]=useState(''),[fee,F]=useState('80000'),[rent,RE]=useState('13000'),[rate,RA]=useState('3.3');const req=useRef(crypto.randomUUID());const pay=payments.filter(x=>x.received_on.startsWith(month));const es=entries.filter(x=>appts.some(y=>y.id===x.appointment_id&&y.status==='completed'&&kstDate(y.start_at).startsWith(month)));const pending=es.some(x=>x.tax_krw===null);const sum=(xs:Row[],k:string)=>xs.reduce((s,x)=>s+Number(x[k]??0),0);const methodChange=(m:string)=>{ME(m);RA(m==='card'?'3.3':'')};let estimate;try{estimate=settlement(+fee,+rent,numberOrNull(rate))}catch{estimate=null}return <><p className="tag">트레이너 전용 · 회원에게 비공개</p><Field label="조회 월"><input type="month" value={month} onChange={e=>MO(e.target.value)}/></Field><div className="metrics"><Card title="입금액 (현금흐름)"><strong>{fmt(sum(pay,'amount_krw'))}원</strong><p>카드 {fmt(sum(pay.filter(x=>x.method==='card'),'amount_krw'))} / 현금 {fmt(sum(pay.filter(x=>x.method==='cash'),'amount_krw'))}</p></Card><Card title="완료 수업 발생액"><strong>{fmt(sum(es,'fee_krw'))}원</strong><p>대관료 {fmt(sum(es,'rent_krw'))}원</p></Card><Card title="예상 순수익"><strong>{pending?'미확정':fmt(sum(es,'fee_krw')-sum(es,'rent_krw')-sum(es,'tax_krw'))+'원'}</strong><p>입금액과 합산하지 않음</p></Card></div><Card title="결제 등록"><form onSubmit={e=>{e.preventDefault();action(async()=>{await rpc('add_payment',{c:cid,p:null,d:date,m:method,amount:+amount,note:'',r:req.current});req.current=crypto.randomUUID();AM('')})}}><Field label="결제일"><input type="date" required value={date} onChange={e=>DA(e.target.value)}/></Field><Field label="결제 방식"><select value={method} onChange={e=>methodChange(e.target.value)}><option value="card">카드</option><option value="cash">현금</option></select></Field><Field label="실제 입금액 (원)"><input required type="number" min="1" step="1" value={amount} onChange={e=>AM(e.target.value)}/></Field><button disabled={busy||!cid}>선택 회원 결제 등록</button></form></Card><Card title="완료 수업 정산 등록"><p className="muted">결제 방식: {method==='card'?'카드':'현금'} (위 결제 방식 선택에 따름)</p><form onSubmit={e=>{e.preventDefault();action(()=>rpc('add_settlement',{a,m:method,fee:+fee,rent:+rent,rate:numberOrNull(rate)}))}}><Field label="완료 수업"><select required value={a} onChange={e=>AP(e.target.value)}><option value="">선택</option>{appts.filter(x=>x.client_id===cid&&x.status==='completed'&&!entries.some(s=>s.appointment_id===x.id)).map(x=><option key={x.id} value={x.id}>{dt(x.start_at)}</option>)}</select></Field><div className="two"><Field label="수업료"><input type="number" min="0" required value={fee} onChange={e=>F(e.target.value)}/></Field><Field label="대관료"><input type="number" min="0" required value={rent} onChange={e=>RE(e.target.value)}/></Field><Field label="예상 세율 (%)"><input type="number" min="0" max="100" step="0.1" value={rate} onChange={e=>RA(e.target.value)} placeholder="미확정"/></Field></div><p>예상 수령액: {estimate?.net==null?'미확정':fmt(estimate.net)+'원'}</p><button disabled={busy||!a}>정산 저장</button></form></Card><Card title="월 결제 내역">{pay.map(x=><div className="line" key={x.id}><span>{x.received_on} · {clients.find(c=>c.id===x.client_id)?.display_name} · {x.method==='card'?'카드':'현금'}</span><b>{fmt(x.amount_krw)}원</b></div>)}<button className="secondary" onClick={()=>download('payments-'+month,pay)}>CSV</button></Card></>}
function App(){const [session,S]=useState<Session|null>(null),[loading,L]=useState(true);useEffect(()=>{if(!db){L(false);return}db.auth.getSession().then(({data})=>{S(data.session);L(false)}).catch(()=>L(false));const {data}=db.auth.onAuthStateChange((_event,s)=>{S(s);L(false)});return()=>data.subscription.unsubscribe()},[]);if(!db)return <main className="login"><div className="brand">REHAB LOG</div><h1>개발 환경 연결 필요</h1><p>README의 안내에 따라 Supabase 프로젝트와 .env.local을 설정하세요.</p><p className="muted">실제 회원 데이터는 보안 테스트를 통과하기 전 입력하지 마세요.</p></main>;if(loading)return <main className="login">인증 확인 중…</main>;return session?<Workspace key={session.user.id} session={session}/>:useMemberLogin?<MemberAuth db={db}/>:<Login/>}
createRoot(document.getElementById('root')!).render(<App/>);
