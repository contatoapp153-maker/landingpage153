import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, defaultCategories } from './lib.js';

const CategoriesContext = createContext(null);

export function CategoriesProvider({ children }) {
  const [categories, setCategories] = useState(defaultCategories);
  const [error, setError] = useState('');
  const refreshCategories = useCallback(async signal => {
    try { const result = await api('/api/categories', { signal }); setCategories(result.categories); setError(''); }
    catch (err) { if (err.name !== 'AbortError') setError(err.message); }
  }, []);
  useEffect(() => {
    const controller = new AbortController(); refreshCategories(controller.signal);
    const refresh = () => { if (document.visibilityState === 'visible') refreshCategories(controller.signal); };
    document.addEventListener('visibilitychange', refresh);
    return () => { controller.abort(); document.removeEventListener('visibilitychange', refresh); };
  }, [refreshCategories]);
  const value = useMemo(() => ({ categories, setCategories, refreshCategories, error }), [categories, refreshCategories, error]);
  return <CategoriesContext.Provider value={value}>{children}</CategoriesContext.Provider>;
}

export const useCategories = () => useContext(CategoriesContext);
