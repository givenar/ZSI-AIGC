const fs = require('fs');
const BASE = 'http://127.0.0.1:5679/api';
const e = JSON.parse(fs.readFileSync('/opt/northaigc/app/tests/asset-extract-eval/results/e2e.json', 'utf8'));
const headers = { Cookie: e.token, 'Content-Type': 'application/json' };
const scene = (e.assets || []).find((a) => a.type === '场景' && a.id) || (e.assets || []).find((a) => a.type === '场景');
if (!scene) { console.log('NO_SCENE'); process.exit(1); }
console.log('SCENE=' + JSON.stringify({ id: scene.id, name: scene.name, prompt: String(scene.image_prompt || '').slice(0, 160) }));
(async () => {
  const r = await fetch(BASE + '/generate-asset-image', {
    method: 'POST', headers,
    body: JSON.stringify({ projectId: e.pid, id: scene.id, asset_type: '场景', asset_name: scene.name, image_prompt: scene.image_prompt, description: scene.description }),
  }).then((x) => x.json());
  console.log('SUBMIT=' + JSON.stringify(r).slice(0, 500));
  fs.writeFileSync('/opt/northaigc/app/tests/asset-extract-eval/results/scene_image_submit.json', JSON.stringify(r, null, 2));
  if (!r.task_id) process.exit(1);
  for (let i = 0; i < 90; i++) {
    await new Promise((rr) => setTimeout(rr, 5000));
    const st = await fetch(BASE + '/tasks/' + encodeURIComponent(r.task_id), { headers }).then((x) => x.json());
    const status = String(st.status || st.phase || '');
    if (i % 6 === 0) console.log('POLL ' + i + ' ' + JSON.stringify(st).slice(0, 260));
    if (st.done || ['done', 'completed', 'failed', 'cancelled'].includes(status)) {
      fs.writeFileSync('/opt/northaigc/app/tests/asset-extract-eval/results/scene_image.json', JSON.stringify(st, null, 2));
      console.log('FINAL=' + JSON.stringify(st).slice(0, 800));
      break;
    }
  }
})();