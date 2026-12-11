const COOKIE = 'na_site_token=site_4d9399205983ee3697e18514fac80f30e123b9d010baf846c943b3ea';
const base = 'http://127.0.0.1:5679/api';
const headers = { Cookie: COOKIE, 'Content-Type': 'application/json' };

function scene(no, place, time, who) {
  const filler = '他压低声音说：我们得赶紧走，天要黑了。她点点头，把灯吹灭，院子里只剩下雨声和远处的犬吠。';
  const lines = [];
  lines.push(`第${no}场 ${place} ${time}`);
  lines.push(`${who}推门进来，衣角还在滴水。`);
  for (let i = 0; i < 250; i += 1) lines.push(filler);
  lines.push(`${who}：这件事不能再拖了，今夜必须有个了断。`);
  lines.push(`众人沉默，${who}把一枚旧铜钱放在桌上。`);
  return lines.join('\n');
}

const script = [
  '第1集 雨夜来客',
  scene(1, '内景 客栈 夜', '夜', '林舟'),
  scene(2, '外景 长街 夜', '夜', '沈云蘅'),
  scene(3, '内景 祠堂 日', '日', '老周'),
  scene(4, '外景 渡口 黄昏', '黄昏', '阿七'),
  scene(5, '内景 书房 夜', '夜', '苏晚'),
].join('\n\n');

(async () => {
  console.log('script chars=', script.length);
  const proj = await fetch(base + '/projects', { method: 'POST', headers, body: JSON.stringify({ name: 'EVAL-长剧本分块验证' }) }).then(r => r.json());
  const pid = proj.project_id || proj.projectId || proj.id || (proj.project && (proj.project.project_id || proj.project.id));
  console.log('project=', pid, JSON.stringify(proj).slice(0, 160));
  if (!pid) throw new Error('no project id');
  const saved = await fetch(base + '/script', { method: 'POST', headers, body: JSON.stringify({ projectId: pid, content: script, expected_script_version: 0 }) }).then(r => r.json());
  console.log('script saved=', JSON.stringify(saved).slice(0, 160));
  const gen = await fetch(base + '/generate-asset-table', { method: 'POST', headers, body: JSON.stringify({ projectId: pid, dry_run: true }) }).then(r => r.json());
  console.log('gen=', JSON.stringify(gen).slice(0, 160));
  const genId = gen.gen_id || gen.job_id || gen.id;
  if (!genId) throw new Error('no gen id');
  let last = null;
  const t0 = Date.now();
  for (let i = 0; i < 80; i += 1) {
    await new Promise(r => setTimeout(r, 5000));
    const st = await fetch(base + '/generate-asset-table/status?gen_id=' + encodeURIComponent(genId), { headers }).then(r => r.json());
    last = st;
    const p = st.asset_progress || (st.response && st.response.asset_progress);
    if (p) console.log('progress', p.percent + '%', p.done + '/' + p.total, p.message || '');
    if (st.state === 'done' || st.state === 'error') break;
  }
  const payload = last && (last.response || last.result || last);
  const assets = payload?.assets || [];
  const perf = payload?.perf || {};
  console.log('STATE=', last?.state, 'elapsed_s=', Math.round((Date.now() - t0) / 1000));
  console.log('PERF=', JSON.stringify(perf));
  console.log('ASSET_COUNT=', assets.length);
  console.log('NAMES=', JSON.stringify(assets.map(a => (a.type || '') + ':' + (a.name || '')).slice(0, 40)));
  const text = JSON.stringify(assets);
  for (const who of ['林舟', '沈云蘅', '老周', '阿七', '苏晚']) {
    console.log('HAS_' + who + '=', text.includes(who));
  }
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });