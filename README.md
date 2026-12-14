# Rehab Log — 개발 초안 v0.1.0 (2026-12-12)

[공개 데모 열기](https://eugene980913.github.io/rehab-log/) · [자동 검증 결과](https://github.com/eugene980913/rehab-log/actions/runs/48944909755)

데모는 가상 회원의 수업권 차감·복구, 카드 정산 예시, 운동 완료 기록을 체험할 수 있는 GitHub Pages 버전이다. 체험 기록은 브라우저 화면에만 유지된다.

PRD / App Plan / Screen Spec 원본은 `docs/`에 있다. React 전체 빌드와 격리된 Supabase DB의 권한·수업권 테스트를 통과했다. 운영 앱은 트레이너용으로 배포했으며 회원 정식 출시는 보류 중이다. 아래 초기 설치 예시보다 [기능별 검증·출시 기준](docs/IMPLEMENTATION_STATUS.md)과 [기술 선택·역할별 요청문](docs/ENGINEERING_REFERENCES.md)을 우선한다.

## 1. Windows에서 로컬 실행

Node.js 22 이상과 npm, 인터넷 연결이 필요하다. 저장소를 복제하거나 ZIP을 압축 해제한 뒤 프로젝트 폴더에서 PowerShell을 실행한다.

```powershell
npm install
npm test
Copy-Item .env.example .env.local
npm run dev
```

`.env.local`에 실제 Supabase 프로젝트 URL과 공개 anon/publishable key를 입력한다. **service_role/secret key는 절대 입력하지 않는다.** Vite에서 `VITE_` 값은 클라이언트에 노출된다. 이 프로젝트는 React 19/Vite 6/TypeScript 5 기반이며, 아직 lockfile이 없다. 첫 정상 설치 후 package-lock.json을 보존하고 `npm ci`로 재현한다. 설치 후 `npm run build`도 필수 실행.

## 2. 무료 Supabase 준비 (실제 운영 전 테스트 프로젝트만)

외부 이메일과 iPhone 실기기를 점검할 때는 [호스팅 테스트 절차](docs/HOSTED_STAGING.md)를 따른다.

1. Supabase Free 프로젝트를 만들고 가능한 경우 Seoul 리전을 선택한다. 결제 플랜을 자동 변경하지 않는다.
2. SQL Editor에서 `supabase/migrations/001_core.sql` 전체를 새 DB에 한 번 실행한다. 기존 데이터베이스에 그대로 적용하지 않는다.
3. Auth에서 공개 가입 차단, 이메일 OTP 템플릿에 `{{ .Token }}`을 포함하도록 설정. Custom SMTP 무료 계정의 발신 인증, 발송 한도, 수신 테스트를 완료한다. 무료 발신 도메인 조건이 실패하면 출시를 보류한다.
4. Auth 콘솔에서 **테스트 트레이너** 이메일 계정을 먼저 생성한다. UUID를 확인하고 SQL Editor에서 아래 예시의 플레이스홀더를 실제 테스트 UUID로 바꾼다.

```sql
insert into public.workspaces(name) values('Rehab Log') returning id;
-- 위 결과 workspace UUID와 Auth 사용자 UUID를 대체
insert into public.memberships(workspace_id,user_id,role)
values('WORKSPACE_UUID','TRAINER_AUTH_UUID','trainer');
```

5. 앱에서 트레이너로 로그인한 후 가상 회원을 등록한다. Auth 콘솔에서 같은 이메일의 테스트 계정을 생성/초대한다. 이메일 소유권 확인 후 관리자만 아래 연결 실행(브라우저는 관리자 키를 사용하지 않는다). UUID를 확인하고 하나의 트랜잭션으로 연결한다.

```sql
begin;
insert into public.memberships(workspace_id,user_id,role)
values('WORKSPACE_UUID','MEMBER_AUTH_UUID','member');
update public.clients set auth_user_id='MEMBER_AUTH_UUID'
where id='CLIENT_UUID' and workspace_id='WORKSPACE_UUID'
  and email=(select lower(email) from auth.users where id='MEMBER_AUTH_UUID');
-- 업데이트 건수가 1인지 반드시 확인; 0이면 ROLLBACK, 성공이면 COMMIT
commit;
```

6. 실제 운영 전에 검토된 개인정보/건강정보 동의문을 `.env.local`의 `VITE_PRIVACY_NOTICE`, `VITE_HEALTH_NOTICE`에 각각 입력한다. 현재 DB의 동의 버전은 v1이며, 새 문구 버전 적용·철회/삭제 및 별도 관리자 처리 절차가 미구현이다. 가상 데이터만 이용해 테스트한다. 문구가 없으면 회원 앱에서 동의 진행이 차단된다. UI 차단만으로 법적 적합성이 확보되지는 않는다.

## 3. 테스트 순서

- `npm test`: 의존성 설치 없이도 Node 22로 실행 가능. 계산·반복 일정·JSON 검증·CSV 등 단위 테스트.
- `npm run build`: 의존성 설치 후 전체 TypeScript 및 Vite 빌드 검증.
- `tests/db_smoke.sql`: **격리된 개발 DB에서** 실행. 테스트용 계정/회원 4명 생성, RLS, 구매/완료/취소 중복, 잔액 부족, 피드백, 수행 저장, 정산 및 내부 자료 차단. 전체 rollback. GitHub Actions에서 Supabase CLI로 시작한 격리 DB에서 통과했다. 권한 테스트 실패 시 배포 금지.
- `docs/TEST_PLAN.md`: 브라우저 E2E 및 동시성, iOS, 복구 절차. 현재 미실행.

## 4. Cloudflare 무료 정적 배포 (검증 후)

`npm run build`가 성공하면 Cloudflare Workers Static Assets에 `dist/`를 배포. `wrangler.jsonc` 예시 제공. 인터넷 연결과 Cloudflare 로그인이 필요하다. `npx wrangler deploy`로 배포 가능하나 실행 전 무료 플랜/상업적 이용/개인정보 관련 조건을 확인하고 유료 결제 동의 없이 전환하지 않는다. 기본 주소를 사용한다. iPhone Safari → 공유 → 홈 화면에 추가. manifest와 아이콘 제공, 서비스워커/오프라인 캐싱은 의도적으로 생략. 기기별 설치 가능 여부 실제 테스트 필요.

## 5. 운영 및 백업

트레이너만 권한 범위 내 CSV 다운로드 가능. 파일에 건강정보가 포함될 수 있어 암호화 보관 및 삭제 정책 필요. CSV는 DB 복구용 전체 백업이 아님. Supabase DB 접속 문자열은 안전한 환경변수로 관리하고 schema/data/Auth 매핑을 포함한 논리 백업의 범위를 확인한다. 격리된 프로젝트에 복원 후 레코드/수업권 잔액 및 RLS를 검증한다. 실제 DB dump 및 복구 미실행.

## 6. 현재 개발 범위와 제한

`docs/IMPLEMENTATION_STATUS.md` 참조. 이 버전은 빠른 초기 수직 통합 초안으로, 명세의 모든 화면 동작·필터·편집 기능이 완성된 것은 아니다. 탭 기반 내비게이션(React Router 미도입), 기본 CSS(디자인 라이브러리 미도입), 직접 조회/폼 검증(React Query/Zod/React Hook Form 미도입), Node test 사용. Realtime·AI API·별도 애플리케이션 서버 없음. 미확정 정산 정책은 임의 확정하지 않음.
