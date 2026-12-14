import test from 'node:test';
import assert from 'node:assert/strict';
import { recordText } from '../src/domain.ts';
test('display omits placeholders and preserves reported facts',()=>{
  for(const value of [null,'미확인','수기 이미지','수기 중량 참조','정량 변화 미측정','반복(횟수 미확인)']) assert.equal(recordText(value),'');
  assert.equal(recordText(0),'0');
  assert.equal(recordText('10kg(수기)'),'10kg');
  assert.equal(recordText('허리는 괜찮다는 발언, 지속 효과 미확인'),'허리는 괜찮다는 발언');
  assert.equal(recordText('40kg 5회 구간 확인, 전체 세트는 수기 참조'),'40kg 5회 구간 확인');
});
