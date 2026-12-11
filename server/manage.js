// Local operator tool only. Never expose this over HTTP.
import { openStore, transaction } from './store.js';
const db = openStore(process.env.DATABASE_PATH || './data/findcandidates.sqlite');
const [command = 'help', id, state] = process.argv.slice(2);
try {
  if (command === 'orders') console.log(JSON.stringify(db.prepare("SELECT id,quantity,amount,targeting,email,fulfilment_status,paid_at FROM orders WHERE payment_status='paid' ORDER BY paid_at DESC").all(), null, 2));
  else if (command === 'samples') console.log(JSON.stringify(db.prepare('SELECT id,details,status,created_at FROM samples ORDER BY created_at DESC').all(), null, 2));
  else if (command === 'emails') console.log(JSON.stringify(db.prepare('SELECT id,status,attempts,sent_at,next_attempt FROM email_outbox WHERE sent_at IS NULL').all(), null, 2));
  else if (command === 'claim-order') {
    const result = db.prepare("UPDATE orders SET fulfilment_status='sourcing' WHERE id=? AND payment_status='paid' AND fulfilment_status='unfulfilled'").run(id);
    if (result.changes !== 1) throw new Error('Order is missing, unpaid or already claimed. Do not fulfil it again.');
    console.log('Order claimed. Check targeting and source once:', id);
  } else if (command === 'order-status' && ['delivered', 'awaiting_customer', 'refund_pending', 'refunded'].includes(state)) {
    const result = db.prepare("UPDATE orders SET fulfilment_status=? WHERE id=? AND payment_status='paid'").run(state, id);
    if (!result.changes) throw new Error('Paid order not found.');
    console.log('Fulfilment status updated. Refunds must be issued and verified in Stripe separately.');
  } else if (command === 'sample-status' && ['sourcing', 'delivered', 'declined'].includes(state)) {
    const result = db.prepare('UPDATE samples SET status=? WHERE id=?').run(state, id);
    if (!result.changes) throw new Error('Sample not found.');
    console.log('Sample status updated.');
  } else if (command === 'purge-sample' && id) {
    transaction(db, () => {
      const result = db.prepare("UPDATE samples SET details='{}',status='erased' WHERE id=?").run(id);
      if (!result.changes) throw new Error('Sample not found.');
      db.prepare('DELETE FROM email_outbox WHERE id IN (?,?)').run(`sample-${id}-customer`, `sample-${id}-team`);
    });
    console.log('Sample contact details erased. Keyed agency/domain hashes retained to enforce the free-sample limit. Review backups and provider mailboxes separately.');
  } else console.log('Commands: orders | samples | emails | claim-order ID | order-status ID delivered|awaiting_customer|refund_pending|refunded | sample-status ID sourcing|delivered|declined | purge-sample ID');
} finally { db.close(); }
