import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const origins = new Set([
  'https://rehab-log-staging.eugene980913.workers.dev',
  'http://127.0.0.1:4173',
  'http://localhost:5173',
]);

Deno.serve(async (request) => {
  const origin = request.headers.get('origin') ?? '';
  if (origin && !origins.has(origin)) return new Response(null, { status: 403 });
  const headers = new Headers({
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info, x-region, x-supabase-api-version',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  });
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const reply = (status: number, ok = false) => Response.json({ ok }, { status, headers });
  if (request.method !== 'POST') return reply(405);
  try {
    const body = await request.text();
    if (body.length > 4096) return reply(400);
    const { phone, password, token } = JSON.parse(body);
    if (typeof phone !== 'string' || !/^\+8210[0-9]{8}$/.test(phone) ||
        typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
        typeof password !== 'string' || password.length < 10 ||
        new TextEncoder().encode(password).length > 72) return reply(400);

    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: permitted, error: checkError } = await admin.rpc('check_member_invite', {
      p_phone: phone, p_token_hash: hash,
    });
    if (checkError) {
      console.warn('enrollment check failed', checkError.code);
      return reply(503);
    }
    if (!permitted) return reply(400);

    // The database trigger rechecks the invite and binds the member in the Auth creation transaction.
    const identityDigest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(phone));
    const identity = Array.from(new Uint8Array(identityDigest), b => b.toString(16).padStart(2, '0')).join('');
    const email = identity.slice(0,48) + '@members.rehablog.example.com';
    const { error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      app_metadata: { rehab_member_invite: hash },
    });
    if (error) console.warn('enrollment Auth insert failed', error.status, error.code);
    return error ? reply(400) : reply(200, true);
  } catch {
    return reply(400);
  }
});
