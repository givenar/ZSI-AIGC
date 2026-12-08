'use strict';
// 验证 v3：分镜台词 dialogue 逐字照抄剧本对白整行（含说话人（声线，情感）："台词"），无独立 speaker 行。
// 用法：node verify-v3.js <集号> [projectId]
const BASE = 'https://northaigc-api-357845-9-1324792354.sh.run.tcloudbase.com';
const EP = Number(process.argv[2] || 1);
const PID = process.argv[3] || 'project_cab7f411d8d0d4809d98';

(async () => {
  const lr = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'north', password: 'northaigc2026' }),
  });
  const cookie = String(lr.headers.get('set-cookie') || '').split(';')[0];
  if (!lr.ok || !cookie) throw new Error('登录失败');
  const H = { 'Content-Type': 'application/json', Cookie: cookie };

  const sd = await (await fetch(BASE + '/api/script?projectId=' + encodeURIComponent(PID), { headers: H })).json();
  const eps = sd.script_episodes || {};
  const scriptText = String(eps[String(EP)] || eps[String(Number(EP))] || sd.content || '');
  console.log('PROJECT', PID, 'EP', EP, 'SCRIPT_LEN', scriptText.length);

  const gr = await fetch(BASE + '/api/process-storyboard?projectId=' + encodeURIComponent(PID), {
    method: 'POST', headers: H,
    body: JSON.stringify({ projectId: PID, episode: EP }),
  });
  const gd = await gr.json();
  if (!gd.gen_id) throw new Error('提交失败: ' + JSON.stringify(gd));

  let result = null;
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 5000));
    const pd = await (await fetch(BASE + '/api/process-storyboard/status?gen_id=' + encodeURIComponent(gd.gen_id), { headers: H })).json();
    if (i % 3 === 0) console.log('POLL', i, pd.state);
    if (pd.done) { result = pd; break; }
  }
  if (!result || result.state === 'error') throw new Error('生成失败: ' + (result && result.error));

  const scenes = JSON.parse(result.c || '[]');
  const shots = scenes.flatMap(s => s.shots || []);
  const dialogues = shots.map(s => String(s.dialogue || '').trim()).filter(Boolean);
  // 剧本对白整行：角色名（声线，情感）："台词" —— 逐字命中剧本
  const hit = dialogues.filter(d => scriptText.includes(d));
  // 带说话人标注的整行（含"：" 和引号）
  const withSpeaker = dialogues.filter(d => /[（(][^）)]*[，,][^）)]*[）)]\s*[：:]\s*[""]/.test(d));
  console.log('RESULT', JSON.stringify({
    场景: scenes.length, 镜头: shots.length, 对白镜头: dialogues.length,
    台词逐字命中剧本: hit.length, 带完整标注行: withSpeaker.length,
    有独立speaker字段: shots.filter(s => s.speaker).length,
  }));
  if (hit.length < dialogues.length) {
    console.log('未命中:', JSON.stringify(dialogues.filter(d => !scriptText.includes(d))));
  }
  console.log('样例', JSON.stringify(dialogues.slice(0, 8), null, 2));
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
