import { useState, type ReactNode } from 'react';
import { kstDate, monthGrid, shiftMonth } from './domain';

type Row = Record<string, any>;
const statusNames: Record<string,string> = {
  scheduled: '예정', completed: '완료', cancelled: '취소', no_show: '노쇼',
};
const clock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit',
});

export function ClassCalendar({ appointments, memberNames, renderActions }: {
  appointments: Row[];
  memberNames?: Record<string,string>;
  renderActions?: (appointment: Row) => ReactNode;
}) {
  const today = kstDate();
  const currentMonth = today.slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [selected, setSelected] = useState('');
  const grouped = new Map<string,Row[]>();
  for (const item of appointments) {
    const day = kstDate(item.start_at);
    if (!day.startsWith(month + '-')) continue;
    const existing = grouped.get(day) ?? [];
    existing.push(item);
    grouped.set(day, existing);
  }
  const monthly = [...grouped.values()].flat()
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  const visible = selected ? monthly.filter(item => kstDate(item.start_at) === selected) : monthly;
  const completedCount = monthly.filter(item => item.status === 'completed').length;
  const scheduledCount = monthly.filter(item => item.status === 'scheduled').length;
  const [year, monthNumber] = month.split('-').map(Number);

  function moveMonth(target: string) {
    setMonth(target);
    setSelected('');
  }

  return <section className="card class-calendar" aria-label="수업 달력">
    <div className="calendar-toolbar">
      <button type="button" className="secondary" aria-label="이전 달"
        onClick={() => moveMonth(shiftMonth(month,-1))}>‹</button>
      <h2 aria-live="polite">{year}년 {monthNumber}월</h2>
      <button type="button" className="secondary" aria-label="다음 달"
        onClick={() => moveMonth(shiftMonth(month,1))}>›</button>
      <button type="button" className="secondary" onClick={() => moveMonth(currentMonth)}>이번 달</button>
    </div>
    <p className="calendar-summary">이번 달 완료 <strong>{completedCount}회</strong> · 예정 <strong>{scheduledCount}회</strong></p>
    <div className="calendar-grid">
      {['일','월','화','수','목','금','토'].map(day => <span key={day} className="calendar-weekday">{day}</span>)}
      {monthGrid(month).map(day => {
        if (!day.startsWith(month + '-')) return <span key={day} aria-hidden="true" className="calendar-empty"/>;
        const classes = grouped.get(day) ?? [];
        const statuses = Object.keys(statusNames).filter(status => classes.some(item => item.status === status));
        return <button key={day} type="button" className="calendar-day"
          aria-pressed={selected===day} aria-current={day===today?'date':undefined}
          aria-label={`${day}, ${classes.length ? `수업 ${classes.length}건, ${statuses.map(k=>statusNames[k]).join(', ')}` : '수업 없음'}`}
          onClick={() => setSelected(selected===day ? '' : day)}>
          <strong>{Number(day.slice(-2))}</strong>
          {classes.length>0 && <small>{classes.length}건</small>}
          <span className="calendar-dots" aria-hidden="true">{statuses.map(status =>
            <i key={status} data-state={status}/>)}</span>
        </button>;
      })}
    </div>
    <div className="calendar-legend" aria-label="수업 상태 범례">{Object.entries(statusNames).map(([key, label]) =>
      <span key={key}><i data-state={key}/>{label}</span>)}</div>
    <div className="calendar-toolbar calendar-list-title">
      <h3>{selected ? `${Number(selected.slice(5,7))}월 ${Number(selected.slice(8))}일 수업` : '이달 수업 내역'}</h3>
      {selected && <button type="button" className="secondary" onClick={()=>setSelected('')}>이달 전체 보기</button>}
    </div>
    {visible.length===0 && <p className="muted">표시할 수업이 없습니다.</p>}
    {visible.map(item => <article key={item.id} className="line calendar-appointment">
      <div>
        <b>{kstDate(item.start_at).slice(5).replace('-', '월 ')}일 · {clock.format(new Date(item.start_at))}–{clock.format(new Date(item.end_at))}</b>
        {memberNames?.[item.client_id] && <small>{memberNames[item.client_id]}</small>}
      </div>
      <span className="class-status" data-state={item.status}>{statusNames[item.status] ?? item.status}</span>
      {renderActions && <div className="calendar-actions">{renderActions(item)}</div>}
    </article>)}
  </section>;
}
