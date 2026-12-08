/**
 * 资产层（Asset Layer）
 *
 * 定位：人物 / 场景 / 道具 三类资产的统一读写视图 + 从剧本自动提取 + 转分镜门禁。
 *
 * 存储策略（重要）：
 *   不新建表，直接复用 characters / scenes / props 三张生产表，
 *   只在它们上面补 code / aliases / image_prompt / episodes / asset_status 五个字段。
 *   原因：这三张表已经接了生图、四视图、即梦素材库、分镜引用等一整套下游逻辑，
 *   另建一张 asset_items 会造成双轨同步。资产层只做"统一视图 + 提取 + 门禁"。
 *
 * 契约见 docs/script-contract.md
 */
const aiClient = require('./aiClient');
const promptContracts = require('./promptContracts');
const scriptContract = require('./scriptContract');
const { safeParseAIJSON } = require('../utils/safeJson');

const TYPE_MAP = {
  character: { table: 'characters', prefix: 'CHAR', nameCol: 'name', label: '人物' },
  scene: { table: 'scenes', prefix: 'SCENE', nameCol: 'location', label: '场景' },
  prop: { table: 'props', prefix: 'PROP', nameCol: 'name', label: '道具' },
};

const TYPE_ALIASES = {
  character: 'character', characters: 'character', char: 'character', 人物: 'character', 角色: 'character',
  scene: 'scene', scenes: 'scene', 场景: 'scene',
  prop: 'prop', props: 'prop', 道具: 'prop',
};

function normalizeType(t) {
  return TYPE_ALIASES[String(t || '').trim()] || null;
}

/* ----------------------------- 基础工具 ----------------------------- */

function parseJsonArray(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  try {
    const arr = JSON.parse(v);
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return String(v).split(/[,，、\s]+/).filter(Boolean);
  }
}

function stringifyJsonArray(arr) {
  const clean = [...new Set((arr || []).map((s) => String(s || '').trim()).filter(Boolean))];
  return clean.length ? JSON.stringify(clean) : null;
}

/** 名字归一化：去空白、去括号备注、去「内/外/日/夜」尾巴，用于匹配同一对象 */
function normalizeName(type, raw) {
  let s = String(raw || '').trim();
  if (type === 'scene') {
    s = s.replace(/[（(][^）)]*[）)]/g, '').replace(/\s*(内|外)\s*/g, '').replace(/[\s-]*(日|夜)$/, '');
  } else {
    s = s.replace(/[（(][^）)]*[）)]/g, '');
  }
  return s.replace(/\s+/g, '').toLowerCase();
}

/** 除「名称+别名」外，进一步按 image_prompt 前 20 字去重，防止同名但改写过的重复条目 */
function dedupeKey(type, item) {
  const base = normalizeName(type, item.name);
  if (base) return base;
  return `#${String(item.image_prompt || '').slice(0, 20)}`;
}

function nowIso() {
  return new Date().toISOString();
}

