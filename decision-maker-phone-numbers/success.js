(() => {
  const reference = new URLSearchParams(location.search).get('session_id');
  const title = document.getElementById('payment-title');
  const message = document.getElementById('payment-message');
  if (!reference) { title.textContent = 'No checkout reference found.'; message.textContent = 'Please use the link from your Stripe checkout or check your confirmation email.'; return; }
  let attempts = 0;
  async function check() {
    try {
      const response = await fetch(`/api/order-status?session_id=${encodeURIComponent(reference)}`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error();
      const order = await response.json();
      if (order.status === 'paid') {
        title.textContent = 'Your numbers are being sourced.';
        message.textContent = `Payment confirmed for ${order.quantity.toLocaleString('en-GB')} direct phone numbers. We’ll email your confirmation and targeting details. Our standard delivery target is 48 hours; larger or highly specific lists may take longer.`;
        document.getElementById('payment-reference').textContent = `Order reference: ${order.orderId}`;
        const event = { event: 'purchase', transaction_id: order.orderId, quantity: order.quantity, value: order.amount / 100, currency: order.currency };
        try {
          const key = `phone-purchase-${order.orderId}`;
          if (!localStorage.getItem(key)) {
            document.dispatchEvent(new CustomEvent('findcandidates:analytics', { detail: event }));
            if (Array.isArray(window.dataLayer)) window.dataLayer.push(event);
            localStorage.setItem(key, 'tracked');
          }
          sessionStorage.removeItem('phone-order-draft');
        } catch { /* Do not duplicate tracking when storage cannot provide deduplication. */ }
        history.replaceState(null, '', location.pathname);
        return;
      }
    } catch { /* Retry while the signed payment webhook catches up. */ }
    if (++attempts < 12) setTimeout(check, 2500);
    else {
      title.textContent = 'Your payment is still being checked.';
      message.textContent = 'Please check your email for confirmation. You can reload this page to check again. Do not pay again while a payment is pending. If you need help, contact Findcandidates with your Stripe receipt.';
    }
  }
  check();
})();
