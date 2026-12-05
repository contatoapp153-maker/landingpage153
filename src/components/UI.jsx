import { useEffect, useId, useRef } from 'react';
import { X, AlertCircle, LoaderCircle } from 'lucide-react';

export function SectionLabel({ number, children, suffix }) { return <div className="section-label"><span>{number} / {children}</span><i />{suffix && <span>{suffix}</span>}</div>; }
export function ErrorMessage({ children }) { return children ? <p className="error-message" role="alert"><AlertCircle size={16} /><span>{children}</span></p> : null; }
export function Spinner({ children = 'Carregando…' }) { return <div className="inline-loading" role="status"><LoaderCircle className="spin" size={18} />{children}</div>; }
export function Modal({ children, title, onClose, wide = false, eyebrow = '153 / GESTÃO DO CATÁLOGO' }) {
  const titleId = useId();
  const ref = useRef(null); const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => { const dialog = ref.current; dialog.showModal(); const cancel = e => { e.preventDefault(); closeRef.current(); }; dialog.addEventListener('cancel', cancel); return () => { dialog.removeEventListener('cancel', cancel); dialog.close(); }; }, []);
  return <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} aria-labelledby={titleId}><header className="modal-header"><div><p className="eyebrow">{eyebrow}</p><h2 id={titleId}>{title}</h2></div><button className="icon-button" type="button" aria-label="Fechar" onClick={onClose}><X size={19} /></button></header>{children}</dialog>;
}
export function Image({ src, alt, className = '', ...props }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) { ref.current.dataset.fallback = ''; } }, [src]);
  return <img ref={ref} className={className} src={src || '/assets/153-logo.png'} alt={alt} onError={e => { if (e.currentTarget.dataset.fallback) return; e.currentTarget.dataset.fallback = 'true'; e.currentTarget.src = '/assets/153-logo.png'; }} {...props} />;
}
