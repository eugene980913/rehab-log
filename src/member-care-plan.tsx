import React,{useEffect,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {kstDate} from './domain';

type Values=Record<string,string|number|null>;
type Item={id:string;kind:string;date:string|null;data:Values;active:boolean;conflict?:boolean};
type Workout={id:string;item_id:string;performed_at:string;status:string;actual:string|null;rpe:number|null;reaction:string|null};
const titles:Record<string,string>={goal:'장기 목표',symptom:'부위별 통증 · 몸 상태',exercise:'개인 운동 처방'};
const fields:Record<string,[string,string][]>={
 goal:[['pain','통증 개선'],['function','일상생활 개선'],['painCheck','통증 확인 기준'],['functionCheck','기능 확인 기준']],
 symptom:[['body','부위'],['side','방향'],['condition','발생 조건'],['before','수업 전 NRS'],['after','수업 후 NRS'],['followUp','다음 확인 NRS'],['observation','관찰']],
 exercise:[['name','운동'],['priority','필수 · 선택'],['load','권장 부하'],['dose','권장 수행량'],['purpose','목적'],['cue','핵심 큐잉'],['caution','주의사항']],
};
function Detail({kind,data}:{kind:string;data:Values}){
 return <dl className="care-values">{fields[kind]?.map(([key,label])=>data[key]==null||data[key]===''?null:<React.Fragment key={key}><dt>{label}</dt><dd>{data[key]}</dd></React.Fragment>)}</dl>;
}
function PainChart({items}:{items:Item[]}){
 const keys=[...new Set(items.map(i=>[i.data.body,i.data.side].filter(Boolean).join(' · ')))].filter(Boolean);
 const [area,setArea]=useState('');
 const chosen=keys.includes(area)?area:keys[0];
 const entries=items.filter(i=>i.date&&[i.data.body,i.data.side].filter(Boolean).join(' · ')===chosen).sort((a,b)=>a.date!.localeCompare(b.date!));
 const hasMeasurements=entries.some(i=>typeof i.data.before==='number'||typeof i.data.after==='number'||typeof i.data.followUp==='number');
 if(!keys.length)return null;
 return <><label className="field">통증 부위<select value={chosen} onChange={e=>setArea(e.target.value)}>{keys.map(k=><option key={k}>{k}</option>)}</select></label>
 {hasMeasurements?<><p className="muted">수업 전 ● · 수업 후 ◆ · 다음 확인 ▲</p><svg viewBox="0 0 320 135" role="img" aria-label={chosen+'의 날짜별 통증 NRS'}>
 {[0,2,4,6,8,10].map(n=><g key={n}><text x="1" y={114-n*10} fontSize="10">{n}</text><line x1="24" x2="316" y1={110-n*10} y2={110-n*10} stroke="#d7e3de"/></g>)}
 {entries.map((entry,i)=>{const x=36+i*258/Math.max(entries.length-1,1);return <g key={entry.id}><title>{entry.date}</title>
 {['before','after','followUp'].map((field,j)=>typeof entry.data[field]==='number'?<text key={field} x={x-6+j*8} y={114-Number(entry.data[field])*10} fill={['#145e50','#a34a23','#24407c'][j]} fontSize="10">{['●','◆','▲'][j]}</text>:null)}
 <text x={x} y="128" textAnchor="middle" fontSize="8">{entry.date!.slice(5)}</text></g>;})}</svg></>:<p className="muted">기록된 NRS가 없습니다. 아래 관찰 내용을 확인할 수 있습니다.</p>}</>;
}
function Log({db,item,done}:{db:SupabaseClient;item:Item;done:()=>void}){
 const [status,setStatus]=useState('completed'),[actual,setActual]=useState(''),[rpe,setRpe]=useState(''),[reaction,setReaction]=useState(''),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 const [request,setRequest]=useState(()=>crypto.randomUUID());
 return <details><summary>실제 운동 기록 추가</summary><form onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setMsg('');
 try{const {error}=await db.rpc('log_member_care_workout',{q:request,r:item.id,s:status,a:actual,p:rpe===''?null:Number(rpe),n:reaction});
 if(error)throw error;setRequest(crypto.randomUUID());setActual('');setRpe('');setReaction('');setMsg('수행 기록을 저장했습니다.');done();}
 catch{setMsg('수행 기록을 저장하지 못했습니다.');}finally{setBusy(false);}}}>
 <label className="field">수행 상태<select value={status} onChange={e=>setStatus(e.target.value)}><option value="completed">완료</option><option value="partial">일부 수행</option><option value="skipped">미수행</option></select></label>
 <label className="field">실제 수행량<input maxLength={500} value={actual} onChange={e=>setActual(e.target.value)}/></label>
 <label className="field">RPE (0–10)<input type="number" min="0" max="10" step="any" value={rpe} onChange={e=>setRpe(e.target.value)}/></label>
 <label className="field">증상 반응<input maxLength={500} value={reaction} onChange={e=>setReaction(e.target.value)}/></label>
 <button disabled={busy}>수행 기록 저장</button><p role="status">{msg}</p></form></details>;
}
export function CarePlan({db,clientId,trainer=false,mode='all',refresh=0}:{db:SupabaseClient;clientId:string;trainer?:boolean;mode?:'all'|'home'|'progress'|'workout';refresh?:number}){
 const [items,setItems]=useState<Item[]>([]),[logs,setLogs]=useState<Workout[]>([]),[version,setVersion]=useState(0),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 const reload=()=>setVersion(x=>x+1);
 useEffect(()=>{let live=true;(async()=>{
 const result=await db.from('member_care_items').select('source_record_id,kind,observed_on,details,withdrawn_at').eq('client_id',clientId).order('observed_on',{ascending:false}).limit(500);
 if(result.error)throw result.error;
 const published:Item[]=(result.data??[]).map(x=>({id:x.source_record_id,kind:x.kind,date:x.observed_on,data:x.details,active:!x.withdrawn_at}));
 let rows=published.filter(x=>x.active);
 if(trainer){
 const drafts=await db.from('member_source_records').select('id,import_id,locator,source_date,verified_date,date_status,raw').eq('client_id',clientId).contains('raw',{type:'care_draft'}).order('imported_at',{ascending:false}).limit(500);
 if(drafts.error)throw drafts.error;
 const seen=new Set<string>();
 const latest=(drafts.data??[]).filter(d=>{const k=d.import_id+'|'+d.locator;if(seen.has(k))return false;seen.add(k);return true;});
 const versions=[...latest,...(drafts.data??[]).filter(d=>!latest.some(x=>x.id===d.id)&&published.some(p=>p.id===d.id&&p.active))];
 rows=versions.map(d=>({id:d.id,kind:d.raw.kind,date:d.verified_date??d.source_date,data:{...d.raw,observation:d.raw.publicObservation},active:published.some(x=>x.id===d.id&&x.active),conflict:d.date_status==='conflict'}));
 }
 const performance=await db.from('member_care_workouts').select('id,item_id,performed_at,status,actual,rpe,reaction').eq('client_id',clientId).order('performed_at',{ascending:false}).limit(100);
 if(performance.error)throw performance.error;if(live){setItems(rows);setLogs(performance.data as Workout[]);}
 })().catch(()=>{if(live)setMsg('목표와 운동 처방을 불러오지 못했습니다.');});return()=>{live=false;};},[db,clientId,trainer,version,refresh]);
 async function review(item:Item){setBusy(true);setMsg('');try{const {error}=await db.rpc('review_member_care_item',{r:item.id,approve:!item.active});if(error)throw error;setMsg(item.active?'공개를 취소했습니다.':'회원에게 공개했습니다.');reload();}catch{setMsg('변경을 저장하지 못했습니다.');}finally{setBusy(false);}}
 const kinds=mode==='progress'?['symptom','goal']:mode==='workout'?['exercise']:mode==='home'?['goal','symptom']:Object.keys(titles);
 const mandatory=items.filter(x=>x.kind==='exercise'&&String(x.data.priority??'').trim()==='필수');
 const completed=mandatory.filter(x=>logs.some(l=>l.item_id===x.id&&l.status==='completed'&&kstDate(l.performed_at)===kstDate()));
 return <section className="card"><h2>{trainer?'목표 · 몸 상태 · 운동 처방 검토':mode==='home'?'나의 목표와 몸 상태':'목표와 운동 관리'}</h2>
 {mode==='home'&&mandatory.length>0&&<p>오늘 필수 운동 {completed.length}/{mandatory.length} 완료</p>}
 {msg&&<p role="status">{msg}</p>}
 {kinds.map(kind=>{const list=items.filter(i=>i.kind===kind);return <section key={kind}><h3>{titles[kind]}</h3>
 {kind==='symptom'&&mode==='progress'&&<PainChart items={list}/>}
 {!list.length&&<p className="muted">표시할 기록이 없습니다.</p>}
 {(mode==='home'&&kind==='symptom'?list.slice(0,3):list).map(item=><details key={item.id} open={mode==='home'}>
 <summary>{[item.date,item.data.name??item.data.body??item.data.pain,trainerLabel(trainer,item)].filter(Boolean).join(' · ')}</summary>
 <Detail kind={kind} data={item.data}/>
 {trainer&&<button disabled={busy||item.conflict&&!item.active} onClick={()=>void review(item)}>{item.active?'공개 취소':'검토 완료 · 회원에게 공개'}</button>}
 {!trainer&&kind==='exercise'&&mode==='workout'&&<Log db={db} item={item} done={reload}/>}
 </details>)}</section>;})}
 {(trainer||mode==='workout')&&logs.length>0&&<><h3>실제 개인 운동 수행 이력</h3>{logs.map(l=><details key={l.id}><summary>{kstDate(l.performed_at)} · {l.status==='completed'?'완료':l.status==='partial'?'일부 수행':'미수행'}</summary><p>{items.find(i=>i.id===l.item_id)?.data.name}</p>{l.actual&&<p>수행량 {l.actual}</p>}{l.rpe!==null&&<p>RPE {l.rpe}</p>}{l.reaction&&<p>증상 반응 {l.reaction}</p>}</details>)}</>}
 </section>;
}
function trainerLabel(trainer:boolean,item:Item){return trainer?(item.conflict?'날짜 확인 필요':item.active?'회원 공개':'검토 대기'):'';}
