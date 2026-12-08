const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const ids = process.argv.slice(2).map(Number);
(async () => {
  for (let i = 0; i < 90; i++) {
    const rows = ids.map(id => db.prepare('select id,status,aspect_ratio,video_url,error_msg,provider_task_id from video_generations where id=?').get(id));
    console.log('TICK', i, rows.map(r => r ? r.id + ':' + r.status + ':' + r.aspect_ratio : 'missing').join(' | '));
    if (rows.every(r => r && (r.status === 'completed' || r.status === 'failed'))) {
      console.log('FINAL', JSON.stringify(rows, null, 2));
      return;
    }
    await new Promise(x => setTimeout(x, 10000));
  }
  console.log('TIMEOUT');
})().catch(e => console.log('ERR', e.message));
