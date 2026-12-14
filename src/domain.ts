export type Obj = Record<string,unknown>;
export const numberOrNull=(value:unknown):number|null=>value===null||value===undefined||value===''?null:Number(value);
export function nrs(value:unknown):boolean {return value===null||typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=10}
export function balance(entries:{delta:number}[]):number{return entries.reduce((s,x)=>s+x.delta,0)}
export function settlement(fee:number,rent:number,rate:number|null){if(!Number.isInteger(fee)||!Number.isInteger(rent)||fee<0||rent<0||rate!==null&&(!Number.isFinite(rate)||rate<0||rate>100))throw Error('정산 입력 오류');const tax=rate===null?null:Math.round(fee*rate/100);return {tax,net:tax===null?null:fee-rent-tax}}
export function kstDate(value:string|Date=new Date()){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value))}
export function recurring(start:string,count:number,interval:number){if(!Number.isInteger(count)||count<1||count>52||![7,14].includes(interval))throw Error('반복 규칙 오류');const t=Date.parse(start+'+09:00');if(!Number.isFinite(t))throw Error('날짜 오류');return Array.from({length:count},(_,i)=>new Date(t+i*interval*86400000).toISOString())}
const isObj=(x:unknown):x is Obj=>typeof x==='object'&&x!==null&&!Array.isArray(x);
const text=(x:unknown)=>typeof x==='string'&&x.trim().length>0;
const nonneg=(x:unknown,integer=false)=>x===null||typeof x==='number'&&Number.isFinite(x)&&x>=0&&(!integer||Number.isInteger(x));
export function parseImport(raw:string,date:string):Obj{if(raw.length>200000)throw Error('입력 크기 초과');const o:unknown=JSON.parse(raw);if(!isObj(o)||o.schema_version!==1||o.session_date!==date)throw Error('schema_version 또는 수업 날짜 불일치');const keys=['observations','exercises','symptoms','hypotheses','feedback','next_plan'];if(Object.keys(o).some(k=>!['schema_version','session_date',...keys].includes(k)))throw Error('허용되지 않은 최상위 필드');for(const k of keys)if(!Array.isArray(o[k]))throw Error(k+' 배열 필요');for(const k of ['observations','feedback','next_plan'])if(!(o[k] as unknown[]).every(text))throw Error(k+' 문자열 배열 필요');for(const [i,x] of (o.exercises as unknown[]).entries()){if(!isObj(x)||!text(x.name)||!nonneg(x.sets,true)||!nonneg(x.reps,true)||!nonneg(x.weight_kg)||!nrs(x.rpe))throw Error(`exercises[${i}] 값 확인`)}for(const [i,x] of (o.symptoms as unknown[]).entries()){if(!isObj(x)||!text(x.body_site)||!text(x.task)||!['before','after','followup'].includes(String(x.timing))||!nrs(x.nrs))throw Error(`symptoms[${i}] 값 확인`)}for(const [i,x] of (o.hypotheses as unknown[]).entries()){if(!isObj(x)||!text(x.description)||!['unverified','supported','repeated','opposed','rejected'].includes(String(x.status))||!(x.evidence===null||typeof x.evidence==='string'))throw Error(`hypotheses[${i}] 값 확인`)}return o}
export function csv(rows:Obj[]):string{if(!rows.length)return '';const keys=Object.keys(rows[0]);const esc=(x:unknown)=>{let t=x===null||x===undefined?'':typeof x==='object'?JSON.stringify(x):String(x);if(/^[\s]*[=+\-@]/.test(t)&&typeof x==='string')t="'"+t;return '"'+t.replaceAll('"','""')+'"'};return '\ufeff'+[keys.map(esc).join(','),...rows.map(r=>keys.map(k=>esc(r[k])).join(','))].join('\r\n')}

export function koreanMobile(value: string): string | null {
  const compact = value.trim().replace(/[\s-]/g, '');
  if (/^010\d{8}$/.test(compact)) return '+82' + compact.slice(1);
  if (/^\+8210\d{8}$/.test(compact)) return compact;
  return null;
}

// Calendar dates use KST date keys, with UTC only for calendar arithmetic.
export function shiftMonth(month: string, offset: number): string {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function monthGrid(month: string): string[] {
  const first = new Date(month + '-01T00:00:00Z');
  const base = first.getTime() - first.getUTCDay() * 86_400_000;
  return Array.from({length: 42}, (_, i) =>
    new Date(base + i * 86_400_000).toISOString().slice(0, 10));
}

export function consentState(clientId: string, rows: Obj[], version = 'v1') {
  const accepted = (kind: string) => rows.some(row =>
    row.client_id === clientId && row.version === version && row.kind === kind && row.withdrawn_at == null);
  const privacy = accepted('privacy');
  const health = accepted('health');
  return { privacy, health, complete: privacy && health };
}

// Archive the original cells. Only format the short display fields.
export function recordText(value:unknown):string {
  if(typeof value!=='string' && typeof value!=='number')return '';
  return String(value).split(/,\s+|[;\n] */).map(part=>part.trim()
    .replace(/\(수기\)/g,'')
    .trim())
    .filter(part=>part && !/^(?:반복(?: 실시)?|수기(?: 사진| 이미지)?|[-–—])$/.test(part)
      && !/미(?:확인|측정|기록|기재)|수기.*참조|^수기 (?:중량|운동명|사진|이미지)/.test(part))
    .join(', ');
}
