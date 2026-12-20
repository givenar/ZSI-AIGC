'use strict';
/**
 * R9 声音行（画外音 V.O. / 画外说话 O.S.）识别与保留 —— 单元评测（voice-lines-2.0.0 口径）
 * 运行：node tests/unit/voice_lines_r9.cjs
 *
 * 评测口径：
 * - 召回率：人工标注的声音行（非对白）被识别到的比例；
 * - 类型准确率：type + sub_type 与人工标注同时一致的比例；
 * - 翻译改写率：识别文本必须逐字来自原文（去掉空白与标点后仍为原文子串）；
 * - 误判率：识别为声音行但人工标注里没有的比例。
 */
const fs = require('fs');
const path = require('path');
const svc = require('../../src/services/voiceLineService');
const scriptContract = require('../../src/services/scriptContract');

const DIR = path.join(__dirname, '..', 'eval', 'r9-voice');
const VOICE_TYPES = new Set(['voice_over', 'off_screen']);

function norm(s) {
  return String(s || '')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。！？；：、,.!?;:"“”「」『』'’—\-…]/g, '')
    .toLowerCase();
}

const labels = JSON.parse(fs.readFileSync(path.join(DIR, 'labels.json'), 'utf8'));
const rows = [];
let totalLabels = 0, totalFound = 0, totalTypeOk = 0, totalDetected = 0, totalFp = 0, totalVerbatim = 0;

for (const sample of labels.samples) {
  const source = fs.readFileSync(path.join(DIR, sample.file), 'utf8');
  const detectedAll = svc.detectVoiceLines(source);
  const detected = detectedAll.items.filter((it) => VOICE_TYPES.has(it.type));
  const srcNorm = norm(source);
  let found = 0, typeOk = 0, fp = 0, verbatim = 0;
  const matchedIdx = new Set();

  for (const lb of sample.items) {
    const ln = norm(lb.text);
    let hitIdx = -1;
    detected.forEach((d, i) => {
      if (hitIdx >= 0) return;
      const dn = norm(d.text);
      if (dn === ln || dn.includes(ln) || ln.includes(dn)) hitIdx = i;
    });
    if (hitIdx >= 0) {
      found += 1;
      matchedIdx.add(hitIdx);
      const d = detected[hitIdx];
      if (d.type === lb.type && String(d.sub_type || '') === String(lb.sub_type || '')) typeOk += 1;
    }
  }
  detected.forEach((d, i) => {
    if (srcNorm.includes(norm(d.text))) verbatim += 1;
    if (!matchedIdx.has(i)) fp += 1;
  });
  totalLabels += sample.items.length;
  totalFound += found;
  totalTypeOk += typeOk;
  totalDetected += detected.length;
  totalFp += fp;
  totalVerbatim += verbatim;
  rows.push({
    file: sample.file, split: sample.split,
    labels: sample.items.length, detected: detected.length,
    found, typeOk, fp,
    recall: sample.items.length ? +(found / sample.items.length).toFixed(3) : 1,
    typeAcc: found ? +(typeOk / found).toFixed(3) : 1,
  });
}

const trainRows = rows.filter((r) => r.split === 'train');
const valRows = rows.filter((r) => r.split === 'validation');
const sum = (list, key) => list.reduce((a, r) => a + r[key], 0);
function agg(list) {
  const L = sum(list, 'labels'), F = sum(list, 'found'), T = sum(list, 'typeOk');
  const D = sum(list, 'detected'), FP = sum(list, 'fp');
  return {
    labels: L, found: F, detected: D, fp: FP,
    recall: L ? +(F / L).toFixed(3) : 1,
    typeAcc: F ? +(T / F).toFixed(3) : 1,
    fpRate: D ? +(FP / D).toFixed(3) : 0,
  };
}

