'use strict';

// Earnings map: one simple screen. Every job with a usable pickup position counts (all days, all times, all providers);
// there are no filters or tabs. No account/backend: totals are derived from existing local delivery records.
let disposeAreas = null;
function renderAreas(view) {
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const line = (label,value) => `<div class="line"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  const state = {range:'all',day:0,minutes:0,provider:'all',selected:null};
  let hintShown = false, hintTimer = null, userMoved = false, map = null, layers = null, observer = null, controller = null, disposed = false, located = null;
  const theme=matchMedia('(prefers-color-scheme: dark)'), themeChanged=()=>draw();
  theme.addEventListener('change',themeChanged);
  disposeAreas = () => { disposed = true; clearTimeout(hintTimer); theme.removeEventListener('change',themeChanged); controller?.abort(); observer?.disconnect(); map?.remove(); map = null; };
  view.innerHTML = `<div class="area-screen"><h2 class="area-title">Pickup areas · profit/hr</h2>
    <div class="area-map-shell"><div id="earnings-map" aria-label="Pickup area earnings map"></div><div class="area-map-actions" role="group" aria-label="Map controls"><button class="btn" id="area-zoom-in" aria-label="Zoom in">+</button><button class="btn" id="area-zoom-out" aria-label="Zoom out">−</button><button class="btn" id="area-locate" aria-label="Centre on me"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/></svg></button></div></div>
    <p class="muted small" id="area-map-status" role="status"></p>
    <p class="muted small" id="area-place-status" role="status"></p>
    <div class="area-legend" aria-label="Earnings colours"><span class="area-good">● ${money(store.settings.goodPerHour)}+/hr</span><span class="area-ok">● ${money(store.settings.okPerHour)}–${money(store.settings.goodPerHour)}/hr</span><span class="area-poor">● Below ${money(store.settings.okPerHour)}/hr</span><span class="area-zone-key"><i aria-hidden="true"></i> Your zone</span></div>
    <p class="muted small" id="area-empty" hidden>Circles appear here as you complete jobs. Dashed = early estimate (under ${EarningsAreas.FIRM_JOBS} jobs).</p>
    <div id="area-selection" aria-live="polite"></div>
    <div id="area-list"></div></div>`;
  const $area = selector => view.querySelector(selector);
  const status = message => {$area('#area-map-status').textContent = message;};
  const placeStatus = message => {$area('#area-place-status').textContent = message;};
  let current = null;
  const analyse = () => EarningsAreas.build(store.deliveries,store.places,[...store.shifts,...(store.active?[store.active]:[])],store.settings,state);
  function selectArea(id, focus = false) {
    state.selected = id;
    const area = current.areas.find(a=>a.id===id), host = $area('#area-selection');
    if (!area) {host.innerHTML='';return;}
    const target = area.target;
    host.innerHTML = `<section class="card area-detail"><div class="area-heading"><h2>${esc(area.name)}</h2><button class="btn link" id="area-close" aria-label="Close area details">Close</button></div>
      <div class="big">${money(area.hourly)}<span>/hr</span></div><p class="muted small">Estimated job profit · before tax${area.early?' · early estimate':''}</p>
      <p>${count(area.jobs.length,'job')} across ${count(area.shiftCount,'shift')}</p>
      ${line('Payments',money(area.gross))}${line('Estimated costs',money(area.costs))}${line('Recorded job time',duration(area.hours))}
      ${area.approximate?'<p class="muted small">Includes postcode-centre pickups; branches may be unconfirmed.</p>':''}
      <p class="small">Destination: <b>${esc(target.destinationName)}</b><br><span class="muted">${esc(target.destinationKind)}</span></p>
      <a class="btn primary icon" id="area-navigate" href="${directionsUrl(target.destination)}" target="_blank" rel="noopener noreferrer">${PIN_ICON} Navigate in Google Maps</a>
      <details class="area-records"><summary>View recorded jobs</summary>${deliveryHistory(area.jobs)}</details>
      <p class="muted small">Choose directions while safely parked.</p></section>`;
    $area('#area-close').onclick=()=>{state.selected=null;host.innerHTML='';};
    if (focus) {$area('#area-navigate').focus({preventScroll:true});host.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}
  }
  function draw() {
    if (!map) return;
    layers.clearLayers();
    const styles = getComputedStyle(document.documentElement);
    const colors = {good:styles.getPropertyValue('--pos').trim(),ok:styles.getPropertyValue('--warn').trim(),poor:styles.getPropertyValue('--neg').trim()};
    for (const area of current.areas) {
      const circle = L.circle([area.lat,area.lng],{radius:EarningsAreas.RADIUS,color:colors[area.grade],fillColor:colors[area.grade],fillOpacity:area.early?.18:.35,weight:2,dashArray:area.early?'6 6':null}).addTo(layers);
      circle.on('click',()=>selectArea(area.id,true));
      const node=document.createElement('button');node.type='button';node.className=`area-rate-marker area-${area.grade}`;node.textContent=money(area.hourly);if(area.early){const n=document.createElement('small');n.textContent=count(area.jobs.length,'job');node.append(n);}node.setAttribute('aria-label',`${area.name}: ${money(area.hourly)} per hour, ${area.jobs.length} jobs. Show area details`);node.onclick=()=>selectArea(area.id,true);
      L.marker([area.lat,area.lng],{keyboard:false,icon:L.divIcon({className:'area-marker-wrap',html:node,iconSize:[80,48],iconAnchor:[40,24]})}).addTo(layers);
    }
    fitAreas();
  }
  function fitAreas() {
    if(!map)return;
    if(current?.areas.length)map.fitBounds(L.latLngBounds(current.areas.map(a=>[a.lat,a.lng])).pad(.1),{maxZoom:14,padding:[28,36],animate:false});
    else if(!userMoved)map.fitBounds(L.latLngBounds(ZoneModel.DEFAULT),{padding:[12,12],animate:false}); // nothing to show yet: frame your zone until you move the map
  }
  function refresh() {
    current=analyse();
    // With no data yet, the hint shows for three seconds when the map opens, then goes away for good.
    const hint=$area('#area-empty');
    if(current.areas.length)hint.hidden=true;
    else if(!hintShown){hintShown=true;hint.hidden=false;hintTimer=setTimeout(()=>{hint.hidden=true;},3000);}
    // A text list of the same areas: the accessible alternative to the circles.
    $area('#area-list').innerHTML=current.areas.length?`<details class="card"><summary>Areas list · ${current.areas.length}</summary><div class="area-list-buttons">${current.areas.map(a=>`<button class="btn" data-select-area="${esc(a.id)}"><span>${esc(a.name)}</span><b>${money(a.hourly)}/hr</b></button>`).join('')}</div></details>`:'';
    view.querySelectorAll('[data-select-area]').forEach(b=>b.onclick=()=>selectArea(b.dataset.selectArea,true));
    selectArea(state.selected);draw();
  }
  // Jobs with a pickup postcode but no position are placed automatically (one Postcodes.io request, postcodes only),
  // so every job that can contribute does, without a button to press.
  async function placeByPostcode() {
    if (controller) return;
    const wanted = new Map();
    for (const d of store.deliveries) {
      if (EarningsAreas.pickup(d,store.places)) continue;
      const pc = EarningsAreas.postcode(d,store.places);
      if (pc) wanted.set(pc,(wanted.get(pc)||0)+1);
    }
    if (!wanted.size) return;
    controller = new AbortController();
    placeStatus('Placing recent pickups on the map…');
    const centres = await postcodeCentresBulk([...wanted.keys()].slice(0,100));
    controller = null;
    if (disposed) return;
    let saved = 0;
    const deliveries = store.deliveries.map(d => {
      if (EarningsAreas.pickup(d,store.places)) return d;
      const pc = EarningsAreas.postcode(d,store.places), point = pc && EarningsAreas.point(centres[pc]);
      if (!point) return d;
      saved++;
      return {...d,pickupLocation:{...point,source:'postcode',postcode:pc,resolvedAt:new Date().toISOString()}};
    });
    if (saved) { store.deliveries = deliveries; refresh(); }
    placeStatus(saved ? `${count(saved,'pickup')} placed from postcodes.` : 'Could not place some pickups yet. They will be tried again next time.');
  }
  if (globalThis.L) {
    const centre=EarningsAreas.point({lat:store.area.lat,lng:store.area.lon})||{lat:53.4808,lng:-2.2426};
    map=L.map($area('#earnings-map'),{zoomControl:false,attributionControl:true,scrollWheelZoom:false,keyboard:false,zoomAnimation:false,markerZoomAnimation:false}).setView([centre.lat,centre.lng],13);
    map.attributionControl.setPrefix(false);
    let loaded=0;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>'})
      .on('tileload',()=>{loaded++;if(!disposed)status('');}).on('tileerror',()=>{if(!disposed&&!loaded)status('Street map unavailable. Your area list is still available below.');}).addTo(map);
    // Your zone: a thick white outline (with a dark edge so it shows on the light map). Geographic coordinates, so it stays put as you pan and zoom.
    const zoneLine=(options)=>L.polygon(ZoneModel.DEFAULT,{fill:false,interactive:false,lineJoin:'round',...options}).addTo(map);
    zoneLine({color:'#0f1115',weight:9,opacity:.45,className:'area-zone-edge'});zoneLine({color:'#ffffff',weight:5,opacity:1,className:'area-zone-line'});
    map.on('dragstart',()=>{userMoved=true;});
    layers=L.layerGroup().addTo(map);observer=new ResizeObserver(()=>{map?.invalidateSize({pan:false});fitAreas();});observer.observe($area('#earnings-map'));
  } else status('Street map could not load. Your area list is available below.');
  $area('#area-zoom-in').onclick=()=>{userMoved=true;map?.zoomIn();};$area('#area-zoom-out').onclick=()=>{userMoved=true;map?.zoomOut();};
  $area('#area-locate').onclick=()=>{
    if(!navigator.geolocation)return status('Location is unavailable. You can still pan the map.');
    status('Finding your location…');$area('#area-locate').disabled=true;
    navigator.geolocation.getCurrentPosition(position=>{if(disposed)return;$area('#area-locate').disabled=false;const point=EarningsAreas.point({lat:position.coords.latitude,lng:position.coords.longitude});if(!point)return status('Location unavailable.');map?.setView([point.lat,point.lng],14);if(located)map?.removeLayer(located);if(map)located=L.circleMarker([point.lat,point.lng],{radius:6,color:'#1264c4',fillOpacity:1}).addTo(map);status(`Your position · estimated accuracy ±${Math.ceil(position.coords.accuracy)} m. Not saved.`);},()=>{if(disposed)return;$area('#area-locate').disabled=false;status('Location unavailable or permission blocked. You can still pan the map.');},{enableHighAccuracy:true,timeout:7000,maximumAge:30000});
  };
  refresh();
  placeByPostcode();
}