/** 生成下一个编号：CHAR_001（项目内按现有最大值 +1） */
function nextCode(db, type, dramaId) {
  const meta = TYPE_MAP[type];
  const rows = db.prepare(
    `SELECT code FROM ${meta.table} WHERE drama_id = ? AND code IS NOT NULL AND code <> ''`
  ).all(Number(dramaId));
  let max = 0;
  const re = new RegExp(`^${meta.prefix}_(\\d+)$`);
  for (const r of rows) {
    const m = String(r.code).match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${meta.prefix}_${String(max + 1).padStart(3, '0')}`;
}

/* ----------------------------- 统一视图 ----------------------------- */

function rowToAsset(type, r) {
  if (!r) return null;
  const base = {
    id: r.id,
    type,
    code: r.code || '',
    aliases: parseJsonArray(r.aliases),
    episodes: parseJsonArray(r.episodes),
    asset_status: r.asset_status || 'confirmed',
    image_url: r.image_url || '',
    local_path: r.local_path || '',
    has_image: !!(r.local_path || r.image_url),
    negative_prompt: r.negative_prompt || '',
    created_at: r.created_at,
    updated_at: r.updated_at,
  };

  if (type === 'character') {
    return {
      ...base,
      name: r.name || '',
      display_name: r.name || '',
      role: r.role || '',
      description: r.description || '',
      image_prompt: r.image_prompt || r.description || '',
      personality: r.personality || '',
      polished_prompt: r.polished_prompt || '',
      four_view_image_url: r.four_view_image_url || '',
    };
  }
  if (type === 'scene') {
    const time = r.time || '';
    return {
      ...base,
      name: r.location || '',
      display_name: [r.location || '', time].filter(Boolean).join(' · '),
      location: r.location || '',
      time,
      description: r.prompt || '',
      image_prompt: r.image_prompt || r.prompt || '',
      polished_prompt: r.polished_prompt_single || r.polished_prompt || '',
    };
  }
  return {
    ...base,
    name: r.name || '',
    display_name: r.name || '',
    prop_type: r.type || '',
    description: r.description || '',
    image_prompt: r.image_prompt || r.description || '',
    polished_prompt: r.prompt || '',
  };
}

function listByType(db, dramaId, type, status) {
  const meta = TYPE_MAP[type];
  let sql = `SELECT * FROM ${meta.table} WHERE drama_id = ? AND deleted_at IS NULL`;
  const params = [Number(dramaId)];
  if (status) {
    sql += ' AND COALESCE(asset_status, \'confirmed\') = ?';
    params.push(status);
  }
  sql += type === 'scene' ? ' ORDER BY id ASC' : ' ORDER BY id ASC';
  return db.prepare(sql).all(...params).map((r) => rowToAsset(type, r));
}

function listAssets(db, { drama_id, type, status } = {}) {
  const dramaId = Number(drama_id);
  if (!dramaId) throw new Error('drama_id 必填');

  const wanted = type ? [normalizeType(type)] : ['character', 'scene', 'prop'];
  const result = { drama_id: dramaId, characters: [], scenes: [], props: [] };

  for (const t of wanted) {
    if (!t) continue;
    const list = listByType(db, dramaId, t, status);
    if (t === 'character') result.characters = list;
    else if (t === 'scene') result.scenes = list;
    else result.props = list;
  }

  const all = [...result.characters, ...result.scenes, ...result.props];
  result.summary = {
    total: all.length,
    confirmed: all.filter((a) => a.asset_status === 'confirmed').length,
    draft: all.filter((a) => a.asset_status !== 'confirmed').length,
    with_image: all.filter((a) => a.has_image).length,
    by_type: {
      character: { total: result.characters.length, confirmed: result.characters.filter((a) => a.asset_status === 'confirmed').length },
      scene: { total: result.scenes.length, confirmed: result.scenes.filter((a) => a.asset_status === 'confirmed').length },
      prop: { total: result.props.length, confirmed: result.props.filter((a) => a.asset_status === 'confirmed').length },
    },
  };
  return result;
}

function getAsset(db, type, id) {
  const t = normalizeType(type);
  if (!t) return null;
  const meta = TYPE_MAP[t];
  const r = db.prepare(`SELECT * FROM ${meta.table} WHERE id = ? AND deleted_at IS NULL`).get(Number(id));
  return rowToAsset(t, r);
}

/* ----------------------------- 编辑 / 确认 ----------------------------- */

/** 手动新增一条资产（不经过 AI），供资产页「手动添加」使用 */
function createAsset(db, type, payload = {}) {
  const t = normalizeType(type);
  if (!t) throw new Error('未知的资产类型：' + type);
  const dramaId = Number(payload.drama_id);
  if (!dramaId) throw new Error('drama_id 必填');
  const name = String(payload.name || payload.location || '').trim();
  if (!name) throw new Error(t === 'scene' ? '场景地点必填' : '名称必填');

  const now = nowIso();
  const code = nextCode(db, t, dramaId);
  const imagePrompt = String(payload.image_prompt || '').trim() || null;
  const aliases = stringifyJsonArray(payload.aliases);
  const episodes = stringifyJsonArray(payload.episodes);
  let info;

  if (t === 'character') {
    info = db.prepare(
      `INSERT INTO characters (drama_id, name, role, description, image_prompt, aliases, episodes, code, asset_status, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
    ).run(dramaId, name, payload.role || null, imagePrompt, imagePrompt, aliases, episodes, code,
      Number(payload.sort_order) || 0, now, now);
  } else if (t === 'scene') {
    info = db.prepare(
      `INSERT INTO scenes (drama_id, location, time, prompt, image_prompt, aliases, episodes, code, asset_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`
    ).run(dramaId, name, payload.time || null, imagePrompt, imagePrompt, aliases, episodes, code, now, now);
  } else {
    info = db.prepare(
      `INSERT INTO props (drama_id, name, type, description, image_prompt, aliases, episodes, code, asset_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`
    ).run(dramaId, name, payload.prop_type || null, imagePrompt, imagePrompt, aliases, episodes, code, now, now);
  }
  return getAsset(db, t, info.lastInsertRowid);
}

