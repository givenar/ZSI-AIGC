// R11 真实链路验证：剧本 → 分镜（真实模型，1 次生成，约 2 积分）
// 运行：node tests/e2e/storyboard_director_r11_real.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./node_modules/playwright-core');

const BASE = process.env.NA_BASE || 'https://northaigc.cn';
const OUT = 'evidence';
mkdirSync(OUT, { recursive: true });

const PASS = [];
const FAIL = [];
const ok = (name, cond, detail = '') => {
  (cond ? PASS : FAIL).push(name + (detail ? ' :: ' + detail : ''));
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`);
};

let cookie = '';
async function api(method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
  return { status: r.status, json, text };
}

const login = await api('POST', '/api/auth/login', { username: 'qa_a_1217', password: 'Qa123456x' });
ok('登录 QA 账号', login.status === 200 && !!cookie, 'status=' + login.status);

const mk = await api('POST', '/api/projects', {
  name: 'QA-R11-导演规范-' + new Date().toISOString().slice(11, 19),
  creative: { style_key: 'photoreal', aspect_ratio: '9:16' },
  request_id: 'r11-real-' + Date.now(),
});
const pid = mk.json?.project_id;
ok('新建测试项目', !!pid, 'pid=' + pid);

// 剧本：含动作、对白、内心独白（VO）、闪回起止、画面文字，覆盖本次改动涉及的所有元素
const script = `第1集《夜班》

【场景1：出租车内 内 夜】

▲老周把车停在路边，双手还搭在方向盘上。
老周（疲惫，低声）："这单跑完就回家。"
▲他抬头看后视镜，后排空着。
老周（VO）："她已经三个月没坐过这辆车了。"
▲他伸手去关顶灯，指尖停在开关上。
【闪回】
▲雨夜，后座上的女人把伞收好，笑着拍他肩膀。
女人（VO）："师傅，往前开就行。"
【闪出】
▲老周收回手，顶灯还亮着。
▲车窗外有人敲玻璃。
【画面文字】凌晨 03:17
▲老周按下车窗，雨丝飘进来。
老周（警觉）："去哪？"
`;
const sv = await api('POST', '/api/script', { projectId: pid, project_id: pid, content: script });
ok('剧本写入', sv.status === 200, 'status=' + sv.status);

// 资产表（只登记名称与描述，不生图、不扣积分）
const assets = [
  { type: '人物', name: '老周', description: '五十岁出租车司机，灰色夹克，面容疲惫' },
  { type: '人物', name: '女人', description: '三十岁乘客，深色风衣，短发' },
  { type: '场景', name: '出租车内', description: '夜间车内，仪表盘微光，后视镜' },
  { type: '道具', name: '雨伞', description: '深蓝色折叠伞，伞面有水珠' },
];
const im = await api('POST', '/api/extracted-assets/import-table', { project_id: pid, assets });
ok('资产表登记', im.status === 200 && Number(im.json?.count) === 4, 'count=' + im.json?.count);

// 真实生成（1 次，约 2 积分）
const started = Date.now();
const gen = await api('POST', '/api/process-storyboard', { project_id: pid, episode: 1 });
ok('分镜生成任务已提交', gen.status === 200 && !!gen.json?.gen_id, 'gen_id=' + gen.json?.gen_id);

let job = null;
for (let i = 0; i < 100; i += 1) {
  await new Promise((r) => setTimeout(r, 6000));
  const st = await api('GET', '/api/process-storyboard/status?gen_id=' + encodeURIComponent(gen.json?.gen_id));
  job = st.json || {};
  if (job.done) break;
  if (i % 5 === 0) console.log('…生成中', Math.round((Date.now() - started) / 1000) + 's', job.status || '');
}
ok('分镜生成完成（未超时）', !!job && job.done === true, 'error=' + (job?.error || 'none'));
const scenes = job?.selfCheck ? null : null;
const doc = await api('GET', '/api/storyboard?projectId=' + pid);
const blocks = (doc.json?.episodes || {})['1'] || [];
const shots = blocks.flatMap((b) => b.shots || []);
ok('分镜已落库', blocks.length > 0 && shots.length > 0, `blocks=${blocks.length} shots=${shots.length}`);

// 1) 文本精简口径：不再单列导演字段/场次规划/站位图（默认关闭，字段可为空）
const need = ['shot_purpose', 'action_chain', 'state_link', 'lighting'];
const filled = (f) => shots.filter((s) => String(s?.[f] || '').trim()).length;
ok('默认不单列导演字段', need.every((f) => filled(f) === 0), need.map((f) => `${f}=${filled(f)}`).join(' '));
ok('默认不要求场次规划', blocks.every((b) => !String(b.scene_brief || '').trim()), `带规划块=${blocks.filter((b) => String(b.scene_brief || '').trim()).length}`);

// 2) 声音行：独白/回忆声保留、不进 dialogue；画面文字/结构标记不进声音行
const voiceLines = shots.flatMap((s) => Array.isArray(s.voice_lines) ? s.voice_lines : []);
const voiceText = voiceLines.map((v) => String(v.text || ''));
ok('画外音没有丢失', voiceText.some((t) => t.includes('三个月')) && voiceText.some((t) => t.includes('往前开')), 'n=' + voiceLines.length);
ok('画外音没有塞进对白', !shots.some((s) => /她已经三个月|往前开就行/.test(String(s.dialogue || ''))));
ok('声音行不含结构标记/画面文字', !voiceText.some((t) => /^【|闪回|闪出|画面文字|凌晨 03:17/.test(t)), voiceText.join(' | ').slice(0, 120));
ok('画面文字进入画面描述', shots.some((s) => String(s.action || '').includes('凌晨 03:17')));
ok('闪回声音标为回忆声', voiceLines.some((v) => String(v.sub_type || '') === 'flashback_voice' || /回忆|闪回/.test(String(v.source_marker || ''))));

// 3) 时长与分镜块契约
ok('单镜时长 1~3s', shots.every((s) => Number(s.duration) >= 1 && Number(s.duration) <= 3 && Math.abs(Number(s.duration) * 2 - Math.round(Number(s.duration) * 2)) < 0.001));
ok('分镜块 4~15s 且每块≥2 镜', blocks.every((b) => Number(b.duration) >= 4 && Number(b.duration) <= 15 && (b.shots || []).length >= 2),
  blocks.map((b) => `${b.duration}s/${(b.shots || []).length}镜`).join(','));
ok('站位号齐全', shots.every((s) => s.station_num != null));

// 4) 自检口径
const sc2 = job.selfCheck || {};
const dir = sc2.director || {};
ok('自检含导演口径', !!dir.version, 'version=' + dir.version);
ok('自检统计可用', typeof dir.fieldsMissing === 'number' && typeof dir.dialogueTooLong === 'number',
  `缺字段=${dir.fieldsMissing} 台词超长=${dir.dialogueTooLong} 缺场次规划=${dir.sceneBriefMissing} 缺站位=${dir.stationMissing}`);

writeFileSync(`${OUT}/r11-storyboard-${pid}.json`, JSON.stringify({ pid, blocks, selfCheck: sc2 }, null, 2));

// 5) 页面截图（分镜页真实渲染）
const raw = await fetch(BASE + '/api/auth/login', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'qa_a_1217', password: 'Qa123456x' }),
});
const setCookies = typeof raw.headers.getSetCookie === 'function' ? raw.headers.getSetCookie() : [];
const cookies = setCookies.map((c) => {
  const [pair] = c.split(';');
  const i = pair.indexOf('=');
  return { name: pair.slice(0, i).trim(), value: pair.slice(i + 1).trim(), domain: 'northaigc.cn', path: '/' };
});
const browser = await chromium.launch({ channel: 'chrome', headless: true }).catch(async () => chromium.launch({ headless: true }));
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.addCookies(cookies);
const page = await ctx.newPage();
await page.goto(`${BASE}/storyboard?projectId=${pid}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(6000);
const panel = await page.evaluate(() => {
  const el = document.getElementById('scenePrompt');
  return { len: el ? el.value.length : 0, head: el ? el.value.slice(0, 900) : '' };
});
ok('分镜页镜号带人物', /【镜号\d{2}｜[^】]+】/.test(panel.head), panel.head.split('\n')[0]);
ok('分镜页场景只写一种', !panel.head.includes('场景/地点：') && !panel.head.includes('当前场景：') && /场景：/.test(panel.head));
ok('分镜页不再显示多余字段', !/场次规划|站位图：|镜头作用：|光影：|动作接续：|本镜末态与切点/.test(panel.head), 'len=' + panel.len);
ok('分镜页保留时长与台词旁白', /时长：[\d.]+s/.test(panel.head));
await page.screenshot({ path: `${OUT}/r11-storyboard-${pid}.png`, fullPage: false });
console.log('saved', `${OUT}/r11-storyboard-${pid}.png`);
await browser.close();

console.log(`\n== R11 real: ${PASS.length} pass / ${FAIL.length} fail | project=${pid} | ${Math.round((Date.now() - started) / 1000)}s ==`);
if (FAIL.length) { console.log('FAILED:\n' + FAIL.join('\n')); process.exit(1); }
