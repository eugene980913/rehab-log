# 기술 선택 기록 · 2026-12-14

현재 기준은 React 19, Vite 6, TypeScript, 기본 CSS, Supabase, Node 테스트다. 아래 비용은 기존 구성에 더해지는 작업량의 상대 추정이다. 낮음은 문서·테스트 활용, 중간은 특정 화면 교체, 높음은 데이터 흐름이나 운영 변경을 뜻한다. 이번 변경의 신규 패키지와 추가 서비스 비용은 각각 0개, 0원이다.

| 자료와 근거 | 목적 · 라이선스 | 적용 위치 · 호환성과 결정 | 비용 · 유지보수 위험 |
|---|---|---|---|
| [Spec Kit](https://github.com/github/spec-kit/blob/main/LICENSE) | 명세 주도 개발 · MIT | 기존 F 번호에 요구·예외·테스트 연결. Markdown으로 적용 | 낮음 · 생성기 사용 시 PRD 중복 |
| [AGENTS.md](https://github.com/agentsmd/agents.md/blob/main/LICENSE) | 에이전트 지침 · MIT | 루트 헌장과 저장소 규칙 사용 | 낮음 · 하위 규칙 충돌 확인 |
| [Awesome Copilot](https://github.com/github/awesome-copilot/blob/main/LICENSE) | 역할별 지침 사례 · MIT | 리뷰 질문만 참고. 외부 링크는 개별 확인 | 낮음 · 도구별 문법과 자동 실행 권한 |
| [Prompt Engineering Guide](https://github.com/dair-ai/Prompt-Engineering-Guide/blob/main/LICENSE.md) | 예시·출력 제약 · MIT | 수동 GPT 입력에 미측정 반례 추가 | 낮음 · 예시 수치 혼입 |
| [OpenAI Cookbook](https://github.com/openai/openai-cookbook/blob/main/LICENSE) | 구조화 출력·평가 예시 · MIT | JSON 예상값을 가상 사례와 비교. API 사용 제외 | 낮음 · SDK 변경과 API 비용 |
| [promptfoo](https://github.com/promptfoo/promptfoo/blob/main/LICENSE) | 프롬프트 회귀 평가 · 코어 MIT | 가상 입력 평가표만 참고. Node 테스트 유지 | 낮음 · 실행 공급자 비용과 원문 전송 위험 |
| [shadcn/ui](https://github.com/shadcn-ui/ui/blob/main/LICENSE.md) | React 컴포넌트 · MIT | 다이얼로그 포커스 패턴 참고. CSS·테마 이식 보류 | 중간 · 복사한 컴포넌트 직접 업데이트 |
| [FullCalendar](https://fullcalendar.io/license) | 일정 뷰 · Standard MIT, Premium 별도 | React 어댑터 가능. 기존 월력 유지, 주간 편집 요구 시 표준판만 비교 | 중간 · KST 경계와 모바일 드래그, 유료 리소스 뷰 |
| [Zod](https://github.com/colinhacks/zod/blob/main/LICENSE) | 런타임 스키마 · MIT | TS 호환. 수동 JSON과 DB 반례 공유 후 도입 판단 | 중간 · null 강제 변환과 서버 규칙 불일치 |
| [TanStack Table](https://github.com/TanStack/table/blob/main/LICENSE) | 정렬·필터 · MIT | React 호환. 회원 검색과 정산 필터가 복잡해질 때 비교 | 중간 · 모바일 카드와 표 이중 구현 |
| [TanStack Query](https://github.com/TanStack/query/blob/main/LICENSE) | 서버 상태 관리 · MIT | React 호환. 직접 조회 유지, 데이터 재사용 측정 후 검토 | 높음 · 계정별 캐시 분리와 쓰기 재시도 |
| [Playwright](https://github.com/microsoft/playwright/blob/main/LICENSE) | 브라우저 자동화 · Apache-2.0 | 기존 CI의 Chromium·WebKit에서 요청 순서와 동의 확인 | 낮음 · 브라우저 버전과 실기기 차이 |
| [Coachfolio](https://github.com/kapoordeepanshu/coachfolio/blob/main/LICENSE) | 코칭·회원 PWA · MIT | 동명 중 Next.js/Supabase 프로젝트를 기준으로 회원 동선만 비교 | 높음 · Next.js·결제 종속, 별도 권한 모델 |
| [wger](https://github.com/wger-project/wger#license) | 운동 라이브러리·수행 기록 · AGPL-3.0-or-later, 데이터별 CC | Django 기반. 처방과 수행 구분만 참고. 코드·이미지·DB 반입 보류 | 높음 · 네트워크 제공 시 공개 의무 검토, 개별 출처 관리 |
| [MIT 6.031](https://web.mit.edu/6.031/www/sp22/) | 명세·불변식·분할 테스트 · 과정 전체 재사용 허가 미확인 | 언어 독립 원칙으로 동의 조합과 원장 불변식 설계 | 낮음 · 강의·과제 원문 재사용 제외 |
| [Missing Semester 2026](https://missing.csail.mit.edu/2026/) · [조건](https://missing.csail.mit.edu/license/) | 개발 도구·디버깅 · CC BY-NC-SA 4.0 | Git 변경 분리, 재현 가능한 장애 보고 절차 참고 | 낮음 · 비영리·동일조건 제한, 콘텐츠 복제 제외 |

도입 전 대상 버전의 LICENSE, NOTICE, 하위 의존성과 데이터 권리를 다시 확인한다. 허용적 코드도 필요한 고지를 보존한다. 비용, 실패 시 원복 방법, 기존 방식 대비 절감 시간과 검증 사례를 PR에 남긴다.

## 개발 역할별 요청문

각 역할에 F 번호, 대상 커밋, 관련 파일과 가상 사례를 제공한다. 회원 원문·연락처·키·비공개 링크는 제외한다. 실제 수업 입력은 [기존 절차](GPT_SESSION_WORKFLOW.md)를 따른다.

- 제품 담당 — “원본 세 문서와 현재 화면을 대조해 가장 오래 걸리는 한 단계, 대상 역할, 시작·종료 조건, 성공 지표와 보류 정책을 적어라.”
- 설계 담당 — “해당 단계의 입력, 권한, 데이터 소유자, 트랜잭션 경계, 실패 후 복귀 화면을 그려라. 현재 컴포넌트와 RPC로 해결 가능한지 먼저 확인하라.”
- 테스트 담당 — “정상·경계·타인·재시도 사례를 가상 데이터로 작성하라. 변경 전 실패 이유와 기대한 결과를 기록하라.”
- 구현 담당 — “실패한 테스트를 통과하는 최소 변경만 적용하라. 과거 자료, null과 0, 개정 이력, 기존 호출자의 결과를 보존하라.”
- 보안 검토자 — “회원 응답 필드, RLS와 RPC 권한, 로그·캐시·CSV, 재로그인 후 잔존 정보를 확인하라. 재현 위치와 차단 조건을 적어라.”
- 출시 담당 — “커밋별 단위·DB·브라우저·실기기 증거를 분리하고 미실행 항목, 배포 대상, 원복 버전, 다음 담당 작업을 기록하라.”
