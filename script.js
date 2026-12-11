document.getElementById('year').textContent = new Date().getFullYear();

// Clean directory routes work on GitHub Pages. When files are opened directly,
// point those same links at their index files so local navigation still works.
if (window.location.protocol === 'file:') {
  document.querySelectorAll('a[href="websites/"]').forEach((link) => link.setAttribute('href', 'websites/index.html'));
  document.querySelectorAll('a[href="nhs-leads/"]').forEach((link) => link.setAttribute('href', 'nhs-leads/index.html'));
  document.querySelectorAll('a[href="decision-maker-phone-numbers/"]').forEach((link) => link.setAttribute('href', 'decision-maker-phone-numbers/index.html'));
  document.querySelectorAll('a[href="../nhs-leads/"]').forEach((link) => link.setAttribute('href', '../nhs-leads/index.html'));
  document.querySelectorAll('a[href="../websites/"]').forEach((link) => link.setAttribute('href', '../websites/index.html'));
  document.querySelectorAll('a[href="../decision-maker-phone-numbers/"]').forEach((link) => link.setAttribute('href', '../decision-maker-phone-numbers/index.html'));
  document.querySelectorAll('a[href="../"]').forEach((link) => link.setAttribute('href', '../index.html'));
  document.querySelectorAll('a[href="./"]').forEach((link) => link.setAttribute('href', 'index.html'));
}

let lastScrollY = window.scrollY;
let scrollDirection = 'down';

window.addEventListener('scroll', () => {
  const currentScrollY = window.scrollY;
  scrollDirection = currentScrollY < lastScrollY ? 'up' : 'down';
  lastScrollY = currentScrollY;
}, { passive: true });

const observer = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting) {
      entry.target.style.setProperty('--reveal-y', scrollDirection === 'up' ? '-18px' : '18px');
      entry.target.classList.add('visible');
    } else {
      entry.target.classList.remove('visible');
    }
  });
}, { threshold: 0.12, rootMargin: '0px 0px -4% 0px' });

document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));

document.querySelectorAll('details').forEach((item) => {
  item.addEventListener('toggle', () => {
    if (!item.open) return;
    document.querySelectorAll('details[open]').forEach((other) => {
      if (other !== item) other.removeAttribute('open');
    });
  });
});

// Recruitment leads fly out on desktop and expand inline on mobile.
const desktopServicesQuery = window.matchMedia('(min-width: 801px) and (hover: hover)');
document.querySelectorAll('.services-submenu').forEach((submenu) => {
  const trigger = submenu.querySelector('.services-submenu-trigger');
  const setOpen = (open) => {
    submenu.classList.toggle('is-open', open);
    trigger.setAttribute('aria-expanded', String(open));
  };

  trigger.addEventListener('click', () => setOpen(!submenu.classList.contains('is-open')));
  submenu.addEventListener('mouseenter', () => {
    if (desktopServicesQuery.matches) setOpen(true);
  });
  submenu.addEventListener('mouseleave', () => {
    if (desktopServicesQuery.matches && !submenu.contains(document.activeElement)) setOpen(false);
  });
  submenu.addEventListener('focusout', (event) => {
    if (!submenu.contains(event.relatedTarget)) setOpen(false);
  });
  submenu.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !submenu.classList.contains('is-open')) return;
    event.stopPropagation();
    setOpen(false);
    trigger.focus();
  });
  document.addEventListener('click', (event) => {
    if (!submenu.contains(event.target)) setOpen(false);
  });
  desktopServicesQuery.addEventListener('change', () => setOpen(false));
});

// The services menu uses hover on desktop and an explicit, accessible toggle on touch screens.
document.querySelectorAll('.services-menu').forEach((menu) => {
  const trigger = menu.querySelector('.services-trigger');

  trigger?.setAttribute('aria-expanded', 'false');
  trigger?.addEventListener('click', () => {
    const willOpen = !menu.classList.contains('is-open');
    document.querySelectorAll('.services-menu.is-open').forEach((other) => {
      other.classList.remove('is-open');
      other.querySelector('.services-trigger')?.setAttribute('aria-expanded', 'false');
    });
    menu.classList.toggle('is-open', willOpen);
    trigger.setAttribute('aria-expanded', String(willOpen));
  });
});

document.addEventListener('click', (event) => {
  document.querySelectorAll('.services-menu.is-open').forEach((menu) => {
    if (menu.contains(event.target)) return;
    menu.classList.remove('is-open');
    menu.querySelector('.services-trigger')?.setAttribute('aria-expanded', 'false');
  });
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll('.services-menu.is-open').forEach((menu) => {
    menu.classList.remove('is-open');
    const trigger = menu.querySelector('.services-trigger');
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.focus();
  });
});

