// Conversion tracking. Every handoff that counts as a lead is decided here, so
// the data layer stays consistent across pages: one event name, one shape.
(() => {
  const WHATSAPP_HOSTS = ['api.whatsapp.com', 'wa.me'];
  // Layout classes that say nothing about where on the page a link sits.
  const LAYOUT_CLASSES = ['section', 'reveal', 'visible', 'phone-section', 'service-process-band', 'sheet-sync-band', 'how-band', 'quality-band'];

  const service = () => {
    const path = window.location.pathname;
    if (path.startsWith('/websites')) return 'websites';
    if (path.startsWith('/nhs-leads')) return 'nhs-leads';
    if (path.startsWith('/decision-maker-phone-numbers')) return 'phone-numbers';
    if (path.startsWith('/blog')) return 'blog';
    return 'cv-samples';
  };

  // Legal and checkout pages are noindex, so they stay out of the funnel.
  const isNoindex = () => [...document.querySelectorAll('meta[name="robots"]')]
    .some((meta) => (meta.content || '').toLowerCase().includes('noindex'));

  const track = (event, properties = {}) => {
    const payload = { event, ...properties };
    document.dispatchEvent(new CustomEvent('findcandidates:analytics', { detail: payload }));
    if (Array.isArray(window.dataLayer)) window.dataLayer.push(payload);
  };

  const placementFor = (element) => {
    if (!element) return 'main';
    if (element.closest('footer')) return 'footer';
    if (element.closest('header, .nav-wrap')) return 'nav';
    const section = element.closest('section');
    if (section) {
      if (section.id) return section.id;
      const named = [...section.classList].find((name) => !LAYOUT_CLASSES.includes(name));
      if (named) return named;
    }
    return element.closest('[id]')?.id || 'main';
  };

  const labelFor = (element) => {
    const aria = (element.getAttribute('aria-label') || '').trim();
    const text = (element.textContent || '').replace(/\s+/g, ' ').trim();
    return (aria || text).slice(0, 60);
  };

  const isWhatsAppLink = (link) => {
    const href = link.getAttribute('href') || '';
    return WHATSAPP_HOSTS.some((host) => href.includes(host));
  };

  // A WhatsApp handoff is the intent signal behind the primary conversion.
  const trackWhatsApp = (element, intent, extra = {}) => {
    if (isNoindex()) return;
    track('whatsapp_click', {
      service: service(),
      placement: placementFor(element),
      intent,
      cta_label: labelFor(element),
      ...extra
    });
  };

  window.findCandidates = { track, trackWhatsApp, service };

  // One listener reports every WhatsApp link on every page, exactly once.
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href]');
    if (!link) return;
    const isBriefCta = link.hasAttribute('data-brief-cta');
    if (!isBriefCta && !isWhatsAppLink(link)) return;
    // With the brief enabled the handoff happens on submit, not on the click.
    if (isBriefCta && BRIEF_ENABLED && !isWhatsAppLink(link)) return;
    // The shared sample message counts as a sample request wherever it sits.
    const href = link.getAttribute('href') || '';
    const isSample = isBriefCta || link.hasAttribute('data-sample-cta') || href === directWhatsAppUrl;
    const intent = isSample ? 'sample' : 'enquiry';
    trackWhatsApp(link, intent);
  });
})();

// The shared WhatsApp widget replaces the old brief-form chat launcher.
document.querySelectorAll('.chat-float').forEach(launcher => launcher.remove());

const yearLabel = document.getElementById('year');
if (yearLabel) yearLabel.textContent = new Date().getFullYear();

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
  window.findCandidates.trackWhatsApp(briefForm, 'sample', { placement: 'brief-dialog', cta_label: 'Brief form', service: briefForm.dataset.service || window.findCandidates.service() });
});


