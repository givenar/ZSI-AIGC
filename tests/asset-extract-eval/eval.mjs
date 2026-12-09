#!/usr/bin/env node
// 资产提取评测脚本（可重复运行）
// 用法：node eval.mjs <fixtureDir> <actual-dryrun.json>
// 输出：每类召回率/精确率 + 逐项漏提/多提/合理差异
import fs from 'node:fs';
import path from 'node:path';

const [, , fixtureDir, actualFile] = process.argv;
if (!fixtureDir || !actualFile) {
  console.error('用法: node eval.mjs <fixtureDir> <actual-dryrun.json>');
  process.exit(2);
}
const expected = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'expected.json'), 'utf8'));
const actualDoc = JSON.parse(fs.readFileSync(actualFile, 'utf8'));
const actual = Array.isArray(actualDoc) ? actualDoc : (actualDoc.assets || actualDoc.generated_assets || []);

const norm = (s) => String(s || '')
  .toLowerCase()
  .replace(/[（(][^）)]*[）)]/g, '')
  .replace(/[\s·•,，。；;：:、！!？?《》【】"“”'‘’\-—_/\\|]/g, '')
  .replace(/^第[0-9一二两三四五六七八九十百零〇]+[集段节]/, '');

function dice(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const grams = (s) => {
    const m = new Map();
    for (let i = 0; i < s.length; i++) { const g = s[i]; m.set(g, (m.get(g) || 0) + 1); }
    return m;
  };
  const ma = grams(a), mb = grams(b);
  let common = 0;
  for (const [g, n] of ma) common += Math.min(n, mb.get(g) || 0);
  return (2 * common) / (a.length + b.length);
}

function nameMatch(expectedName, aliases, actualName, threshold = 0.82) {
  const names = [expectedName, ...(aliases || [])].filter(Boolean);
  const an = norm(actualName);
  return names.some((n) => {
    const nn = norm(n);
    if (!nn || !an) return false;
    if (an === nn) return true;
    if (an.includes(nn) || nn.includes(an)) return true;
    return dice(nn, an) >= threshold;
  });
}

function sceneMatch(expectedName, actualName) {
  const nn = norm(expectedName), an = norm(actualName);
  if (!nn || !an) return false;
  if (an === nn) return true;
  const timeWords = ['内', '外', '日', '夜', '黎明前', '黎明', '清晨', '黄昏', '晨', '昏', '白天', '夜晚', '傍晚', '午后', '上午', '下午'];
  const placeOf = (s) => {
    let out = s;
    for (const w of timeWords) out = out.split(w).join('');
    return out || s;
  };
  const placeOk = placeOf(nn) === placeOf(an) || dice(placeOf(nn), placeOf(an)) >= 0.85;
  const tw = (s) => timeWords.filter((w) => s.includes(w));
  const et = tw(nn), at = tw(an);
  const timeOk = !et.length || et.slice().sort().join('|') === at.slice().sort().join('|');
  return placeOk && timeOk;
}

const classify = (a) => {
  if (a.type === '人物') return a.variant_type === 'derivative' ? 'character_variant' : 'character';
  if (a.type === '道具') return a.variant_type === 'derivative' ? 'prop_variant' : 'prop';
  if (a.type === '场景') return a.variant_type === 'derivative' ? 'scene_variant' : 'scene';
  return 'other';
};

const groups = { character: [], character_variant: [], scene: [], prop: [], prop_variant: [], scene_variant: [], other: [] };
for (const a of actual) groups[classify(a)].push(a);

const result = { fixture: path.basename(fixtureDir), name: expected.name, metrics: {}, matched: {}, missing: {}, extra: {}, variants: {} };

function evalClass(cls, expList, actualList, matchFn, allowExtra = []) {
  const matchedActual = new Set();
  const matchedExpected = new Set();
  const rows = [];
  for (const exp of expList) {
    const hit = actualList.find((a) => !matchedActual.has(a) && matchFn(exp, a));
    if (hit) { matchedActual.add(hit); matchedExpected.add(exp); }
    rows.push({ expected: exp.name, actual: hit ? hit.name : '—', ok: !!hit });
  }
  const extras = actualList.filter((a) => !matchedActual.has(a));
  const allowed = extras.filter((a) => allowExtra.some((x) => nameMatch(x, [], a.name)));
  const badExtras = extras.filter((a) => !allowed.includes(a));
  const recall = expList.length ? matchedExpected.size / expList.length : 1;
  const precision = actualList.length ? (matchedActual.size + allowed.length) / actualList.length : 1;
  result.metrics[cls] = { recall, precision, expected: expList.length, actual: actualList.length, matched: matchedExpected.size, extra: extras.length, allowedExtra: allowed.length, badExtra: badExtras.length };
  result.matched[cls] = rows.filter((r) => r.ok).map((r) => r.actual);
  result.missing[cls] = rows.filter((r) => !r.ok).map((r) => r.expected);
  result.extra[cls] = { allowed: allowed.map((a) => a.name), bad: badExtras.map((a) => a.name) };
  return rows;
}

const charRows = evalClass('character', expected.characters, groups.character,
  (e, a) => nameMatch(e.name, e.aliases, a.name));
const sceneRows = evalClass('scene', expected.scenes, groups.scene,
  (e, a) => sceneMatch(e.name, a.name));
const propRows = evalClass('prop', expected.props, groups.prop,
  (e, a) => nameMatch(e.name, e.aliases, a.name), expected.allow_extra_props || []);
const varRows = evalClass('character_variant', expected.character_variants || [], groups.character_variant,
  (e, a) => a.variant_of_name && nameMatch(e.base, [], a.variant_of_name)
    && (e.states || []).some((s) => [a.name, a.state_description, a.description].join(' ').includes(s)));
const propVarRows = evalClass('prop_variant', expected.prop_variants || [], groups.prop_variant,
  (e, a) => a.variant_of_name && nameMatch(e.base, [], a.variant_of_name));

result.rows = { characters: charRows, scenes: sceneRows, props: propRows, character_variants: varRows, prop_variants: propVarRows };

const pct = (x) => (x * 100).toFixed(1) + '%';
console.log(`\n=== ${expected.name} (${path.basename(fixtureDir)}) ===`);
for (const [cls, m] of Object.entries(result.metrics)) {
  if (!m.expected && !m.actual) continue;
  console.log(`${cls}: 召回 ${pct(m.recall)} (${m.matched}/${m.expected})  精确 ${pct(m.precision)} (${m.matched + m.allowedExtra}/${m.actual})  多提 ${m.badExtra}  合理差异 ${m.allowedExtra}`);
}
const printRows = (title, rows) => {
  console.log(`\n-- ${title} --`);
  for (const r of rows) console.log(`${r.ok ? '✓' : '✗'} 期望「${r.expected}」 -> 实际「${r.actual}」`);
};
printRows('人物', charRows);
printRows('场景', sceneRows);
printRows('道具', propRows);
if (varRows.length) printRows('人物变体', varRows);
if (propVarRows.length) printRows('道具变体', propVarRows);
console.log('\n多提明细:', JSON.stringify(result.extra, null, 2));