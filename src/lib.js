export const defaultCategories = { computadores: 'Computadores', leitores: 'Leitores', monitores: 'Monitores', impressoras: 'Impressoras', suprimentos: 'Suprimentos' };
export const availability = { consultar: 'Consulte a disponibilidade', disponivel: 'Disponível · confirme com a equipe', sob_encomenda: 'Sob encomenda', indisponivel: 'Indisponível no momento' };
export const wa = (message = 'Olá! Gostaria de conhecer as soluções 153 para o meu negócio.') => `https://wa.me/5585992584077?text=${encodeURIComponent(message)}`;
export const normalize = value => value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }
export async function api(path, { method = 'GET', data, signal } = {}) {
  const options = { method, signal, credentials: 'same-origin', cache: 'no-store', headers: { 'X-Catalog-Request': '1' } };
  if (data instanceof File) { options.body = data; options.headers['Content-Type'] = data.type || 'application/octet-stream'; }
  else if (data !== undefined) { options.body = JSON.stringify(data); options.headers['Content-Type'] = 'application/json'; }
  let response;
  try { response = await fetch(path, options); }
  catch (error) { if (error.name === 'AbortError') throw error; throw new ApiError('Não foi possível conectar. Verifique sua conexão e tente novamente.', 0); }
  let result;
  try { result = await response.json(); }
  catch { throw new ApiError('O servidor retornou uma resposta inválida. Tente novamente em instantes.', response.status); }
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new ApiError('O servidor retornou uma resposta inválida. Tente novamente em instantes.', response.status);
  if (!response.ok) throw new ApiError(result.error || 'Não foi possível concluir a solicitação.', response.status);
  return result;
}
