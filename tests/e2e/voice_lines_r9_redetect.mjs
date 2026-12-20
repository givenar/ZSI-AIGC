// R9 存量「重新识别独白」：只给建议 → 确认写入 → 可回退（零模型调用、零生成费用）
import { createClient, saveEvidence, BASE } from './lib.mjs';

const c = createClient('qa_a');
const P = 'Qa123456x';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const NOVEL = `第一章 旧楼

夜里十一点，老周把车停在桥下。他心想，这单跑完就回家。

桥洞里的水声很大。老周摇下车窗，暗道：谁会在这种天出来。

*也许她早就走了。*

"师傅，走吗？"有人在车外敲窗。
`;

const SCRIPT = `第1集《桥下》

【场景1：桥下 外 夜】

▲老周把车停在桥下，熄了火。
▲他摇下车窗，听着水声。
"师傅，走吗？"有人在车外敲窗。
`;

const login = await c.post('/api/auth/login', { username: 'qa_a_1217', password: P });
if (login.status !== 200) throw new Error('登录失败');
const mk = await c.post('/api/projects', { name: 'R9-重识别-' + Date.now(), creative: { style_key: 'photoreal', aspect_ratio: '16:9' }, request_id: 'r9r-' + Date.now() });
const pid = mk.json?.project_id;
if (!pid) throw new Error('建项目失败');
await c.post(`/api/novel?projectId=${pid}`, { projectId: pid, title: '旧楼', text: NOVEL });
const save = await c.post(`/api/script?projectId=${pid}`, { projectId: pid, content: SCRIPT });
const v0 = save.json?.script_version;

const red = await c.post('/api/voice-lines/redetect', { project_id: pid, episode: 1 });
const suggestions = red.json?.suggestions || [];
const before = (await c.get(`/api/script?projectId=${pid}`)).json?.content || '';

const applied = await c.post('/api/voice-lines/apply', { project_id: pid, episode: 1, lines: suggestions });
const after = (await c.get(`/api/script?projectId=${pid}`)).json?.content || '';
const rollback = applied.json?.backup_id
  ? await c.post('/api/voice-lines/rollback', { project_id: pid, backup_id: applied.json.backup_id })
  : { status: 0, json: {} };
await sleep(300);
const restored = (await c.get(`/api/script?projectId=${pid}`)).json?.content || '';

const out = {
  at: new Date().toISOString(), base: BASE, project_id: pid,
  suggestions: suggestions.length,
  by_type: red.json?.stats?.by_type || null,
  applied: applied.json?.added || 0,
  backup_id: applied.json?.backup_id || '',
  applied_has_marker: /内心独白|旁白/u.test(after) && after.length > before.length,
  rollback_ok: restored === before,
  version_before: v0, version_after_apply: applied.json?.script_version, version_after_rollback: rollback.json?.script_version,
  suggestions_sample: suggestions.slice(0, 5),
};
saveEvidence('voice_lines_r9_redetect.json', out);
console.log(JSON.stringify(out, null, 2));
if (!out.suggestions) { console.error('FAIL 没有识别出建议'); process.exit(1); }
if (!out.applied_has_marker) { console.error('FAIL 写入后没有声音行'); process.exit(1); }
if (!out.rollback_ok) { console.error('FAIL 回退后内容与原来不一致'); process.exit(1); }
console.log('REDETECT/APPLY/ROLLBACK PASS');
