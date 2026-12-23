// Admin site settings: only the admin wallet can change them; the public endpoint shows them.
import { privateKeyToAccount } from 'viem/accounts';
const API = process.env.API ?? 'http://127.0.0.1:8590';
const admin = privateKeyToAccount('0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356'); // anvil #7
const other = privateKeyToAccount('0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba'); // anvil #5
const call = async (path: string, method = 'GET', body?: unknown, auth?: string) => {
  const r = await fetch(API + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(auth ? { authorization: auth } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const signIn = async (a: any) => {
  const n = await call('/v1/auth/nonce', 'POST', { address: a.address });
  const v = await call('/v1/auth/verify', 'POST', { address: a.address, signature: await a.signMessage({ message: n.json.message }) });
  return `Session ${v.json.token}`;
};
let pass = 0; const ok = (c: boolean, m: string) => { if (!c) throw new Error('FAILED: ' + m); pass++; console.log('  ok ', m); };
const A = await signIn(admin), O = await signIn(other);
ok((await call('/v1/admin/me', 'GET', undefined, A)).json.admin === true, 'admin wallet recognised');
ok((await call('/v1/admin/site', 'PUT', { tokenCa: '', xUrl: 'https://x.com/vaury', githubUrl: '' }, O)).status === 403, 'other wallet refused');
ok((await call('/v1/admin/site', 'PUT', { tokenCa: 'nope', xUrl: '', githubUrl: '' }, A)).status === 400, 'bad CA refused');
const s = await call('/v1/admin/site', 'PUT', { tokenCa: '0x00dc0594af07cc88f17341e3fdbcd43724bda273', xUrl: 'https://x.com/vaury_test', githubUrl: 'https://github.com/vaury-test' }, A);
ok(s.status === 200 && s.json.buyUrl.includes('0x00Dc') === false && !!s.json.buyUrl, 'admin saved CA, X and GitHub');
const pub = (await call('/v1/site')).json;
ok(pub.xUrl === 'https://x.com/vaury_test' && pub.githubUrl === 'https://github.com/vaury-test' && pub.tokenCa.toLowerCase() === '0x00dc0594af07cc88f17341e3fdbcd43724bda273', 'public site shows them');
await call('/v1/admin/site', 'PUT', { tokenCa: '', xUrl: '', githubUrl: '' }, A);
ok((await call('/v1/site')).json.tokenCa === '', 'cleared again');
console.log(`\n${pass} checks passed`);