console.log('样本'.padEnd(26), 'split', '标注', '识别', '命中', '类型对', '误判', '召回', '类型准确');
for (const r of rows) {
  console.log(String(r.file).padEnd(26), r.split.padEnd(10), String(r.labels).padStart(4), String(r.detected).padStart(4),
    String(r.found).padStart(4), String(r.typeOk).padStart(6), String(r.fp).padStart(4),
    String(r.recall).padStart(6), String(r.typeAcc).padStart(8));
}
const all = agg(rows), train = agg(trainRows), val = agg(valRows);
console.log('\n全部：', JSON.stringify(all));
console.log('调参集：', JSON.stringify(train));
console.log('验证集（最后一次运行）：', JSON.stringify(val));
console.log('翻译改写条数（应为 0）：', totalDetected - totalVerbatim);

const errors = [];
if (all.recall < 0.95) errors.push('总召回率 ' + all.recall + ' < 0.95');
if (val.recall < 0.95) errors.push('验证集召回率 ' + val.recall + ' < 0.95');
if (all.typeAcc < 0.90) errors.push('类型准确率 ' + all.typeAcc + ' < 0.90');
if (val.typeAcc < 0.90) errors.push('验证集类型准确率 ' + val.typeAcc + ' < 0.90');
if (totalDetected - totalVerbatim !== 0) errors.push('存在被改写的文本：' + (totalDetected - totalVerbatim));
if (all.fpRate > 0.05) errors.push('误判率 ' + all.fpRate + ' > 0.05');

// ---- 术语表与版本号 ----
if (svc.rulesVersion() !== 'voice-lines-2.0.0') errors.push('规则版本号不是 voice-lines-2.0.0：' + svc.rulesVersion());
if (!svc.GLOSSARY || !svc.GLOSSARY.VO || !svc.GLOSSARY.OS_EN || !svc.GLOSSARY.OS_ZH) errors.push('术语表缺失 V.O./O.S./OS 定义');

// ---- V.O. 变体写法：全半角/点号/斜杠/语气说明/CONT'D 组合 ----
const variants = [
  ['LIN HAO (V.O.): "I never told her."', 'voice_over', 'inner_monologue'],
  ['LIN HAO (V.O, whispering): "I never told her."', 'voice_over', 'inner_monologue'],
  ['LIN HAO (V/O): "I never told her."', 'voice_over', 'inner_monologue'],
  ['LIN HAO (VO): "I never told her."', 'voice_over', 'inner_monologue'],
  ['LIN HAO (voice-over): "I never told her."', 'voice_over', 'inner_monologue'],
  ["LIN HAO (CONT'D) (V.O.): \"I never told her.\"", 'voice_over', 'inner_monologue'],
  ['MIA (O.S.): "The bus broke down."', 'off_screen', ''],
  ['林浩（OS）："这封信我不敢拆。"', 'voice_over', 'unclear'],
  ['林浩（画外音·电话）："我在楼下。"', 'voice_over', 'remote_voice'],
  ['林浩（旁白·回忆）："那年冬天很冷。"', 'voice_over', 'flashback_voice'],
];
for (const [line, type, sub] of variants) {
  const cls = svc.classifyScriptLine(line);
  if (!cls || cls.type !== type || String(cls.sub_type || '') !== sub) {
    errors.push(`变体判定不符：${line} → ${cls ? cls.type + '/' + (cls.sub_type || '') : 'null'}（期望 ${type}/${sub}）`);
  }
}

// ---- 旧数据兼容：inner_monologue / narration 平级类型读成 voice_over 子类型 ----
const legacy = svc.normalizeVoiceLines([
  { type: 'inner_monologue', speaker: 'A', text: 'x' },
  { type: 'narration', text: 'y' },
  { type: 'voice_over', text: 'z' },
  { type: 'off_screen', text: 'w' },
]);
if (legacy[0].type !== 'voice_over' || legacy[0].sub_type !== 'inner_monologue') errors.push('旧 inner_monologue 未兼容');
if (legacy[1].type !== 'voice_over' || legacy[1].sub_type !== 'narration') errors.push('旧 narration 未兼容');
if (legacy[2].type !== 'voice_over' || legacy[2].sub_type !== 'unclear') errors.push('无子类型的 voice_over 未标 unclear');
if (legacy[3].type !== 'off_screen' || legacy[3].sub_type !== '') errors.push('off_screen 子类型应为空');

