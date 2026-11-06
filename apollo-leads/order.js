// Replace each URL with the matching live Stripe Payment Link before taking orders.
const STRIPE_LINKS = {
  1000: 'https://buy.stripe.com/REPLACE_1000',
  3000: 'https://buy.stripe.com/REPLACE_3000',
  5000: 'https://buy.stripe.com/REPLACE_5000',
  10000: 'https://buy.stripe.com/REPLACE_10000'
};

const packagePrices = { 1000: 79, 3000: 149, 5000: 229, 10000: 399 };
const orderForm = document.getElementById('apollo-order-form');
const sectorSelect = document.getElementById('apollo-sector');
const customWrap = document.getElementById('apollo-custom-wrap');
const customInput = document.getElementById('apollo-custom');
const orderSummary = document.getElementById('apollo-summary');
const checkoutNote = document.getElementById('apollo-checkout-note');

const selectedPackage = () => orderForm.querySelector('input[name="package"]:checked')?.value;

const updatePackage = () => {
  const amount = selectedPackage();
  orderSummary.textContent = `${Number(amount).toLocaleString('en-GB')} leads · £${packagePrices[amount]}`;
  checkoutNote.hidden = true;
};

const updateSector = () => {
  const isCustom = sectorSelect.value === 'Other / custom niche';
  customWrap.hidden = !isCustom;
  customInput.required = isCustom;
  if (!isCustom) customInput.value = '';
  checkoutNote.hidden = true;
};

orderForm?.addEventListener('change', (event) => {
  if (event.target.name === 'package') updatePackage();
  if (event.target === sectorSelect) updateSector();
});

customInput?.addEventListener('input', () => { checkoutNote.hidden = true; });

orderForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!orderForm.reportValidity()) return;

  const amount = selectedPackage();
  const link = STRIPE_LINKS[amount];
  if (!link || link.includes('REPLACE_')) {
    checkoutNote.hidden = false;
    checkoutNote.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }

  // Stripe Payment Links accept client_reference_id and include it with the
  // completed Checkout Session, so the chosen market follows the order.
  const sector = sectorSelect.value === 'Other / custom niche' ? customInput.value.trim() : sectorSelect.value;
  const market = sector.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 70) || 'custom';
  const checkoutUrl = new URL(link);
  if (checkoutUrl.protocol !== 'https:' || checkoutUrl.hostname !== 'buy.stripe.com') {
    checkoutNote.textContent = 'The checkout link is not configured correctly. Please contact us to order.';
    checkoutNote.hidden = false;
    return;
  }
  checkoutUrl.searchParams.set('client_reference_id', `leads_${amount}_${market}`);
  window.location.assign(checkoutUrl.toString());
});
