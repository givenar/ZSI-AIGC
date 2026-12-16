'use strict';
/**
 * 双胞胎/重复面孔评测：阶段 1（建评测项目 + 资产 + 真实出图 + 单人参考图）。
 *
 * 只写本脚本自己新建的评测项目（名字带 TWIN_EVAL_TAG），不动任何已有项目与资产。
 * 用法：node tests/twin-eval-setup.cjs
 * 产物：/opt/northaigc/backups/twin-eval/eval-project.json
 */
const fs = require('fs');
const path = require('path');

const BASE = process.env.NA_BASE || 'http://127.0.0.1:5679';
const OUT_DIR = '/opt/northaigc/backups/twin-eval';
const TAG = 'TWIN_EVAL_20261216';
const STATE = path.join(OUT_DIR, 'eval-project.json');

const CAST = [
  {
    name: '沈砚',
    gender: '男', age: '青年',
    desc: '【外貌设定】男性，青年，身形清瘦挺拔，脸型偏长，眉骨清晰，狭长丹凤眼，鼻梁挺直，浅麦色皮肤，黑色长发束成高马尾，穿月白色长衫，腰系青玉带，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
    image_prompt: '【外貌设定】男性，青年，身形清瘦挺拔，脸型偏长，眉骨清晰，狭长丹凤眼，鼻梁挺直，浅麦色皮肤，黑色长发束成高马尾，穿月白色长衫，腰系青玉带，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
  },
  {
    name: '苏翎',
    gender: '女', age: '少女',
    desc: '【外貌设定】女性，少女，身形娇小，圆脸大眼睛，肤色白皙，栗色短发齐耳内扣，穿鹅黄色短襦与淡青长裙，腰间挂一枚银铃，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
    image_prompt: '【外貌设定】女性，少女，身形娇小，圆脸大眼睛，肤色白皙，栗色短发齐耳内扣，穿鹅黄色短襦与淡青长裙，腰间挂一枚银铃，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
  },
  {
    name: '陆铁',
    gender: '男', age: '中年',
    desc: '【外貌设定】男性，中年，身形魁梧宽肩，方脸浓眉，短须，肤色黝黑，寸头，穿黑褐色皮甲与护腕，腰挎长刀，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
    image_prompt: '【外貌设定】男性，中年，身形魁梧宽肩，方脸浓眉，短须，肤色黝黑，寸头，穿黑褐色皮甲与护腕，腰挎长刀，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
  },
  {
    name: '阿棠',
    gender: '女', age: '中年',
    desc: '【外貌设定】女性，中年，身形丰腴，长脸细眉，眼角下垂，肤色蜡黄，头发盘成圆髻，穿深紫褙子与墨绿长裙，腕戴银镯，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
    image_prompt: '【外貌设定】女性，中年，身形丰腴，长脸细眉，眼角下垂，肤色蜡黄，头发盘成圆髻，穿深紫褙子与墨绿长裙，腕戴银镯，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
  },
  {
    name: '周伯',
    gender: '男', age: '老年',
    desc: '【外貌设定】男性，老年，身形瘦小佝偻，瘦长脸，眉毛花白稀疏，眼窝深陷，肤色暗黄，白发挽成小髻，穿灰蓝色旧棉袍，手持竹杖，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
    image_prompt: '【外貌设定】男性，老年，身形瘦小佝偻，瘦长脸，眉毛花白稀疏，眼窝深陷，肤色暗黄，白发挽成小髻，穿灰蓝色旧棉袍，手持竹杖，无明显身体标记。三视图加面部特写，正面、侧面、背面与面部近景分格排列，背景留白。',
  },
];

const SCENE = {
  name: '青石长街',
  desc: '【场景设定】古代城镇的青石长街，两侧木质店铺悬挂布幌，街心有石砌排水沟，远处有牌坊，清晨薄雾，斜射晨光从左前方照入。四宫格场景设定图：正面全景、侧面视角、俯视布局、局部细节，分格排列。',
};

function log(...a) { console.log(new Date().toISOString().slice(11, 19), ...a); }

async function login() {
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'north', password: 'northaigc2026' }),
  });
  const cookie = String(r.headers.get('set-cookie') || '').split(';')[0];
  if (!r.ok || !cookie) throw new Error('登录失败 ' + r.status);
  return cookie;
}

