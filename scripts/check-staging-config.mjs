import { pathToFileURL } from 'node:url';

export function validateStagingConfig({ VITE_SUPABASE_URL: rawUrl, VITE_SUPABASE_ANON_KEY: key }) {
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(rawUrl ?? '')) {
    throw new Error('Set REHAB_STAGING_SUPABASE_URL to the HTTPS Supabase project URL.');
  }

  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? '')) return;

  // Legacy Supabase keys are JWTs. Reject roles other than anon.
  if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key ?? '')) {
    try {
      const [, encoded] = key.split('.');
      const claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (claims?.role === 'anon' && claims.ref === new URL(rawUrl).hostname.split('.')[0]) return;
    } catch {
      // Both invalid and privileged keys receive the same error without key material.
    }
  }

  throw new Error('Use the staging project publishable key or its legacy anon key.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    validateStagingConfig(process.env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
