const categories = { computadores: 'Computadores', leitores: 'Leitores', monitores: 'Monitores', impressoras: 'Impressoras', suprimentos: 'Suprimentos' };
const availability = { consultar: 'Consulte a disponibilidade', disponivel: 'Disponível · confirme com a equipe', sob_encomenda: 'Sob encomenda', indisponivel: 'Indisponível no momento' };
let products = [];
let activeFilter = 'todos';
const grid = document.querySelector('#catalog-products');
const count = document.querySelector('#catalog-count');
const search = document.querySelector('#catalog-search');
const fold = value => value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}
function specsList(specs) {
  const list = node('ul', 'spec-list');
  specs.forEach(spec => {
    const item = node('li');
    item.append(node('span', '', spec.label), node('strong', '', spec.value));
    list.append(item);
  });
  return list;
}
function card(product) {
  const article = node('article', 'product-card');
  const imageWrap = node('div', 'product-image');
  const fallback = () => imageWrap.replaceChildren(node('span', 'product-image-fallback', '153 / EQUIPAMENTOS'));
  if (product.image) {
    const image = node('img');
    image.src = product.image;
    image.alt = product.imageAlt || product.name;
    image.loading = 'lazy';
    image.addEventListener('error', fallback, { once: true });
    imageWrap.append(image);
  } else fallback();
  const content = node('div', 'product-content');
  content.append(node('p', 'product-category', categories[product.category]), node('h3', '', product.name), node('p', 'product-description', product.description));
  content.append(specsList(product.specs.slice(0, 4)));
  if (product.specs.length > 4) {
    const details = node('details', 'catalog-details');
    details.append(node('summary', '', 'Ver todas as características'), specsList(product.specs.slice(4)));
    content.append(details);
  }
  content.append(node('p', `product-availability availability-${product.availability}`, availability[product.availability]));
  const link = node('a', 'quote-button', 'Consultar pelo WhatsApp');
  const message = `Olá! Tenho interesse no equipamento ${product.name} (ref. ${product.id.slice(0, 8)}). Gostaria de consultar preço, disponibilidade e condições de compra.`;
  link.href = `https://wa.me/5585992584077?text=${encodeURIComponent(message)}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const arrow = node('span', '', '↗'); arrow.setAttribute('aria-hidden', 'true');
  link.append(arrow);
  content.append(link);
  article.append(imageWrap, content);
  return article;
}
function render() {
  const query = fold(search.value.trim());
  const matches = products.filter(p => (activeFilter === 'todos' || p.category === activeFilter) && fold([p.name, p.description, categories[p.category], ...p.specs.flatMap(s => [s.label, s.value])].join(' ')).includes(query));
  grid.replaceChildren(...matches.map(card));
  count.textContent = `${matches.length} ${matches.length === 1 ? 'equipamento' : 'equipamentos'}`;
  document.querySelector('#catalog-empty').hidden = matches.length > 0;
}
async function load() {
  document.querySelector('#catalog-error').hidden = true;
  document.querySelector('#catalog-empty').hidden = true;
  count.textContent = 'Carregando equipamentos…';
  try {
    const response = await fetch('/api/products', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    products = (await response.json()).products;
    render();
  } catch {
    count.textContent = 'Catálogo temporariamente indisponível';
    document.querySelector('#catalog-error').hidden = false;
  }
}
search.addEventListener('input', render);
document.querySelectorAll('.catalog-filter').forEach(button => button.addEventListener('click', () => {
  activeFilter = button.dataset.filter;
  document.querySelectorAll('.catalog-filter').forEach(b => {
    b.classList.toggle('is-active', b === button);
    b.setAttribute('aria-pressed', String(b === button));
  });
  render();
}));
document.querySelector('#catalog-retry').addEventListener('click', load);
load();
