'use strict';
/**
 * 站位图「不同人不同脸」规则测试（不需要出图的部分）。
 *
 * 覆盖：站位提示词拼装（人数/逐人特征/单帧/不借脸）、区分度检查、特例开关、
 *       人工核对、闸门函数、用户隔离、检测结论随资产下发。
 * 只读或只改评测项目（TWIN_EVAL_20261216）里的测试资产；
 * 隔离测试会注册一个临时账号 twinprobe<ts>（不改任何已有账号）。
 */
const fs = require('fs');
const BASE = process.env.NA_BASE || 'http://127.0.0.1:5679';
const STATE = '/opt/northaigc/backups/twin-eval/eval-project.json';

let pass = 0; let fail = 0;
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail: detail === undefined ? '' : detail });
  if (cond) { pass += 1; console.log('PASS', name); } else { fail += 1; console.log('FAIL', name, detail || ''); }
}

async function login(username, password) {
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const cookie = String(r.headers.get('set-cookie') || '').split(';')[0];
  return { ok: r.ok && !!cookie, cookie, status: r.status };
}
async function api(cookie, pathname, body, method) {
  const r = await fetch(BASE + pathname, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch (_) { d = { raw: text.slice(0, 120) }; }
  return { status: r.status, ok: r.ok, data: d };
}

(async () => {
  const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const projectId = state.projectId;
  const north = await login('north', 'northaigc2026');
  check('登录评测账号', north.ok);
  const C = north.cookie;

  // 1) 站位提示词：人数、逐人特征、单帧、不复制上一张人物脸
  const list = await api(C, '/api/extracted-assets?projectId=' + encodeURIComponent(projectId));
  const stations = (Array.isArray(list.data) ? list.data : []).filter((a) => a.type === '人物站位');
  check('评测项目里有站位图', stations.length > 0, stations.length);
  const multi = stations.find((a) => /站位1$/.test(a.name) && String(a.name).startsWith('第3集')) || stations[0];
  const man = await api(C, '/api/extracted-assets/' + encodeURIComponent(multi.id) + '?station_manifest=1');
  const prompt = String(man.data.station_manifest && man.data.station_manifest.prompt || '');
  fs.writeFileSync('/opt/northaigc/backups/twin-eval/prompt-sample.txt', prompt);
  check('提示词写明人数与「只出现一次」', /本张画面共\s*\d+\s*位人物，每位只出现一次/.test(prompt), prompt.slice(0, 200));
  check('提示词逐人并列区分特征', prompt.includes('各不相同'), '');
  check('提示词不含资产图定妆照前缀', !prompt.includes('定妆照') && !prompt.includes('纯白无景背景'));
  check('提示词要求单张单画面', prompt.includes('不输出分格、拼贴或多视角排版') || prompt.includes('一景一画面'));
  check('站位参考图优先单人图', (man.data.station_manifest.refs || []).some((r) => r.single),
    JSON.stringify((man.data.station_manifest.refs || []).map((r) => ({ n: r.name, single: !!r.single }))));
  check('参考图数量与上限内', (man.data.station_manifest.ref_urls || []).length <= 9);

  // 2) 区分度检查：先看真实人物（应当区分度足够），再建一对近似人物验证能报出来
  const dist = await api(C, '/api/extracted-assets/' + encodeURIComponent(multi.id) + '/station-distinction');
  check('区分度接口可用', dist.ok && dist.data.distinction !== undefined, JSON.stringify(dist.data).slice(0, 150));

  const ts = Date.now().toString(36);
  const twinA = await api(C, '/api/extracted-assets/create?projectId=' + encodeURIComponent(projectId), {
    type: '人物', name: '近似甲_' + ts, description: '男性，青年，黑色短发，方脸，深色长衫', gender: '男', age: '青年',
  });
  const twinB = await api(C, '/api/extracted-assets/create?projectId=' + encodeURIComponent(projectId), {
    type: '人物', name: '近似乙_' + ts, description: '男性，青年，黑色短发，方脸，深色长衫', gender: '男', age: '青年',
  });
  const idA = (twinA.data.asset || twinA.data).id;
  const idB = (twinB.data.asset || twinB.data).id;
  const stTwin = await api(C, '/api/extracted-assets/create?projectId=' + encodeURIComponent(projectId), {
    type: '人物站位', name: '区分度测试_' + ts,
    description: '青石长街 外 晨。近似甲与近似乙并肩站在街心。',
    ref_scene_name: '青石长街', ref_characters: ['近似甲_' + ts, '近似乙_' + ts],
  });
  const stTwinId = (stTwin.data.asset || stTwin.data).id;
  const dist2 = await api(C, '/api/extracted-assets/' + encodeURIComponent(stTwinId) + '/station-distinction');
  const pairs = (dist2.data.distinction && dist2.data.distinction.pairs) || [];
  check('近似人物被判为区分度不足', pairs.length > 0, JSON.stringify(pairs).slice(0, 300));

  // 3) 特例开关：默认关闭，开启后下发 true，可关闭
  const before = await api(C, '/api/extracted-assets/' + encodeURIComponent(stTwinId));
  check('特例默认关闭', (before.data.asset || before.data).allow_station_twins !== true);
  const on = await api(C, '/api/extracted-assets/' + encodeURIComponent(stTwinId) + '/station-twin-exception', { enabled: true });
  check('可开启特例并回写', ((on.data.asset || {}).allow_station_twins === true), JSON.stringify(on.data).slice(0, 200));
  const off = await api(C, '/api/extracted-assets/' + encodeURIComponent(stTwinId) + '/station-twin-exception', { enabled: false });
  check('可关闭特例', ((off.data.asset || {}).allow_station_twins !== true));

  // 4) 人工核对：对有图的站位标记 manual-ok，face_blocked 变 false
  const withImage = stations.find((a) => a.image_url);
  if (withImage) {
    const mo = await api(C, '/api/extracted-assets/' + encodeURIComponent(withImage.id) + '/station-face-check/manual-ok', { note: '测试人工核对' });
    check('人工核对可标记', mo.ok && (mo.data.face_check || {}).manual_ok === true, JSON.stringify(mo.data.face_check || {}).slice(0, 200));
  } else {
    check('人工核对可标记', false, '评测项目暂无有图站位');
  }

  // 5) 闸门函数：疑似重复/人数不符必须 faceBlocked=true，人工核对后放行
  const stationFace = require('/opt/northaigc/app/src/services/stationFaceService');
  const fakeSusp = { id: 'x', type: '人物站位', face_check: { status: 'suspected_duplicate' } };
  const fakeMism = { id: 'x', type: '人物站位', face_check: { status: 'count_mismatch' } };
  const fakeOk = { id: 'x', type: '人物站位', face_check: { status: 'suspected_duplicate', manual_ok: true } };
  check('闸门：疑似重复被拦', stationFace.faceBlocked(fakeSusp) === true);
  check('闸门：人数不符被拦', stationFace.faceBlocked(fakeMism) === true);
  check('闸门：人工核对后放行', stationFace.faceBlocked(fakeOk) === false);

  // 6) 隔离：临时账号读不到别人的站位检测与清单
  const uname = 'twinprobe' + ts;
  const reg = await api('', '/api/auth/register', { username: uname, password: 'Probe12345', email: uname + '@example.com' });
  const logged = await login(uname, 'Probe12345');
  if (logged.ok) {
    const foreign = await api(logged.cookie, '/api/extracted-assets/' + encodeURIComponent(multi.id) + '/station-face-check');
    check('隔离：他人读不到本资产检测结论', foreign.status === 404 || foreign.status === 403, 'status=' + foreign.status);
    const foreignPrompt = await api(logged.cookie, '/api/extracted-assets/' + encodeURIComponent(multi.id) + '?station_manifest=1');
    check('隔离：他人读不到本站位清单', foreignPrompt.status === 404 || foreignPrompt.status === 403, 'status=' + foreignPrompt.status);
    const ownList = await api(logged.cookie, '/api/extracted-assets?projectId=' + encodeURIComponent(projectId));
    const ownRows = Array.isArray(ownList.data) ? ownList.data : (ownList.data.assets || []);
    check('隔离：他人项目列表为空', ownRows.length === 0, 'rows=' + ownRows.length);
  } else {
    check('隔离：临时账号注册/登录', false, 'register=' + reg.status + ' login=' + logged.status);
  }

  // 7) 批量单人参考图接口存在并已跑过（评测项目）
  check('单人参考图已生成', (state.singleRefs && state.singleRefs.single > 0), JSON.stringify(state.singleRefs && { total: state.singleRefs.total, single: state.singleRefs.single }));

  const summary = { pass, fail, total: pass + fail, results };
  fs.writeFileSync('/opt/northaigc/backups/twin-eval/rules-test.json', JSON.stringify(summary, null, 2));
  console.log('RULES_SUMMARY', JSON.stringify({ pass, fail }));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
