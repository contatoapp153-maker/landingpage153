const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.navigation, .catalog-nav');

if (menuButton && navigation) {
  function closeMenu() {
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.setAttribute('aria-label', 'Abrir menu');
    navigation.classList.remove('is-open');
  }

  menuButton.addEventListener('click', () => {
    const isOpen = menuButton.getAttribute('aria-expanded') === 'true';
    menuButton.setAttribute('aria-expanded', String(!isOpen));
    menuButton.setAttribute('aria-label', isOpen ? 'Abrir menu' : 'Fechar menu');
    navigation.classList.toggle('is-open', !isOpen);
  });

  navigation.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', closeMenu);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeMenu();
      menuButton.focus();
    }
  });
}
const yearLabel = document.querySelector('#year');
if (yearLabel) yearLabel.textContent = new Date().getFullYear();

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const revealTargets = document.querySelectorAll('.section-label, .intro-grid, .principles > div, .services-heading, .service-item, .portfolio-heading, .work-card, .difference-layout, .team-rework, .contact-inner, .equipment-heading, .equipment-controls, .equipment-card, .catalog-hero .hero-content, .catalog-heading, .product-card, .contact-section, .catalog-footer');
const motionPreferences = window.matchMedia('(prefers-reduced-motion: reduce)');

if (!motionPreferences.matches && 'IntersectionObserver' in window) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.1, rootMargin: '0px 0px -35px 0px' });

  revealTargets.forEach((target, index) => {
    target.classList.add('reveal');
    target.style.setProperty('--reveal-delay', `${Math.min(index % 6, 4) * 70}ms`);
    revealObserver.observe(target);
  });
}

const siteHeader = document.querySelector('.site-header, .catalog-header');
const progressIndicator = document.querySelector('.scroll-progress');
const parallaxTargets = [...document.querySelectorAll('.route-map, .catalog-hero')];
let scrollFrame = 0;
function updateScrollUI() {
  const scrollable = document.documentElement.scrollHeight - window.innerHeight;
  const progress = scrollable > 0 ? window.scrollY / scrollable : 0;
  if (progressIndicator) progressIndicator.style.transform = `scaleX(${progress})`;
  siteHeader?.classList.toggle('is-scrolled', window.scrollY > 12);
  if (!motionPreferences.matches) {
    parallaxTargets.forEach((target) => {
      const rect = target.getBoundingClientRect();
      const centerOffset = rect.top + rect.height / 2 - window.innerHeight / 2;
      const shift = Math.max(-12, Math.min(12, -centerOffset * 0.018));
      target.style.setProperty('--parallax-y', `${shift}px`);
    });
  }
  scrollFrame = 0;
}
window.addEventListener('scroll', () => {
  if (!scrollFrame) scrollFrame = window.requestAnimationFrame(updateScrollUI);
}, { passive: true });
updateScrollUI();

