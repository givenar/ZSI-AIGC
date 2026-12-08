const D = require('better-sqlite3');
const db = new D('/opt/northaigc/data/db/drama_generator.db', { readonly: true });
const r = db.prepare("select api_key,base_url from ai_service_configs where api_protocol=? and deleted_at is null limit 1").get('fanke');
(async () => {
  const u = r.base_url.replace(/\/+$/, '') + '/api/open/v1/video/status?jobId=cmxddhidv07t69ugiz5ho6c8j';
  const x = await fetch(u, { headers: { Authorization: 'Bearer ' + r.api_key, 'X-Public-Model-Ids': '1' } });
  console.log(x.status, (await x.text()).slice(0, 1500));
})().catch(e => console.log('ERR', e.message));
