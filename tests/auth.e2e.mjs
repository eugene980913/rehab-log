import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { chromium, devices, webkit } from 'playwright';

const appUrl = 'http://127.0.0.1:4173';
const apiUrl = 'http://127.0.0.1:54321';
const mailUrl = 'http://127.0.0.1:54324';
const databaseUrl = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const trainer = 'trainer-e2e@example.com';
const member = 'member-e2e@example.com';
const localServiceKey = process.env.REHAB_LOCAL_SERVICE_KEY;
const mode = process.argv[2];

assert.ok(localServiceKey, 'The isolated Supabase service key is required');
assert.ok(['chromium', 'webkit'].includes(mode), 'Pass chromium or webkit');

async function seed() {
  const admin = createClient(apiUrl, localServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  for (const email of [trainer, member]) {
    const { error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    assert.equal(error, null, `Could not create fixture identity ${email}`);
  }

  execFileSync('psql', [databaseUrl, '--set=ON_ERROR_STOP=1'], {
    input: `
      begin;
      insert into public.workspaces(id,name)
      values ('20000000-0000-0000-0000-000000000001','E2E Rehab Log');
      insert into public.memberships(workspace_id,user_id,role)
      select '20000000-0000-0000-0000-000000000001',id,
        case when email='${trainer}' then 'trainer' else 'member' end
      from auth.users where email in ('${trainer}','${member}');
      insert into public.clients(id,workspace_id,trainer_id,auth_user_id,display_name,email)
      values ('30000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001',
        (select id from auth.users where email='${trainer}'),
        (select id from auth.users where email='${member}'),
        '테스트 회원','${member}');
      insert into public.program_versions(client_id,version,items)
      values ('30000000-0000-0000-0000-000000000001',1,
        '[{"name":"의자에서 일어서기","sets":2,"reps":10,"weight_kg":null,"target_rpe":null}]');
      commit;
    `,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
}

async function getJson(path) {
  const response = await fetch(mailUrl + path, { signal: AbortSignal.timeout(5000) });
  assert.ok(response.ok, `Mailpit returned HTTP ${response.status}`);
  return response.json();
}

async function otpFor(email) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const { messages = [] } = await getJson('/api/v1/messages');
    const item = messages.find(message => message.To?.some(to => to.Address === email));
    if (item) {
      const message = await getJson('/api/v1/message/' + encodeURIComponent(item.ID));
      const otp = (message.Text || message.HTML || '').match(/\b\d{6}\b/)?.[0];
      assert.ok(otp, 'The email did not contain a six-digit OTP');
      return otp;
    }
    await delay(500);
  }
  assert.fail(`No OTP delivered to the local inbox for ${email}`);
}

async function login(page, email, checkIncorrectCode) {
  await page.goto(appUrl);
  await page.getByRole('heading', { name: '이메일로 로그인' }).waitFor();
  await page.getByRole('textbox', { name: '이메일' }).fill(email);
  const otpRequest = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/auth/v1/otp' && response.request().method() === 'POST');
  await page.getByRole('button', { name: '인증번호 보내기' }).click();
  const otpResponse = await otpRequest;
  if (!otpResponse.ok()) {
    const { error_code: reason } = await otpResponse.json();
    assert.fail(`Supabase OTP request returned HTTP ${otpResponse.status()} (${reason ?? 'no error code'})`);
  }
  const field = page.getByRole('textbox', { name: '인증번호' });
  await field.waitFor();
  const otp = await otpFor(email);
  const submit = page.getByRole('button', { name: '인증 확인' });
  if (checkIncorrectCode) {
    const otherLastDigit = (Number(otp.at(-1)) + 1) % 10;
    await field.fill(otp.slice(0, -1) + otherLastDigit);
    await submit.click();
    await page.getByText('인증에 실패했습니다.', { exact: false }).waitFor();
  }
  await field.fill(otp);
  await submit.click();
}

async function logout(page) {
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await page.getByRole('button', { name: '로그아웃', exact: true }).click();
  const loginHeading = page.getByRole('heading', { name: '이메일로 로그인' });
  await loginHeading.waitFor();
  await page.reload();
  await loginHeading.waitFor();
}

await seed();
const browser = await (mode === 'webkit' ? webkit : chromium).launch();
const options = mode === 'webkit' ? devices['iPhone 13'] : {};
try {
  const trainerContext = await browser.newContext(options);
  const trainerPage = await trainerContext.newPage();
  await login(trainerPage, trainer, true);
  await trainerPage.getByRole('button', { name: '대시보드', exact: true }).waitFor();
  await trainerPage.getByRole('button', { name: '정산', exact: true }).waitFor();
  await trainerPage.getByRole('button', { name: '회원', exact: true }).click();
  await trainerPage.getByRole('heading', { name: '등록 회원' }).locator('..')
    .getByText('테스트 회원', { exact: true }).waitFor();
  await logout(trainerPage);
  await trainerContext.close();
  console.log('PASS trainer OTP, invalid OTP rejection, role access, logout');

  const memberContext = await browser.newContext(options);
  const memberPage = await memberContext.newPage();
  await login(memberPage, member, false);
  await memberPage.getByRole('heading', { name: '개인정보 동의', exact: true }).waitFor();
  const privacy = memberPage.getByRole('heading', { name: '개인정보 수집 및 이용' });
  const health = memberPage.getByRole('heading', { name: '건강정보 처리' });
  await privacy.locator('..').getByRole('button', { name: '별도 동의' }).click();
  await health.locator('..').getByRole('button', { name: '별도 동의' }).click();
  await memberPage.getByRole('heading', { name: '테스트 회원님, 오늘의 운동' }).waitFor();
  assert.equal(await memberPage.getByRole('button', { name: '정산', exact: true }).count(), 0);
  await memberPage.getByRole('button', { name: '운동 시작' }).click();
  await memberPage.getByRole('checkbox', { name: '의자에서 일어서기' }).check();
  await memberPage.getByRole('button', { name: '운동 기록 저장' }).click();
  await memberPage.getByText('운동 기록 저장 완료', { exact: true }).waitFor();
  await logout(memberPage);
  await memberContext.close();

  const result = execFileSync('psql', [databaseUrl, '-Atc', 'select count(*) from public.workouts']);
  assert.equal(result.toString().trim(), '1', 'Expected one persisted member workout');
  console.log('PASS member OTP, both consents, closed trainer menu, workout persistence, logout');
} finally {
  await browser.close();
}
