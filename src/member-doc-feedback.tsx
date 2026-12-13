import React, { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { kstDate } from './domain';

type DocLink = { id: string; doc_key: string };
type DraftExcerpt = {
  id:string; import_id:string; locator:string; source_date:string|null; verified_date:string|null;
  raw:{type:'member_draft';section:'summary'|'home_exercises';text:string};
};
type Feedback = {
  id: string;
  session_date: string;
  summary: string;
  home_exercises: string;
  next_focus: string;
};

function docKey(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.origin !== 'https://docs.google.com') return null;
    return url.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,160})(?:\/|$)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function readFeedback(db: SupabaseClient, clientId: string, limit = 50) {
  const { data, error } = await db.from('member_doc_feedback')
    .select('id,session_date,summary,home_exercises,next_focus')
    .eq('client_id',clientId).order('session_date',{ascending:false}).order('published_at',{ascending:false}).limit(limit);
  if (error) throw error;
  return data as Feedback[];
}

async function readDocs(db: SupabaseClient, clientId: string) {
  const { data, error } = await db.rpc('list_member_docs',{c:clientId});
  if (error) throw error;
  return data as DocLink[];
}

async function listDraftExcerpts(db:SupabaseClient,clientId:string) {
  const {data,error}=await db.from('member_source_records')
    .select('id,import_id,locator,source_date,verified_date,raw').eq('client_id',clientId)
    .like('locator','회원 전달용 문단 %').order('imported_at',{ascending:false}).order('id',{ascending:false}).limit(200);
  if(error)throw error;
  const seen=new Set<string>();
  return (data as DraftExcerpt[]).filter(row=>{
    const key=JSON.stringify([row.import_id,row.locator]);
    if(seen.has(key)||row.raw?.type!=='member_draft'||typeof row.raw.text!=='string')return false;
    seen.add(key);
    return ['summary','home_exercises'].includes(row.raw.section);
  }).sort((a,b)=>(b.verified_date??b.source_date??'').localeCompare(a.verified_date??a.source_date??''));
}

function DocFeedbackCard({ entry }: { entry: Feedback }) {
  return <article className="doc-feedback">
    <time dateTime={entry.session_date}>{entry.session_date}</time>
    <h3>수업 요약</h3>
    <p className="preserve">{entry.summary}</p>
    {entry.next_focus&&<><h3>다음 수업에서 개선할 점</h3><p className="preserve">{entry.next_focus}</p></>}
    {entry.home_exercises&&<><h3>집에서 할 운동</h3><p className="preserve">{entry.home_exercises}</p></>}
  </article>;
}

export function MemberDocFeedback({ db, clientId, latest = false }: {
  db: SupabaseClient; clientId: string; latest?: boolean;
}) {
  const [entries,setEntries] = useState<Feedback[]>([]);
  const [status,setStatus] = useState('');
  useEffect(() => {
    let active = true;
    readFeedback(db,clientId,latest?1:50).then(rows=>{
      if (!active) return;
      setEntries(rows);
      if (!rows.length) setStatus('아직 공유받은 문서 피드백이 없습니다.');
    }).catch(()=>{
      if (active) setStatus('문서 피드백을 불러오지 못했습니다. 새로고침해 주세요.');
    });
    return ()=>{ active = false; };
  },[db,clientId,latest]);
  if (latest && !entries.length) return null;
  return <section className="card">
    <h2>{latest?'최근 문서 피드백':'문서에서 공유된 피드백'}</h2>
    {entries.map(entry=><DocFeedbackCard key={entry.id} entry={entry}/>)}
    {status&&<p className="muted" role="status">{status}</p>}
  </section>;
}

