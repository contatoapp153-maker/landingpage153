import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ChevronUp } from 'lucide-react';
import './motion.css';

export default function PageMotion() {
  const { pathname } = useLocation();
  const progress = useRef(null);
  const [showTop, setShowTop] = useState(false);

  useEffect(() => {
    const root = document.getElementById('conteudo');
    if (!root) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const seen = new WeakSet();
    const animations = new Set();
    const observer = new IntersectionObserver(entries => {
      entries.forEach(({ target, isIntersecting }) => {
        if (!isIntersecting) return;
        observer.unobserve(target);
        if (preference.matches) return;
        const siblings = [...(target.parentElement?.children || [])];
        const delay = Math.min(siblings.indexOf(target), 4) * 65;
        const animation = target.animate([
          { opacity: 0, transform: 'translateY(24px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ], { duration: 650, delay, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
        animations.add(animation);
        animation.finished.then(() => animations.delete(animation)).catch(() => {});
      });
    }, { threshold: 0.08 });
    const scan = () => root.querySelectorAll('.section-label, .section-heading, .about-grid, .principles article, .system-card, .equipment-teaser, .equipment-categories a, .network-grid, .team-grid, .contact-grid, .product-card, .system-features article, .solution-finder').forEach(node => {
      if (!seen.has(node)) { seen.add(node); observer.observe(node); }
    });
    scan();
    const mutation = new MutationObserver(scan);
    mutation.observe(root, { childList: true, subtree: true });
    let frame = 0;
    const update = () => {
      frame = 0;
      const height = document.documentElement.scrollHeight - window.innerHeight;
      if (progress.current) progress.current.style.transform = `scaleX(${height > 0 ? Math.min(1, Math.max(0, window.scrollY / height)) : 0})`;
      setShowTop(window.scrollY > 600);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const resize = new ResizeObserver(schedule);
    resize.observe(document.body);
    const hero = root.querySelector('.home-hero');
    const move = e => {
      if (preference.matches || !finePointer.matches) return;
      const box = hero.getBoundingClientRect();
      hero.style.setProperty('--pointer-x', `${((e.clientX - box.left) / box.width - .5) * 24}px`);
      hero.style.setProperty('--pointer-y', `${((e.clientY - box.top) / box.height - .5) * 18}px`);
    };
    const reset = () => { hero?.style.removeProperty('--pointer-x'); hero?.style.removeProperty('--pointer-y'); };
    const reduce = () => { if (preference.matches) { animations.forEach(animation => animation.cancel()); reset(); } };
    hero?.addEventListener('pointermove', move);
    hero?.addEventListener('pointerleave', reset);
    preference.addEventListener('change', reduce);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();
    return () => {
      observer.disconnect(); mutation.disconnect(); resize.disconnect();
      animations.forEach(animation => animation.cancel()); cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule);
      hero?.removeEventListener('pointermove', move); hero?.removeEventListener('pointerleave', reset);
      preference.removeEventListener('change', reduce); reset();
    };
  }, [pathname]);

  return <><div className="reading-progress" aria-hidden="true"><span ref={progress} /></div><button type="button" className={`back-to-top ${showTop ? 'is-visible' : ''}`} aria-label="Voltar ao topo" tabIndex={showTop ? 0 : -1} onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}><ChevronUp size={21} /></button></>;
}
