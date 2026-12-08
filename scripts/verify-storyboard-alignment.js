'use strict';
// 线上验证：重新生成指定集分镜，核对台词是否逐字出自剧本。
// 用法：node scripts/verify-storyboard-alignment.js [集号，默认 6]
const BASE = 'https://northaigc-api-357845-9-1324792354.sh.run.tcloudbase.com';
const PID = 'project_302a08ee140424fb43b4';
const EP = Number(process.argv[2] || 6);

function cookieFrom(res) {
  return String(res.headers.get('set-cookie') || '').split(';')[0];
}

async function main() {
  const lr = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'north', password: 'northaigc2026' }),
  });
  const cookie = cookieFrom(lr);
  console.log('LOGIN', lr.status, cookie ? 'COOKIE_OK' : 'NO_COOKIE');
  if (!lr.ok || !cookie) throw new Error('登录失败，请确认主站账号密码');
  const H = { 'Content-Type': 'application/json', Cookie: cookie };

  const sr = await fetch(BASE + '/api/script?projectId=' + encodeURIComponent(PID), { headers: H });
  const sd = await sr.json();
  const eps = sd.script_episodes || {};
  const key = Object.keys(eps).find(k => String(Number(k)) === String(EP)) || String(EP);
  const scriptText = String(eps[key] || '');
  console.log('SCRIPT', '集数=' + Object.keys(eps).join(','), '第' + EP + '集字数=' + scriptText.length);
  if (!scriptText.trim()) throw new Error('第 ' + EP + ' 集没有剧本');

  const gr = await fetch(BASE + '/api/process-storyboard?projectId=' + encodeURIComponent(PID), {
    method: 'POST', headers: H,
    body: JSON.stringify({ projectId: PID, episode: EP }),
  });
  const gd = await gr.json();
  console.log('SUBMIT', gr.status, JSON.stringify(gd));
  if (!gd.gen_id) throw new Error('提交生成失败');
  const genId = gd.gen_id;

  let result = null;
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 5000));
    const pr = await fetch(BASE + '/api/process-storyboard/status?gen_id=' + encodeURIComponent(genId), { headers: H });
    const pd = await pr.json();
    if (i % 3 === 0) console.log('POLL', i, pd.state, pd.status);
    if (pd.done) { result = pd; break; }
  }
  if (!result) throw new Error('生成超时');
  if (result.state === 'error') throw new Error('生成失败: ' + result.error);

  const scenes = JSON.parse(result.c || '[]');
  const dialogues = [];
  for (const sc of scenes) {
    for (const sh of (sc.shots || [])) {
      if (sh.dialogue) dialogues.push(String(sh.dialogue));
    }
  }
  const allDialogue = dialogues.join('\n');

  // 剧本中的引号台词（中文/英文引号，2–80 字）
  const re = /[「"『“]([^」"』”\n]{2,80})[」"』”]/g;
  const quotes = [];
  let m;
  while ((m = re.exec(scriptText))) quotes.push(m[1].trim());
  const unique = [...new Set(quotes)].filter(s => s.length >= 2);
  const matched = unique.filter(q => allDialogue.indexOf(q) >= 0);

  console.log('RESULT', JSON.stringify({
    场景数: scenes.length,
    有台词镜头: dialogues.length,
    剧本台词数: unique.length,
    逐字命中: matched.length,
    命中率: unique.length ? (matched.length / unique.length * 100).toFixed(1) + '%' : 'N/A',
  }));
  console.log('未命中样例', JSON.stringify(unique.filter(q => allDialogue.indexOf(q) < 0).slice(0, 5)));
}

main().catch(e => { console.error('ERROR', e.message); process.exit(1); });
