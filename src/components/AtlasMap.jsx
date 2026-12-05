import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowUpRight, Building2, LocateFixed, MapPin, Minus, Plus } from 'lucide-react';
import { cities } from '../data/cities.js';
import './region-map.css';

const baseStyle = { color: '#b9aa92', weight: .85, fillColor: '#f8f3e8', fillOpacity: 1, lineJoin: 'round' };
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function inRing([lng, lat], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i]; const [px, py] = ring[j];
    if ((y > lat) !== (py > lat) && lng < (px - x) * (lat - y) / (py - y) + x) inside = !inside;
  }
  return inside;
}
function containsCity(geometry, city) {
  const polygons = geometry?.type === 'MultiPolygon' ? geometry.coordinates : geometry?.type === 'Polygon' ? [geometry.coordinates] : [];
  return polygons.some(([outer, ...holes]) => inRing([city.lng, city.lat], outer) && !holes.some(hole => inRing([city.lng, city.lat], hole)));
}

export default function AtlasMap() {
  const container = useRef(null); const mapRef = useRef(null); const boundsRef = useRef(null); const markersRef = useRef(new Map()); const municipalityRef = useRef(null);
  const [city, setCity] = useState(''); const [status, setStatus] = useState('loading'); const [geometryVersion, setGeometryVersion] = useState(0);
  const selected = cities.find(item => item.name === city);
  const chooseCity = useCallback(name => {
    setCity(name);
    const target = cities.find(item => item.name === name); const map = mapRef.current;
    if (!map) return;
    if (target) map.flyTo([target.lat, target.lng], 8, { animate: !reduceMotion(), duration: .8 });
    else if (boundsRef.current) map.fitBounds(boundsRef.current, { paddingTopLeft: [28, 68], paddingBottomRight: [28, 30], animate: !reduceMotion(), maxZoom: 7 });
  }, []);

  useEffect(() => {
    const controller = new AbortController(); let active = true;
    const deadline = setTimeout(() => controller.abort(), 12000);
    const map = L.map(container.current, { scrollWheelZoom: true, dragging: true, touchZoom: true, doubleClickZoom: true, keyboard: true, zoomControl: false, attributionControl: false, zoomSnap: .25, wheelPxPerZoomLevel: 90, minZoom: 5, maxZoom: 12 });
    mapRef.current = map;
    for (const [name, zIndex] of [['regionDepth', 310], ['regionMunicipalities', 350], ['regionBoundary', 360]]) { map.createPane(name); map.getPane(name).style.zIndex = zIndex; }
    map.getPane('regionDepth').style.transform = 'translate3d(0, 6px, 0)'; map.getPane('regionDepth').style.pointerEvents = 'none';
    boundsRef.current = L.latLngBounds(cities.map(item => [item.lat, item.lng]));
    map.fitBounds(boundsRef.current, { paddingTopLeft: [30, 75], paddingBottomRight: [30, 35], maxZoom: 7 });
    let navigated = false;
    map.on('movestart zoomstart', () => { navigated = true; });
    cities.forEach(item => {
      const button = document.createElement('button'); button.type = 'button'; button.className = `region-pin ${item.headquarters ? 'is-hq' : ''}`;
      button.setAttribute('aria-label', `${item.name}${item.headquarters ? ', sede da 153' : ', localidade atendida'}`);
      const center = document.createElement('span'); center.className = 'region-pin-center'; button.append(center);
      button.addEventListener('click', event => { event.stopPropagation(); chooseCity(item.name); });
      const marker = L.marker([item.lat, item.lng], { icon: L.divIcon({ html: button, className: 'region-marker', iconSize: [26, 26], iconAnchor: [13, 13] }), keyboard: false, zIndexOffset: item.headquarters ? 100 : 0 }).addTo(map);
      const label = document.createElement('span'); label.textContent = item.name + (item.headquarters ? ' · Sede' : '');
      marker.bindTooltip(label, { direction: 'top', offset: [0, -10], className: 'region-tooltip', opacity: 1 });
      markersRef.current.set(item.name, { marker, button });
    });
    const fetchGeometry = async suffix => {
      const response = await fetch(`https://servicodados.ibge.gov.br/api/v3/malhas/estados/23?formato=application%2Fvnd.geo%2Bjson&qualidade=minima${suffix}`, { signal: controller.signal });
      if (!response.ok) throw new Error('Malha indisponível');
      const data = await response.json(); if (!data.features?.length) throw new Error('Malha vazia'); return data;
    };
    Promise.allSettled([fetchGeometry('&intrarregiao=municipio'), fetchGeometry('')]).then(([municipalities, state]) => {
      clearTimeout(deadline);
      if (!active) return;
      if (state.status === 'fulfilled') {
        L.geoJSON(state.value, { pane: 'regionDepth', interactive: false, style: { stroke: false, fillColor: '#d8c8ad', fillOpacity: .6 } }).addTo(map);
        const boundary = L.geoJSON(state.value, { pane: 'regionBoundary', interactive: false, style: { color: '#9f8967', weight: 1.35, fill: false, className: 'region-boundary' } }).addTo(map);
        boundsRef.current = boundary.getBounds();
      }
      if (municipalities.status === 'fulfilled') {
        const layer = L.geoJSON(municipalities.value, { pane: 'regionMunicipalities', style: baseStyle, interactive: false }).addTo(map);
        municipalityRef.current = layer; if (state.status !== 'fulfilled') boundsRef.current = layer.getBounds();
        setGeometryVersion(version => version + 1);
      }
      setStatus(municipalities.status === 'fulfilled' || state.status === 'fulfilled' ? 'ready' : 'error');
      if (!navigated && !map.getContainer().querySelector('.region-pin.is-selected')) map.fitBounds(boundsRef.current, { paddingTopLeft: [25, 70], paddingBottomRight: [25, 28], maxZoom: 7 });
    });
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false })); observer.observe(container.current);
    return () => { active = false; clearTimeout(deadline); controller.abort(); observer.disconnect(); markersRef.current.clear(); municipalityRef.current = null; map.remove(); mapRef.current = null; };
  }, [chooseCity]);

  useEffect(() => {
    markersRef.current.forEach(({ marker, button }, name) => {
      const current = city === name; button.classList.toggle('is-selected', current); button.setAttribute('aria-pressed', String(current)); marker.setZIndexOffset(current ? 500 : name === 'Canindé' ? 100 : 0);
      if (current) marker.openTooltip(); else marker.closeTooltip();
    });
    municipalityRef.current?.eachLayer(layer => layer.setStyle(selected && containsCity(layer.feature.geometry, selected) ? { ...baseStyle, color: '#be6346', fillColor: '#efbd9f', weight: 1.3 } : baseStyle));
  }, [city, selected, geometryVersion]);

  return <div className="region-map atlas-map">
    <header className="atlas-header"><div><span className="atlas-overline">NOSSA PRESENÇA</span><strong>Ceará, de perto.</strong></div><span className="atlas-count"><i />{cities.length} localidades</span></header>
    <div className="atlas-stage">
      <div className="atlas-picker"><MapPin size={15} /><label className="sr-only" htmlFor="map-city">Explore as localidades atendidas</label><select id="map-city" value={city} onChange={event => chooseCity(event.target.value)}><option value="">Explore nossa rede</option>{cities.map(item => <option key={item.name}>{item.name}</option>)}</select></div>
      <div ref={container} className="map-canvas atlas-canvas" role="region" aria-label="Mapa interativo das 18 localidades atendidas no Ceará" />
      <span className="atlas-compass" aria-hidden="true"><span>N</span><i /></span>
      <div className="atlas-controls"><button type="button" aria-label="Ver todo o Ceará" title="Ver todo o Ceará" onClick={() => chooseCity('')}><LocateFixed size={16} /></button><div><button type="button" aria-label="Aproximar mapa" onClick={() => mapRef.current?.zoomIn()}><Plus size={17} /></button><button type="button" aria-label="Afastar mapa" onClick={() => mapRef.current?.zoomOut()}><Minus size={17} /></button></div></div>
      <span className="atlas-geography">CEARÁ <i /> BRASIL</span>
      {status === 'loading' && <span className="atlas-loading" role="status">Desenhando nossa rede…</span>}
    </div>
    <p className="atlas-instructions">Arraste para navegar. Use a roda do mouse, o trackpad ou dois dedos para dar zoom.</p>
    <div className={`atlas-location ${selected ? 'has-selection' : ''}`} aria-live="polite"><span className="atlas-location-icon">{selected?.headquarters ? <Building2 size={19} strokeWidth={1.5} /> : <MapPin size={19} strokeWidth={1.5} />}</span><div><strong>{selected ? selected.name : 'Conexões que movem negócios.'}</strong><p>{selected ? selected.headquarters ? 'Nossa sede · O ponto de partida da 153.' : selected.detail || 'Tecnologia e automação mais perto do seu negócio.' : 'Selecione um ponto e conheça nossa presença no Ceará.'}</p></div>{selected && <button aria-label="Voltar à visão geral do Ceará" onClick={() => chooseCity('')}><ArrowUpRight size={17} /></button>}</div>
    <footer className="atlas-footer"><div><span><i className="legend-dot" />Nossa rede</span><span><i className="legend-hq" />Sede em Canindé</span></div><span>{status === 'error' ? 'Limites indisponíveis · localidades preservadas' : 'Limites: IBGE'}</span></footer>
  </div>;
}
