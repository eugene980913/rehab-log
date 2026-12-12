import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { balance, settlement } from './domain';
import './style.css';

type Role = 'trainer' | 'member';

const won = new Intl.NumberFormat('ko-KR', { style: 'currency', currency: 'KRW' });
const exercises = [
  { name: '의자에서 일어서기', plan: '10회 · 2세트' },
  { name: '뒤꿈치 들기', plan: '12회 · 2세트' },
];

function Demo() {
  const [role, setRole] = useState<Role>('trainer');
  const [entries, setEntries] = useState([{ label: '8회권 등록', delta: 8 }]);
  const [completed, setCompleted] = useState(false);
  const [exerciseLog, setExerciseLog] = useState<string[]>([]);
  const remaining = balance(entries);
  const net = settlement(80_000, 13_000, 3.3).net;

  function changeSession() {
    setEntries([...entries, completed
      ? { label: '완료 취소', delta: 1 }
      : { label: '수업 완료', delta: -1 }]);
    setCompleted(!completed);
  }

  function toggleExercise(name: string) {
    setExerciseLog(exerciseLog.includes(name)
      ? exerciseLog.filter(exercise => exercise !== name)
      : [...exerciseLog, name]);
  }

  return (
    <div className="app">
      <aside>
        <div className="brand">REHAB LOG <small>공개 데모</small></div>
        <nav aria-label="체험 화면">
          <button className={role === 'trainer' ? 'active' : ''} aria-pressed={role === 'trainer'}
            onClick={() => setRole('trainer')}>트레이너</button>
          <button className={role === 'member' ? 'active' : ''} aria-pressed={role === 'member'}
            onClick={() => setRole('member')}>회원</button>
        </nav>
      </aside>
      <main>
        <header>
          <div>
            <span className="eyebrow">샘플 회원 · 가상 데이터</span>
            <h1>{role === 'trainer' ? '수업 관리' : '오늘의 운동'}</h1>
            <p className="muted">체험 기록은 페이지를 새로고침하면 초기화됩니다.</p>
          </div>
        </header>
        <div className="metrics" aria-live="polite">
          <div className="card"><small>수업권 잔여</small><strong>{remaining}회</strong></div>
          <div className="card"><small>수업 상태</small><strong>{completed ? '완료' : '예정'}</strong></div>
          {role === 'trainer'
            ? <div className="card"><small>카드 결제 수업 실수령</small>
                <strong>{won.format(completed ? (net ?? 0) : 0)}</strong></div>
            : <div className="card"><small>오늘 완료한 운동</small>
                <strong>{exerciseLog.length}/{exercises.length}</strong></div>}
        </div>
        {role === 'trainer' ? <>
          <section className="card">
            <h2>토요일 오전 10시 수업</h2>
            <p>샘플 회원 · 60분</p>
            <button className={completed ? 'secondary' : ''} onClick={changeSession}>
              {completed ? '완료 취소' : '수업 완료'}
            </button>
          </section>
          <section className="card">
            <h2>수업권 거래 내역</h2>
            {entries.map(({ label, delta }, index) => (
              <div className="line" key={index}>
                <span>{label}</span><strong>{delta > 0 ? '+' : ''}{delta}회</strong>
              </div>
            ))}
          </section>
        </> : <>
          <section className="card">
            <h2>샘플 운동 프로그램</h2>
            {exercises.map(({ name, plan }) => (
              <label className="line" key={name}>
                <span><strong>{name}</strong><small>{plan}</small></span>
                <span className="check">
                  <input type="checkbox" checked={exerciseLog.includes(name)}
                    onChange={() => toggleExercise(name)} />완료
                </span>
              </label>
            ))}
          </section>
          <section className="card">
            <h2>다음 수업</h2>
            <p>{completed ? '예정된 수업이 없습니다.' : '토요일 오전 10시 · 60분'}</p>
          </section>
        </>}
        <a href="https://github.com/eugene980913/rehab-log">GitHub에서 소스 보기</a>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Demo />);
