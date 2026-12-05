import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, Menu, X, Camera as Instagram, Mail, MessageCircle } from 'lucide-react';
import { wa } from '../lib.js';
import { useContent } from '../content.jsx';

export function Header() {
  const { content } = useContent();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();
  useEffect(() => { setOpen(false); }, [location]);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 20);
    const escape = e => { if (e.key === 'Escape') setOpen(false); };
    update(); window.addEventListener('scroll', update, { passive: true }); document.addEventListener('keydown', escape);
    return () => { window.removeEventListener('scroll', update); document.removeEventListener('keydown', escape); };
  }, []);
  const links = [[content.landing.about.visible && 'Sobre', '/#sobre'], ['Sistemas', content.landing.systems.visible ? '/#portfolio' : '/sistemas'], ['Equipamentos', '/equipamentos'], [content.landing.team.visible && 'Equipe', '/#equipe']].filter(([label]) => label);
  return <><a className="skip-link" href="#conteudo">Pular para o conteúdo</a><header className={`site-header ${scrolled ? 'is-scrolled' : ''}`}><div className="header-inner container">
    <Link to="/" className="logo" aria-label="153, início"><img src="/assets/153-logo.png" alt="153.app" /></Link>
    <button className="menu-toggle" aria-label={open ? 'Fechar menu' : 'Abrir menu'} aria-expanded={open} aria-controls="site-navigation" onClick={() => setOpen(!open)}>{open ? <X size={22} /> : <Menu size={22} />}</button>
    <nav id="site-navigation" className={open ? 'navigation is-open' : 'navigation'} aria-label="Navegação principal">{links.map(([label, href]) => <Link key={href} to={href} aria-current={location.pathname.startsWith('/equipamentos') && href === '/equipamentos' ? 'page' : undefined}>{label}</Link>)}<a className="header-contact" href={wa()} target="_blank" rel="noreferrer">Vamos conversar <ArrowUpRight size={15} /></a></nav>
  </div></header></>;
}
export function Footer() {
  return <footer className="site-footer container"><div className="footer-top"><Link to="/" className="logo"><img src="/assets/153-logo.png" alt="153.app" /></Link><p>Conexões reais.<br /><span>Novas possibilidades.</span></p><div className="footer-links"><a href={wa()} target="_blank" rel="noreferrer"><MessageCircle size={16} />(85) 99258-4077</a><a href="https://www.instagram.com/153sistemas/" target="_blank" rel="noreferrer"><Instagram size={16} />@153sistemas</a><a href="mailto:contatoapp153@gmail.com"><Mail size={16} />contatoapp153@gmail.com</a></div></div><div className="footer-bottom"><span>© {new Date().getFullYear()} 153.app · Todos os direitos reservados.</span><span>Feito para quem empreende.</span></div></footer>;
}
