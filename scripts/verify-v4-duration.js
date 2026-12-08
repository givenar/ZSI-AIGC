'use strict';
// 验证分镜新版规则：逐条覆盖、对白整行、单镜 4–15s、总时长一致。
// 用法：node scripts/verify-v4-duration.js [集号] [projectId]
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
  const scriptText = String(eps[String(EP)] || eps[Object.keys(eps).find(k => String(Number(k)) === String(EP))] || '');
  console.log('PROJECT', PID, 'EP', EP, 'SCRIPT_LEN', scriptText.length);
  if (!scriptText.trim()) throw new Error('没有找到本集剧本');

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
  const durations = shots.map(s => Number(s.duration) || 0);
  const shotTotal = Math.round(durations.reduce((a, b) => a + b, 0) * 10) / 10;
  const blockTotal = Math.round(scenes.reduce((a, s) => a + (Number(s.duration) || 0), 0) * 10) / 10;
  const dialogues = shots.map(s => String(s.dialogue || '').trim()).filter(Boolean);
  const hit = dialogues.filter(d => scriptText.includes(d));
  const actionLines = (scriptText.match(/▲/g) || []).length;
  const scriptDialogueLines = scriptText.split('\n').filter(l => /[：:]\s*["“”「」]/.test(l)).length;

  console.log('RESULT', JSON.stringify({
    分镜块: scenes.length,
    镜头: shots.length,
    单镜时长全部4到15: durations.every(d => d >= 4 && d <= 15),
    最短: Math.min(...durations),
    最长: Math.max(...durations),
    镜头时长总和: shotTotal,
    块时长总和: blockTotal,
    总时长一致: Math.abs(shotTotal - blockTotal) < 0.05,
    剧本动作行数: actionLines,
    剧本对白行数: scriptDialogueLines,
    有台词镜头: dialogues.length,
    台词逐字命中: hit.length,
    服务端自检: result.selfCheck || null,
  }));
  if (durations.some(d => d < 4 || d > 15)) console.log('越界时长', JSON.stringify(durations.filter(d => d < 4 || d > 15)));
  if (hit.length < dialogues.length) console.log('未命中台词', JSON.stringify(dialogues.filter(d => !scriptText.includes(d)).slice(0, 5)));
  console.log('样例', JSON.stringify(shots.slice(0, 3).map(s => ({
    duration: s.duration, shot_type: s.shot_type,
    description: String(s.description || s.action || '').slice(0, 100),
    dialogue: s.dialogue,
  })), null, 2));
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
