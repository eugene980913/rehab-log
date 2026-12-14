# Product Constitution

1. Preserve the original product vision.
2. Understand existing requirements, code, and data
   before implementing new features.
3. Integrate rather than rebuild.
4. Reduce trainer workload and member friction.
5. Preserve historical records and data integrity.
6. Reuse proven open-source solutions selectively.
7. Prioritize usability over technical complexity.
8. Evaluate downstream effects of every change.
9. Maintain free-tier operation whenever feasible.
10. Measure success through real-world workflows,
    not the number of implemented features.

# 개발 고정 규칙
- docs의 세 원본 기획서와 기능 추적표를 기준으로 작업한다.
- 무료 플랜, AI API 및 Realtime 미사용. 유료 전환 금지.
- 금융·내부 가설은 회원 API 및 UI 모두 차단한다. RLS 검증 전 실제 회원 데이터 금지.
- 이중 차감·중복 저장 금지, 처방 버전과 수업 개정 보존, NULL≠0. 미확정 세무·노쇼 정책은 보류한다.
- 변경 시 단위/DB/E2E 테스트와 상태표를 갱신하고 미검증 기능을 완성으로 표시하지 않는다.
