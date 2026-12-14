import test from 'node:test';
import assert from 'node:assert/strict';
import { consentState } from '../src/domain.ts';

const privacy = { client_id: 'a', version: 'v1', kind: 'privacy' };
const health = { ...privacy, kind: 'health' };

test('consent requires two different kinds for this member and version', () => {
  for (const rows of [[], [privacy], [health], [privacy, privacy],
    [privacy, {...health, client_id:'b'}], [health, {...privacy, version:'v0'}]]) {
    assert.equal(consentState('a', rows).complete, false);
  }
  assert.deepEqual(consentState('a', [health, privacy]), {privacy:true, health:true, complete:true});
});

test('partial consent identifies which action remains', () => {
  assert.deepEqual(consentState('a', [health]), {privacy:false, health:true, complete:false});
  assert.deepEqual(consentState('a', [privacy]), {privacy:true, health:false, complete:false});
});

test('a new version needs its own two active decisions', () => {
  const current = {...health, version:'v2'};
  assert.equal(consentState('a', [privacy, health], 'v2').complete, false);
  assert.equal(consentState('a', [{...privacy, version:'v2'}, current], 'v2').complete, true);
});

test('withdrawn decisions do not count', () => {
  assert.equal(consentState('a', [privacy, {...health, withdrawn_at:'2026-01-01'}]).complete, false);
});
