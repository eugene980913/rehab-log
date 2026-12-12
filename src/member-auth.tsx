import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { koreanMobile } from './domain';

let inviteFromUrl = /^#member-invite=([a-f0-9]{64})$/.exec(location.hash)?.[1] ?? '';
if (inviteFromUrl) history.replaceState(null, '', location.pathname + location.search);

export function MemberAuth({ db }: { db: SupabaseClient }) {
  const [mode, setMode] = useState<'login' | 'enroll'>(inviteFromUrl ? 'enroll' : 'login');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const normalized = koreanMobile(phone);
    if (!normalized) return setMessage('010으로 시작하는 휴대전화 번호를 입력해 주세요.');
    if (mode === 'enroll' && (password.length < 10 || new TextEncoder().encode(password).length > 72)) {
      return setMessage('비밀번호를 10자 이상, UTF-8 기준 72바이트 이내로 설정해 주세요.');
    }

    setBusy(true);
    setMessage('');
    try {
      if (mode === 'enroll') {
        const { error } = await db.functions.invoke('member-enroll', {
          body: { phone: normalized, password, token: inviteFromUrl },
        });
        if (error) {
          return setMessage('등록하지 못했습니다. 번호와 초대 링크를 확인해 주세요.');
        }
        inviteFromUrl = '';
        setMode('login');
      }
      const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalized));
      const identity = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
      const email = identity.slice(0,48) + '@members.rehablog.example.com';
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) setMessage('로그인하지 못했습니다. 전화번호와 비밀번호를 확인해 주세요.');
    } catch {
      setMessage('연결에 실패했습니다. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="login">
    <div className="brand">REHAB LOG</div>
    <h1>{mode === 'enroll' ? '회원 계정 등록' : '회원 로그인'}</h1>
    <p className="muted">{mode === 'enroll'
      ? '트레이너에게 등록한 전화번호를 입력하고 비밀번호를 정해 주세요.'
      : '등록된 전화번호로 수업 일정과 기록을 확인할 수 있습니다.'}</p>
    <form onSubmit={submit}>
      <label className="field">휴대전화 번호
        <input type="tel" required autoComplete="username" value={phone} placeholder="010-1234-5678"
          onChange={e => setPhone(e.target.value)} />
      </label>
      <label className="field">{mode === 'enroll' ? '새 비밀번호' : '비밀번호'}
        <input type="password" required value={password} minLength={mode === 'enroll' ? 10 : undefined}
          autoComplete={mode === 'enroll' ? 'new-password' : 'current-password'}
          onChange={e => setPassword(e.target.value)} />
      </label>
      <button disabled={busy}>{mode === 'enroll' ? '등록하고 로그인' : '로그인'}</button>
      <p role="status">{message}</p>
    </form>
    {mode === 'enroll' && <button className="secondary" disabled={busy}
      onClick={() => { setMode('login'); setMessage(''); }}>이미 등록했다면 로그인</button>}
    <a href={location.pathname + '?login=trainer'}>트레이너 이메일 로그인</a>
  </main>;
}

export const useMemberLogin = Boolean(inviteFromUrl) ||
  new URLSearchParams(location.search).get('login') === 'member';
