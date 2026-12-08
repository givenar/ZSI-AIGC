const fs = require('fs');
const path = require('path');
const D = require('better-sqlite3');

const ROOT = '/opt/northaigc/app';
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const BAK = '/opt/northaigc/backups/station-single-' + stamp;
fs.mkdirSync(BAK, { recursive: true });

function patchFile(rel, edits) {
  const p = path.join(ROOT, rel);
  let s = fs.readFileSync(p, 'utf8');
  const NL = s.includes('\r\n') ? '\r\n' : '\n';
  fs.copyFileSync(p, path.join(BAK, path.basename(rel)));
  for (const e of edits) {
    const from = e.from.split('\n').join(NL);
    const to = e.to.split('\n').join(NL);
    const c = s.split(from).length - 1;
    console.log('  [' + rel + '] ' + e.tag + ' count=' + c);
    if (c !== 1) { console.error('!! SKIP (count != 1): ' + e.tag); continue; }
    s = s.replace(from, to);
  }
  fs.writeFileSync(p, s);
}

console.log('=== BACKUP -> ' + BAK + ' ===');

patchFile('src/routes/naApi.js', [
  {
    tag: 'add stationStillFrame',
    from: `    return s.replace(/^[\\s\\S]{0,120}?出场人物\\s*[：:][^\\n]*?[。\\n]\\s*/, '').trim();
  }
  function buildStationManifest(a) {`,
    to: `    return s.replace(/^[\\s\\S]{0,120}?出场人物\\s*[：:][^\\n]*?[。\\n]\\s*/, '').trim();
  }
  // 站位图只要「一个静态画面」：按句切分取首句；首句过短（多为纯环境）或没点到出场人物时并入第二句，
  // 不再把整段连续动作流水账塞进提示词。已有资产回填也复用这个函数（names 传该站位出场人物）。
  function stationStillFrame(text, names) {
    let s = String(text || '').trim();
    if (!s) return s;
    const parts = s.split(/(?<=[。！？；;!?])/).map(x => x.trim()).filter(Boolean);
    if (!parts.length) return s;
    let out = parts[0];
    const list = Array.isArray(names) ? names : [];
    const hasName = list.some(n => n && out.includes(String(n)));
    if ((out.length < 18 || !hasName) && parts[1]) out += parts[1];
    return out.slice(0, 200);
  }
  function buildStationManifest(a) {`,
  },
  {
    tag: 'buildStationAssets picture first-frame',
    from: `      const picture = narrativeText.slice(0, 220);`,
    to: `      const picture = stationStillFrame(narrativeText, matched.人物);`,
  },
  {
    tag: 'manifest body/prompt first-frame',
    from: `    const baseBody = stripStationHeading(a.description || a.image_prompt || a.prompt);
    // 用户在「生图设置」里编辑的画面描述（api_prompt）优先于原始描述
    const savedPrompt = stripStationHeading(a.api_prompt);
    const prompt = savedPrompt || stripStationHeading(a.image_prompt || a.description || a.prompt);`,
    to: `    const baseBody = stationStillFrame(stripStationHeading(a.description || a.image_prompt || a.prompt), refCharacters);
    // 用户在「生图设置」里编辑的画面描述（api_prompt）优先于原始描述
    const savedPrompt = stationStillFrame(stripStationHeading(a.api_prompt), refCharacters);
    const prompt = savedPrompt || stationStillFrame(stripStationHeading(a.image_prompt || a.description || a.prompt), refCharacters);`,
  },
  {
    tag: 'manifest refs scene-first',
    from: `    const refsByType = { 人物: [], 场景: [], 道具: [] };`,
    to: `    // 场景参考图排第一：场景决定环境与光线，人物/道具随后；弹窗「实际参考图顺序」与
    // 前端「文件N」前缀都按这个顺序，避免人物先、场景后导致模型拿错主参考。
    refs.sort((x, y) => {
      const w = r => (r.type === '场景' ? 0 : (r.type === '人物' ? 1 : (r.type === '道具' ? 2 : 3)));
      return w(x) - w(y);
    });
    const refsByType = { 人物: [], 场景: [], 道具: [] };`,
  },
  {
    tag: 'stationPromptWithTemplate single-frame guard',
    from: `    const base = String(prompt || '').trim();
    if (override) return base;`,
    to: `    const base = String(prompt || '').trim();
    const SINGLE_FRAME = '输出单张连续电影画面；参考场景图若为四宫格/九宫格/多视角拼图，只提取环境与光线，严禁复刻分格、并列多画面或拼贴布局。';
    if (override) return base + '\\n' + SINGLE_FRAME;`,
  },
  {
    tag: 'stationPromptWithTemplate push guard',
    from: `    const parts = [base];
    if (logicTpl && !base.includes(String(logicTpl).slice(0, 12))) parts.push(String(logicTpl).trim());`,
    to: `    const parts = [base, SINGLE_FRAME];
    if (logicTpl && !base.includes(String(logicTpl).slice(0, 12))) parts.push(String(logicTpl).trim());`,
  },
]);

patchFile('src/public/page_asset-gen.html', [
  {
    tag: 'front selectedPositionRefs scene-first',
    from: `    // 保留全部选图及其顺序；超出供应商上限由后端明确报错，不静默删除参考图。
    return out;`,
    to: `    // 场景参考图排第一：与后端 station_manifest、弹窗「实际参考图顺序」保持一致，
    // 让「文件1」始终是场景，模型先锁定环境与光线再安排人物。
    out.sort((a, b) => {
      const w = r => (String(r.type || '') === '场景' ? 0 : (String(r.type || '') === '人物' ? 1 : 2));
      return w(a) - w(b);
    });
    // 保留全部选图及其顺序；超出供应商上限由后端明确报错，不静默删除参考图。
    return out;`,
  },
  {
    tag: 'front rule single-frame',
    from: `这是正式分镜剧照，不是平面示意图：禁止正交俯视/顶视平面图、俯视小人、火柴人、剪影图标、角色名标注、机位图标、箭头与任何文字。`,
    to: `这是正式分镜剧照，只输出单张连续画面：若场景参考图是四宫格/九宫格/多视角拼图，只提取环境与光线，严禁复刻分格、并列多画面或拼贴布局；禁止正交俯视/顶视平面图、俯视小人、火柴人、剪影图标、角色名标注、机位图标、箭头与任何文字。`,
  },
]);

try {
  const cfgPath = '/opt/northaigc/data/config/config.db';
  fs.copyFileSync(cfgPath, path.join(BAK, 'config.db'));
  const cfg = new D(cfgPath);
  const logic = '生成单张影视分镜站位图：按文字描述安排人物的左右、前后、远近站位与朝向，人物与道具处在同一场景、同一光线下。\n参考图只用于锁定角色身份外观、场景环境与道具外形，场景参考图排第一；同一人物只出现一次。若场景参考图是四宫格/九宫格/多视角拼图，只提取环境与光线，严禁复刻分格、并列多画面或拼贴布局。画面不出现文字、标注。';
  const r = cfg.prepare('UPDATE na_config_prompts SET content=? WHERE code=?').run(logic, 'station_generation_logic');
  console.log('  config station_generation_logic updated=' + r.changes);
} catch (e) { console.error('  config ERR', e.message); }

console.log('DONE. backup=' + BAK);
