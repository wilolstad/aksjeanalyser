// Innlogging: GitHub bekrefter hvem du er, og bare OWNER_ID får et signert token.
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function key(secret) {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET mangler eller er for kort');
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function signToken(payload, secret) {
  const body = b64(enc.encode(JSON.stringify(payload)));
  return `${body}.${b64(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(body)))}`;
}

export async function verifyToken(token, secret, now = Date.now()) {
  try {
    const [body, sig] = String(token).split('.');
    if (!body || !sig) return null;
    if (!(await crypto.subtle.verify('HMAC', await key(secret), unb64(sig), enc.encode(body)))) return null;
    const payload = JSON.parse(new TextDecoder().decode(unb64(body)));
    return payload.exp > now ? payload : null;
  } catch {
    return null;
  }
}

export const sessionToken = (env) =>
  signToken({ kind: 'session', id: String(env.OWNER_ID), exp: Date.now() + 30 * 864e5 }, env.SESSION_SECRET);

export async function isOwner(request, env) {
  const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') || '');
  if (!m || !env.OWNER_ID) return false;
  const p = await verifyToken(m[1], env.SESSION_SECRET);
  return p?.kind === 'session' && p.id === String(env.OWNER_ID);
}

const page = (text, status) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

export async function login(request, env) {
  if (!env.GITHUB_CLIENT_ID) return page('GitHub-innlogging er ikke satt opp ennå. Se README.', 503);
  const nonce = crypto.randomUUID();
  const state = await signToken({ kind: 'state', nonce, exp: Date.now() + 6e5 }, env.SESSION_SECRET);
  const u = new URL('https://github.com/login/oauth/authorize');
  u.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  u.searchParams.set('redirect_uri', new URL('/auth/callback', request.url).href);
  u.searchParams.set('state', state);
  u.searchParams.set('allow_signup', 'false');
  return new Response(null, {
    status: 302,
    headers: { Location: u.href, 'Set-Cookie': `oauth_nonce=${nonce}; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=600` },
  });
}

export async function callback(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  const state = await verifyToken(url.searchParams.get('state'), env.SESSION_SECRET);
  const nonce = /(?:^|;\s*)oauth_nonce=([^;]+)/.exec(request.headers.get('Cookie') || '')?.[1];
  if (state?.kind !== 'state' || !nonce || nonce !== state.nonce) return page('Innloggingen er utløpt. Prøv på nytt.', 400);
  const tok = await (await fetcher('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code: url.searchParams.get('code') }),
  })).json();
  if (!tok.access_token) return page('GitHub godtok ikke innloggingen. Prøv på nytt.', 400);
  const user = await (await fetcher('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${tok.access_token}`, 'User-Agent': 'aksjeanalyser' },
  })).json();
  if (!env.OWNER_ID || String(user.id) !== String(env.OWNER_ID)) return page('Denne kontoen har ikke tilgang til å redigere.', 403);
  // Tilbake til serverens egen adresse, aldri til github.io: der deler alle sidene til en konto samme lagring i nettleseren.
  // Fragmentet (#) sendes aldri til noen server.
  return new Response(null, {
    status: 302,
    headers: { Location: `${new URL('/', request.url).href}#token=${await sessionToken(env)}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Set-Cookie': 'oauth_nonce=; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0' },
  });
}
