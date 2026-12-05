(() => {
  const container = document.getElementById('ceara-map');
  if (!container || !window.L) return;

  const cities = [
    { name: 'Canindé', lat: -4.3503, lng: -39.3131, headquarters: true },
    { name: 'Fortaleza', lat: -3.7192, lng: -38.5431 },
    { name: 'Caucaia', lat: -3.7334, lng: -38.6451 },
    { name: 'Maranguape', lat: -3.8923, lng: -38.6835 },
    { name: 'Sobral', lat: -3.6839, lng: -40.3563 },
    { name: 'Santa Quitéria', lat: -4.3337, lng: -40.1545 },
    { name: 'São Gonçalo do Amarante', lat: -3.60722, lng: -38.96833 },
    { name: 'Pecém', lat: -3.5487, lng: -38.82773 },
    { name: 'Pindoretama', lat: -4.02652, lng: -38.30668 },
    { name: 'Paramoti', lat: -4.09645, lng: -39.23904 },
    { name: 'Cascavel', lat: -4.12967, lng: -38.2412 },
    { name: 'São Benedito', lat: -4.04844, lng: -40.8646 },
    { name: 'Caridade', lat: -4.23222, lng: -39.1925 },
    { name: 'Caiçara', lat: -4.3105, lng: -39.45155, detail: 'Distrito de Canindé' },
    { name: 'Carnaubal', lat: -4.1667, lng: -40.9428 },
    { name: 'Boa Viagem', lat: -5.2078, lng: -39.5411 },
    { name: 'Tianguá', lat: -3.7286, lng: -40.9914 },
    { name: 'Tauá', lat: -6.0031, lng: -40.2928 }
  ];

  const loadingState = container.querySelector('.map-load-state');
  const map = L.map(container, {
    zoomControl: false,
    attributionControl: false,
    scrollWheelZoom: false,
    doubleClickZoom: false,
    touchZoom: false,
    boxZoom: false,
    keyboard: false
  });

  map.createPane('municipalityDepth');
  const depthPane = map.getPane('municipalityDepth');
  depthPane.style.zIndex = 350;
  depthPane.style.transform = 'translate3d(0, 12px, 0)';
  depthPane.style.pointerEvents = 'none';

  map.fitBounds(L.latLngBounds(cities.map((city) => [city.lat, city.lng])), { padding: [42, 42], maxZoom: 7 });
  addCityMarkers();

  const ibgeBase = 'https://servicodados.ibge.gov.br/api/v3/malhas/estados/23';
  const municipalityUrl = `${ibgeBase}?intrarregiao=municipio&formato=application%2Fvnd.geo%2Bjson&qualidade=minima`;
  const stateUrl = `${ibgeBase}?formato=application%2Fvnd.geo%2Bjson&qualidade=minima`;
  const municipalityNamesUrl = 'https://servicodados.ibge.gov.br/api/v1/localidades/estados/23/municipios';
  const municipalityNames = new Map();

  function readFeatureName(feature) {
    const properties = feature && feature.properties ? feature.properties : {};
    const code = properties.codarea || feature?.id;
    return properties.name || properties.nome || properties.NM_MUN || properties.NOME || municipalityNames.get(String(code)) || 'Município do Ceará';
  }

  function addCityMarkers() {
    cities.forEach((city) => {
      const marker = L.circleMarker([city.lat, city.lng], {
        radius: city.headquarters ? 8 : 6,
        color: city.headquarters ? '#FF0000' : '#FFFFFF',
        weight: city.headquarters ? 3 : 2,
        fillColor: '#FF0000',
        fillOpacity: 1,
        bubblingMouseEvents: false,
        pane: 'markerPane'
      }).addTo(map);

      marker.bindTooltip(city.name, {
        direction: 'top',
        offset: [0, city.headquarters ? -8 : -6],
        className: 'app153-map-label'
      });

      const popup = document.createElement('div');
      const name = document.createElement('strong');
      const detail = document.createElement('span');
      name.textContent = city.name;
      detail.textContent = city.headquarters ? 'Sede da APP153' : city.detail || 'Área de atuação da APP153';
      popup.append(name, detail);
      marker.bindPopup(popup, { closeButton: false, offset: [0, -4] });
    });
  }

  Promise.all([fetch(municipalityUrl), fetch(stateUrl), fetch(municipalityNamesUrl).catch(() => null)])
    .then((responses) => {
      if (!responses[0].ok || !responses[1].ok) throw new Error('Malha municipal indisponível');
      return Promise.all([
        responses[0].json(),
        responses[1].json(),
        responses[2]?.ok ? responses[2].json().catch(() => []) : []
      ]);
    })
    .then(([municipalities, state, municipalityNamesData]) => {
      if (!municipalities.features || !state.features || !municipalities.features.length || !state.features.length) {
        throw new Error('A resposta do IBGE não contém as geometrias esperadas');
      }

      municipalityNamesData.forEach((municipality) => {
        municipalityNames.set(String(municipality.id), municipality.nome);
      });

      L.geoJSON(municipalities, {
        pane: 'municipalityDepth',
        interactive: false,
        style: {
          color: '#000000',
          weight: 0.6,
          opacity: 0.95,
          fillColor: '#d2d2d2',
          fillOpacity: 1,
          lineJoin: 'round'
        }
      }).addTo(map);

      const municipalityLayer = L.geoJSON(municipalities, {
        style: {
          color: '#000000',
          weight: 0.5,
          opacity: 1,
          fillColor: '#eceaeb',
          fillOpacity: 1,
          lineJoin: 'round',
          className: 'ceara-municipality'
        },
        onEachFeature(feature, layer) {
          layer.bindTooltip(readFeatureName(feature), {
            sticky: true,
            className: 'municipality-map-label'
          });
        }
      }).addTo(map);

      const stateLayer = L.geoJSON(state, {
        interactive: false,
        style: {
          color: '#000000',
          weight: 1.3,
          opacity: 1,
          fillOpacity: 0
        }
      }).addTo(map);

      map.fitBounds(stateLayer.getBounds(), { padding: [42, 42], maxZoom: 7 });
      if (loadingState) loadingState.remove();
      window.setTimeout(() => map.invalidateSize({ pan: false }), 80);
    })
    .catch((error) => {
      console.error('Não foi possível carregar os limites municipais do Ceará.', error);
      if (loadingState) {
        loadingState.textContent = 'Limites municipais indisponíveis. Os pontos das cidades continuam no mapa.';
        loadingState.classList.add('is-error');
        window.setTimeout(() => loadingState.remove(), 4800);
      }
    });

  window.addEventListener('resize', () => map.invalidateSize({ pan: false }), { passive: true });
})();