let COOKIE = '';
async function api(pathname, body, method) {
  const m = method || (body ? 'POST' : 'GET');
  const r = await fetch(BASE + pathname, {
    method: m,
    headers: { 'Content-Type': 'application/json', Cookie: COOKIE },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let d;
  try { d = JSON.parse(text); } catch (_) { throw new Error('非 JSON 响应 ' + r.status + ' ' + text.slice(0, 200)); }
  if (!r.ok || d.ok === false) throw new Error((d.error && (d.error.message || d.error)) || d.message || ('HTTP ' + r.status));
  return d;
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (_) { return {}; }
}
function saveState(s) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(s, null, 2));
}

async function listAssets(projectId) {
  const d = await api('/api/extracted-assets?projectId=' + encodeURIComponent(projectId));
  return Array.isArray(d) ? d : (d.assets || []);
}

async function waitImage(projectId, assetId, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 8 * 60 * 1000)) {
    const list = await listAssets(projectId);
    const a = list.find((x) => x.id === assetId);
    if (a && a.image_url && a.status !== 'generating') return a;
    if (a && a.status === 'failed') throw new Error('出图失败：' + (a.task_error || a.error || '未知'));
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error('出图超时 ' + assetId);
}

async function main() {
  COOKIE = await login();
  const state = loadState();
  if (!state.projectId) {
    const p = await api('/api/projects', { name: TAG + ' 站位双胞胎评测' });
    const projectId = p.id || p.project?.id || (p.project || {}).id;
    if (!projectId) throw new Error('建项目失败：' + JSON.stringify(p).slice(0, 200));
    state.projectId = projectId;
    saveState(state);
    log('评测项目', projectId);
  }
  const projectId = state.projectId;

  // 场景
  if (!state.sceneId) {
    const scene = await api('/api/extracted-assets/create?projectId=' + encodeURIComponent(projectId), {
      type: '场景', name: SCENE.name, description: SCENE.desc, image_prompt: SCENE.desc, episodes: ['第1集'],
    });
    state.sceneId = (scene.asset || scene).id;
    saveState(state);
    log('场景资产', state.sceneId);
  }
  // 人物
  state.cast = state.cast || {};
  for (const c of CAST) {
    if (state.cast[c.name]) continue;
    const r = await api('/api/extracted-assets/create?projectId=' + encodeURIComponent(projectId), {
      type: '人物', name: c.name, description: c.desc, image_prompt: c.image_prompt,
      gender: c.gender, age: c.age, role: '配角', episodes: ['第1集'],
    });
    state.cast[c.name] = { id: (r.asset || r).id, gender: c.gender, age: c.age, desc: c.desc };
    saveState(state);
    log('人物资产', c.name, state.cast[c.name].id);
  }

  // 出图：场景 + 5 人物（并发 3）
  const jobs = [
    { id: state.sceneId, name: SCENE.name, type: '场景', prompt: SCENE.desc, refs: [] },
    ...CAST.map((c) => ({ id: state.cast[c.name].id, name: c.name, type: '人物', prompt: c.image_prompt, refs: [] })),
  ];
  const list0 = await listAssets(projectId);
  const todo = jobs.filter((j) => {
    const a = list0.find((x) => x.id === j.id);
    return !(a && a.image_url);
  });
  log('待出图', todo.length);
  const queue = todo.slice();
  const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
    while (queue.length) {
      const job = queue.shift();
      try {
        await api('/api/generate-asset-image', {
          id: job.id, image_prompt: job.prompt, ref_urls: job.refs,
          asset_name: job.name, asset_type: job.type,
        });
        await waitImage(projectId, job.id);
        log('出图完成', job.type, job.name);
      } catch (e) { log('出图失败', job.type, job.name, e.message); }
    }
  });
  await Promise.all(workers);

  // 站位用单人参考图（视觉定位正视图 → 裁切 → 视觉校验仅 1 人）
  if (!state.singleRefsDone) {
    const r = await api('/api/projects/' + encodeURIComponent(projectId) + '/station-single-refs', {});
    state.singleRefs = r;
    state.singleRefsDone = true;
    saveState(state);
    log('单人参考图', JSON.stringify({ total: r.total, single: r.single }));
  }

  const finalList = await listAssets(projectId);
  state.assets = finalList.map((a) => ({ id: a.id, name: a.name, type: a.type, image_url: a.image_url, station_ref_url: a.station_ref_url, station_ref_status: a.station_ref_status }));
  saveState(state);
  log('资产汇总', JSON.stringify(state.assets.map((a) => ({ n: a.name, t: a.type, img: !!a.image_url, single: a.station_ref_status || '' }))));
}

main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
