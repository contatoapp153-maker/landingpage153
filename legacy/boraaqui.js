const lessons = [
  {
    title: 'Informe a cidade',
    text: 'Abra o BoraAqui! e digite o nome da cidade no campo de busca. Se preferir, use a opção de localização, quando disponível no seu dispositivo e navegador.'
  },
  {
    title: 'Pesquise o que precisa',
    text: 'Use a busca para localizar o nome de uma empresa ou o tipo de serviço que procura. O catálogo apresenta negócios e profissionais cadastrados na cidade selecionada.'
  },
  {
    title: 'Confira o perfil',
    text: 'Abra o resultado desejado e confira as informações publicadas, como endereço e formas de contato. Os dados e opções exibidos dependem do perfil de cada negócio.'
  },
  {
    title: 'Entre em contato',
    text: 'Use o telefone ou WhatsApp apresentado no perfil para falar diretamente com a empresa. Confirme com o estabelecimento os detalhes de produtos, serviços, valores e atendimento.'
  }
];

const menuButton = document.querySelector('.menu-toggle');
const mainNavigation = document.querySelector('#boraaqui-navigation');
if (menuButton && mainNavigation) {
  const closeMenu = () => {
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.setAttribute('aria-label', 'Abrir menu');
    mainNavigation.classList.remove('is-open');
  };
  menuButton.addEventListener('click', () => {
    const isOpen = menuButton.getAttribute('aria-expanded') === 'true';
    menuButton.setAttribute('aria-expanded', String(!isOpen));
    menuButton.setAttribute('aria-label', isOpen ? 'Abrir menu' : 'Fechar menu');
    mainNavigation.classList.toggle('is-open', !isOpen);
  });
  mainNavigation.querySelectorAll('a').forEach((link) => link.addEventListener('click', closeMenu));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeMenu();
      menuButton.focus();
    }
  });
}

const tabs = [...document.querySelectorAll('.lesson-tab')];
const label = document.querySelector('#lesson-label');
const title = document.querySelector('#lesson-title');
const copy = document.querySelector('#lesson-copy');
const previous = document.querySelector('#lesson-prev');
const next = document.querySelector('#lesson-next');
const progress = document.querySelector('.lesson-progress');
const lessonDetail = document.querySelector('.lesson-detail');
let currentLesson = 0;

function selectLesson(index) {
  currentLesson = Math.max(0, Math.min(index, lessons.length - 1));
  label.textContent = `ETAPA 0${currentLesson + 1} DE 0${lessons.length}`;
  title.textContent = lessons[currentLesson].title;
  copy.textContent = lessons[currentLesson].text;
  if (progress) {
    progress.setAttribute('aria-valuenow', String(currentLesson + 1));
    progress.querySelector('span').style.width = `${((currentLesson + 1) / lessons.length) * 100}%`;
  }
  tabs.forEach((tab, tabIndex) => {
    const active = tabIndex === currentLesson;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-pressed', String(active));
  });
  previous.disabled = currentLesson === 0;
  next.textContent = currentLesson === lessons.length - 1 ? 'Recomeçar ↑' : 'Próxima etapa →';
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && lessonDetail) {
    lessonDetail.classList.remove('is-changing');
    requestAnimationFrame(() => {
      lessonDetail.classList.add('is-changing');
      lessonDetail.addEventListener('animationend', () => lessonDetail.classList.remove('is-changing'), { once: true });
    });
  }
}

tabs.forEach((tab) => tab.addEventListener('click', () => selectLesson(Number(tab.dataset.lesson))));
previous.addEventListener('click', () => selectLesson(currentLesson - 1));
next.addEventListener('click', () => selectLesson(currentLesson === lessons.length - 1 ? 0 : currentLesson + 1));

tabs.forEach((tab, index) => {
  tab.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const destination = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (index + (event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[destination].focus();
    selectLesson(destination);
  });
});

const cityInput = document.querySelector('#demo-city');
const cityButtons = [...document.querySelectorAll('.city-chips button')];
const demoSearchButton = document.querySelector('#demo-search-button');
const demoResultTitle = document.querySelector('.demo-result b');
function updateDemoCity(city) {
  const normalizedCity = city.trim();
  if (!normalizedCity) {
    cityInput.focus();
    return;
  }
  cityInput.value = normalizedCity;
  cityButtons.forEach((button) => {
    const active = button.textContent.toLocaleLowerCase('pt-BR') === normalizedCity.toLocaleLowerCase('pt-BR');
    button.setAttribute('aria-pressed', String(active));
  });
  if (demoResultTitle) demoResultTitle.textContent = `Empresas e serviços em ${normalizedCity}`;
  const result = document.querySelector('.demo-result');
  if (result && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    result.animate([{ opacity: .55, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 280, easing: 'cubic-bezier(.2,.75,.25,1)' });
  }
}
cityButtons.forEach((button) => button.addEventListener('click', () => updateDemoCity(button.textContent)));
demoSearchButton?.addEventListener('click', () => updateDemoCity(cityInput.value));
cityInput?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') updateDemoCity(cityInput.value);
});

const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
if (!motionPreference.matches && 'IntersectionObserver' in window) {
  const revealTargets = document.querySelectorAll('.overview > div, .section-kicker, .section-heading, .lesson-tabs, .lesson-detail, .tutorial-video, .business-heading, .business-steps article, .access-band > div, .access-band > a');
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -30px 0px' });
  revealTargets.forEach((target, index) => {
    target.classList.add('scroll-reveal');
    target.style.setProperty('--reveal-delay', `${(index % 4) * 75}ms`);
    revealObserver.observe(target);
  });
}
