'use strict';
/**
 * R8 参考图故障注入（在服务器上跑，不扣费）：
 *   NA_BASE=http://127.0.0.1:5679 node tests/e2e/r8_ref_faults.cjs
 * 生成各类问题图到 data/uploads，再用 dry_run 走真实预检/转码链路：
 * 能转码的必须自动转码并放行；不能转码的必须被拦截到具体 @文件N，且不提交、不扣费。
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const BASE = process.env.NA_BASE || 'http://127.0.0.1:5679';
const USER = process.env.NA_HUANG_USER || 'huang1';
const PASSWORD = process.env.NA_HUANG_PASSWORD || '12345678';
const PROJECT = process.env.NA_R8_PROJECT || 'project_dbb0f743c856881b15f5';
const uploadDir = path.join(process.cwd(), 'data', 'uploads');

const PASS = [];
const FAIL = [];
const ok = (name, cond, detail = '') => {
  (cond ? PASS : FAIL).push(name + (detail ? ' :: ' + detail : ''));
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`);
};

let cookie = '';
async function request(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, json, text };
}

async function makeFixtures() {
  fs.mkdirSync(uploadDir, { recursive: true });
  const put = (name, buf) => { fs.writeFileSync(path.join(uploadDir, name), buf); return '/static/' + name; };
  const out = {};
  out.webp = put('r8_webp.webp', await sharp({ create: { width: 900, height: 600, channels: 3, background: '#8899aa' } }).webp().toBuffer());
  out.alphaPng = put('r8_alpha.png', await sharp({ create: { width: 800, height: 600, channels: 4, background: { r: 10, g: 200, b: 30, alpha: 0.5 } } }).png().toBuffer());
  out.cmykJpeg = put('r8_cmyk.jpg', await sharp({ create: { width: 800, height: 600, channels: 3, background: '#cc8844' } }).toColorspace('cmyk').jpeg().toBuffer());
  out.huge = put('r8_huge.png', await sharp({ create: { width: 5200, height: 4200, channels: 3, background: '#334455' } }).png().toBuffer());
  out.extreme = put('r8_extreme.png', await sharp({ create: { width: 4000, height: 200, channels: 3, background: '#445566' } }).png().toBuffer());
  out.corrupt = put('r8_corrupt.png', Buffer.from('this is not an image at all'.repeat(20)));
  out.html = put('r8_html.png', Buffer.from('<!doctype html><html><body>404</body></html>'));
  out.heic = put('r8_heic.heic', Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(64, 7)]));
  out.missing = '/static/__r8_not_exists__.png';
  return out;
}

(async () => {
  const login = await request('POST', '/api/auth/login', { username: USER, password: PASSWORD });
  if (login.status !== 200) { console.log('login failed', login.status, login.text.slice(0, 200)); process.exit(2); }
  const balance0 = (await request('GET', '/api/credit/balance')).json?.balance;
  const fx = await makeFixtures();

  async function dry(name, refPath) {
    const r = await request('POST', '/api/video/routed-generate', {
      project_id: PROJECT,
      model_id: 'MiniMax-H3',
      duration: 5,
      ratio: '16:9',
      resolution: '768P',
      prompt: `参考素材：@文件1是场景（${name}）。仅使用以上当前镜头物件。`,
      reference_images: [refPath],
      mode: 'multi_reference',
      dry_run: true,
    });
    return r;
  }

  const convertible = [
    ['WebP', fx.webp],
    ['带 alpha 的 PNG', fx.alphaPng],
    ['CMYK JPEG', fx.cmykJpeg],
    ['超大图 5200×4200', fx.huge],
    ['极端比例 4000×200', fx.extreme],
  ];
  for (const [label, file] of convertible) {
    const r = await dry(label, file);
    const rec = (r.json?.ref_check || [])[0] || {};
    ok(`${label} 自动转码后放行`, r.status === 200 && r.json?.ok === true && rec.transcoded === true,
      `status=${r.status} reason=${rec.reason || r.json?.error || ''}`);
  }

  const blocked = [
    ['损坏图', fx.corrupt],
    ['HTML 页面', fx.html],
    ['不支持的 HEIC', fx.heic],
    ['空/缺失文件', fx.missing],
  ];
  for (const [label, file] of blocked) {
    const r = await dry(label, file);
    const msg = String(r.json?.error || '');
    ok(`${label} 被预检拦截`, r.status === 400 && /参考素材/.test(msg), `status=${r.status} msg=${msg.slice(0, 90)}`);
  }

  const balance1 = (await request('GET', '/api/credit/balance')).json?.balance;
  ok('故障注入不扣费', Number(balance0) === Number(balance1), `before=${balance0} after=${balance1}`);

  console.log(`\nFAULT ${PASS.length} pass / ${FAIL.length} fail`);
  if (FAIL.length) { console.log('FAILED:\n' + FAIL.join('\n')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
