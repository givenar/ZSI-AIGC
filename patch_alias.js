// 人物资产别名：让提取真的从剧本产出 aliases + 人物卡片别名板块稳定显示
const fs = require('fs');
const path = require('path');
const APP = '/opt/northaigc/app';
const D = require(path.join(APP, 'node_modules/better-sqlite3'));

const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const bak = '/opt/northaigc/backups/alias-' + ts;
fs.mkdirSync(bak, { recursive: true });
for (const rel of ['src/routes/naApi.js', 'src/public/page_asset-gen.html']) {
  fs.copyFileSync(path.join(APP, rel), path.join(bak, path.basename(rel)));
}
fs.copyFileSync('/opt/northaigc/data/config/config.db', path.join(bak, 'config.db'));
console.log('BACKUP', bak);

// ---------- 1. 配置库系统提示词：改写别名规则 ----------
{
  const db = new D('/opt/northaigc/data/config/config.db');
  const row = db.prepare("select id,name,content from na_config_prompts where name=?").get('资产提取·系统提示词');
  if (!row) { console.log('SYSPROMPT_NOT_FOUND'); }
  else {
    const OLD = 'aliases 仅收纳剧本叙述段中出现过的其他正式称呼；\n台词里面的别称不录入 aliases；\n没有别的称呼就写空数组 []，不要填无、未知等文字。';
    const NEW = '【别名提取·强制】aliases 必须收纳剧本中该人物的其他称呼，包括叙述段与台词里他人对这个人物的称呼（职位职称、昵称、简称、敬称、括号里标注的别称等），例如「陆凡」被叫「凡哥」「陆总」都要写进 aliases；同一个人的不同称呼按出现顺序全部收录、去重；不要因为称呼出现在台词里就丢弃，只要明确指向该人物就算。只排除明显指代其他人物的称呼。确实没有任何别的称呼时写空数组 []，不要填无、未知等文字。';
    if (!row.content.includes(OLD)) {
      console.log('ALIAS_RULE_NOT_FOUND; tail:', row.content.slice(-600));
    } else {
      db.prepare('update na_config_prompts set content=?, updated_at=? where id=?')
        .run(row.content.replace(OLD, NEW), new Date().toISOString(), row.id);
      console.log('SYSPROMPT_PATCHED');
    }
  }
  db.close();
}

// ---------- 2. 后端逐集提取提示词：明确要求产出别名 ----------
{
  const p = path.join(APP, 'src/routes/naApi.js');
  let s = fs.readFileSync(p, 'utf8');
  const OLD = "role、aliases。\\n'";
  const NEW = "role、aliases（aliases 必填：从本集剧本里提取该人物的其他称呼，如职位、昵称、简称、他人对他的叫法，按出现顺序去重；确实没有别的称呼写空数组 []）。\\n'";
  const c = s.split(OLD).length - 1;
  if (c !== 1) { console.log('NAAPI_ALIAS_ANCHOR_COUNT', c); }
  else { s = s.replace(OLD, NEW); fs.writeFileSync(p, s); console.log('NAAPI_PATCHED'); }
}

// ---------- 3. 前端人物卡片：别名板块稳定显示 ----------
{
  const p = path.join(APP, 'src/public/page_asset-gen.html');
  let s = fs.readFileSync(p, 'utf8');
  const OLD = '${item.aliases ? `<div class="ag-aliases hint">别名：${escHtml(Array.isArray(item.aliases) ? item.aliases.join(\'、\') : item.aliases)}</div>` : \'\'}';
  const NEW = '${item.type === \'人物\' ? `<div class="ag-aliases hint">别名：${escHtml((Array.isArray(item.aliases) ? item.aliases.filter(Boolean).join(\'、\') : String(item.aliases || \'\').trim()) || \'—\')}</div>` : \'\'}';
  const c = s.split(OLD).length - 1;
  if (c !== 1) { console.log('CARD_ALIAS_ANCHOR_COUNT', c); }
  else { s = s.replace(OLD, NEW); fs.writeFileSync(p, s); console.log('CARD_PATCHED'); }
}
