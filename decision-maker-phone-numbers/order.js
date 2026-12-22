(() => {
  // Keep equal-width headline lines within the space left by the supporting copy.
  const headline = document.querySelector('.phone-hero h1');
  if (headline) {
    const hero = headline.closest('.phone-hero');
    const copy = headline.closest('.phone-hero-copy');
    const lines = [...headline.querySelectorAll('.phone-headline-line')];
    const fitHeadline = () => {
      const width = headline.clientWidth;
      if (!width) return;
      lines.forEach(line => line.style.setProperty('--fitted-size', '100px'));
      const sizes = lines.map(line => 100 * width / line.getBoundingClientRect().width);
      lines.forEach((line, index) => line.style.setProperty('--fitted-size', `${sizes[index]}px`));
      const padding = getComputedStyle(hero);
      const availableHeight = window.innerHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom);
      const scalableHeight = lines.reduce((sum, line) => sum + line.getBoundingClientRect().height, 0);
      const fixedHeight = copy.getBoundingClientRect().height - scalableHeight;
      const scale = Math.min(1, Math.max(.1, (availableHeight - fixedHeight - 6) / scalableHeight));
      lines.forEach((line, index) => line.style.setProperty('--fitted-size', `${sizes[index] * scale * .92}px`));
    };
    fitHeadline();
    document.fonts.ready.then(fitHeadline);
    let frame;
    const queueFit = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fitHeadline); };
    window.addEventListener('resize', queueFit);
    let lastWidth = headline.clientWidth;
    new ResizeObserver(() => {
      if (headline.clientWidth === lastWidth) return;
      lastWidth = headline.clientWidth;
      queueFit();
    }).observe(headline);
  }

  const prices = { 1000: 19500, 3000: 52500, 5000: 82500, 10000: 145000 };
  const money = pennies => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: pennies % 100 ? 2 : 0 }).format(pennies / 100);
  const track = (event, properties = {}) => {
    // Only commercial metadata is allowed here; never pass form fields.
    if (window.findCandidates?.track) return window.findCandidates.track(event, properties);
    const payload = { event, ...properties };
    document.dispatchEvent(new CustomEvent('findcandidates:analytics', { detail: payload }));
    if (Array.isArray(window.dataLayer)) window.dataLayer.push(payload);
  };
  // Sample CTAs are reported once by the shared WhatsApp listener in script.js.
  const order = document.getElementById('phone-order-form');
  const calculator = document.getElementById('roi-form');
  const formatNumber = value => new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 }).format(value);
  const updateSteppers = () => {
    calculator.querySelectorAll('.roi-step').forEach(button => {
      const input = document.getElementById(button.dataset.control);
      const value = Number(input.value || input.min || 0);
      button.disabled = Number(button.dataset.step) > 0 ? value >= Number(input.max) : value <= Number(input.min);
    });
  };
  const updateCalculator = () => {
    updateSteppers();
    const fields = [...calculator.querySelectorAll('input')];
    if (fields.some(field => !field.checkValidity())) {
      for (const id of ['roi-revenue', 'roi-placements']) document.getElementById(id).textContent = '\u2014';
      return;
    }
    const calls = Number(calculator.elements.calls.value);
    const close = Number(calculator.elements.closeRate.value) / 100;
    const salary = Number(calculator.elements.salary.value);
    const fee = Number(calculator.elements.fee.value) / 100;
    const placements = calls * close;
    const revenue = placements * salary * fee * 100;
    document.getElementById('roi-placements').textContent = formatNumber(placements);
    document.getElementById('roi-revenue').textContent = money(Math.round(revenue));
  };
  let calculatorUsed = false;
  const trackCalculatorUse = () => {
    if (calculatorUsed) return;
    calculatorUsed = true;
    track('calculator_used', { service: 'phone-numbers', placement: 'roi-calculator' });
  };
  calculator.addEventListener('input', updateCalculator);
  calculator.addEventListener('input', trackCalculatorUse);
  calculator.addEventListener('change', trackCalculatorUse);
  calculator.querySelectorAll('.roi-step').forEach(button => button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.control);
    const current = Number(input.value || input.min || 0);
    const next = current + Number(button.dataset.step) * Number(input.dataset.increment);
    input.value = String(Math.max(Number(input.min), Math.min(Number(input.max), Number(next.toFixed(6)))));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }));
  updateCalculator();
  calculator.addEventListener('submit', event => event.preventDefault());
  const summary = () => {
    const cost = prices[order.elements.package.value];
    document.getElementById('order-summary').textContent = `${money(cost)} one time`;
  };
  order.addEventListener('change', event => {
    summary();
    if (event.target.name === 'package') track('pricing_package_selected', { service: 'phone-numbers', placement: 'order', quantity: Number(event.target.value), value: prices[event.target.value] / 100, currency: 'GBP' });
  });
  try {
    const saved = JSON.parse(sessionStorage.getItem('phone-order-draft') || 'null');
    if (saved) {
      for (const key of ['package', 'sector', 'decisionMakers']) if (saved[key] && order.elements[key]) order.elements[key].value = saved[key];
      if (saved.sector === 'Other / Custom niche' && saved.customNiche) order.elements.sector.value = saved.customNiche;
    }
  } catch { /* Storage may be disabled. */ }
  // Ignore stale or altered package values when restoring browser storage.
  if (!Object.hasOwn(prices, order.elements.package.value)) order.elements.package.value = '1000';
  summary();
  order.addEventListener('submit', event => {
    event.preventDefault();
    if (!order.reportValidity()) return;
    const draft = Object.fromEntries(new FormData(order));
    const quantity = Number(draft.package);
    const price = prices[quantity];
    if (!price) return;
    const lines = [
      "Hi, I'd like to order decision-maker phone numbers.",
      '',
      '*My basket*',
      `Package: ${quantity.toLocaleString('en-GB')} direct phone numbers`,
      `Price: ${money(price)} (one-time payment)`,
      `Industry: ${draft.sector.trim()}`,
      `Decision-makers: ${draft.decisionMakers.trim()}`,
      '',
      'Please confirm availability and the next steps.'
    ];
    try { sessionStorage.setItem('phone-order-draft', JSON.stringify(draft)); } catch { /* Optional storage. */ }
    const url = `https://api.whatsapp.com/send?phone=447345208104&text=${encodeURIComponent(lines.join('\n'))}`;
    window.open(url, '_blank', 'noopener');
    document.getElementById('checkout-status').textContent = 'Your basket is ready in WhatsApp. Send the message to confirm availability with us.';
    track('whatsapp_click', { service: 'phone-numbers', placement: 'order', intent: 'basket', cta_label: 'Add to basket', quantity, value: price / 100, currency: 'GBP' });
  });
})();