// ---- 剧本解析与回写：声音行必须可解析、可回写、不被降级成普通对白 ----
const zhScript = fs.readFileSync(path.join(DIR, 'zh_script.txt'), 'utf8');
const parsed = scriptContract.parseScript(zhScript);
const st = parsed.stats;
console.log('\n剧本解析统计：', JSON.stringify(st));
if (st.voiceLines !== 3) errors.push('剧本解析声音行应为 3 条，实际 ' + st.voiceLines);
if ((st.voices.inner_monologue || 0) !== 1 || (st.voices.narration || 0) !== 1 || (st.voices.off_screen || 0) !== 1) {
  errors.push('剧本声音行子类型判定不符：' + JSON.stringify(st.voices));
}
const roundTrip = scriptContract.scriptToText(parsed);
if (!/内心独白/u.test(roundTrip) || !/旁白/u.test(roundTrip) || !/画外说话/u.test(roundTrip)) {
  errors.push('回写后声音行标记丢失');
}
const reParsed = scriptContract.parseScript(roundTrip);
if (reParsed.stats.voiceLines !== 3) errors.push('回写后再解析声音行数量不一致：' + reParsed.stats.voiceLines);

// ---- 视频提示词口径：画外音嘴不动、O.S. 可听见 ----
const innerPrompt = svc.voiceLinePromptText({ type: 'voice_over', sub_type: 'inner_monologue', speaker: '林晚', text: '这封信我看了三年。' });
const narrPrompt = svc.voiceLinePromptText({ type: 'voice_over', sub_type: 'narration', text: '那一夜，楼道的灯坏了三盏。' });
const remotePrompt = svc.voiceLinePromptText({ type: 'voice_over', sub_type: 'remote_voice', text: '我在楼下。' });
const flashPrompt = svc.voiceLinePromptText({ type: 'voice_over', sub_type: 'flashback_voice', text: '那年冬天很冷。' });
const offPrompt = svc.voiceLinePromptText({ type: 'off_screen', speaker: '周叙', text: '别开灯。' });
if (!/嘴不动/u.test(innerPrompt) || !/V\.O\.|画外音/u.test(innerPrompt)) errors.push('内心独白提示词未标画外音/嘴不动：' + innerPrompt);
if (!/旁白/u.test(narrPrompt) || !/嘴不动/u.test(narrPrompt)) errors.push('旁白提示词口径不符：' + narrPrompt);
if (!/电话|广播|录音/u.test(remotePrompt) || !/嘴不动/u.test(remotePrompt)) errors.push('远端声音提示词口径不符：' + remotePrompt);
if (!/回忆|闪回|梦境/u.test(flashPrompt) || !/嘴不动/u.test(flashPrompt)) errors.push('回忆声提示词口径不符：' + flashPrompt);
if (!/O\.S\./.test(offPrompt) || !/能听到|听见/.test(offPrompt) || !/嘴不动/u.test(offPrompt)) errors.push('画外说话提示词口径不符：' + offPrompt);

// ---- 覆盖度自检：故意漏一条必须被查出来 ----
const zhNovel = fs.readFileSync(path.join(DIR, 'zh_novel.txt'), 'utf8');
const cov = svc.coverageReport(zhNovel, '他心想，这单跑完就回家。');
console.log('覆盖度自检：', JSON.stringify({ expected: cov.expected, kept: cov.kept, missing: cov.missing.length, recall: cov.recall }));
if (cov.expected < 3 || cov.missing.length < 1) errors.push('覆盖度自检没有发现漏掉的独白');

// ---- 规则通用性自查：不允许出现具体项目/台词/人名 ----
const ruleText = JSON.stringify(svc.loadRules());
const forbidden = ['林浩', '周叙', '林晚', '墙上有个洞', '断香', '这封信我看了三年'];
for (const word of forbidden) {
  if (ruleText.includes(word)) errors.push('识别规则里写死了具体内容：' + word);
}

if (errors.length) {
  console.log('\nFAIL:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('\nVOICE-LINES R9 UNIT PASS (voice-lines-2.0.0)');
