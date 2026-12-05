import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Store, Utensils, MapPin, Gift } from 'lucide-react';

const options = [
  { name: 'Minha loja', icon: Store, title: 'Mais controle no seu balcão.', description: 'Conheça o PDV: uma solução para a frente de caixa da sua loja.', href: '/sistemas?sistema=pdv', cta: 'Conhecer o PDV' },
  { name: 'Alimentação', icon: Utensils, title: 'Tecnologia à mesa.', description: 'Explore o 153.FOOD e descubra as possibilidades para o seu negócio de alimentação.', href: '/sistemas?sistema=food', cta: 'Conhecer o 153.FOOD' },
  { name: 'Presença digital', icon: MapPin, title: 'Seu negócio mais perto da cidade.', description: 'Descubra o BoraAqui! e conecte seu comércio à presença digital local.', href: '/boraaqui', cta: 'Conhecer o BoraAqui!' },
  { name: 'Campanhas', icon: Gift, title: 'Uma nova conexão com seus clientes.', description: 'Conheça o 153.SORTEIO e explore uma solução para suas campanhas.', href: '/sistemas?sistema=sorteio', cta: 'Conhecer o 153.SORTEIO' },
];

export default function SolutionFinder() {
  const [selected, setSelected] = useState(0);
  const option = options[selected];
  return <div className="solution-finder">
    <div className="finder-controls"><p id="finder-label">O que você quer conectar?</p><div className="finder-options" role="group" aria-labelledby="finder-label">{options.map(({ name, icon: Icon }, index) => <button type="button" key={name} aria-pressed={selected === index} aria-controls="finder-result" onClick={() => setSelected(index)}><Icon size={18} /><span>{name}</span>{selected === index && <Check size={15} />}</button>)}</div></div>
    <div id="finder-result" className="finder-result" aria-live="polite" aria-atomic="true"><div key={selected} className="finder-copy"><h3>{option.title}</h3><p>{option.description}</p><Link className="button primary" to={option.href}>{option.cta}</Link></div></div>
  </div>;
}
