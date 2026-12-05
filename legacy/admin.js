const $ = selector => document.querySelector(selector);
const categories = { computadores: 'Computadores', leitores: 'Leitores', monitores: 'Monitores', impressoras: 'Impressoras', suprimentos: 'Suprimentos' };
let setupRequired = false;
let user = null;
let products = [];
let editing = null;
let dirty = false;
let busy = false;
let photoObjectURL = '';
let toastTimer;
const form = $('#product-form');
const field = name => form.elements.namedItem(name);
const normalize = text => text.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function el(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; }
async function api(path, method = 'GET', data) {
  const options = { method, headers: { 'X-Catalog-Request': '1' }, cache: 'no-store' };
  if (data instanceof File) { options.body = data; options.headers['Content-Type'] = data.type || 'application/octet-stream'; }
  else if (data !== undefined) { options.body = JSON.stringify(data); options.headers['Content-Type'] = 'application/json'; }
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && !['/api/login', '/api/setup'].includes(path)) showAuth(false);
    throw new Error(result.error || 'Não foi possível concluir. Tente novamente.');
  }
  return result;
}
function toast(message) { clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').hidden = false; toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 5000); }
function showAuth(setup) {
  setupRequired = setup; user = null; products = []; editing = null;
  $('#product-dialog').close(); $('#product-rows').replaceChildren(); $('#loading').hidden = true;
  $('#admin-shell').hidden = true; $('#auth-screen').hidden = false;
  $('#auth-title').textContent = setup ? 'Configure seu acesso' : 'Entrar no painel';
  $('#auth-description').textContent = setup ? 'Crie o primeiro administrador. A senha deve ter ao menos 6 caracteres.' : 'Use seu acesso para gerenciar os equipamentos.';
  $('#confirm-password-label').hidden = !setup;
  const auth = $('#auth-form');
  auth.elements.passwordConfirmation.required = setup;
  auth.elements.password.minLength = setup ? 6 : 1;
  auth.elements.password.autocomplete = setup ? 'new-password' : 'current-password';
  auth.reset(); $('#auth-error').textContent = '';
  $('#auth-submit').textContent = setup ? 'Criar acesso e entrar ↗' : 'Entrar ↗';
}
async function enter(signedUser) {
  user = signedUser; $('#loading').hidden = true; $('#auth-screen').hidden = true; $('#admin-shell').hidden = false;
  $('#signed-in-user').textContent = `${user.username} · ${user.role === 'owner' ? 'Administrador' : 'Equipe'}`;
  $('#team-access').hidden = user.role !== 'owner';
  await loadProducts();
  if (user?.role === 'owner') await loadUsers();
}
async function loadProducts() {
  $('#list-error').textContent = ''; $('#refresh').disabled = true;
  try { products = (await api('/api/admin/products')).products; render(); }
  catch (error) { $('#list-error').textContent = error.message; }
  finally { $('#refresh').disabled = false; }
}
function render() {
  $('#stat-total').textContent = products.length;
  $('#stat-live').textContent = products.filter(p => p.published).length;
  $('#stat-hidden').textContent = products.filter(p => !p.published).length;
  const query = normalize($('#admin-search').value.trim());
  const visibility = $('#admin-visibility').value;
  const matches = products.filter(p => normalize(`${p.name} ${categories[p.category]}`).includes(query) && (visibility === 'all' || p.published === (visibility === 'live')));
  $('#product-rows').replaceChildren(...matches.map(product => {
    const row = el('tr'); const name = el('td'); const nameWrap = el('div', 'table-product');
    const image = el('img'); image.src = product.image || 'assets/153-logo.png'; image.alt = ''; image.addEventListener('error', () => { image.src = 'assets/153-logo.png'; }, { once: true });
    nameWrap.append(image, el('strong', '', product.name)); name.append(nameWrap);
    const category = el('td', '', categories[product.category]); const visibilityCell = el('td');
    visibilityCell.append(el('span', product.published ? 'badge badge-live' : 'badge', product.published ? 'Publicado' : 'Oculto'));
    const actions = el('td'); const wrap = el('div', 'row-actions');
    const edit = el('button', 'row-button', 'Editar'); edit.type = 'button'; edit.setAttribute('aria-label', `Editar ${product.name}`); edit.addEventListener('click', () => openEditor(product));
    const toggle = el('button', 'row-button', product.published ? 'Ocultar' : 'Publicar'); toggle.type = 'button'; toggle.setAttribute('aria-label', `${product.published ? 'Ocultar' : 'Publicar'} ${product.name}`);
    toggle.addEventListener('click', async () => {
      toggle.disabled = true;
      try { await api(`/api/admin/products/${product.id}`, 'PUT', { ...product, published: !product.published }); toast(product.published ? 'Equipamento ocultado do catálogo.' : 'Equipamento publicado.'); await loadProducts(); }
      catch (error) { $('#list-error').textContent = error.message; }
      finally { toggle.disabled = false; }
    });
    const remove = el('button', 'row-button danger', 'Excluir'); remove.type = 'button'; remove.setAttribute('aria-label', `Excluir ${product.name}`);
    remove.addEventListener('click', async () => {
      if (!confirm(`Excluir “${product.name}” definitivamente? Para apenas retirar do site, use Ocultar.`)) return;
      remove.disabled = true;
      try { await api(`/api/admin/products/${product.id}`, 'DELETE', { version: product.version }); toast('Equipamento excluído.'); await loadProducts(); }
      catch (error) { $('#list-error').textContent = error.message; }
      finally { remove.disabled = false; }
    });
    wrap.append(edit, toggle, remove); actions.append(wrap); row.append(name, category, visibilityCell, actions); return row;
  }));
  $('#admin-empty').hidden = matches.length > 0;
}
function addSpec(label = '', value = '') {
  const row = el('div', 'spec-row');
  const labelInput = el('input'); labelInput.value = label; labelInput.placeholder = 'Ex.: Marca'; labelInput.maxLength = 100; labelInput.setAttribute('aria-label', 'Nome da característica');
  const valueInput = el('input'); valueInput.value = value; valueInput.placeholder = 'Ex.: GET'; valueInput.maxLength = 300; valueInput.setAttribute('aria-label', 'Valor da característica');
  const remove = el('button', 'icon-button', '×'); remove.type = 'button'; remove.setAttribute('aria-label', 'Remover característica');
  remove.addEventListener('click', () => { row.remove(); dirty = true; });
  row.append(labelInput, valueInput, remove); $('#spec-rows').append(row);
}
function preview(src) {
  $('#product-preview').hidden = !src; $('#photo-placeholder').hidden = Boolean(src);
  $('#product-preview').src = src || '';
}
function openEditor(product = null) {
  editing = product; form.reset(); dirty = false;
  if (photoObjectURL) { URL.revokeObjectURL(photoObjectURL); photoObjectURL = ''; }
  $('#editor-title').textContent = product ? 'Editar equipamento' : 'Novo equipamento';
  ['name', 'description', 'image', 'imageAlt'].forEach(key => { field(key).value = product?.[key] || ''; });
  field('category').value = product?.category || 'computadores'; field('availability').value = product?.availability || 'consultar'; field('published').checked = product?.published ?? false;
  $('#spec-rows').replaceChildren();
  if (product?.specs.length) product.specs.forEach(spec => addSpec(spec.label, spec.value)); else addSpec();
  preview(product?.image); $('#editor-error').textContent = ''; $('#product-dialog').showModal();
}
function closeEditor() { if (busy) return; if (dirty && !confirm('Descartar as alterações não salvas?')) return; $('#product-dialog').close(); }
form.addEventListener('input', () => { dirty = true; });
form.addEventListener('change', () => { dirty = true; });
$('#image-file').addEventListener('change', () => {
  const file = $('#image-file').files[0];
  if (!file) return preview(field('image').value);
  if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    $('#editor-error').textContent = 'Escolha uma foto JPG, PNG ou WebP de até 5 MB.'; $('#image-file').value = ''; return;
  }
  $('#editor-error').textContent = '';
  if (photoObjectURL) URL.revokeObjectURL(photoObjectURL);
  photoObjectURL = URL.createObjectURL(file); preview(photoObjectURL);
});
field('image').addEventListener('input', () => { $('#image-file').value = ''; preview(field('image').value.trim()); });
$('#remove-photo').addEventListener('click', () => { $('#image-file').value = ''; field('image').value = ''; preview(''); dirty = true; });
$('#add-spec').addEventListener('click', () => { if ($('#spec-rows').children.length < 60) { addSpec(); dirty = true; } });
$('#product-dialog').addEventListener('cancel', event => { event.preventDefault(); closeEditor(); });
$('#close-editor').addEventListener('click', closeEditor); $('#cancel-editor').addEventListener('click', closeEditor);
form.addEventListener('submit', async event => {
  event.preventDefault(); if (busy) return;
  $('#editor-error').textContent = '';
  const specs = [...$('#spec-rows').children].map(row => ({ label: row.children[0].value.trim(), value: row.children[1].value.trim() })).filter(s => s.label || s.value);
  if (specs.some(s => !s.label || !s.value)) { $('#editor-error').textContent = 'Preencha o nome e o valor de cada característica ou remova a linha.'; return; }
  busy = true; $('#save-product').disabled = true; $('#save-product').textContent = 'Salvando…';
  try {
    const data = Object.fromEntries(['name', 'category', 'description', 'image', 'imageAlt', 'availability'].map(key => [key, field(key).value.trim()]));
    const photo = $('#image-file').files[0];
    if (photo) data.image = (await api('/api/admin/uploads', 'POST', photo)).url;
    data.specs = specs; data.published = field('published').checked;
    if (editing) data.version = editing.version;
    await api(editing ? `/api/admin/products/${editing.id}` : '/api/admin/products', editing ? 'PUT' : 'POST', data);
    dirty = false; $('#product-dialog').close(); toast(data.published ? 'Equipamento salvo e publicado no catálogo.' : 'Equipamento salvo como rascunho.'); await loadProducts();
  } catch (error) { $('#editor-error').textContent = error.message; }
  finally { busy = false; $('#save-product').disabled = false; $('#save-product').textContent = 'Salvar equipamento'; }
});
$('#auth-form').addEventListener('submit', async event => {
  event.preventDefault(); const auth = event.currentTarget; $('#auth-error').textContent = '';
  const data = { username: auth.elements.username.value.trim(), password: auth.elements.password.value };
  if (setupRequired && data.password !== auth.elements.passwordConfirmation.value) { $('#auth-error').textContent = 'As senhas não conferem.'; return; }
  $('#auth-submit').disabled = true;
  try { const result = await api(setupRequired ? '/api/setup' : '/api/login', 'POST', data); auth.reset(); await enter(result.user); }
  catch (error) { $('#auth-error').textContent = error.message; }
  finally { $('#auth-submit').disabled = false; }
});
async function loadUsers() {
  try { const { users } = await api('/api/admin/users'); $('#team-users').replaceChildren(...users.map(u => el('li', '', `${u.username} · ${u.role === 'owner' ? 'Administrador' : 'Equipe'}`))); }
  catch (error) { $('#team-message').textContent = error.message; }
}
$('#team-form').addEventListener('submit', async event => {
  event.preventDefault(); const target = event.currentTarget; const button = target.querySelector('button'); button.disabled = true; $('#team-message').textContent = '';
  try { await api('/api/admin/users', 'POST', { username: target.elements.username.value.trim(), password: target.elements.password.value }); target.reset(); $('#team-message').textContent = 'Acesso criado. Informe as credenciais à pessoa da equipe.'; await loadUsers(); }
  catch (error) { $('#team-message').textContent = error.message; }
  finally { button.disabled = false; }
});
$('#new-product').addEventListener('click', () => openEditor()); $('#refresh').addEventListener('click', loadProducts);
$('#admin-search').addEventListener('input', render); $('#admin-visibility').addEventListener('change', render);
$('#logout').addEventListener('click', async () => { if (dirty && $('#product-dialog').open && !confirm('Sair e descartar alterações não salvas?')) return; try { await api('/api/logout', 'POST', {}); showAuth(false); } catch (error) { toast(error.message); } });
window.addEventListener('beforeunload', event => { if (dirty && $('#product-dialog').open) { event.preventDefault(); event.returnValue = ''; } });
try { const session = await api('/api/session'); if (session.user) await enter(session.user); else showAuth(session.setupRequired); }
catch { $('#loading').textContent = 'Não foi possível conectar ao painel. Verifique se o servidor está rodando e recarregue a página.'; }