// One mobile navigation shared by the website and the blog templates.
const siteNavigation = document.querySelector('.nav-pill');
if (siteNavigation) {
  const whatsapp = siteNavigation.querySelector('.nav-whatsapp') || Object.assign(document.createElement('a'), {
    href: directWhatsAppUrl,
    target: '_blank',
    rel: 'noopener',
    innerHTML: '<span>WhatsApp us</span>'
  });
  const mobileWhatsapp = whatsapp.cloneNode(true);
  mobileWhatsapp.className = 'nav-whatsapp mobile-header-whatsapp';
  mobileWhatsapp.removeAttribute('data-brief-cta');
  siteNavigation.append(mobileWhatsapp);
  const burger = document.createElement('button');
  burger.type = 'button';
  burger.className = 'mobile-menu-toggle';
  burger.setAttribute('aria-label', 'Open menu');
  burger.setAttribute('aria-expanded', 'false');
  burger.setAttribute('aria-controls', 'mobile-navigation');
  burger.innerHTML = '<span></span><span></span><span></span>';
  siteNavigation.append(burger);
  const menu = document.createElement('dialog');
  menu.id = 'mobile-navigation';
  menu.className = 'mobile-navigation';
  menu.setAttribute('aria-label', 'Website menu');
  menu.innerHTML = '<div class="mobile-menu-top"><a class="brand" href="/" aria-label="Find Candidates home">find<span>candidates.</span></a><button class="mobile-menu-close" type="button" aria-label="Close menu">&times;</button></div><nav class="mobile-menu-links" aria-label="Mobile navigation"><a href="/">Home</a><div class="mobile-services"><button class="mobile-services-button" type="button" aria-expanded="false" aria-controls="mobile-service-links">Services<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button><div id="mobile-service-links" class="mobile-service-links" hidden></div></div><a href="/blog/">Blog</a></nav><div class="mobile-menu-bottom"></div>';
  const serviceLinks = menu.querySelector('.mobile-service-links');
  siteNavigation.querySelectorAll('.services-dropdown a').forEach(source => {
    const link = document.createElement('a');
    link.href = source.href;
    link.textContent = source.querySelector('strong')?.textContent || source.textContent;
    serviceLinks.append(link);
  });
  const bottomWhatsapp = mobileWhatsapp.cloneNode(true);
  bottomWhatsapp.className = 'nav-whatsapp mobile-menu-whatsapp';
  menu.querySelector('.mobile-menu-bottom').append(bottomWhatsapp);
  document.body.append(menu);
  const servicesButton = menu.querySelector('.mobile-services-button');
  servicesButton.addEventListener('click', () => {
    const open = servicesButton.getAttribute('aria-expanded') !== 'true';
    servicesButton.setAttribute('aria-expanded', String(open));
    serviceLinks.hidden = !open;
  });
  burger.addEventListener('click', () => {
    menu.showModal();
    burger.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('mobile-menu-open');
  });
  menu.querySelector('.mobile-menu-close').addEventListener('click', () => menu.close());
  menu.addEventListener('click', event => {
    if (event.target.closest('a')) menu.close();
  });
  menu.addEventListener('close', () => {
    burger.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('mobile-menu-open');
    servicesButton.setAttribute('aria-expanded', 'false');
    serviceLinks.hidden = true;
    burger.focus();
  });
  window.matchMedia('(min-width: 801px)').addEventListener('change', event => {
    if (event.matches && menu.open) menu.close();
  });
}