export function TrainerDocFeedback({ db, clientId, memberName }: {
  db: SupabaseClient; clientId: string; memberName: string;
}) {
  const [url,setUrl] = useState('');
  const [raw,setRaw] = useState('');
  const [docs,setDocs] = useState<DocLink[]>([]);
  const [excerpts,setExcerpts] = useState<DraftExcerpt[]>([]);
  const [selected,setSelected] = useState('');
  const [date,setDate] = useState('');
  const [summary,setSummary] = useState('');
  const [focus,setFocus] = useState('');
  const [exercises,setExercises] = useState('');
  const [entries,setEntries] = useState<Feedback[]>([]);
  const [preview,setPreview] = useState<Feedback|null>(null);
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState('');
  const [ready,setReady] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([readDocs(db,clientId),readFeedback(db,clientId),listDraftExcerpts(db,clientId)]).then(([links,posts,drafts])=>{
      if (!active) return;
      setDocs(links);
      setExcerpts(drafts);
      if (links.length===1) setSelected(links[0].id);
      setEntries(posts);
      setReady(true);
    }).catch(()=>{
      if (active) setStatus('연결된 문서를 불러오지 못했습니다. 화면을 새로고침해 주세요.');
    });
    return ()=>{ active = false; };
  },[db,clientId]);

  async function link() {
    const key = docKey(url);
    if (!key) { setStatus('Google Docs의 문서 링크를 확인해 주세요.'); return; }
    if (!raw.trim()) { setStatus('Google Docs 본문을 복사해 붙여넣어 주세요.'); return; }
    setBusy(true);
    try {
      const { error } = await db.rpc('stage_member_source',{ c:clientId,t:'google_doc',k:key,
        batch:[{locator:'원본 전체',raw}] });
      if (error?.code==='23505') { setStatus('이미 다른 회원에 연결된 문서입니다.'); return; }
      if (error) throw error;
      const links = await readDocs(db,clientId);
      setDocs(links);
      setSelected(links.find(item=>item.doc_key===key)?.id??'');
      setUrl('');
      setRaw('');
      setPreview(null);
      setStatus('문서를 연결했습니다. 회원에게 전달할 내용을 작성해 주세요.');
    } catch {
      setStatus('문서 연결을 확인하지 못했습니다. 같은 내용으로 다시 시도할 수 있습니다.');
    } finally { setBusy(false); }
  }

  async function publish() {
    if (!preview || !selected) return;
    setBusy(true);
    try {
      const { error } = await db.rpc('publish_member_doc_feedback',{
        c:clientId,i:selected,d:preview.session_date,s:preview.summary,e:preview.home_exercises,future:preview.next_focus,
      });
      if (error) throw error;
      setStatus(memberName+' 회원에게 공유했습니다.');
      setPreview(null);
      setSummary('');
      setExercises('');
      setFocus('');
      setEntries(await readFeedback(db,clientId));
    } catch {
      setStatus('공유 결과를 확인하지 못했습니다. 화면을 새로고침해 확인해 주세요.');
    } finally { setBusy(false); }
  }

  async function hide(entry: Feedback) {
    if (!confirm(memberName+' 회원에게 공유한 '+entry.session_date+' 피드백을 숨길까요?')) return;
    setBusy(true);
    try {
      const { error } = await db.rpc('hide_member_doc_feedback',{c:clientId,f:entry.id});
      if (error) throw error;
      setEntries(await readFeedback(db,clientId));
      setStatus('회원 화면에서 숨겼습니다.');
    } catch {
      setStatus('숨김 결과를 확인하지 못했습니다. 화면을 새로고침해 확인해 주세요.');
    } finally { setBusy(false); }
  }

  function useExcerpt(excerpt:DraftExcerpt) {
    const dateFromDoc=excerpt.verified_date??excerpt.source_date??'';
    if((summary.trim()||exercises.trim()) && (date!==dateFromDoc || selected!==excerpt.import_id) &&
       !confirm('다른 수업의 초안입니다. 작성 중인 요약과 운동 안내를 비우고 이 초안을 불러올까요?'))return;
    if(date!==dateFromDoc || selected!==excerpt.import_id){setSummary('');setExercises('');setFocus('');}
    setSelected(excerpt.import_id);
    setDate(dateFromDoc);
    if(excerpt.raw.section==='summary')setSummary(excerpt.raw.text);
    else setExercises(excerpt.raw.text);
    setPreview(null);
    setStatus('원본에서 회원용 문구를 불러왔습니다. 공유하기 전에 확인해 주세요.');
  }

  const currentDoc = docs.find(item=>item.id===selected);
  return <section className="card doc-workflow">
    <h2>Google Docs 피드백</h2>
    <p>받는 회원 <strong>{memberName}</strong></p>
    <details open={docs.length===0}>
      <summary>{docs.length?'문서 추가 또는 원본 업데이트':'Google Docs 연결'}</summary>
      <form onSubmit={event=>{event.preventDefault();void link();}}>
        <label className="field">Google Docs 링크<input type="url" required inputMode="url"
          value={url} onChange={event=>setUrl(event.target.value)} /></label>
        <label className="field">Google Docs 본문
          <textarea rows={5} required maxLength={120000} value={raw} onChange={event=>setRaw(event.target.value)}/>
        </label>
        <p className="muted">본문 보관은 트레이너 전용입니다. Docs 수정본은 같은 링크와 새 본문으로 가져올 수 있습니다.</p>
        <button type="submit" disabled={busy||!ready}>문서 연결</button>
      </form>
    </details>
    {excerpts.length>0&&<details>
      <summary>기존 Docs에서 정리한 회원용 초안 ({excerpts.length})</summary>
      {excerpts.map(excerpt=><details key={excerpt.id}>
        <summary>{excerpt.verified_date??excerpt.source_date??'수업일 미기재'} · {excerpt.raw.section==='summary'?'수업 요약':'운동 안내'}</summary>
        <p className="preserve">{excerpt.raw.text}</p>
        <button className="secondary" onClick={()=>useExcerpt(excerpt)}>편집란에 넣기</button>
      </details>)}
    </details>}
    {docs.length>0&&<form onSubmit={event=>{
      event.preventDefault();
      if (!selected || !summary.trim()) { setStatus('문서와 회원용 수업 요약을 확인해 주세요.'); return; }
      setStatus('');
      setPreview({ id:'preview',session_date:date,summary:summary.trim(),home_exercises:exercises.trim(),next_focus:focus.trim() });
    }} onChange={()=>setPreview(null)}>
      {docs.length>1&&<label className="field">연결할 원본 문서
        <select required value={selected} onChange={event=>setSelected(event.target.value)}>
          <option value="">문서 선택</option>
          {docs.map((item,index)=><option key={item.id} value={item.id}>문서 {index+1} · {item.doc_key.slice(-6)}</option>)}
        </select>
      </label>}
      {currentDoc&&<p><a href={'https://docs.google.com/document/d/'+encodeURIComponent(currentDoc.doc_key)+'/edit'}
        target="_blank" rel="noreferrer">원본 Google Docs 열기</a></p>}
      <label className="field">실제 수업일<input type="date" required max={kstDate(new Date())}
        value={date} onChange={event=>setDate(event.target.value)} /></label>
      <label className="field">회원용 수업 요약<textarea required rows={3} maxLength={1500}
        value={summary} onChange={event=>setSummary(event.target.value)} /></label>
      <label className="field">다음 수업에서 개선할 점 (선택)<textarea rows={3} maxLength={1500}
        value={focus} onChange={event=>setFocus(event.target.value)} /></label>
      <label className="field">집에서 할 운동 (선택)<textarea rows={3} maxLength={2000}
        value={exercises} onChange={event=>setExercises(event.target.value)} /></label>
      <button type="submit" disabled={busy}>회원 화면 미리보기</button>
    </form>}
    {preview&&<section className="doc-preview">
      <h3>{memberName} 회원에게 보이는 내용</h3>
      <DocFeedbackCard entry={preview}/>
      <button disabled={busy} onClick={()=>void publish()}>이 회원에게 공유</button>
    </section>}
    <p role="status">{status}</p>
    {entries.length>0&&<details>
      <summary>현재 공유 중인 피드백 ({entries.length})</summary>
      {entries.map(entry=><div key={entry.id}>
        <DocFeedbackCard entry={entry}/>
        <button className="secondary" disabled={busy} onClick={()=>void hide(entry)}>공유 숨기기</button>
      </div>)}
    </details>}
  </section>;
}
