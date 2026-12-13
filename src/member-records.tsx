import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { kstDate } from './domain';

type Client = { id: string; display_name: string };
type Source = { sourceType: string; sourceKey: string; records: unknown[] };
type ImportMember = { name: string; sources: Source[] };
type Bundle = { version: 1; members: ImportMember[] };

export function RecordsImport({ db, workspace, clients, refresh }: {
  db: SupabaseClient; workspace: string; clients: Client[]; refresh: () => Promise<unknown>;
}) {
  const [bundle, setBundle] = useState<Bundle|null>(null);
  const [destinations, setDestinations] = useState<Record<string,string>>({});
  const [status,setStatus] = useState('');
  const [busy,setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  async function readFile(file?: File) {
    setBundle(null);
    setDestinations({});
    setStatus('');
    if (!file) return;
    try {
      if (file.size>1500000) throw Error();
      const value: Bundle = JSON.parse(await file.text());
      if (value.version!==1 || !Array.isArray(value.members) || !value.members.length ||
        !value.members.every(m=>m && typeof m.name==='string' && m.name.trim()===m.name && m.name.length>0
          && Array.isArray(m.sources) && m.sources.length && m.sources.every(s=>s && Array.isArray(s.records)
          && typeof s.sourceKey==='string' && ['google_doc','google_sheet'].includes(s.sourceType))) ||
        new Set(value.members.map(m=>m.name)).size!==value.members.length) throw Error();
      setBundle(value);
    } catch {
      setStatus('Rehab Log 기록 가져오기 파일을 확인해 주세요.');
    }
  }

  async function submit() {
    if (!bundle || busy) return;
    setBusy(true);
    try {
      const { data, error } = await db.rpc('import_member_record_bundle',{w:workspace,bundle:bundle.members.map(
        m=>({...m,clientId:destinations[m.name]||null}),
      )});
      if (error) throw error;
      setBundle(null);
      if (fileRef.current) fileRef.current.value='';
      setStatus(data ? `${data}건을 회원별로 연결했습니다.` : '이미 연결된 자료입니다.');
      try { await refresh(); } catch { setStatus('저장했습니다. 회원 목록은 새로고침해 주세요.'); }
    } catch {
      setStatus('자료를 연결하지 못했습니다. 회원 연결과 파일을 확인한 뒤 다시 시도해 주세요.');
    } finally { setBusy(false); }
  }

  const list = bundle?.members.map(m=>({member:m,matches:clients.filter(c=>c.display_name===m.name)}))??[];
  return <details className="card records-import">
    <summary>기존 기록 한 번에 가져오기</summary>
    <label className="field">기록 가져오기 파일<input ref={fileRef} type="file" accept=".json,application/json" disabled={busy}
      onChange={e=>void readFile(e.target.files?.[0])}/></label>
    {bundle&&<>
      <p className="muted">보관할 회원을 확인해 주세요. 처음 가져오는 이름은 회원 프로필이 만들어집니다.</p>
      <ul>{list.map(({member,matches})=><li key={member.name}>
        <strong>{member.name}</strong> · {member.sources.length}개 원본 · {member.sources.reduce((n,s)=>n+s.records.length,0)}건
        {matches.length===0&&<> · 새 회원 프로필</>}
        {matches.length===1&&<> · 기존 회원 프로필</>}
        {matches.length>1&&<label className="field"> {member.name} 계정 선택
          <select value={destinations[member.name]??''} onChange={e=>setDestinations({...destinations,[member.name]:e.target.value})}>
            <option value="">선택</option>
            {matches.map((c,i)=><option value={c.id} key={c.id}>{c.display_name} {i+1} · {c.id.slice(-6)}</option>)}
          </select>
        </label>}
      </li>)}</ul>
      <button disabled={busy||list.some(({member,matches})=>matches.length>1&&!destinations[member.name])}
        onClick={()=>void submit()}>트레이너 기록으로 연결</button>
    </>}
    <p role="status">{status}</p>
  </details>;
}

type RecordRow = {
  id: string; import_id: string; locator: string; source_date: string|null; verified_date: string|null;
  date_status: string; raw: unknown;
};
type Note = {id:string;noted_on:string;observation:string;next_check:string};
type Session = {id:string;revision:number;payload:{session_date?:string; exercises?:unknown; feedback?:unknown}};

async function readNotes(db:SupabaseClient,clientId:string) {
  const {data,error}=await db.from('member_private_notes').select('id,noted_on,observation,next_check')
    .eq('client_id',clientId).order('noted_on',{ascending:false}).order('created_at',{ascending:false}).limit(100);
  if(error)throw error;
  return data as Note[];
}

export function MemberRecords({db,clientId,name,sessions,refreshVersion,sharing,privateHistory}:{
  db:SupabaseClient; clientId:string; name:string; sessions:Session[]; refreshVersion:number;
  sharing:React.ReactNode; privateHistory:React.ReactNode;
}) {
  const [view,setView]=useState<'timeline'|'share'|'private'>('timeline');
  const [sources,setSources]=useState<RecordRow[]>([]);
  const [notes,setNotes]=useState<Note[]>([]);
  const [date,setDate]=useState(kstDate());
  const [observation,setObservation]=useState('');
  const [nextCheck,setNextCheck]=useState('');
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [loadError,setLoadError]=useState('');
  const noteRequest=useRef(crypto.randomUUID());
  useEffect(()=>{
    let active=true;
    const archived=db.from('member_source_records').select('id,import_id,locator,source_date,verified_date,date_status,raw')
      .eq('client_id',clientId).order('imported_at',{ascending:false}).order('id',{ascending:false}).limit(500);
    Promise.all([archived,readNotes(db,clientId)]).then(([response,saved])=>{
      if(!active)return;
      if(response.error)throw response.error;
      const latest=new Map<string,RecordRow>();
      for(const record of response.data as RecordRow[]){
        const key=JSON.stringify([record.import_id,record.locator]);
        if(!latest.has(key))latest.set(key,record);
      }
      setSources([...latest.values()]);
      setNotes(saved);
      setLoadError('');
    }).catch(()=>{if(active)setLoadError('기록을 불러오지 못했습니다. 화면을 새로고침해 주세요.');});
    return ()=>{active=false;};
  },[db,clientId,refreshVersion]);

  async function saveNote() {
    if(!observation.trim()) {setStatus('상태와 관찰을 입력해 주세요.');return;}
    setBusy(true);
    try{
      const {error}=await db.rpc('add_member_private_note',{n:noteRequest.current,c:clientId,d:date,o:observation,p:nextCheck});
      if(error)throw error;
      noteRequest.current=crypto.randomUUID();
      setObservation('');
      setNextCheck('');
      setStatus('트레이너 메모를 저장했습니다.');
      try{setNotes(await readNotes(db,clientId));}catch{setStatus('저장했습니다. 최신 기록은 새로고침해 주세요.');}
    }catch{setStatus('저장하지 못했습니다. 날짜와 기록을 확인해 주세요.');}
    finally{setBusy(false);}
  }

  const history=new Map<string,{sheets:RecordRow[]; sessions:Session[]}>();
  function day(key:string) {
    const found=history.get(key)??{sheets:[],sessions:[]};
    history.set(key,found);
    return found;
  }
  for(const record of sources){
    if(Array.isArray(record.raw))day(record.verified_date??record.source_date??'날짜 미확인').sheets.push(record);
  }
  for(const session of sessions){
    day(session.payload.session_date??'날짜 미확인').sessions.push(session);
  }
  const dates=[...history.keys()].sort((a,b)=>a==='날짜 미확인'?1:b==='날짜 미확인'?-1:b.localeCompare(a));
  const docs=sources.filter(row=>typeof row.raw==='string' && row.locator==='원본 전체');
  return <section className="card member-records">
    <h2>{name} 회원 수업 기록</h2>
    <div className="record-views" role="group" aria-label="회원 기록 보기">
      <button className={view==='timeline'?'':'secondary'} aria-pressed={view==='timeline'} onClick={()=>setView('timeline')}>수업 이력</button>
      <button className={view==='share'?'':'secondary'} aria-pressed={view==='share'} onClick={()=>setView('share')}>회원에게 전달</button>
      <button className={view==='private'?'':'secondary'} aria-pressed={view==='private'} onClick={()=>setView('private')}>트레이너 전용</button>
    </div>
    {loadError&&<p role="alert">{loadError}</p>}
    {view==='timeline'&&<>
      {!dates.length&&<p className="muted">아직 등록된 수업 기록이 없습니다.</p>}
      {dates.map((dayDate,index)=>{
        const entry=history.get(dayDate)!;
        return <details key={dayDate} open={index===0}>
          <summary><strong>{dayDate}</strong> · 운동 기록 {entry.sheets.length}건{entry.sessions.length? ' · 앱 수업 노트':''}</summary>
          {entry.sheets.length>0&&<ul className="session-exercises">{entry.sheets.map(row=>{
            const [,exercise,load,volume,before,after,memo,evidence]=row.raw as unknown[];
            return <li key={row.id}>
              <strong>{String(exercise??'운동명 미기재')}</strong>
              {(load||volume)?<p>{[load,volume].filter(Boolean).join(' · ')}</p>:null}
              {before!=null&&<p>운동 전 {String(before)}</p>}
              {after!=null&&<p>운동 후 {String(after)}</p>}
              {memo!=null&&<p>{String(memo)}</p>}
              {evidence!=null&&<small>{String(evidence)}</small>}
              {row.source_date && row.verified_date && row.source_date!==row.verified_date&&<small> · 원본 날짜 {row.source_date}</small>}
              {row.date_status==='conflict'&&<small> · 날짜 확인 필요</small>}
            </li>;
          })}</ul>}
          {entry.sessions.map(session=><div key={session.id}>
            {Array.isArray(session.payload.feedback)&&<ul>{session.payload.feedback.filter(x=>typeof x==='string').map(
              (line,index)=><li key={index}>{line}</li>)}</ul>}
          </div>)}
        </details>;
      })}
    </>}
    {view==='share'&&sharing}
    {view==='private'&&<>
      <form className="private-note-form" onSubmit={e=>{e.preventDefault();void saveNote();}}>
        <label className="field">기록일<input type="date" required max={kstDate()} value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label className="field">상태와 관찰<textarea required rows={4} maxLength={4000} value={observation}
          onChange={e=>setObservation(e.target.value)}/></label>
        <label className="field">다음 수업에서 확인할 점<textarea rows={3} maxLength={2500} value={nextCheck}
          onChange={e=>setNextCheck(e.target.value)}/></label>
        <button type="submit" disabled={busy}>트레이너 메모 저장</button>
        <p role="status">{status}</p>
      </form>
      {notes.map(note=><details key={note.id}><summary>{note.noted_on} · 상태 기록</summary>
        <p className="preserve">{note.observation}</p>
        {note.next_check&&<><strong>다음 수업에서 확인할 점</strong><p className="preserve">{note.next_check}</p></>}
      </details>)}
      {docs.map((doc,index)=><details key={doc.id}><summary>Google Docs 원본 {index+1}</summary>
        <p className="preserve">{String(doc.raw)}</p></details>)}
      {privateHistory}
    </>}
  </section>;
}