// Editable WhatsApp handoff; no messages are sent from the website.
{
  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'support-launcher';
  launcher.setAttribute('aria-label', 'Chat with Find Candidates');
  launcher.setAttribute('aria-controls', 'support-chat');
  launcher.setAttribute('aria-expanded', 'false');
  launcher.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-9.1 7.92L5 21l1.58-4.35A8 8 0 1 1 20 11.5Z"/><path d="M9 11.5h6M9 8.5h4"/></svg><span class="support-badge" hidden aria-hidden="true">1</span>';
  const chat = document.createElement('dialog');
  chat.id = 'support-chat';
  chat.className = 'support-chat';
  chat.setAttribute('aria-labelledby', 'support-title');
  chat.innerHTML = `<div class="support-heading"><div class="support-identity"><div class="support-avatar" aria-hidden="true"><svg viewBox="0 0 48 48"><circle cx="24" cy="16" r="8"/><path d="M8 52V40c0-9 6-15 16-15s16 6 16 15v12Z"/></svg></div><div class="support-identity-copy"><strong id="support-title">Findcandidates Support</strong><span class="support-presence"><i aria-hidden="true"></i>ONLINE</span></div></div><button class="support-close" type="button" aria-label="Close chat">&times;</button></div><div class="support-conversation"><p class="support-bubble">Hi, it's Aurora &#128522;</p><p class="support-bubble">got any roles you're recruiting for at the moment?</p><p class="support-bubble">we can get you 5 CVs for free to get started, it can be for any role</p></div><form class="support-form"><button type="button" class="support-quick-reply">I'd like my 5 free CVs</button><label class="support-input-label" for="support-message">Your message</label><div class="support-composer"><input id="support-message" name="message" type="text" maxlength="2000" placeholder="Type your message..." autocomplete="off" required><button type="submit" class="support-send" aria-label="Send message on WhatsApp" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 3-7 18-4-7-7-4 18-7Z"/><path d="m10 14 6-6"/></svg></button></div></form>`;
  document.body.append(launcher, chat);
  const input = chat.querySelector('input');
  const send = chat.querySelector('.support-send');
  const badge = launcher.querySelector('.support-badge');
  const fullscreenChat = window.matchMedia('(max-width: 800px)');
  let opened = false;
  let notificationAudio;
  const unlockNotificationAudio = () => {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if(!AudioContext)return;
    try {
      notificationAudio ||= new AudioContext();
      if(notificationAudio.state === 'suspended')notificationAudio.resume().catch(()=>{});
    } catch { /* Sound is optional when the browser or device disallows it. */ }
  };
  document.addEventListener('pointerdown', unlockNotificationAudio, {passive:true});
  document.addEventListener('keydown', unlockNotificationAudio);
  const notificationChime = () => {
    if(!notificationAudio || notificationAudio.state !== 'running' || document.hidden)return;
    const now = notificationAudio.currentTime;
    const tone = notificationAudio.createOscillator();
    const volume = notificationAudio.createGain();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(740, now);
    tone.frequency.setValueAtTime(988, now + .1);
    volume.gain.setValueAtTime(0, now);
    volume.gain.linearRampToValueAtTime(.045, now + .015);
    volume.gain.exponentialRampToValueAtTime(.001, now + .32);
    tone.connect(volume);volume.connect(notificationAudio.destination);
    tone.start(now);tone.stop(now + .34);
    tone.addEventListener('ended',()=>{tone.disconnect();volume.disconnect();},{once:true});
  };
  const refreshSend = () => { send.disabled = !input.value.trim(); };
  const closeChat = () => { if(chat.open)chat.close(); };
  launcher.addEventListener('click', () => {
    if(chat.open){closeChat();return;}
    opened = true;
    badge.hidden = true;
    launcher.classList.remove('has-notification');
    launcher.setAttribute('aria-expanded', 'true');
    if(fullscreenChat.matches){
      chat.showModal();
      document.documentElement.classList.add('support-chat-open');
    }else chat.show();
    chat.querySelector('.support-close').focus({preventScroll:true});
  });
  chat.querySelector('.support-close').addEventListener('click', closeChat);
  fullscreenChat.addEventListener('change', closeChat);
  chat.addEventListener('close', () => {
    document.documentElement.classList.remove('support-chat-open');
    launcher.setAttribute('aria-expanded', 'false');
    launcher.focus({preventScroll:true});
  });
  chat.querySelector('.support-quick-reply').addEventListener('click', () => {
    input.value = "Hi! I'd love to try your 5 free CVs.";
    refreshSend();
    input.focus();
  });
  input.addEventListener('input', refreshSend);
  chat.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    const message = input.value.trim();
    if(!message)return;
    const url = new URL('https://api.whatsapp.com/send');
    url.searchParams.set('phone', '447345208104');
    url.searchParams.set('text', message);
    window.open(url.href, '_blank', 'noopener,noreferrer');
    window.findCandidates.trackWhatsApp(launcher, 'chat', { placement: 'chat' });
  });
  document.addEventListener('keydown', event => {
    if(event.key === 'Escape' && chat.open){event.preventDefault();closeChat();}
  });
  document.addEventListener('click', event => {
    if(chat.open && !chat.contains(event.target) && !launcher.contains(event.target))closeChat();
  });
  window.setTimeout(() => {
    if(opened)return;
    badge.hidden = false;
    launcher.classList.add('has-notification');
    notificationChime();
  }, 5000);
  window.setTimeout(() => {
    if(opened)return;
    badge.textContent = '2';
    notificationChime();
  }, 8000);
  window.setTimeout(() => {
    if(opened)return;
    badge.textContent = '3';
    notificationChime();
  }, 11000);
}
