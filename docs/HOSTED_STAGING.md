# 호스팅 테스트 환경 준비

테스트용 Supabase와 가상 트레이너·회원 계정으로 외부 메일을 수신하고 실제 iPhone에서 로그인과 운동 기록을 점검한다. 공개 데모의 GitHub Pages 배포와 독립적으로 진행한다.

1. 새 Supabase Free 프로젝트에 `supabase/migrations/001_core.sql`을 적용하고, `tests/db_smoke.sql`을 실행한다. 테스트 SQL은 트랜잭션을 롤백한다.
2. Authentication에서 신규 가입을 끄고 이메일 로그인을 활성화한다. Magic Link 이메일 템플릿에 `supabase/templates/local-otp.html`의 `{{ .Token }}` 형식을 사용한다. Signup Confirmation 템플릿과 구분한다.
3. 기본 메일 발송은 프로젝트 팀 주소를 대상으로 초기 점검에 쓸 수 있다. 이 테스트 프로젝트의 Free 플랜은 기본 발송 사용 중에 템플릿 편집을 제한한다. 숫자 OTP 템플릿 편집과 팀 외부 계정 수신을 위해 별도 SMTP 발신 설정을 연결한다. SMTP 비밀번호는 Supabase의 인증 설정에 입력한다.
4. 서로 다른 두 테스트 주소를 Auth에 등록하고 [README의 계정 연결 절차](../README.md#2-무료-supabase-준비-실제-운영-전-테스트-프로젝트만)에 따라 트레이너와 회원을 연결한다.
5. GitHub 저장소의 Actions 변수에 `REHAB_STAGING_SUPABASE_URL`과 `REHAB_STAGING_SUPABASE_KEY`를 설정한다. 키는 publishable 또는 해당 프로젝트의 legacy anon 키로 제한한다. 수동 실행 화면에서도 이번 실행에 사용할 publishable 키를 입력할 수 있다. `Build hosted staging app`을 수동 실행하고 결과의 `rehab-log-staging-dist`를 별도의 무료 테스트 호스트에 배포한다.
6. 데스크톱과 iPhone Safari에서 두 테스트 주소로 각각 OTP 요청·오입력·정상 로그인·로그아웃을 확인한다. 회원 동의, 운동 기록 저장 및 새로고침 후 유지, 회원 화면에서 정산 메뉴가 숨겨지는지도 확인한다.

[로컬 Supabase 기반 브라우저 테스트 결과](https://github.com/eugene980913/rehab-log/actions/runs/48946115071) · [Supabase SMTP 설정 안내](https://supabase.com/docs/guides/auth/auth-smtp)