const EDITABLE = {
  character: ['name', 'role', 'description', 'image_prompt', 'personality', 'negative_prompt', 'asset_status'],
  scene: ['location', 'time', 'prompt', 'image_prompt', 'negative_prompt', 'asset_status'],
  prop: ['name', 'type', 'description', 'image_prompt', 'negative_prompt', 'asset_status'],
};

function updateAsset(db, type, id, patch = {}) {
  const t = normalizeType(type);
  if (!t) throw new Error('未知的资产类型：' + type);
  const meta = TYPE_MAP[t];
  const row = db.prepare(`SELECT id FROM ${meta.table} WHERE id = ? AND deleted_at IS NULL`).get(Number(id));
  if (!row) return null;

  const sets = [];
  const params = [];
  for (const key of EDITABLE[t]) {
    if (patch[key] === undefined) continue;
    sets.push(`${key} = ?`);
    params.push(patch[key] === '' ? null : patch[key]);
  }
  if (patch.aliases !== undefined) {
    sets.push('aliases = ?');
    params.push(stringifyJsonArray(patch.aliases));
  }
  if (patch.episodes !== undefined) {
    sets.push('episodes = ?');
    params.push(stringifyJsonArray(patch.episodes));
  }
  if (!sets.length) return getAsset(db, t, id);
  sets.push('updated_at = ?');
  params.push(nowIso(), Number(id));
  db.prepare(`UPDATE ${meta.table} SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return getAsset(db, t, id);
}

function deleteAsset(db, type, id) {
  const t = normalizeType(type);
  if (!t) throw new Error('未知的资产类型：' + type);
  const meta = TYPE_MAP[t];
  const r = db.prepare(`UPDATE ${meta.table} SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`).run(nowIso(), Number(id));
  return r.changes > 0;
}

/**
 * 确认资产。items 为空 = 确认该项目全部草稿资产
 * @param {Array<{type:string,id:number}>} items
 */
function confirmAssets(db, dramaId, items) {
  const now = nowIso();
  let changed = 0;
  if (!items || !items.length) {
    for (const t of ['character', 'scene', 'prop']) {
      const meta = TYPE_MAP[t];
      const r = db.prepare(
        `UPDATE ${meta.table} SET asset_status = 'confirmed', updated_at = ?
         WHERE drama_id = ? AND deleted_at IS NULL AND COALESCE(asset_status,'draft') <> 'confirmed'`
      ).run(now, Number(dramaId));
      changed += r.changes;
    }
    return { changed, scope: 'all' };
  }
  for (const it of items) {
    const t = normalizeType(it.type);
    if (!t) continue;
    const meta = TYPE_MAP[t];
    const r = db.prepare(
      `UPDATE ${meta.table} SET asset_status = 'confirmed', updated_at = ?
       WHERE id = ? AND drama_id = ? AND deleted_at IS NULL`
    ).run(now, Number(it.id), Number(dramaId));
    changed += r.changes;
  }
  return { changed, scope: 'selected' };
}

/* ----------------------------- 提取入库（合并） ----------------------------- */

/**
 * 把 AI 返回的资产表写库，按「名称 / 别名 / 描述前 20 字」归一去重合并。
 * 合并原则：只填空，不覆盖人工已填写的字段；episodes / aliases 取并集。
 */
function upsertAssets(db, dramaId, extracted, { types, overwrite = false } = {}) {
  const dramaIdNum = Number(dramaId);
  const now = nowIso();
  const stat = { created: 0, updated: 0, unchanged: 0, items: [] };

  const buckets = [
    ['character', extracted.characters || []],
    ['scene', extracted.scenes || []],
    ['prop', extracted.props || []],
  ];

  for (const [type, list] of buckets) {
    if (types && !types.includes(type)) continue;
    if (!Array.isArray(list) || !list.length) continue;
    const meta = TYPE_MAP[type];
    const existingRows = db.prepare(`SELECT * FROM ${meta.table} WHERE drama_id = ? AND deleted_at IS NULL`).all(dramaIdNum);
    const existing = existingRows.map((r) => ({ row: r, asset: rowToAsset(type, r) }));

    for (const raw of list) {
      const item = normalizeExtractedItem(type, raw);
      if (!item) continue;

      const key = dedupeKey(type, item);
      const hit = existing.find(({ asset }) => {
        if (dedupeKey(type, asset) === key) return true;
        const names = [asset.name, ...(asset.aliases || [])].map((n) => normalizeName(type, n));
        const incoming = [item.name, ...(item.aliases || [])].map((n) => normalizeName(type, n));
        return incoming.some((n) => n && names.includes(n));
      });

      if (hit) {
        const sets = [];
        const params = [];
        const r = hit.row;
        const a = hit.asset;

        const fill = (col, incoming, current) => {
          if (!incoming) return;
          if (overwrite || !current) {
            sets.push(`${col} = ?`);
            params.push(incoming);
          }
        };

        fill('image_prompt', item.image_prompt, a.image_prompt && r.image_prompt ? r.image_prompt : '');
        if (type === 'character') {
          fill('description', item.image_prompt, r.description);
          fill('role', item.role, r.role);
        } else if (type === 'scene') {
          fill('prompt', item.image_prompt, r.prompt);
          if (item.time && !r.time) { sets.push('time = ?'); params.push(item.time); }
        } else {
          fill('description', item.image_prompt, r.description);
        }

        const mergedEpisodes = [...new Set([...(a.episodes || []), ...(item.episodes || [])])];
        if (mergedEpisodes.length !== (a.episodes || []).length) {
          sets.push('episodes = ?');
          params.push(stringifyJsonArray(mergedEpisodes));
        }
        const mergedAliases = [...new Set([...(a.aliases || []), ...(item.aliases || [])])];
        if (mergedAliases.length !== (a.aliases || []).length) {
          sets.push('aliases = ?');
          params.push(stringifyJsonArray(mergedAliases));
        }
        if (!a.code) {
          sets.push('code = ?');
          params.push(nextCode(db, type, dramaIdNum));
        }

        if (sets.length) {
          sets.push('updated_at = ?');
          params.push(now, r.id);
          db.prepare(`UPDATE ${meta.table} SET ${sets.join(', ')} WHERE id = ?`).run(...params);
          stat.updated += 1;
        } else {
          stat.unchanged += 1;
        }
        stat.items.push({ type, id: r.id, action: sets.length ? 'updated' : 'unchanged', name: item.name });
      } else {
        const meta2 = TYPE_MAP[type];
        const code = nextCode(db, type, dramaIdNum);
        let info;
        if (type === 'character') {
          info = db.prepare(
            `INSERT INTO characters (drama_id, name, role, description, image_prompt, aliases, episodes, code, asset_status, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
          ).run(
            dramaIdNum, item.name, item.role || null, item.image_prompt || null, item.image_prompt || null,
            stringifyJsonArray(item.aliases), stringifyJsonArray(item.episodes), code,
            existingRows.length + 1, now, now
          );
        } else if (type === 'scene') {
          info = db.prepare(
            `INSERT INTO scenes (drama_id, location, time, prompt, image_prompt, aliases, episodes, code, asset_status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`
          ).run(
            dramaIdNum, item.name, item.time || null, item.image_prompt || null, item.image_prompt || null,
            stringifyJsonArray(item.aliases), stringifyJsonArray(item.episodes), code, now, now
          );
        } else {
          info = db.prepare(
            `INSERT INTO props (drama_id, name, type, description, image_prompt, aliases, episodes, code, asset_status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`
          ).run(
            dramaIdNum, item.name, item.prop_type || null, item.image_prompt || null, item.image_prompt || null,
            stringifyJsonArray(item.aliases), stringifyJsonArray(item.episodes), code, now, now
          );
        }
        const newRow = db.prepare(`SELECT * FROM ${meta2.table} WHERE id = ?`).get(info.lastInsertRowid);
        existing.push({ row: newRow, asset: rowToAsset(type, newRow) });
        stat.created += 1;
        stat.items.push({ type, id: info.lastInsertRowid, action: 'created', name: item.name });
      }
    }
  }
  return stat;
}

