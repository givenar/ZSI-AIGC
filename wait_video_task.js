const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const ID = Number(process.argv[2] || 20);
(async () => {
  for (let i = 0; i < 60; i++) {
    const r = db.prepare('select id,status,aspect_ratio,video_url,error_msg,provider_task_id from video_generations where id=?').get(ID);
    console.log(i, r ? JSON.stringify(r) : 'missing');
    if (r && (r.status === 'completed' || r.status === 'failed')) return;
    await new Promise(x => setTimeout(x, 10000));
  }
  console.log('TIMEOUT');
})().catch(e => console.log('ERR', e.message));
