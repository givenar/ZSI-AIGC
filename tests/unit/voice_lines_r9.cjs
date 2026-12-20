'use strict';
/**
 * R9 声音行（内心独白/旁白）识别与保留 —— 单元评测
 * 运行：node tests/unit/voice_lines_r9.cjs
 *
 * 评测口径：
 * - 召回率：人工标注的声音行（非对白）被识别到的比例；
 * - 类型准确率：识别到的类型与人工标注一致的比例（对白/独白/旁白/画外说话）；
 * - 翻译改写率：识别文本必须逐字来自原文（去掉空白与标点后仍为原文子串）；
 * - 误判率：识别为声音行但人工标注里没有的比例（对白被误判为独白也计入）。
 */
const fs = require('fs');
const path = require('path');
const svc = require('../../src/services/voiceLineService');
const scriptContract = require('../../src/services/scriptContract');

const DIR = path.join(__dirname, '..', 'eval', 'r9-voice');
const VOICE_TYPES = new Set(['inner_monologue', 'voice_over', 'off_screen', 'narration', 'unclear']);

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
      if (detected[hitIdx].type === lb.type) typeOk += 1;
    }
  }
  detected.forEach((d, i) => {
    // 翻译/改写口径：识别出的文本必须逐字来自原文（去空白标点后仍是原文子串）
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
    found, typeOk, fp, verbatim,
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

// ---- 剧本解析与回写：声音行必须可解析、可回写、不被降级成普通对白 ----
const zhScript = fs.readFileSync(path.join(DIR, 'zh_script.txt'), 'utf8');
const parsed = scriptContract.parseScript(zhScript);
const st = parsed.stats;
console.log('\n剧本解析统计：', JSON.stringify(st));
if (st.voiceLines !== 3) errors.push('剧本解析声音行应为 3 条，实际 ' + st.voiceLines);
if ((st.voices.inner_monologue || 0) !== 1 || (st.voices.narration || 0) !== 1 || (st.voices.off_screen || 0) !== 1) {
  errors.push('剧本声音行类型判定不符：' + JSON.stringify(st.voices));
}
const roundTrip = scriptContract.scriptToText(parsed);
if (!/内心独白/u.test(roundTrip) || !/旁白/u.test(roundTrip) || !/画外说话/u.test(roundTrip)) {
  errors.push('回写后声音行标记丢失');
}
const reParsed = scriptContract.parseScript(roundTrip);
if (reParsed.stats.voiceLines !== 3) errors.push('回写后再解析声音行数量不一致：' + reParsed.stats.voiceLines);

// ---- 视频提示词口径：独白必须是画外音、嘴不动 ----
const innerPrompt = svc.voiceLinePromptText({ type: 'inner_monologue', speaker: '林晚', text: '这封信我看了三年。' });
const narrPrompt = svc.voiceLinePromptText({ type: 'narration', text: '那一夜，楼道的灯坏了三盏。' });
const offPrompt = svc.voiceLinePromptText({ type: 'off_screen', speaker: '周叙', text: '别开灯。' });
if (!/嘴不动/u.test(innerPrompt) || !/画外音/u.test(innerPrompt)) errors.push('内心独白提示词未标画外音/嘴不动：' + innerPrompt);
if (!/画外音/u.test(narrPrompt)) errors.push('旁白提示词未标画外音');
if (!/O\.S\.|画外/u.test(offPrompt)) errors.push('画外说话提示词未标画外');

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
console.log('\nVOICE-LINES R9 UNIT PASS');