function normalizeExtractedItem(type, raw) {
  if (!raw) return null;
  const name = String(
    raw.name || raw.location || raw.title || (type === 'scene' ? raw.scene_name : '') || ''
  ).trim();
  const imagePrompt = String(
    raw.image_prompt || raw.imagePrompt || raw.appearance || raw.description || raw.prompt || ''
  ).trim();
  if (!name && !imagePrompt) return null;
  const episodes = (Array.isArray(raw.episodes) ? raw.episodes : parseJsonArray(raw.episodes))
    .map((e) => String(e).trim())
    .map((e) => (/^E\d+$/i.test(e) ? e.toUpperCase() : (/^\d+$/.test(e) ? `E${String(e).padStart(2, '0')}` : e)))
    .filter(Boolean);
  return {
    name: name || imagePrompt.slice(0, 12),
    aliases: Array.isArray(raw.aliases) ? raw.aliases : parseJsonArray(raw.aliases),
    image_prompt: imagePrompt,
    episodes,
    role: raw.role || '',
    time: raw.time || '',
    prop_type: raw.prop_type || raw.category || '',
  };
}

/* ----------------------------- 从剧本提取 ----------------------------- */

/** 收集要送进模型的剧本文本（按集筛选） */
function collectScriptText(db, dramaId, episodeIds) {
  const params = [Number(dramaId)];
  let sql = 'SELECT id, episode_number, title, script_content FROM episodes WHERE drama_id = ? AND deleted_at IS NULL';
  if (episodeIds && episodeIds.length) {
    sql += ` AND id IN (${episodeIds.map(() => '?').join(',')})`;
    params.push(...episodeIds.map(Number));
  }
  sql += ' ORDER BY episode_number ASC, id ASC';
  const rows = db.prepare(sql).all(...params);
  return rows
    .filter((r) => String(r.script_content || '').trim())
    .map((r) => {
      const parsed = scriptContract.parseScript(r.script_content);
      const body = scriptContract.scriptToText(parsed) || String(r.script_content);
      return `### 第${r.episode_number}集《${r.title || ''}》\n${body}`;
    })
    .join('\n\n');
}

