const searchInput = document.querySelector('#product-search');
const filterButtons = [...document.querySelectorAll('.equipment-filter, .filter-button')];
const cards = [...document.querySelectorAll('.equipment-card, .product-card')];
const emptyState = document.querySelector('#empty-state');
const resultCount = document.querySelector('#result-count');
let activeFilter = 'todos';

function updateProducts() {
  const query = searchInput.value.trim().toLocaleLowerCase('pt-BR');
  let visibleCount = 0;

  cards.forEach((card) => {
    const matchesCategory = activeFilter === 'todos' || card.dataset.category === activeFilter;
    const matchesSearch = !query || card.dataset.search.toLocaleLowerCase('pt-BR').includes(query);
    const visible = matchesCategory && matchesSearch;
    card.hidden = !visible;
    if (visible) visibleCount += 1;
  });

  emptyState.hidden = visibleCount > 0;
  resultCount.textContent = `${visibleCount} ${visibleCount === 1 ? 'equipamento' : 'equipamentos'}`;
}

searchInput.addEventListener('input', updateProducts);
filterButtons.forEach((button) => {
  button.addEventListener('click', () => {
    activeFilter = button.dataset.filter;
    filterButtons.forEach((item) => {
      const active = item === button;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    updateProducts();
  });
});

document.querySelector('#year').textContent = new Date().getFullYear();
