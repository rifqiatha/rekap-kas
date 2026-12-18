import { buildApp } from '../src/app.js';

const app = buildApp({ logger: { level: 'error' } });
await app.ready();

const login = await app.inject({ method: 'POST', url: '/login', payload: { email: 'test@example.com', password: 'tes-kelas-2026' } });
const cookie = String(login.headers['set-cookie'] || '').split(';')[0];

try {
  const res = await app.inject({
    method: 'GET',
    url: process.argv[2] || '/kegiatan',
    headers: cookie ? { cookie } : {},
  });
  console.log(res.statusCode);
  if (res.statusCode >= 400) console.log(String(res.payload?.message ?? res.body).split('\n').slice(-5).join('\n'));
} catch (err) {
  console.log('ERROR:', err.message.split('\n').slice(-5).join('\n'));
}
await app.close();