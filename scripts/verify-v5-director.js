'use strict';
// 验证导演版分镜：五大模块字段、1–3s 单镜、块≤15s、逐条覆盖与自检。
// 用法：node scripts/verify-v5-director.js [集号] [projectId]
const BASE = 'https://northaigc-api-357845-9-1324792354.sh.run.tcloudbase.com';
const EP = Number(process.argv[2] || 1);
const PID = process.argv[3] || 'project_cab7f411d8d0d4809d98';
const FIELDS = ['scene_location', 'time_of_day', 'shot_type', 'camera_angle', 'camera_movement', 'composition', 'action', 'performance', 'sound', 'narration', 'dialogue', 'duration', 'rhythm'];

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
  const shotTotal = Math.round(durations.reduce((a, b) => a + b, 0) * 2) / 2;
  const blockTotal = Math.round(scenes.reduce((a, s) => a + (Number(s.duration) || 0), 0) * 2) / 2;
  const dialogues = shots.map(s => String(s.dialogue || '').trim()).filter(d => d && d !== '无');
  const hit = dialogues.filter(d => scriptText.includes(d));
  const missingFields = shots.reduce((sum, s) => sum + FIELDS.filter(f => {
    const v = s[f];
    if (v === undefined || v === null || String(v).trim() === '') return f !== 'dialogue';
    return false;
  }).length, 0);
  const repeated = shots.filter((s, i) => i > 0 && s.shot_type && s.shot_type === shots[i - 1].shot_type).length;
  const fixed = shots.filter(s => /固定|static/i.test(String(s.camera_movement || ''))).length;
  const scriptDialogueLines = scriptText.split('\n').filter(l => /[：:]\s*["“”「」]/.test(l)).length;
  const actionLines = (scriptText.match(/▲/g) || []).length;

  console.log('RESULT', JSON.stringify({
    分镜块: scenes.length,
    镜头: shots.length,
    单镜全部1到3: durations.every(d => d >= 1 && d <= 3 && Math.abs(d * 2 - Math.round(d * 2)) < 0.01),
    最短: Math.min(...durations), 最长: Math.max(...durations),
    块最大时长: Math.max(...scenes.map(s => Number(s.duration) || 0)),
    镜头时长总和: shotTotal, 块时长总和: blockTotal, 总时长一致: Math.abs(shotTotal - blockTotal) < 0.05,
    字段缺失数: missingFields,
    相邻景别重复: repeated,
    固定镜头占比: shots.length ? Math.round(fixed / shots.length * 100) + '%' : 'N/A',
    剧本动作行数: actionLines, 剧本对白行数: scriptDialogueLines,
    有台词镜头: dialogues.length, 台词逐字命中: hit.length,
    服务端自检: result.selfCheck || null,
  }));
  if (durations.some(d => d < 1 || d > 3)) console.log('越界时长', JSON.stringify(durations.filter(d => d < 1 || d > 3)));
  if (hit.length < dialogues.length) console.log('未命中台词', JSON.stringify(dialogues.filter(d => !scriptText.includes(d)).slice(0, 5)));
  console.log('样例', JSON.stringify(shots.slice(0, 2), null, 2));
})().catch(e => { console.error('ERROR', e.message); process.exit(1); });
