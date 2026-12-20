'use strict';
/**
 * R10 剧本元素分类 / 声音行配对 / 结构标记 / 顺序 —— 单元测试
 * 运行：node tests/unit/script_elements_r10.cjs
 *
 * 覆盖（对应任务第五节 1~4）：
 * 1. 版式单元测试：中文、英文各 ≥5 种写法（同行半角/全角冒号、冒号后换行、无冒号换行、
 *    多行内容、内容夹括号、CONT'D 组合、带语气说明、连续多个说话人），要求内容非空且逐字一致；
 * 2. 结构标记测试：【闪回】【闪出】【画面文字】xxx、FLASHBACK、END FLASHBACK、SUPER、TITLE、CUT TO，
 *    误判为声音行 = 0，且画面文字内容被保留；
 * 3. 顺序测试：动作/对白/画外音/结构标记穿插，解析后的元素序列与原文一致，不按角色归堆；
 * 4. 「标签即内容」防回归：任何声音行文本不得为空、不得等于提示行、不得只由标记组成。
 */
const sc = require('../../src/services/scriptContract');
const vl = require('../../src/services/voiceLineService');
const el = require('../../src/services/scriptElementService');

let pass = 0;
const fails = [];
function t(name, fn) {
  try { fn(); pass += 1; console.log('PASS', name); }
  catch (e) { fails.push(name + ' :: ' + e.message); console.log('FAIL', name, '::', e.message); }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a); const B = JSON.stringify(b);
  if (A !== B) throw new Error((msg || '期望不一致') + ' 实际=' + A + ' 期望=' + B);
}
function voiceLines(text) { return sc.listVoiceLines(sc.parseScript(text)); }
function allVoices(text) { return vl.detectVoiceLines(text).items; }

const HEAD = '第1集《测试》\n【场景1：屋内 内 日】\n';

// ───────────────────────── 1. 版式（中文） ─────────────────────────
t('中文·同行半角冒号带引号', () => {
  const v = voiceLines(HEAD + '\n艾薇（VO）: "我是艾薇。"\n');
  eq(v.length, 1);
  eq(v[0].text, '我是艾薇。');
  eq(v[0].type, 'voice_over');
});
t('中文·同行全角冒号无引号', () => {
  const v = voiceLines(HEAD + '\n艾薇（VO）：我是艾薇。\n');
  eq(v.length, 1);
  eq(v[0].text, '我是艾薇。');
});
t('中文·冒号后换行（独立提示行）', () => {
  const v = voiceLines(HEAD + '\n艾薇（VO）\n我是艾薇。\n');
  eq(v.length, 1);
  eq(v[0].text, '我是艾薇。');
  eq(v[0].speaker, '艾薇');
});
t('中文·无冒号换行 + 括号说明不算内容', () => {
  const v = voiceLines(HEAD + '\n艾薇（VO）\n（低声）\n我不是谁的妻子。\n');
  eq(v.length, 1);
  eq(v[0].text, '我不是谁的妻子。');
});
t('中文·多行内容合并', () => {
  const v = voiceLines(HEAD + '\n艾薇（VO）\n第一句。\n第二句。\n');
  eq(v.length, 1);
  eq(v[0].text, '第一句。 第二句。');
});
t('中文·内容夹括号说明', () => {
  const v = voiceLines(HEAD + '\n艾薇（VO）：我（停顿）不再等他。\n');
  eq(v.length, 1);
  eq(v[0].text, '我（停顿）不再等他。');
});
t('中文·带语气说明的提示行', () => {
  const v = voiceLines(HEAD + '\n艾薇（女声·青年，旁白，苦涩）："他从来不看表。"\n');
  eq(v.length, 1);
  eq(v[0].sub_type, 'narration');
  eq(v[0].text, '他从来不看表。');
});
t('中文·连续多个说话人不串行', () => {
  const v = voiceLines(HEAD + '\n艾薇（VO）\n我是艾薇。\n\n林浩："你好。"\n\n艾薇（VO）\n我认识他。\n');
  eq(v.length, 2);
  eq([v[0].text, v[1].text], ['我是艾薇。', '我认识他。']);
  eq(v[0].speaker, '艾薇');
  eq(v[1].speaker, '艾薇');
});

