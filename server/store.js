import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS samples (
      id TEXT PRIMARY KEY, agency_key TEXT NOT NULL UNIQUE, domain_key TEXT NOT NULL UNIQUE,
      details TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, request_key TEXT NOT NULL UNIQUE, quantity INTEGER NOT NULL,
      amount INTEGER NOT NULL, targeting TEXT NOT NULL, session_id TEXT UNIQUE,
      checkout_url TEXT, payment_status TEXT NOT NULL DEFAULT 'pending',
      fulfilment_status TEXT NOT NULL DEFAULT 'unfulfilled', email TEXT, created_at INTEGER NOT NULL, paid_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS email_outbox (
      id TEXT PRIMARY KEY, recipient TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
      created_at INTEGER NOT NULL, sent_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
    );
    CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
  `);
  return db;
}

export function transaction(db, run) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = run(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function enqueue(db, { id, recipient, subject, body }, now = Date.now()) {
  db.prepare('INSERT OR IGNORE INTO email_outbox (id, recipient, subject, body, created_at, next_attempt) VALUES (?, ?, ?, ?, ?, ?)').run(id, recipient, subject, body, now, now);
}

export function createEmailWorker(db, config, send = sendEmail) {
  let active = false;
  return async () => {
    if (active || !config.resendKey) return;
    active = true;
    try {
      const message = db.prepare("SELECT * FROM email_outbox WHERE status='pending' AND sent_at IS NULL AND next_attempt<=? ORDER BY created_at LIMIT 1").get(Date.now());
      if (!message) return;
      // Resend retains idempotency keys for 24h. Older uncertain sends require manual review.
      if (message.attempts > 0 && Date.now() - message.created_at > 23 * 60 * 60 * 1000) {
        db.prepare("UPDATE email_outbox SET status='review' WHERE id=?").run(message.id);
        console.error('Email needs operator review:', message.id); return;
      }
      db.prepare('UPDATE email_outbox SET attempts=attempts+1 WHERE id=?').run(message.id);
      try {
        await send(message, config);
        db.prepare('UPDATE email_outbox SET sent_at=? WHERE id=?').run(Date.now(), message.id);
      } catch {
        db.prepare('UPDATE email_outbox SET next_attempt=? WHERE id=?').run(Date.now() + Math.min(3600000, 30000 * 2 ** Math.min(message.attempts, 7)), message.id);
        console.error('Email delivery queued for retry:', message.id);
      }
    } finally { active = false; }
  };
}

async function sendEmail(message, config) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.resendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': message.id },
    body: JSON.stringify({ from: config.emailFrom, to: [message.recipient], subject: message.subject, text: message.body }),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('Email provider unavailable');
}

export function applyRetention(db, now = Date.now()) {
  transaction(db, () => {
    const expired = db.prepare("SELECT id FROM samples WHERE created_at<? AND details<>'{}'").all(now - 90 * 86400000);
    for (const { id } of expired) {
      db.prepare("UPDATE samples SET details='{}', status='erased' WHERE id=?").run(id);
      db.prepare('DELETE FROM email_outbox WHERE id IN (?,?)').run(`sample-${id}-customer`, `sample-${id}-team`);
    }
    db.prepare('DELETE FROM email_outbox WHERE sent_at IS NOT NULL AND sent_at<?').run(now - 30 * 86400000);
    db.prepare('DELETE FROM rate_limits WHERE expires_at<?').run(now);
  });
}
