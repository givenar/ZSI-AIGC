// 画布节点计费：沿用站内既有账本表与幂等语义，不新增积分规则。
// 与 naApiStore.chargeImageCredits / recordLedger 保持同一套表结构：
//   na_wallet(account_id, available_credits, updated_at)
//   credit_ledger(id, account_id, delta, balance_after, type, reference, note, operator, created_at)
//   image_billing(gen_ref, account_id, credits, refunded, created_at, refunded_at)
const crypto = require('crypto');

function now() {
  return new Date().toISOString();
}

function uid(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function ensure(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS image_billing (
    gen_ref TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    credits REAL NOT NULL DEFAULT 0,
    refunded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT,
    refunded_at TEXT
  )`).run();
}

function balance(db, accountId) {
  const row = db.prepare('SELECT available_credits FROM na_wallet WHERE account_id=?').get(String(accountId || ''));
  return row ? Number(row.available_credits || 0) : 0;
}

function ensureWallet(db, accountId) {
  const exists = db.prepare('SELECT 1 FROM na_wallet WHERE account_id=?').get(String(accountId || ''));
  if (!exists) {
    db.prepare('INSERT INTO na_wallet(account_id, available_credits, updated_at) VALUES(?,?,?)').run(String(accountId || ''), 0, now());
  }
}

function writeLedger(db, accountId, delta, balanceAfter, type, reference, note) {
  db.prepare(
    'INSERT INTO credit_ledger(id,account_id,delta,balance_after,type,reference,note,operator,created_at) VALUES(?,?,?,?,?,?,?,?,?)'
  ).run(uid('cled'), accountId, Number(delta) || 0, Number(balanceAfter) || 0, String(type || ''), String(reference || ''), String(note || ''), '', now());
}

/**
 * 幂等扣费：同一 ref 只会扣一次（重跑/重试/多标签页都不会重复扣）。
 * @returns {{ok:boolean, insufficient?:boolean, charged?:number, balance?:number, error?:string}}
 */
function charge(db, accountId, { ref, amount, type, note }) {
  ensure(db);
  const key = String(ref || '');
  if (!key) return { ok: false, error: '缺少扣费凭据' };
  const exist = db.prepare('SELECT 1 FROM image_billing WHERE gen_ref=?').get(key);
  if (exist) return { ok: true, idempotent: true, charged: 0, balance: balance(db, accountId) };
  ensureWallet(db, accountId);
  const price = Math.max(0, Number(amount) || 0);
  const current = balance(db, accountId);
  if (current < price) return { ok: false, insufficient: true, needed: price, balance: current };
  const next = current - price;
  const tx = db.transaction(() => {
    db.prepare('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?').run(next, now(), String(accountId));
    writeLedger(db, accountId, -price, next, type || 'image_generation', key, note || '画布节点扣费');
    db.prepare('INSERT OR IGNORE INTO image_billing(gen_ref,account_id,credits,refunded,created_at) VALUES(?,?,?,0,?)').run(key, String(accountId), price, now());
  });
  tx();
  return { ok: true, charged: price, balance: next };
}

/** 幂等退款：同一凭据最多退一次；失败/取消/超时统一走这里。 */
function refund(db, ref, reason) {
  ensure(db);
  const key = String(ref || '');
  const row = key ? db.prepare('SELECT * FROM image_billing WHERE gen_ref=?').get(key) : null;
  if (!row || Number(row.refunded) === 1) return { ok: true, refunded: false, credits: 0 };
  const credits = Math.max(0, Number(row.credits) || 0);
  db.prepare('UPDATE image_billing SET refunded=1, refunded_at=? WHERE gen_ref=? AND refunded=0').run(now(), key);
  if (credits <= 0) return { ok: true, refunded: true, credits: 0 };
  const accountId = String(row.account_id || '');
  const current = balance(db, accountId);
  const next = current + credits;
  const tx = db.transaction(() => {
    db.prepare('UPDATE na_wallet SET available_credits=?, updated_at=? WHERE account_id=?').run(next, now(), accountId);
    writeLedger(db, accountId, credits, next, 'image_refund', key, reason || '画布节点失败退款');
  });
  tx();
  return { ok: true, refunded: true, credits };
}

module.exports = { charge, refund, balance, ensure };