// ───────────────────────── 1. 版式（英文） ─────────────────────────
t('英文·NAME (V.O.) 下一行正文', () => {
  const v = voiceLines(HEAD + '\nIVY (V.O.)\nI am Ivy.\n');
  eq(v.length, 1);
  eq(v[0].text, 'I am Ivy.');
  eq(v[0].type, 'voice_over');
});
t('英文·NAME (V.O.): 同行正文', () => {
  const v = voiceLines(HEAD + '\nIVY (V.O.): I am Ivy.\n');
  eq(v.length, 1);
  eq(v[0].text, 'I am Ivy.');
});
t('英文·转义写法 V/O 与括号包裹', () => {
  const v = voiceLines(HEAD + '\nIVY (V/O)\nI am Ivy.\n');
  eq(v.length, 1);
  eq(v[0].text, 'I am Ivy.');
});
t('英文·CONT\'D 与 V.O. 组合', () => {
  const v = voiceLines(HEAD + '\nIVY (CONT\'D) (V.O.)\nStill here.\n');
  eq(v.length, 1);
  eq(v[0].text, 'Still here.');
});
t('英文·带语气说明 (V.O., whispering)', () => {
  const v = voiceLines(HEAD + '\nIVY (V.O., whispering)\nNot a word.\n');
  eq(v.length, 1);
  eq(v[0].text, 'Not a word.');
});
t('英文·(thinking) 视为内心独白', () => {
  const v = voiceLines(HEAD + '\nIVY (thinking)\nHe will never know.\n');
  eq(v.length, 1);
  eq(v[0].sub_type, 'inner_monologue');
  eq(v[0].text, 'He will never know.');
});
t('英文·O.S. 是画外说话不是画外音', () => {
  const v = voiceLines(HEAD + '\nIVY (O.S.)\nI am in the hall.\n');
  eq(v.length, 1);
  eq(v[0].type, 'off_screen');
});

// ───────────────────────── 2. 结构标记 ─────────────────────────
t('结构标记·中文【闪回】【闪出】不生成声音行', () => {
  const src = HEAD + '\n▲艾薇站在棺前。\n【闪回】\n▲雨中的街道。\n【闪出】\n艾薇（VO）\n我回来了。\n';
  const p = sc.parseScript(src);
  const bad = allVoices(src).filter((i) => /闪回|闪出/.test(i.text));
  eq(bad.length, 0, '结构标记被识别为声音行');
  eq(p.stats.structural, 2);
  const kinds = p.episodes[0].scenes[0].lines.filter((l) => l.type === 'structural').map((l) => l.structural);
  eq(kinds, ['flashback_start', 'flashback_end']);
});
t('结构标记·【画面文字】保留文字内容且不是声音行', () => {
  const src = HEAD + '\n【画面文字】\n【欢迎回来，首席合伙人。】\n';
  const p = sc.parseScript(src);
  eq(p.stats.screenTexts, 1);
  const st = p.episodes[0].scenes[0].lines.find((l) => l.type === 'screen_text');
  eq(st.text, '欢迎回来，首席合伙人。');
  eq(allVoices(src).filter((i) => /画面文字/.test(i.text)).length, 0);
});
t('结构标记·英文 FLASHBACK / END FLASHBACK / SUPER / TITLE / CUT TO 不误判', () => {
  const src = HEAD + '\nFLASHBACK\nINT. DINER - NIGHT\nIVY (V.O.)\nI was there.\nEND FLASHBACK\nSUPER: "THREE YEARS LATER"\nTITLE: THE END\nCUT TO:\n';
  const items = allVoices(src);
  eq(items.filter((i) => /flashback|super|title|cut to/i.test(i.text)).length, 0, '英文结构标记被误判');
  eq(items.length, 1);
  eq(items[0].text, 'I was there.');
});
t('结构标记·画面文字无内容标识别异常', () => {
  const p = sc.parseScript(HEAD + '\n【画面文字】\n▲艾薇转身离开。\n');
  eq(p.stats.voiceErrors >= 1, true, '应有识别异常');
  const err = p.episodes[0].scenes[0].lines.find((l) => l.type === 'screen_text_error');
  eq(!!err, true);
  eq(err.reason, 'EMPTY');
});
t('结构标记·Markdown 粗体写法同样识别', () => {
  const src = HEAD + '\n**【闪回】**\n▲雨夜。\n**【闪出】**\n';
  const p = sc.parseScript(src);
  eq(p.stats.structural, 2);
  eq(allVoices(src).length, 0);
});

