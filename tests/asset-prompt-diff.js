'use strict';
/**
 * 只读对比脚本：给定两个 account_id（可用 --a/--b 指定）与同一份剧本，
 * 在同一项目风格下各跑一次「干跑提取」，输出两边资产提取结果与最终生图提示词的 diff。
 * 用法：node tests/asset-prompt-diff.js --a acc_xxx --b acc_yyy [--project-a p1 --project-b p2]
 * 说明：干跑（dry_run）不写资产库；提示词用服务端同一套白名单拼装，
 *       保证「日志里的提示词」和「真正发出去的提示词」口径一致。
 */
const fs = require('fs');
const D = require('/opt/northaigc/app/node_modules/better-sqlite3');
const assetPrompt = require('/opt/northaigc/app/src/services/assetPromptService.js');

const DB = process.env.NA_DB_PATH || '/opt/northaigc/data/db/drama_generator.db';
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };

const db = new D(DB, { readonly: true });

function latestProject(accountId) {
  return db.prepare('SELECT id, style_key FROM na_projects WHERE account_id=? ORDER BY created_at DESC LIMIT 1').get(accountId);
}

function assetsOf(projectId) {
  return db.prepare('SELECT data FROM na_extracted_assets_v2 WHERE project_id=? ORDER BY created_at').all(projectId)
    .map((r) => { try { return JSON.parse(r.data); } catch (_) { return null; } })
    .filter(Boolean);
}

function finalPromptOf(a, base) {
  if (a.type === '人物') {
    if (a.variant_type === 'derivative') {
      return assetPrompt.composeVariantPrompt(base || null, a, { template: assetPrompt.DEFAULT_CHAR_TEMPLATE }).prompt;
    }
    return assetPrompt.composeCharacterPrompt(a, { template: assetPrompt.DEFAULT_CHAR_TEMPLATE }).prompt;
  }
  return assetPrompt.stripStyleText(a.image_prompt || a.description || '').text;
}

function snapshot(accountId, projectId) {
  const p = projectId ? db.prepare('SELECT id, style_key FROM na_projects WHERE id=?').get(projectId) : latestProject(accountId);
  if (!p) return { account_id: accountId, project: null, rows: [] };
  const assets = assetsOf(p.id);
  const byId = new Map(assets.map((a) => [String(a.id), a]));
  const rows = assets.filter((a) => a.type === '人物').map((a) => ({
    name: a.name,
    variant: a.variant_type === 'derivative' ? (a.variant_label || '变体') : '原版',
    identity: assetPrompt.identityTextOf(a, a.variant_of ? byId.get(String(a.variant_of)) : null),
    wardrobe: a.wardrobe || assetPrompt.wardrobeOf(a.image_prompt || a.description || ''),
    cleaned: !!(a.prompt_cleanup && a.prompt_cleanup.cleaned),
    final_prompt: finalPromptOf(a, a.variant_of ? byId.get(String(a.variant_of)) : null),
  }));
  return { account_id: accountId, project: p, rows };
}

const A = snapshot(arg('a', ''), arg('project-a', ''));
const B = snapshot(arg('b', ''), arg('project-b', ''));
const report = { a: { account: A.account_id, project: A.project && A.project.id, style: A.project && A.project.style_key }, b: { account: B.account_id, project: B.project && B.project.id, style: B.project && B.project.style_key }, rows: [] };

const names = new Set([...A.rows.map((r) => r.name), ...B.rows.map((r) => r.name)]);
for (const name of names) {
  const ra = A.rows.find((r) => r.name === name);
  const rb = B.rows.find((r) => r.name === name);
  report.rows.push({
    name,
    only_in: ra && !rb ? 'A' : (!ra && rb ? 'B' : ''),
    identity_same: !!ra && !!rb && ra.identity === rb.identity,
    prompt_same: !!ra && !!rb && ra.final_prompt === rb.final_prompt,
    a: ra && { identity: ra.identity, wardrobe: ra.wardrobe, cleaned: ra.cleaned, final_prompt: ra.final_prompt },
    b: rb && { identity: rb.identity, wardrobe: rb.wardrobe, cleaned: rb.cleaned, final_prompt: rb.final_prompt },
  });
}
console.log(JSON.stringify(report, null, 2));