/**
 * 从剧本提取资产（同步执行，由路由层包成后台任务）
 */
/**
 * 按剧本正文回填资产的「出现集数」
 * 模型提取时经常漏掉 episodes 字段，本地比对更省 token 也更稳：
 * 资产名或任一别名出现在某集剧本里，就给该资产记上这一集（E01/E02…）。
 */
function backfillEpisodesFromScripts(db, dramaId) {
  const eps = db.prepare(
    'SELECT episode_number, script_content FROM episodes WHERE drama_id = ? AND deleted_at IS NULL ORDER BY episode_number ASC'
  ).all(Number(dramaId));
  const corpus = eps
    .map((e) => ({ n: Number(e.episode_number) || 0, text: String(e.script_content || '') }))
    .filter((e) => e.n > 0 && e.text.trim());
  if (!corpus.length) return 0;

  const now = nowIso();
  let touched = 0;
  for (const type of ['character', 'scene', 'prop']) {
    const meta = TYPE_MAP[type];
    const rows = db.prepare(`SELECT * FROM ${meta.table} WHERE drama_id = ? AND deleted_at IS NULL`).all(Number(dramaId));
    for (const r of rows) {
      const asset = rowToAsset(type, r);
      const names = [asset.name, ...(asset.aliases || [])]
        .map((s) => String(s || '').trim())
        .filter((s) => s.length >= 2);
      if (!names.length) continue;
      const tags = corpus
        .filter((e) => names.some((nm) => e.text.includes(nm)))
        .map((e) => `E${String(e.n).padStart(2, '0')}`);
      const merged = [...new Set([...(asset.episodes || []), ...tags])];
      if (merged.length === (asset.episodes || []).length) continue;
      db.prepare(`UPDATE ${meta.table} SET episodes = ?, updated_at = ? WHERE id = ?`)
        .run(stringifyJsonArray(merged), now, r.id);
      touched += 1;
    }
  }
  return touched;
}