// ───────────────────────── 3. 顺序 ─────────────────────────
t('顺序·元素序列与原文一致（动作/对白/画外音/结构标记穿插）', () => {
  const src = HEAD
    + '\n▲艾薇站在棺前。\n'
    + '艾薇（VO）\n我是艾薇。\n'
    + '▲亚历克斯低头看表。\n'
    + '亚历克斯："我走了。"\n'
    + '【闪回】\n'
    + '▲雨夜街道。\n'
    + '艾薇（VO）\n我那时还爱他。\n'
    + '【闪出】\n'
    + '▲艾薇抬头。\n'
    + '艾薇（VO）\n现在我醒了。\n';
  const p = sc.parseScript(src);
  const seq = p.episodes[0].scenes[0].lines.map((l) => (l.type === 'dialogue'
    ? (l.voice_type && l.voice_type !== 'dialogue' ? 'voice' : 'dialogue')
    : l.type));
  eq(seq, ['action', 'voice', 'action', 'dialogue', 'structural', 'action', 'voice', 'structural', 'action', 'voice']);
  const v = sc.listVoiceLines(p);
  eq(v.map((x) => x.text), ['我是艾薇。', '我那时还爱他。', '现在我醒了。']);
  eq(v.map((x) => x.order), [...v.map((x) => x.order)].sort((a, b) => a - b), '声音行必须按原文顺序');
});
t('顺序·闪回段内的画外音标回忆声', () => {
  const src = HEAD + '\n【闪回】\n艾薇（VO）\n那年的雨很大。\n【闪出】\n';
  const v = voiceLines(src);
  eq(v.length, 1);
  eq(v[0].sub_type, 'flashback_voice');
  eq(v[0].in_flashback, true);
});

// ───────────────────────── 4. 标签即内容 防回归 ─────────────────────────
t('防回归·声音行文本不得为空/等于标签/只由标记组成', () => {
  const samples = [
    HEAD + '\n艾薇（VO）\n【闪回】\n',
    HEAD + '\n艾薇（VO）\n艾薇（VO）\n',
    HEAD + '\n艾薇（VO）\n（低声）\n',
    HEAD + '\n艾薇（VO）\n【画面文字】\n',
  ];
  for (const s of samples) {
    const p = sc.parseScript(s);
    for (const l of p.episodes.flatMap((e) => e.scenes.flatMap((x) => x.lines))) {
      if (l.type !== 'dialogue') continue;
      if (!l.voice_type || l.voice_type === 'dialogue') continue;
      eq(String(l.text || '').trim().length > 0, true, '声音行内容为空');
      eq(l.text.trim() !== String(l.speaker || '').trim(), true, '声音行内容等于说话人');
      eq(/^[【\[（(].*[】\]）)]$/.test(l.text.trim()), false, '声音行内容只是括号标记');
    }
  }
});
t('防回归·旧的「未分配」标签行不会被再次当成有效声音行', () => {
  const src = HEAD + '\n角色（内心独白，未分配）："【闪回】"\n角色（内心独白，未分配）："艾薇（VO）"\n';
  const p = sc.parseScript(src);
  const bad = p.episodes.flatMap((e) => e.scenes.flatMap((x) => x.lines))
    .filter((l) => l.type === 'dialogue' && l.voice_sub_type)
    .filter((l) => /^(【|.*（VO）$)/.test(String(l.text || '').trim()));
  eq(bad.length, 0);
});
t('防回归·结构标记永远不会进入 voice_lines', () => {
  const src = HEAD + '\n【闪回】\n【闪出】\n【画面文字】\n【字幕内容】\n';
  for (const item of allVoices(src)) {
    eq(el.isNonVoiceLabel(item.text), false, '识别结果里出现了标签型内容：' + item.text);
  }
  eq(allVoices(src).length, 0);
});

// ───────────────────────── 配置化/版本 ─────────────────────────
t('规则带版本号且非空', () => {
  eq(!!el.rulesVersion(), true);
  eq(!!vl.rulesVersion(), true);
});
t('全库无写死具体剧本内容（规则里不含示例人名/台词）', () => {
  const dump = JSON.stringify(el.loadRules());
  eq(/艾薇|林浩|Ivy|Harper/.test(dump), false, '规则里出现了具体人名/台词');
  const vdump = JSON.stringify(vl.loadRules());
  eq(/艾薇|林浩|Ivy|Harper/.test(vdump), false, '声音规则里出现了具体人名/台词');
});

console.log('\n==== 结果 ====');
console.log('PASS', pass, 'FAIL', fails.length);
if (fails.length) {
  fails.forEach((f) => console.log(' -', f));
  process.exit(1);
}
