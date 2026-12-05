import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import defaults from '../site-content-defaults.json';
import { api } from './lib.js';

const ContentContext = createContext({ content: defaults });
export function ContentProvider({ children }) {
  const [content, setContent] = useState(defaults);
  const [error, setError] = useState('');
  const refresh = useCallback(async signal => {
    try { const result = await api('/api/content', { signal }); setContent(result.content); setError(''); }
    catch (err) { if (err.name !== 'AbortError') setError(err.message); }
  }, []);
  useEffect(() => {
    const controller = new AbortController(); refresh(controller.signal);
    const update = () => { if (document.visibilityState === 'visible') refresh(controller.signal); };
    document.addEventListener('visibilitychange', update);
    window.addEventListener('site-content-published', update);
    return () => { controller.abort(); document.removeEventListener('visibilitychange', update); window.removeEventListener('site-content-published', update); };
  }, [refresh]);
  return <ContentContext.Provider value={{ content, error, refresh }}>{children}</ContentContext.Provider>;
}
export const useContent = () => useContext(ContentContext);
export function Lines({ children }) { return String(children).split('\n').map((line, index) => <span key={index}>{index > 0 && <br />}{line}</span>); }