const briefDialog = document.getElementById('brief-dialog');
const briefForm = document.getElementById('brief-form');
const phoneNumberBrief = briefForm?.dataset.service === 'phone-numbers';
const briefClose = briefDialog?.querySelector('.brief-close');
const briefSubmit = briefForm?.querySelector('.brief-submit');
const chatBriefTrigger = document.querySelector('[data-chat-brief]');
const mobileBriefQuery = window.matchMedia('(max-width: 600px)');

// Keep the brief available for later, but send every CTA straight to WhatsApp while disabled.
const BRIEF_ENABLED = false;
const directWhatsAppUrl = `https://api.whatsapp.com/send?phone=447345208104&text=${encodeURIComponent("Hi, I'd like to get my first 5 CVs free.")}`;

const updateBriefSubmitLabel = () => {
  const hasDetails = [...new FormData(briefForm).values()].some((value) => String(value).trim());
  briefSubmit.textContent = phoneNumberBrief || hasDetails ? 'Continue on WhatsApp' : 'Skip';
};

briefForm?.addEventListener('input', updateBriefSubmitLabel);
briefForm?.addEventListener('change', updateBriefSubmitLabel);

document.querySelectorAll('[data-brief-cta]').forEach((cta) => {
  if (!BRIEF_ENABLED) {
    cta.setAttribute('href', directWhatsAppUrl);
    cta.setAttribute('target', '_blank');
    cta.setAttribute('rel', 'noopener');
    return;
  }

  cta.addEventListener('click', (event) => {
    if (!briefDialog) return;
    event.preventDefault();
    if (typeof briefDialog.showModal === 'function') {
      briefDialog.showModal();
    } else {
      briefDialog.setAttribute('open', '');
    }
    document.body.classList.add('brief-open');
  });
});

const openChatBrief = () => {
  if (!briefDialog) return;

  if (briefDialog.open) {
    closeBrief();
    return;
  }

  const isMobile = mobileBriefQuery.matches;
  briefDialog.classList.toggle('chat-mobile-mode', isMobile);
  briefDialog.classList.toggle('chat-widget-mode', !isMobile);
  chatBriefTrigger?.setAttribute('aria-expanded', 'true');
  document.body.classList.add('chat-brief-open');

  if (isMobile && typeof briefDialog.showModal === 'function') {
    briefDialog.showModal();
    document.body.classList.add('brief-open');
  } else if (typeof briefDialog.show === 'function') {
    briefDialog.show();
  } else {
    briefDialog.setAttribute('open', '');
  }
};

chatBriefTrigger?.addEventListener('click', (event) => {
  event.preventDefault();
  openChatBrief();
});

const closeBrief = () => {
  if (typeof briefDialog.close === 'function') {
    briefDialog.close();
  } else {
    briefDialog.removeAttribute('open');
  }
  if (window.location.hash === '#brief-dialog') {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }
  document.body.classList.remove('brief-open');
  document.body.classList.remove('chat-brief-open');
  briefDialog?.classList.remove('chat-mobile-mode', 'chat-widget-mode');
  chatBriefTrigger?.setAttribute('aria-expanded', 'false');
};

briefClose?.addEventListener('click', (event) => {
  event.preventDefault();
  closeBrief();
});
briefDialog?.addEventListener('click', (event) => {
  if (event.target === briefDialog) closeBrief();
});
briefDialog?.addEventListener('close', () => {
  document.body.classList.remove('brief-open', 'chat-brief-open');
  briefDialog.classList.remove('chat-mobile-mode', 'chat-widget-mode');
  chatBriefTrigger?.setAttribute('aria-expanded', 'false');
});

document.addEventListener('click', (event) => {
  if (!briefDialog?.open || mobileBriefQuery.matches) return;
  if (briefDialog.contains(event.target) || chatBriefTrigger?.contains(event.target)) return;
  closeBrief();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && briefDialog?.open && !mobileBriefQuery.matches) closeBrief();
});

briefForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(briefForm);
  const hasDetails = [...data.values()].some((value) => String(value).trim());
  const lines = [phoneNumberBrief ? "Hi, I'd like help with decision-maker phone numbers for my recruitment agency." : "Hi, I'd like to get my first 5 CVs free."];

  if (phoneNumberBrief) {
    lines.push('',
      `Request: ${data.get('quantity') || '5 free phone numbers'}`,
      `Industry: ${data.get('industry')?.trim() || 'Not specified'}`,
      `Decision-makers: ${data.get('decisionMakers')?.trim() || 'Not specified'}`,
      `Location: ${data.get('location')?.trim() || 'Not specified'}`
    );
  } else if (hasDetails) {
    lines.push(
      '',
      `Role: ${data.get('role') || 'Not specified'}`,
      `Location: ${data.get('location') || 'Not specified'}`,
      `Salary/rate: ${data.get('salary') || 'Not specified'}`,
      `Type: ${data.get('type') || 'Not specified'}`
    );
  }
  const whatsappUrl = `https://api.whatsapp.com/send?phone=447345208104&text=${encodeURIComponent(lines.join('\n'))}`;
  window.open(whatsappUrl, '_blank', 'noopener');
  closeBrief();
});
