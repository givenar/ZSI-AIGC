'use strict';
// 验证 v2：重新生成第 N 集分镜，检查 speaker/voice/emotion 是否随台词入库，并逐字比对剧本。
// 用法：node verify-v2.js <集号> [projectId]
const BASE = 'https://northaigc-api-357845-9-1324792354.sh.run.tcloudbase.com';
const EP = Number(process.argv[2] || 1);
const PID = process.argv[3] || 'project_302a08ee140424fb43b4';

(async () => {
  const lr = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'north', password: 'northaigc2026' }),
  });
  const cookie = String(lr.headers.get('set-cookie') || '').split(';')[0];
  if (!lr.ok || !cookie) throw new Error('登录失败');
  const H = { 'Content-Type': 'application/json', Cookie: cookie };

  // 取本集剧本原文，用于逐字比对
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
  const withSpeaker = shots.filter(s => s.speaker);
  const withVoice = shots.filter(s => s.voice);
  const withEmotion = shots.filter(s => s.emotion);
  const dialogues = shots.map(s => String(s.dialogue || '').trim()).filter(Boolean);
  const hit = dialogues.filter(d => scriptText.includes(d));
  console.log('RESULT', JSON.stringify({
    场景: scenes.length, 镜头: shots.length, 对白镜头: dialogues.length,
    有说话人: withSpeaker.length, 有声线: withVoice.length, 有情感: withEmotion.length,
    台词逐字命中: hit.length, 未命中: dialogues.length - hit.length,
  }));
  if (hit.length < dialogues.length) {
    console.log('未命中台词:', JSON.stringify(dialogues.filter(d => !scriptText.includes(d))));
  }
  console.log('样例', JSON.stringify(withSpeaker.slice(0, 8).map(s => ({
    speaker: s.speaker, voice: s.voice, emotion: s.emotion, dialogue: s.dialogue,
  })), null, 2));
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