document.querySelectorAll('.equipment-image img, .product-image img').forEach((image) => {
  if (image.complete) {
    image.classList.add('is-loaded');
    return;
  }
  image.classList.add('image-pending');
  image.addEventListener('load', () => {
    image.classList.remove('image-pending');
    image.classList.add('is-loaded');
  }, { once: true });
  image.addEventListener('error', () => {
    image.classList.remove('image-pending');
    image.classList.add('is-loaded');
  }, { once: true });
});
const sectionLinks = [...document.querySelectorAll('.navigation a[href^="#"], .catalog-nav a[href^="#"]')];
if ('IntersectionObserver' in window && sectionLinks.length) {
  const sectionObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      sectionLinks.forEach((link) => {
        const active = link.hash === `#${entry.target.id}`;
        link.classList.toggle('is-current', active);
        if (active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    });
  }, { rootMargin: '-25% 0px -65% 0px' });
  sectionLinks.forEach((link) => {
    const section = document.querySelector(link.hash);
    if (section) sectionObserver.observe(section);
  });
}
// Busca e filtros do catálogo de equipamentos integrado à página principal.
const equipmentSearch = document.querySelector('#product-search');
if (equipmentSearch || document.querySelector('.equipment-filter, .filter-button')) {
  const equipmentFilters = [...document.querySelectorAll('.equipment-filter, .filter-button')];
  const equipmentCards = [...document.querySelectorAll('.equipment-card, .product-card')];
  const equipmentEmptyState = document.querySelector('#empty-state');
  const equipmentResultCount = document.querySelector('#result-count');
  const productGrid = document.querySelector('#product-grid');
  const showAllEquipment = document.querySelector('#show-all-equipment');
  let activeEquipmentFilter = 'todos';
  let equipmentExpanded = false;

  function updateEquipmentCards() {
    const query = equipmentSearch?.value.trim().toLocaleLowerCase('pt-BR') || '';
    let visibleCount = 0;

    equipmentCards.forEach((card) => {
      const matchesCategory = activeEquipmentFilter === 'todos' || card.dataset.category === activeEquipmentFilter;
      const matchesSearch = !query || card.dataset.search.toLocaleLowerCase('pt-BR').includes(query);
      const shouldHide = !(matchesCategory && matchesSearch);
      if (card.hidden !== shouldHide) {
        card.getAnimations().forEach((animation) => animation.cancel());
        if (reduceMotion || typeof card.animate !== 'function') {
          card.hidden = shouldHide;
        } else if (shouldHide) {
          const fadeOut = card.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(7px)' }], { duration: 160, easing: 'ease-out' });
          fadeOut.onfinish = () => { card.hidden = true; };
        } else {
          card.hidden = false;
          card.animate([{ opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 220, easing: 'ease-out' });
        }
      }
      if (!shouldHide) visibleCount += 1;
    });

    equipmentEmptyState.hidden = visibleCount > 0;
    equipmentResultCount.textContent = `${visibleCount} ${visibleCount === 1 ? 'equipamento' : 'equipamentos'}`;

    const hasActiveView = Boolean(query) || activeEquipmentFilter !== 'todos';
    productGrid.classList.toggle('is-collapsed', !equipmentExpanded && !hasActiveView);
    if (showAllEquipment) showAllEquipment.hidden = hasActiveView;
  }

  equipmentSearch?.addEventListener('input', updateEquipmentCards);
  showAllEquipment?.addEventListener('click', () => {
    equipmentExpanded = !equipmentExpanded;
    showAllEquipment.setAttribute('aria-expanded', String(equipmentExpanded));
    showAllEquipment.innerHTML = equipmentExpanded
      ? 'Ver menos equipamentos <span aria-hidden="true">↑</span>'
      : 'Ver todos os equipamentos <span aria-hidden="true">↓</span>';
    updateEquipmentCards();
    if (!equipmentExpanded) productGrid.scrollIntoView({ behavior: motionPreferences.matches ? 'auto' : 'smooth', block: 'start' });
  });
  equipmentFilters.forEach((button) => {
    button.addEventListener('click', () => {
      activeEquipmentFilter = button.dataset.filter;
      equipmentFilters.forEach((item) => {
        const active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      updateEquipmentCards();
    });
  });
  updateEquipmentCards();
}
document.querySelectorAll('.equipment-details-toggle').forEach((button) => {
  button.addEventListener('click', () => {
    const expanded = button.getAttribute('aria-expanded') === 'true';
    const extraCharacteristics = button.parentElement.querySelector('.equipment-extra');
    extraCharacteristics.getAnimations().forEach((animation) => animation.cancel());
    button.setAttribute('aria-expanded', String(!expanded));
    button.textContent = expanded ? 'Ver todas as características' : 'Ver menos características';
    extraCharacteristics.getAnimations?.().forEach((animation) => animation.cancel());
    if (expanded) {
      if (motionPreferences.matches || typeof extraCharacteristics.animate !== 'function') {
        extraCharacteristics.hidden = true;
      } else {
        const currentHeight = extraCharacteristics.scrollHeight;
        const closing = extraCharacteristics.animate(
          [{ height: `${currentHeight}px`, opacity: 1, overflow: 'hidden' }, { height: '0px', opacity: 0, overflow: 'hidden' }],
          { duration: 240, easing: 'cubic-bezier(.2,.65,.3,1)' }
        );
        closing.onfinish = () => { extraCharacteristics.hidden = true; };
      }
    } else {
      extraCharacteristics.hidden = false;
      if (!motionPreferences.matches && typeof extraCharacteristics.animate === 'function') {
        const fullHeight = extraCharacteristics.scrollHeight;
        extraCharacteristics.animate(
          [{ height: '0px', opacity: 0, overflow: 'hidden' }, { height: `${fullHeight}px`, opacity: 1, overflow: 'hidden' }],
          { duration: 280, easing: 'cubic-bezier(.2,.65,.3,1)' }
        );
      }
    }
  });
});

// Interação sutil com o ponteiro em telas que oferecem hover.
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
if (finePointer.matches && !motionPreferences.matches) {
  const hero = document.querySelector('.hero');
  hero?.addEventListener('pointermove', (event) => {
    const bounds = hero.getBoundingClientRect();
    hero.style.setProperty('--pointer-x', `${((event.clientX - bounds.left) / bounds.width) * 100}%`);
    hero.style.setProperty('--pointer-y', `${((event.clientY - bounds.top) / bounds.height) * 100}%`);
  });

  document.querySelectorAll('.work-card').forEach((card) => {
    card.addEventListener('pointermove', (event) => {
      const bounds = card.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - 0.5;
      const y = (event.clientY - bounds.top) / bounds.height - 0.5;
      card.style.setProperty('--tilt-x', `${(x * 3).toFixed(2)}deg`);
      card.style.setProperty('--tilt-y', `${(-y * 3).toFixed(2)}deg`);
    });
    card.addEventListener('pointerleave', () => {
      card.style.removeProperty('--tilt-x');
      card.style.removeProperty('--tilt-y');
    });
  });
}
