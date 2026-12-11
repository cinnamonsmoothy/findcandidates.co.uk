import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifySignature(raw, signature, secret, now = Date.now()) {
  if (typeof signature !== 'string' || !secret) throw new Error('Missing webhook signature');
  const parts = signature.split(',').map(part => part.trim().split('='));
  const timestamp = parts.find(([key]) => key === 't')?.[1];
  if (!/^\d+$/.test(timestamp || '') || Math.abs(now / 1000 - Number(timestamp)) > 300) throw new Error('Expired webhook signature');
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest();
  const valid = parts.filter(([key]) => key === 'v1').some(([, value]) => {
    if (!/^[a-f0-9]{64}$/i.test(value || '')) return false;
    return timingSafeEqual(expected, Buffer.from(value, 'hex'));
  });
  if (!valid) throw new Error('Invalid webhook signature');
  return JSON.parse(raw.toString('utf8'));
}

export function createStripe(secret) {
  async function request(endpoint, body, key) {
    const response = await fetch(`https://api.stripe.com/v1/${endpoint}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${secret}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) },
      body: body ? new URLSearchParams(body) : undefined,
      signal: AbortSignal.timeout(15000)
    });
    const result = await response.json();
    if (!response.ok) throw new Error('Stripe request failed');
    return result;
  }
  return {
    createSession: (order, origin) => request('checkout/sessions', {
      mode: 'payment',
      'payment_method_types[0]': 'card',
      'line_items[0][price_data][currency]': 'gbp',
      'line_items[0][price_data][unit_amount]': String(order.amount),
      'line_items[0][price_data][product_data][name]': `${order.quantity.toLocaleString('en-GB')} direct decision-maker phone numbers`,
      'line_items[0][quantity]': '1',
      'metadata[order_id]': order.id,
      client_reference_id: order.id,
      customer_creation: 'always',
      'custom_text[submit][message]': '48-hour standard delivery target. Highly specific or large lists may take longer. Unavailable quantities are refunded unless you agree to alternative targeting.',
      'consent_collection[terms_of_service]': 'required',
      success_url: `${origin}/decision-maker-phone-numbers/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/decision-maker-phone-numbers/?checkout=cancelled#order`
    }, `phone-order-${order.id}`),
    retrieveSession: id => request(`checkout/sessions/${encodeURIComponent(id)}`)
  };
}
