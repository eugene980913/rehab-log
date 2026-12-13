import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const origins = new Set([
  'https://rehab-log-production.eugene980913.workers.dev',
  'https://rehab-log-staging.eugene980913.workers.dev',
  'http://127.0.0.1:4173',
  'http://localhost:5173',
]);

async function digestHex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function identityEmail(phone: string) {
  return (await digestHex(phone)).slice(0,48) + '@members.rehablog.example.com';
}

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
  const reply = (status: number, ok = false, code?: string) => Response.json({ ok, code }, { status, headers });
  if (request.method !== 'POST') return reply(405);
  try {
    const body = await request.text();
    if (body.length > 4096) return reply(400);
    const { action, clientId, phone, password, token } = JSON.parse(body);
    if (typeof phone !== 'string' || !/^\+8210[0-9]{8}$/.test(phone)) return reply(400);

    const url = Deno.env.get('SUPABASE_URL')!;
    const auth = { persistSession: false, autoRefreshToken: false };
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth });
    if (action === 'change-phone') {
      const authorization = request.headers.get('authorization');
      if (!authorization) return reply(401);
      if (typeof clientId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(clientId)) return reply(400);
      const actor = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
        auth, global: { headers: { Authorization: authorization } },
      });
      const { data: authUserId, error: checkError } = await actor.rpc('prepare_member_phone_change', {
        c: clientId, p: phone,
      });
      if (checkError) {
        if (checkError.code === '23505') return reply(409, false, 'phone_in_use');
        if (checkError.code === '42501' || checkError.code === 'PGRST301') return reply(403);
        console.warn('phone change check failed', checkError.code);
        return reply(503);
      }
      if (!authUserId) return reply(200, true);

      const { error } = await admin.auth.admin.updateUserById(authUserId, {
        email: await identityEmail(phone), email_confirm: true,
      });
      if (error) {
        if (error.code === 'email_exists' || error.code === 'user_already_exists') {
          return reply(409, false, 'phone_in_use');
        }
        console.warn('phone change Auth update failed', error.status, error.code);
        return reply(503);
      }
      return reply(200, true);
    }
    if (action !== undefined || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
        typeof password !== 'string' || password.length < 10 ||
        new TextEncoder().encode(password).length > 72) return reply(400);

    const hash = await digestHex(token);
    const { data: permitted, error: checkError } = await admin.rpc('check_member_invite', {
      p_phone: phone, p_token_hash: hash,
    });
    if (checkError) {
      console.warn('enrollment check failed', checkError.code);
      return reply(503);
    }
    if (!permitted) return reply(400);

    // The database trigger rechecks the invite and binds the member in the Auth creation transaction.
    const email = await identityEmail(phone);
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
