import React, { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Draft = {
  sourceType: 'google_doc' | 'google_sheet';
  sourceKey: string;
  records: unknown[];
};

type SourceRecord = {
  id: string;
  locator: string;
  source_date: string | null;
  reported_date: string | null;
  verified_date: string | null;
  date_status: 'missing' | 'conflict' | 'unverified' | 'verified';
  raw: unknown;
};

const dateLabels = { missing: '날짜 없음', conflict: '날짜 불일치', unverified: '검토 대기', verified: '수업일 확인' };

async function readSourceRecords(db: SupabaseClient, memberId: string) {
  const { data, error } = await db.from('member_source_records')
    .select('id,locator,source_date,reported_date,verified_date,date_status,raw')
    .eq('client_id', memberId).order('imported_at', { ascending: false }).order('id').limit(100);
  if (error) throw error;
  return data as SourceRecord[];
}

export function MemberSourceImport({ db, memberId, memberName }:{
  db: SupabaseClient;
  memberId: string;
  memberName: string;
}) {
  const [input, setInput] = useState('');
  const [records, setRecords] = useState<SourceRecord[]>([]);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    readSourceRecords(db, memberId).then(items => {
      if (current) setRecords(items);
    }).catch(() => {
      if (current) setStatus('보관한 원본 기록을 불러오지 못했습니다.');
    });
    return () => { current = false; };
  }, [db, memberId]);

  async function save() {
    if (saving) return;
    let draft: Draft;
    try {
      draft = JSON.parse(input);
      if (!draft || !['google_doc', 'google_sheet'].includes(draft.sourceType) ||
          typeof draft.sourceKey !== 'string' || !Array.isArray(draft.records) || !draft.records.length) throw Error();
    } catch {
      setStatus('가져오기 JSON의 원본 종류, 원본 ID, 기록 목록을 확인해 주세요.');
      return;
    }
    setSaving(true);
    setStatus('');
    try {
      const { data, error } = await db.rpc('stage_member_source', {
        c: memberId, t: draft.sourceType, k: draft.sourceKey, batch: draft.records,
      });
      if (error) {
        setStatus(error.code === '23505' ? '이미 다른 회원에게 연결된 원본입니다.' : '원본을 보관하지 못했습니다. 입력 형식과 날짜를 확인해 주세요.');
        return;
      }
      setInput('');
      setStatus(data ? `${data}건을 검토용으로 보관했습니다.` : '이미 보관한 기록입니다.');
      try {
        setRecords(await readSourceRecords(db, memberId));
      } catch {
        setStatus('저장했습니다. 원본 목록은 화면을 다시 열어 확인해 주세요.');
      }
    } catch {
      setStatus('저장 결과를 확인하지 못했습니다. 같은 원본을 다시 시도할 수 있습니다.');
    } finally {
      setSaving(false);
    }
  }

  return <details>
    <summary>Docs · Sheets 원본 가져오기</summary>
    <p className="muted">{memberName}님의 트레이너 검토용 기록입니다. 실제 회원 자료는 운영 환경에서만 가져오세요.</p>
    <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <label className="field">가져오기 JSON
        <textarea rows={4} required value={input} onChange={event => setInput(event.target.value)} />
      </label>
      <button disabled={saving}>원본 보관</button>
    </form>
    <p role="status">{status}</p>
    {records.length > 0 && <p className="muted">최근 보관 기록 최대 100건</p>}
    {records.map(record => <details key={record.id}>
      <summary>{record.locator} · {record.verified_date ?? record.source_date ?? '원본 날짜 없음'} · {dateLabels[record.date_status]}</summary>
      {record.verified_date && <p>확정 수업일 {record.verified_date} · 원본 날짜 {record.source_date ?? '미기재'}</p>}
      {record.reported_date && <p>별도 기재 날짜 {record.reported_date}</p>}
      <pre>{typeof record.raw === 'string' ? record.raw : JSON.stringify(record.raw, null, 2)}</pre>
    </details>)}
  </details>;
}
