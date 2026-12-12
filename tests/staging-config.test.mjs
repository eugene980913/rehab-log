import assert from 'node:assert/strict';
import test from 'node:test';
import { validateStagingConfig } from '../scripts/check-staging-config.mjs';

const ref = 'abcdefghijklmnopqrst';
const url = `https://${ref}.supabase.co`;
function legacyKey(role, projectRef = ref) {
  const payload = Buffer.from(JSON.stringify({ role, ref: projectRef })).toString('base64url');
  return `test-header.${payload}.test-signature`;
}
function check(key, projectUrl = url) {
  validateStagingConfig({ VITE_SUPABASE_URL: projectUrl, VITE_SUPABASE_ANON_KEY: key });
}

test('staging accepts publishable and project-matched legacy anon keys', () => {
  assert.doesNotThrow(() => check('sb_publishable_fixture'));
  assert.doesNotThrow(() => check(legacyKey('anon')));
});

test('staging rejects privileged keys without including them in errors', () => {
  for (const key of ['sb_secret_fixture', legacyKey('service_role'), undefined]) {
    assert.throws(() => check(key), {
      message: 'Use the staging project publishable key or its legacy anon key.',
    });
  }
});

test('staging rejects incorrect project refs, URL paths and plain HTTP', () => {
  assert.throws(() => check(legacyKey('anon', 'zyxwvutsrqponmlkjihg')));
  assert.throws(() => check('sb_publishable_fixture', url + '/auth/v1'));
  assert.throws(() => check('sb_publishable_fixture', url.replace('https:', 'http:')));
});