async function extractAssets(db, log, { drama_id, episode_ids, types, model, overwrite = false }) {
  const dramaId = Number(drama_id);
  if (!dramaId) throw new Error('drama_id 必填');
  const drama = db.prepare('SELECT id, title FROM dramas WHERE id = ? AND deleted_at IS NULL').get(dramaId);
  if (!drama) throw new Error('项目不存在');

  const scriptText = collectScriptText(db, dramaId, episode_ids);
  if (!scriptText.trim()) throw new Error('剧本内容为空，请先生成或导入剧本');

  const wanted = types && types.length ? types.map(normalizeType).filter(Boolean) : ['character', 'scene', 'prop'];
  if (!wanted.length) throw new Error('未指定有效的资产类型');

  // 把已有资产名喂给模型，减少重复提取
  const existingNames = [];
  for (const t of wanted) {
    const meta = TYPE_MAP[t];
    const rows = db.prepare(`SELECT ${meta.nameCol} AS n FROM ${meta.table} WHERE drama_id = ? AND deleted_at IS NULL`).all(dramaId);
    rows.forEach((r) => r.n && existingNames.push(r.n));
  }

  const userPrompt = promptContracts.buildAssetExtractUserPrompt({
    scriptText: scriptText.length > 60000 ? scriptText.slice(0, 60000) + '\n……（后文省略）' : scriptText,
    types: wanted,
    existingNames,
  });

  log.info('[资产提取] 调用模型', { drama_id: dramaId, script_chars: scriptText.length, types: wanted });

  const raw = await aiClient.generateText(db, log, 'text', userPrompt, promptContracts.ASSET_EXTRACT_SYSTEM, {
    scene_key: 'asset_extraction',
    model: model || undefined,
    temperature: 0.3,
    min_max_tokens: 8000,
  });

  let parsed;
  try {
    parsed = safeParseAIJSON(raw, log);
  } catch (e) {
    throw new Error('模型返回的资产表不是合法 JSON：' + e.message);
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('模型没有返回资产表');

  // 容错：模型可能把三类包在 data/result 里，或直接返回数组
  if (Array.isArray(parsed)) {
    parsed = { characters: parsed };
  } else if (!parsed.characters && !parsed.scenes && !parsed.props) {
    const inner = Object.values(parsed).find((v) => v && typeof v === 'object');
    if (inner) parsed = inner;
  }

  const stat = upsertAssets(db, dramaId, parsed, { types: wanted, overwrite });
  // 模型常漏 episodes，这里按剧本正文补一次
  const epFilled = backfillEpisodesFromScripts(db, dramaId);
  log.info('[资产提取] 入库完成', { ...stat, episodes_filled: epFilled });
  return { ...stat, episodes_filled: epFilled, drama_id: dramaId, types: wanted };
}

/* ----------------------------- 门禁 & 上下文 ----------------------------- */

/**
 * 转分镜门禁
 * 规则：只要项目里有人物和场景资产即可放行（未确认的给出警告），
 *      但如果一集里出现的说话人全都不在资产表里，直接拦下——那说明资产根本没提取。
 */
function checkGate(db, dramaId, { episode_id } = {}) {
  const dramaIdNum = Number(dramaId);
  const assets = listAssets(db, { drama_id: dramaIdNum });
  const nameIndex = new Set();
  for (const a of [...assets.characters, ...assets.scenes, ...assets.props]) {
    [a.name, ...(a.aliases || [])].forEach((n) => {
      if (n) nameIndex.add(normalizeName('character', n));
    });
  }

  const problems = [];
  if (!assets.characters.length) problems.push('还没有任何人物资产');
  if (!assets.scenes.length) problems.push('还没有任何场景资产');

  // 本集说话人覆盖率
  let missingSpeakers = [];
  if (episode_id) {
    const ep = db.prepare('SELECT id, script_content FROM episodes WHERE id = ? AND deleted_at IS NULL').get(Number(episode_id));
    if (ep && ep.script_content) {
      const parsed = scriptContract.parseScript(ep.script_content);
      const speakers = scriptContract.collectSpeakers(parsed);
      for (const s of speakers) {
        const known = nameIndex.has(normalizeName('character', s.name))
          || (assets.characters || []).some((c) => normalizeName('character', c.name) === normalizeName('character', s.name));
        if (!known) missingSpeakers.push(s.name);
      }
      if (missingSpeakers.length && assets.characters.length) {
        problems.push(`本集有 ${missingSpeakers.length} 个说话人不在资产表：${missingSpeakers.join('、')}`);
      }
    }
  }

  const ok = problems.length === 0;
  return {
    ok,
    problems,
    missing_speakers: missingSpeakers,
    summary: assets.summary,
    hint: ok
      ? (assets.summary.draft > 0 ? `还有 ${assets.summary.draft} 条资产未确认，确认后画面一致性更稳` : '')
      : '分镜里的出场人物、场景、道具都是按名字去取参考图的，名字不在资产表里就等于没有参考图。',
  };
}

/**
 * 给分镜生成用的资产清单文本（带编号，要求模型只引用这些名字）
 */
function buildAssetContext(db, dramaId) {
  const assets = listAssets(db, { drama_id: Number(dramaId) });
  const line = (a) => `- ${a.code || '(无编号)'} ${a.name}${a.aliases?.length ? `（又称：${a.aliases.join('、')}）` : ''}：${String(a.image_prompt || '').slice(0, 60)}`;
  const blocks = [];
  if (assets.characters.length) blocks.push(`【人物资产】\n${assets.characters.map(line).join('\n')}`);
  if (assets.scenes.length) blocks.push(`【场景资产】\n${assets.scenes.map(line).join('\n')}`);
  if (assets.props.length) blocks.push(`【道具资产】\n${assets.props.map(line).join('\n')}`);
  return blocks.join('\n\n');
}

/** 资产描述对应的完整生图提示词（供前端预览 / 生图接口使用） */
function buildImagePrompt(db, type, id, styleOverride) {
  const t = normalizeType(type);
  const asset = getAsset(db, t, id);
  if (!asset) return null;
  let style = styleOverride;
  if (!style) {
    const drama = db.prepare('SELECT style, metadata FROM dramas WHERE id = ?').get(
      Number((db.prepare(`SELECT drama_id FROM ${TYPE_MAP[t].table} WHERE id = ?`).get(Number(id)) || {}).drama_id)
    );
    if (drama) {
      try {
        const meta = drama.metadata ? JSON.parse(drama.metadata) : null;
        style = (meta && (meta.style_prompt || meta.custom_style_prompt)) || drama.style || '';
      } catch (_) {
        style = drama.style || '';
      }
    }
  }
  return {
    asset,
    prompt: promptContracts.buildAssetImagePrompt({
      style,
      imagePrompt: asset.image_prompt,
      type: t,
    }),
    template: promptContracts.ASSET_IMAGE_TEMPLATES[t],
  };
}

/**
 * 把「风格 + 描述 + 模板」三段拼装结果落库到生图读取的字段，
 * 让生图完全不依赖文字 AI（这是资产层相对"每次临时润色"的核心收益：
 * 同一个资产每次生图用的提示词完全一致，人物/场景才不会漂）。
 *
 * 字段映射：
 *   character → polished_prompt（生图时直接使用，不再拼风格，所以这里含风格）
 *   scene     → polished_prompt（四格）、polished_prompt_single（单图）
 *   prop      → prompt（下游还会 appendPrompt 追加风格，所以这里不含风格，避免重复）
 */
function prepareAssetPrompt(db, type, id, { style, force = false } = {}) {
  const t = normalizeType(type);
  if (!t) throw new Error('未知的资产类型：' + type);
  const asset = getAsset(db, t, id);
  if (!asset) return null;

  const built = buildImagePrompt(db, t, id, style);
  const full = built.prompt;
  const noStyle = promptContracts.buildAssetImagePrompt({
    style: '',
    imagePrompt: asset.image_prompt,
    type: t,
  });

  const now = nowIso();
  if (t === 'character') {
    if (!force && asset.polished_prompt && asset.polished_prompt.trim()) {
      return { ...built, saved: false, reason: 'polished_prompt 已存在，未覆盖（force=true 可强制）' };
    }
    db.prepare('UPDATE characters SET polished_prompt = ?, updated_at = ? WHERE id = ?').run(full, now, Number(id));
  } else if (t === 'scene') {
    if (!force && asset.polished_prompt && asset.polished_prompt.trim()) {
      return { ...built, saved: false, reason: 'polished_prompt 已存在，未覆盖（force=true 可强制）' };
    }
    db.prepare('UPDATE scenes SET polished_prompt = ?, polished_prompt_single = ?, updated_at = ? WHERE id = ?')
      .run(full, full, now, Number(id));
  } else {
    if (!force && asset.polished_prompt && asset.polished_prompt.trim()) {
      return { ...built, saved: false, reason: 'prompt 已存在，未覆盖（force=true 可强制）' };
    }
    db.prepare('UPDATE props SET prompt = ?, updated_at = ? WHERE id = ?').run(noStyle, now, Number(id));
  }
  return { ...built, saved: true };
}

module.exports = {
  TYPE_MAP,
  normalizeType,
  listAssets,
  getAsset,
  createAsset,
  updateAsset,
  deleteAsset,
  confirmAssets,
  upsertAssets,
  extractAssets,
  checkGate,
  backfillEpisodesFromScripts,
  buildAssetContext,
  buildImagePrompt,
  prepareAssetPrompt,
  nextCode,
  collectScriptText,
};
