// 方法包开关（走后台接口，触发服务进程内缓存立即失效）
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const D = require('../../admin-app/lib/db.js');
const BASE = 'http://127.0.0.1:5679';

export async function setSkill(keys, enabled) {
  const token = 'eval_' + Math.random().toString(16).slice(2);
  const admin = D.get('SELECT id FROM admin_users LIMIT 1');
  D.run('INSERT OR REPLACE INTO admin_sessions(token,admin_id,expires_at,created_at) VALUES(?,?,?,?)',
    token, admin.id, new Date(Date.now() + 3600000).toISOString(), new Date().toISOString());
  try {
    for (const key of keys) {
      const r = await fetch(BASE + '/admin/api/skill-packs/toggle', {
        method: 'POST',
        headers: { Cookie: 'na_admin_token=' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, enabled }),
      }).then((x) => x.json());
      if (!r.ok) throw new Error('toggle failed: ' + JSON.stringify(r));
    }
  } finally {
    D.run('DELETE FROM admin_sessions WHERE token=?', token);
  }
  return true;
}