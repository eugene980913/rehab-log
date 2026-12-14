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
      insert into app_private.consent_notices(version,privacy,health) values ('v2','fixture privacy','fixture health');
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
  await page.getByRole('heading', { name: '트레이너 로그인' }).waitFor();
  await page.getByRole('button', { name: '첫 로그인 / 비밀번호 재설정' }).click();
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

async function logout(page, heading = '트레이너 로그인') {
  const logoutButton = page.locator('main > header').getByRole('button', {
    name: '로그아웃', exact: true,
  });
  await logoutButton.click();
  const loginHeading = page.getByRole('heading', { name: heading });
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
  const trainerPassword = 'Synthetic-trainer-password!25';
  await trainerPage.getByRole('button', {name:'설정',exact:true}).click();
  await trainerPage.getByLabel('새 비밀번호', {exact:true}).fill(trainerPassword);
  await trainerPage.getByLabel('새 비밀번호 확인', {exact:true}).fill('Different-fixture-password!93');
  await trainerPage.getByRole('button', {name:'비밀번호 저장',exact:true}).click();
  await trainerPage.getByText('두 비밀번호가 일치하지 않습니다.', {exact:true}).waitFor();
  await trainerPage.getByLabel('새 비밀번호 확인', {exact:true}).fill(trainerPassword);
  await trainerPage.getByRole('button', {name:'비밀번호 저장',exact:true}).click();
  await trainerPage.getByText('비밀번호를 저장했습니다.', {exact:false}).waitFor();
  await trainerPage.getByRole('button', { name: '회원', exact: true }).click();
  await trainerPage.getByRole('heading', { name: '등록 회원' }).locator('..')
    .getByText('테스트 회원', { exact: true }).waitFor();
  await trainerPage.getByText('기존 기록 한 번에 가져오기',{exact:true}).click();
  const bundle = {version:1,members:[{name:'가상 묶음 회원',sources:[{sourceType:'google_sheet',
    sourceKey:'fictional-bundle:123',records:[{locator:'행 2',sourceDate:'2026-11-07',
      raw:['2026-11-07','가상 묶음 운동','미확인','5회','미측정',0,null,'수기 이미지']}]}, {sourceType:'google_doc',
      sourceKey:'fictional-bundle-doc',records:[{locator:'원본 전체',raw:'가상 원문'},
      {locator:'회원 전달용 문단 1',sourceDate:'2026-11-07',raw:{type:'member_draft',section:'summary',text:'가상 묶음 초안'}}]}]}]};
  for(const expected of ['3건을 회원별로 연결했습니다.','이미 연결된 자료입니다.']){
    await trainerPage.getByLabel('기록 가져오기 파일').setInputFiles({
      name:'bundle.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bundle)),
    });
    await trainerPage.getByRole('button',{name:'트레이너 기록으로 연결'}).click();
    await trainerPage.getByText(expected,{exact:true}).waitFor();
  }
  const bulkRow=trainerPage.locator('.line').filter({hasText:'가상 묶음 회원'});
  assert.equal(await bulkRow.count(),1);
  await bulkRow.getByRole('button',{name:'상세',exact:true}).click();
  await trainerPage.getByText('가상 묶음 운동',{exact:true}).waitFor();
  const timeline=trainerPage.locator('.session-exercises');
  assert.doesNotMatch(await timeline.innerText(), /미확인|미측정|수기 이미지/);
  assert.match(await timeline.innerText(), /운동 후 0/);
  await trainerPage.getByRole("button",{name:"운동 처방",exact:true}).click();
  await trainerPage.getByRole("button",{name:"가상 묶음 운동",exact:true}).click();
  assert.equal(await trainerPage.getByLabel("운동명",{exact:true}).inputValue(),"가상 묶음 운동");
  assert.equal(await trainerPage.getByLabel("세트",{exact:true}).inputValue(),"");
  await trainerPage.getByRole("button",{name:"회원",exact:true}).click();
  await bulkRow.getByRole("button",{name:"상세",exact:true}).click();
  await trainerPage.getByRole('button',{name:'회원에게 전달',exact:true}).click();
  await trainerPage.getByText('기존 Docs에서 정리한 회원용 초안 (1)',{exact:true}).click();
  await trainerPage.getByText('2026-11-07 · 수업 요약',{exact:true}).click();
  await trainerPage.getByRole('button',{name:'편집란에 넣기',exact:true}).click();
  assert.equal(await trainerPage.getByLabel('회원용 수업 요약').inputValue(),'가상 묶음 초안');
  const phoneFixture = '+821000000018';
  const fixturePassword = 'A fictional account test 18';
  await trainerPage.getByLabel('이름', { exact: true }).fill('김민서');
  await trainerPage.getByRole('button', { name: '등록', exact: true }).click();
  const phoneRow = trainerPage.locator('.line').filter({ hasText: '김민서' });
  await phoneRow.getByRole('button', { name: '상세', exact: true }).click();
  await phoneRow.getByText('연락처 미등록', { exact: false }).waitFor();
  await trainerPage.getByLabel('새 휴대전화 번호').fill('010-0000-0018');
  await trainerPage.getByRole('button', { name: '전화번호 저장' }).click();
  await phoneRow.getByText(phoneFixture, { exact: false }).waitFor();
  await trainerPage.getByRole('button',{name:'트레이너 전용',exact:true}).click();
  await trainerPage.getByLabel('기록일',{exact:true}).fill('2026-11-07');
  await trainerPage.getByLabel('상태와 관찰',{exact:true}).fill('가상 비공개 상태 기록');
  await trainerPage.getByRole('button',{name:'트레이너 메모 저장',exact:true}).click();
  await trainerPage.getByText('트레이너 메모를 저장했습니다.',{exact:true}).waitFor();
  await trainerPage.getByText('Docs · Sheets 원본 가져오기', { exact: true }).click();
  const original = JSON.stringify({
    sourceType: 'google_sheet',
    sourceKey: 'fictional-source-id:123',
    records: [{ locator: '행 2', sourceDate: '2026-12-13', reportedDate: '2026-12-12', raw: ['2026-12-13', '가상 운동', null] }],
  });
  for (const result of ['1건을 검토용으로 보관했습니다.', '이미 보관한 기록입니다.']) {
    await trainerPage.getByLabel('가져오기 JSON').fill(original);
    const importResponse = trainerPage.waitForResponse(response => new URL(response.url()).pathname.endsWith('/stage_member_source'));
    await trainerPage.getByRole('button', { name: '원본 보관' }).click();
    const staged = await importResponse;
    if (!staged.ok()) {
      const { code, message } = await staged.json();
      assert.fail(`Staging fixture returned HTTP ${staged.status()} (${code}): ${message}`);
    }
    await trainerPage.getByText(result, { exact: true }).waitFor();
    await trainerPage.getByText('행 2 · 2026-12-13 · 날짜 불일치', { exact: true }).waitFor();
  }
  const verified = JSON.parse(original);
  verified.records[0].verifiedDate = '2026-12-12';
  await trainerPage.getByLabel('가져오기 JSON').fill(JSON.stringify(verified));
  await trainerPage.getByRole('button', { name: '원본 보관' }).click();
  await trainerPage.getByText('행 2 · 2026-12-12 · 수업일 확인', { exact: true }).click();
  await trainerPage.getByText('확정 수업일 2026-12-12 · 원본 날짜 2026-12-13', { exact: true }).waitFor();
  await trainerPage.getByText('행 2 · 2026-12-13 · 날짜 불일치', { exact: true }).waitFor();
  await trainerPage.getByRole('button',{name:'회원에게 전달',exact:true}).click();
  await trainerPage.getByLabel('Google Docs 링크').fill('https://docs.google.com/document/d/fictional-docs-source/edit');
  await trainerPage.getByLabel('Google Docs 본문').fill('가상 내부 검토 원문');
  await trainerPage.getByRole('button', {name:'문서 연결',exact:true}).click();
  await trainerPage.getByText('문서를 연결했습니다.', {exact:false}).waitFor();
  await trainerPage.getByLabel('실제 수업일').fill('2026-11-07');
  await trainerPage.getByLabel('회원용 수업 요약').fill('가상 회원용 피드백');
  await trainerPage.getByLabel('집에서 할 운동 (선택)').fill('가상 운동 안내 2세트');
  await trainerPage.getByLabel('다음 수업에서 개선할 점 (선택)').fill('가상 다음 목표');
  await trainerPage.getByRole('button', {name:'회원 화면 미리보기'}).click();
  await trainerPage.getByText('김민서 회원에게 보이는 내용').waitFor();
  await trainerPage.getByRole('button', {name:'이 회원에게 공유'}).click();
  await trainerPage.getByText('김민서 회원에게 공유했습니다.').waitFor();
  await trainerPage.getByRole('button', { name: '초대 링크 만들기' }).click();
  const inviteInput = trainerPage.getByLabel('회원 등록 링크');
  await inviteInput.waitFor();
  const invite = await inviteInput.inputValue();
  assert.match(invite, /#member-invite=[a-f0-9]{64}$/);
  console.log('PASS trainer OTP, invalid OTP rejection, Hangul name-only registration and phone addition');

  const memberContext = await browser.newContext(options);
  const memberPage = await memberContext.newPage();
  const prematureReads = [];
  function checkRead(request) {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/rest/v1/') && !['memberships','rpc/my_client','consents','rpc/member_consent_state','rpc/decide_consent'].includes(path.slice('/rest/v1/'.length))) {
      prematureReads.push(path);
    }
  }
  memberPage.on('request', checkRead);
  await login(memberPage, member, false);
  await memberPage.getByRole('heading', { name: '개인정보 동의', exact: true }).waitFor();
  const privacy = memberPage.getByRole('heading', { name: '개인정보 수집 및 이용' });
  const health = memberPage.getByRole('heading', { name: '건강정보 처리' });
  await privacy.locator('..').getByRole('button', { name: '별도 동의' }).click();
  const accepted = privacy.locator('..').getByText('동의 완료', {exact:true});
  await accepted.waitFor();
  await memberPage.reload();
  await accepted.waitFor();
  assert.equal(await memberPage.getByRole('button', {name:'별도 동의'}).count(), 1);
  assert.deepEqual(prematureReads, []);
  memberPage.off('request', checkRead);
  await health.locator('..').getByRole('button', { name: '별도 동의' }).click();
  await memberPage.getByRole('heading', { name: '테스트 회원님, 오늘의 운동' }).waitFor();
  assert.equal(await memberPage.getByRole('button', { name: '정산', exact: true }).count(), 0);
  const forbidden = execFileSync('psql', [databaseUrl, '--set=ON_ERROR_STOP=1', '-At'], {input: `
    begin;
    select set_config('request.jwt.claim.sub', (select id::text from auth.users where email='${member}'), true);
    select set_config('test.other_client', (select id::text from public.clients where phone='${phoneFixture}'), true);
    set local role authenticated;
    do $test$
    begin
      perform public.prepare_member_phone_change(current_setting('test.other_client')::uuid, '+821000000029');
      raise exception 'Cross-member phone change unexpectedly accepted';
    exception when insufficient_privilege then null;
    end
    $test$;
    do $test$
    begin
      if exists (select id from public.member_doc_feedback) then
        raise exception 'A member can read another member’s Docs feedback';
      end if;
      if exists (select 1 from public.member_private_notes) then
        raise exception 'A member can read private notes';
      end if;
      if exists (select 1 from public.member_source_records) then
        raise exception 'A member can read private source records';
      end if;
    end
    $test$;
    rollback;
  `});
  assert.match(forbidden.toString(), /ROLLBACK/);
  await memberPage.getByRole('button', { name: '운동 시작' }).click();
  await memberPage.getByRole('checkbox', { name: '의자에서 일어서기' }).check();
  await memberPage.getByRole('button', { name: '운동 기록 저장' }).click();
  await memberPage.getByText('운동 기록 저장 완료', { exact: true }).waitFor();
  await memberPage.getByRole('button',{name:'설정',exact:true}).click();
  memberPage.once('dialog', dialog => dialog.accept());
  await memberPage.getByRole('button',{name:'건강정보 처리 동의 철회'}).click();
  await memberPage.getByRole('heading',{name:'개인정보 동의'}).waitFor();
  await memberPage.reload();
  await health.locator('..').getByRole('button',{name:'별도 동의'}).click();
  await memberPage.getByRole('heading',{name:'테스트 회원님, 오늘의 운동'}).waitFor();
  await logout(memberPage);
  await memberContext.close();

  const phoneContext = await browser.newContext(options);
  const phonePage = await phoneContext.newPage();
  await phonePage.goto(invite);
  await phonePage.getByRole('heading', { name: '회원 계정 등록' }).waitFor();
  await phonePage.getByLabel('휴대전화 번호').fill(phoneFixture);
  await phonePage.getByLabel('새 비밀번호').fill(fixturePassword);
  const enrollmentResponse = phonePage.waitForResponse(response =>
    new URL(response.url()).pathname.endsWith('/member-enroll') && response.request().method()==='POST');
  phonePage.on('response', response => {
    if (new URL(response.url()).pathname === '/auth/v1/token') console.log('Phone sign-in HTTP', response.status());
  });
  phonePage.on('requestfailed', request => {
    if (new URL(request.url()).pathname.endsWith('/member-enroll')) console.log('Enrollment request failed', request.failure()?.errorText);
  });
  await phonePage.getByRole('button', { name: '등록하고 로그인' }).click();
  assert.equal((await enrollmentResponse).status(), 200, 'The isolated enrollment function must accept the issued invite');
  await phonePage.getByRole('heading', { name: '개인정보 동의', exact: true }).waitFor();
  for (const title of ['개인정보 수집 및 이용','건강정보 처리']) {
    await phonePage.getByRole('heading', { name: title }).locator('..')
      .getByRole('button', { name: '별도 동의' }).click();
  }
  await phonePage.getByRole('heading', { name: '김민서님, 오늘의 운동' }).waitFor();
  await phonePage.getByText('가상 회원용 피드백', {exact:true}).waitFor();
  await phonePage.getByRole('button', {name:'피드백',exact:true}).click();
  await phonePage.getByText('가상 운동 안내 2세트', {exact:true}).waitFor();
  assert.equal(await phonePage.getByText('가상 내부 검토 원문',{exact:true}).count(),0);
  await phonePage.getByText('가상 다음 목표',{exact:true}).waitFor();
  assert.equal(await phonePage.getByText('가상 비공개 상태 기록',{exact:true}).count(),0);
  await phonePage.getByRole('button', {name:'홈',exact:true}).click();
  execFileSync('psql', [databaseUrl, '--set=ON_ERROR_STOP=1'], {
    input: `
      insert into public.appointments(client_id,start_at,end_at,status)
      select c.id, dt, dt + interval '1 hour', 'completed'
      from public.clients c cross join lateral
        (select (date_trunc('month',now() at time zone 'Asia/Seoul') + interval '10 hours')
          at time zone 'Asia/Seoul' as dt) t
      where c.phone='${phoneFixture}';
    `,
  });
  await phonePage.getByRole('button', { name: '새로고침', exact: true }).click();
  await phonePage.getByText('최신 데이터 조회 완료', {exact:true}).waitFor();
  await phonePage.getByRole('button', {name:'내 수업 달력',exact:true}).click();
  const calendar = phonePage.getByRole('region', {name:'수업 달력',exact:true});
  const completed = calendar.getByRole('button', {name:/수업 1건, 완료/});
  await completed.click();
  await calendar.getByText('완료', {exact:true}).last().waitFor();
  await calendar.getByRole('button', {name:'이전 달'}).click();
  await calendar.getByText('표시할 수업이 없습니다.').waitFor();
  await calendar.getByRole('button', {name:'이번 달',exact:true}).click();
  await completed.waitFor();
  await phonePage.getByRole('button', { name: '설정', exact: true }).click();
  await phonePage.getByLabel('새 휴대전화 번호').fill('010-0000-0019');
  await phonePage.getByRole('button', { name: '전화번호 저장' }).click();
  await phonePage.getByText('현재 번호 010-0000-0019', { exact: true }).waitFor();

  await trainerPage.getByRole('button', { name: '새로고침', exact: true }).click();
  await phoneRow.getByText('+821000000019', { exact: false }).waitFor();
  const trainerPhoneEditor = trainerPage.getByText('현재 번호 010-0000-0019', { exact: true }).locator('..');
  await trainerPhoneEditor.getByLabel('새 휴대전화 번호').fill('010-0000-0020');
  await trainerPhoneEditor.getByRole('button', { name: '전화번호 저장' }).click();
  await phoneRow.getByText('+821000000020', { exact: false }).waitFor();
  await trainerPage.getByText('현재 공유 중인 피드백 (1)',{exact:true}).click();
  trainerPage.once('dialog', dialog => dialog.accept());
  await trainerPage.getByRole('button',{name:'공유 숨기기'}).click();
  await trainerPage.getByText('회원 화면에서 숨겼습니다.').waitFor();
  await phonePage.getByRole('button',{name:'피드백',exact:true}).click();
  await phonePage.getByText('아직 공유받은 문서 피드백이 없습니다.').waitFor();
  await logout(trainerPage);
  await trainerPage.getByRole('textbox', {name:'이메일',exact:true}).fill(trainer);
  await trainerPage.getByLabel('비밀번호', {exact:true}).fill('Incorrect-fixture-password!9');
  await trainerPage.getByRole('button', {name:'로그인',exact:true}).click();
  await trainerPage.getByText('로그인에 실패했습니다.', {exact:false}).waitFor();
  await trainerPage.getByLabel('비밀번호', {exact:true}).fill(trainerPassword);
  await trainerPage.getByRole('button', {name:'로그인',exact:true}).click();
  await trainerPage.getByRole('button', {name:'정산',exact:true}).waitFor();
  await logout(trainerPage);
  await trainerContext.close();

  await phonePage.goto(appUrl + '/?login=member');
  await phonePage.getByRole('heading', {name:'김민서님, 오늘의 운동'}).waitFor();
  await logout(phonePage, '회원 로그인');
  await phonePage.getByLabel('휴대전화 번호').fill('010-0000-0019');
  await phonePage.getByLabel('비밀번호', {exact:true}).fill(fixturePassword);
  await phonePage.getByRole('button', {name:'로그인',exact:true}).click();
  await phonePage.getByText('로그인하지 못했습니다.', { exact: false }).waitFor();
  await phonePage.getByLabel('휴대전화 번호').fill('010-0000-0020');
  await phonePage.getByRole('button', {name:'로그인',exact:true}).click();
  await phonePage.getByRole('heading', {name:'김민서님, 오늘의 운동'}).waitFor();
  await phonePage.getByRole('button', {name:'내 수업 달력',exact:true}).click();
  await completed.waitFor();
  await phoneContext.close();
  const used = execFileSync('psql', [databaseUrl, '-Atc',
    "select count(*) from app_private.member_invites"]).toString().trim();
  assert.equal(used, '0', 'The used invitation must be consumed');
  console.log('PASS phone changes by member and trainer, old phone rejected, calendar and password preserved');

  const result = execFileSync('psql', [databaseUrl, '-Atc', 'select count(*) from public.workouts']);
  assert.equal(result.toString().trim(), '1', 'Expected one persisted member workout');
  console.log('PASS member OTP, both consents, closed trainer menu, workout persistence, logout');
} finally {
  await browser.close();
}
