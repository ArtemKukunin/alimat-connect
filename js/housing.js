/* ALIMAT Connect — мешкання (хостели, кімнати, проживання) і фірмовий транспорт (зупинки, розклад).
   Карти: посилання Google Maps (без ключа), пошук адреси — OpenStreetMap Nominatim (без ключа).
   Права перевіряє база: змінюють кадри / координатор / адмін проєкту, бачить ще керівник проєкту, працівник — лише своє. */
(function () {
  const AL = window.AL;
  const U = () => AL.ui;
  AL.can.housing = me => ['hr', 'coordinator', 'admin_project', 'director', 'manager', 'owner', ...AL.GLOBAL].includes(me.role) && AL.blockOf(me) !== 'full';
  AL.can.housingEdit = (me, pid) => AL.blockOf(me) === 'none' && (AL.GLOBAL.includes(me.role) || (['hr', 'coordinator', 'admin_project'].includes(me.role) && AL.myProjects(me).includes(pid)));

  // ---------- карти ----------
  const pt = o => (o && o.lat != null && o.lng != null) ? `${o.lat},${o.lng}` : null;
  const mapUrl = o => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(pt(o) || o.address || '');
  const routeUrl = (o, mode) => 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(pt(o) || o.address || '') + '&travelmode=' + (mode || 'walking');
  function dist(a, b) {
    if (!a || !b || a.lat == null || b.lat == null) return null;
    const R = 6371000, r = x => x * Math.PI / 180;
    const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const addMin = (hhmm, m) => { if (!hhmm) return ''; const [h, mi] = hhmm.split(':').map(Number); const x = (h * 60 + mi + (Number(m) || 0)) % 1440; return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
  const place = o => pt(o) || o.address || '';
  function routeMapUrl(r) {
    const pts = (r.stops || []).map(place).filter(Boolean);
    const dest = place({ lat: r.dest_lat, lng: r.dest_lng, address: r.dest_address }) || pts[pts.length - 1];
    if (!pts.length || !dest) return null;
    const origin = pts[0], mid = (dest === pts[pts.length - 1] ? pts.slice(1, -1) : pts.slice(1)).slice(0, 9);
    return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + encodeURIComponent(origin) + '&destination=' + encodeURIComponent(dest) + (mid.length ? '&waypoints=' + encodeURIComponent(mid.join('|')) : '');
  }
  const fmtDist = m => m == null ? '' : m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km';
  async function geocode(q) {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=pl&accept-language=pl&q=' + encodeURIComponent(q));
    if (!r.ok) throw new Error('geocode');
    return (await r.json()).map(x => ({ address: x.display_name, lat: Number(x.lat), lng: Number(x.lon) }));
  }
  function parseCoords(s) {
    s = String(s || '');
    const m = s.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || s.match(/^\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*$/);
    return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
  }
  function mapBtns(o, route) {
    const { t, icon } = U();
    if (!o || (!o.address && o.lat == null)) return '';
    return `<div class="map-btns"><a class="btn small" href="${mapUrl(o)}" target="_blank" rel="noopener">${icon('pin')}${t('map_open')}</a>
      ${route ? `<a class="btn small primary" href="${routeUrl(o, route)}" target="_blank" rel="noopener">${icon('flag')}${t('map_route')}</a>` : ''}</div>`;
  }

  // Поле адреси з пошуком на карті: повертає { get(): {address, lat, lng} }
  function locField(box, init) {
    const { t, esc, icon, toast } = U();
    let cur = { address: init && init.address || '', lat: init ? init.lat : null, lng: init ? init.lng : null };
    box.innerHTML = `<div class="loc"><div class="loc-row"><input class="loc-in" value="${esc(cur.address)}" placeholder="${t('addr_ph')}" aria-label="${t('address')}">
      <button type="button" class="btn small loc-go">${icon('search')}${t('addr_find')}</button></div>
      <div class="loc-res"></div><small class="muted loc-pt"></small></div>`;
    const inp = box.querySelector('.loc-in'), res = box.querySelector('.loc-res'), ptEl = box.querySelector('.loc-pt');
    const showPt = () => { ptEl.innerHTML = cur.lat != null ? `${t('addr_point')}: ${cur.lat.toFixed(5)}, ${cur.lng.toFixed(5)} · <a href="${mapUrl(cur)}" target="_blank" rel="noopener">${t('map_check')}</a>` : t('addr_no_point'); };
    showPt();
    inp.oninput = () => { const c = parseCoords(inp.value); if (c) { cur = { ...cur, ...c }; showPt(); } else if (cur.address !== inp.value) { cur = { address: inp.value, lat: null, lng: null }; showPt(); } cur.address = inp.value; };
    box.querySelector('.loc-go').onclick = async () => {
      const q = inp.value.trim(); if (q.length < 4) return;
      const c = parseCoords(q); if (c) { cur = { address: cur.address || q, ...c }; showPt(); return; }
      res.innerHTML = '<div class="loading"></div>';
      try {
        const list = await geocode(q);
        res.innerHTML = list.length ? list.map((x, i) => `<button type="button" class="row loc-pick" data-i="${i}">${icon('pin', 'sm')}<span class="grow">${esc(x.address)}</span></button>`).join('') + `<small class="muted">© OpenStreetMap</small>` : `<p class="muted small">${t('addr_not_found')}</p>`;
        res.querySelectorAll('.loc-pick').forEach(b => b.onclick = () => { const x = list[Number(b.dataset.i)]; cur = { address: inp.value.trim() || x.address, lat: x.lat, lng: x.lng }; res.innerHTML = ''; showPt(); });
      } catch (e) { res.innerHTML = ''; toast(t('addr_error'), 'bad'); }
    };
    return { get: () => ({ address: inp.value.trim(), lat: cur.lat, lng: cur.lng }) };
  }

  // ---------- екран «Мешкання і транспорт» ----------
  const today = () => new Date().toISOString().slice(0, 10);
  const liveAt = (s, d) => s.date_from <= d && (!s.date_to || s.date_to >= d);

  async function renderHousing(v) {
    const { ST, t, esc, icon, header, bindBack, render, $$, targetProjects, fDate, openSheet, closeSheet, guard, toast } = U();
    const me = ST.me;
    const projs = me.role === 'manager' ? ST.struct.projects.filter(p => p.id === me.project_id) : targetProjects(me).filter(p => p.kind !== 'office');
    if (!projs.find(p => p.id === ST.hP)) ST.hP = (projs.find(p => p.id === me.project_id) || projs[0] || {}).id;
    const pid = ST.hP;
    if (!pid) { v.innerHTML = `${header(t('menu_housing'), null, true)}<div class="empty">${t('no_projects')}</div>`; bindBack(v, 'more'); return; }
    const d = await ST.api.housingOverview(pid);
    const can = d.can_edit, seg = ['hostels', 'stops', 'own'].includes(ST.hSeg) ? ST.hSeg : 'hostels';
    const day = ST.hDate || today();
    const totalBeds = d.hostels.reduce((n, h) => n + h.rooms.reduce((k, r) => k + r.beds, 0), 0);
    const usedBeds = d.hostels.reduce((n, h) => n + h.stays.filter(s => s.room_id && liveAt(s, day)).length, 0);
    v.innerHTML = `${header(t('menu_housing'), t('menu_housing_sub'), true)}
      <div class="searchbar"><select id="hp" aria-label="${t('project')}">${projs.map(p => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
      <div class="kpis"><div class="kpi"><small>${t('beds_free')}</small><b>${totalBeds - usedBeds}</b><span>${t('beds_of', { n: totalBeds })} · ${esc(fDate(day))}</span></div>
        <div class="kpi"><small>${t('no_housing')}</small><b>${d.no_housing}</b><span>${t('no_housing_sub')}</span></div>
        <div class="kpi"><small>${t('no_stop')}</small><b>${d.no_stop}</b><span>${t('no_stop_sub')}</span></div></div>
      <div class="seg">${['hostels', 'stops', 'own'].map(s => `<button class="${seg === s ? 'on' : ''}" data-hs="${s}">${t('hseg_' + s)}</button>`).join('')}</div>
      <div id="h-body"></div>`;
    bindBack(v, 'more');
    v.querySelector('#hp').onchange = e => { ST.hP = e.target.value; render(); };
    $$('[data-hs]', v).forEach(b => b.onclick = () => { ST.hSeg = b.dataset.hs; render(); });
    const body = v.querySelector('#h-body');
    const ctx = { pid, d, can, render };

    const tr = seg === 'stops' ? await ST.api.transportOverview(pid).catch(() => ({ can_edit: false, routes: [] })) : null;
    if (seg === 'hostels') {
      body.innerHTML = `<div class="searchbar"><label class="muted small" for="hd">${t('beds_on_date')}</label><input id="hd" type="date" value="${day}"></div>
        ${d.hostels.map(h => {
          const beds = h.rooms.reduce((k, r) => k + r.beds, 0);
          const live = h.stays.filter(s => liveAt(s, day));
          const planned = h.stays.filter(s => s.date_from > today());
          const leaving = h.stays.filter(s => s.date_to && s.date_to >= today() && s.date_to <= addDays(today(), 7));
          return `<div class="card hostel"><div class="dep-head"><span class="grow"><b>${esc(h.name)}</b><small>${esc(h.address)}</small>${h.contact ? `<small>${icon('phone', 'sm')}${esc(h.contact)}</small>` : ''}</span>
              <span class="pill ${beds - live.filter(s => s.room_id).length > 0 ? 'green' : 'amber'}">${t('beds_free_n', { n: beds - live.filter(s => s.room_id).length, total: beds })}</span>
              ${can ? `<button class="iconbtn sm" data-eh="${h.id}" aria-label="${t('edit')}">${icon('edit')}</button>` : ''}</div>
            ${mapBtns(h)}
            ${h.rooms.map(r => { const inR = live.filter(s => s.room_id === r.id); return `<div class="g-row room"><span class="gk">${esc(r.name)}</span>
              <span class="grow">${inR.map(s => `<button class="link who" data-person="${s.user_id}">${esc(s.name)}</button>${s.date_to ? ` <small>${t('until', { date: fDate(s.date_to) })}</small>` : ''}`).join(', ') || `<small class="muted">${t('room_empty')}</small>`}</span>
              <span class="pill ${inR.length < r.beds ? 'green' : ''}">${inR.length}/${r.beds}</span>
              ${can ? `<button class="iconbtn sm" data-er="${r.id}" data-h="${h.id}" aria-label="${t('edit')}">${icon('edit')}</button>${inR.length < r.beds ? `<button class="iconbtn sm" data-settle="${r.id}" data-h="${h.id}" aria-label="${t('settle')}">${icon('plus')}</button>` : ''}` : ''}</div>`; }).join('') || `<p class="muted small">${t('no_rooms')}</p>`}
            ${live.filter(s => !s.room_id).length ? `<p class="small">${t('no_room_assigned')}: ${live.filter(s => !s.room_id).map(s => esc(s.name)).join(', ')}</p>` : ''}
            ${planned.length ? `<p class="small"><b>${t('planned_in')}:</b> ${planned.map(s => `${esc(s.name)} (${esc(fDate(s.date_from))})`).join(', ')}</p>` : ''}
            ${leaving.length ? `<p class="small"><b>${t('leaving_7')}:</b> ${leaving.map(s => `${esc(s.name)} (${esc(fDate(s.date_to))})`).join(', ')}</p>` : ''}
            ${can ? `<button class="btn small ghost" data-nr="${h.id}">${icon('plus')}${t('add_room')}</button>` : ''}</div>`;
        }).join('') || `<div class="empty">${t('no_hostels')}</div>`}
        ${can ? `<button class="btn wide" id="nh">${icon('plus')}${t('add_hostel')}</button>` : ''}`;
      body.querySelector('#hd').onchange = e => { ST.hDate = e.target.value; ST.keepScroll = true; render(); };
      const nh = body.querySelector('#nh'); if (nh) nh.onclick = () => editHostel(ctx, { project_ids: [pid] });
      $$('[data-eh]', body).forEach(b => b.onclick = () => editHostel(ctx, d.hostels.find(h => h.id === b.dataset.eh)));
      $$('[data-nr]', body).forEach(b => b.onclick = () => editRoom(ctx, { hostel_id: b.dataset.nr, beds: 4 }));
      $$('[data-er]', body).forEach(b => b.onclick = () => { const h = d.hostels.find(x => x.id === b.dataset.h); editRoom(ctx, { ...h.rooms.find(r => r.id === b.dataset.er), hostel_id: h.id }); });
      $$('[data-settle]', body).forEach(b => b.onclick = () => settleForm(ctx, { hostel_id: b.dataset.h, room_id: b.dataset.settle }));
      $$('[data-person]', body).forEach(b => b.onclick = () => openPersonHousing(ctx, b.dataset.person));
    } else if (seg === 'stops') {
      const canT = tr.can_edit; ctx.canT = canT;
      body.innerHTML = `<h2 class="sec">${t('routes')}</h2>
        ${tr.routes.map(r => routeCard(r, canT)).join('') || `<div class="empty">${t('no_routes')}</div>`}
        ${canT ? `<button class="btn wide" id="nrt">${icon('plus')}${t('add_route')}</button>` : ''}
        <h2 class="sec">${t('stops')}</h2>
        <div class="card calm"><h3>${icon('search')}${t('nearest_title')}</h3><div id="near-loc"></div>
          <div class="actions"><button class="btn small primary" id="near-go">${t('nearest_find')}</button><button class="btn small" id="near-me">${icon('pin')}${t('nearest_me')}</button></div><div id="near-res"></div></div>
        ${d.stops.map(s => `<div class="card stop"><div class="dep-head"><span class="grow"><b>${esc(s.name)}</b><small>${esc(s.address || '')}</small></span>
            <span class="pill">${icon('people', 'sm')}${s.riders}</span>${canT ? `<button class="iconbtn sm" data-es="${s.id}" aria-label="${t('edit')}">${icon('edit')}</button>` : ''}</div>
          ${(s.departures || []).length ? `<div class="chips">${s.departures.map(x => `<span class="chip static">${icon('clock', 'sm')}${esc(x.time)} · ${esc(x.label || '')}</span>`).join('')}</div>` : ''}
          ${s.note ? `<p class="small muted">${esc(s.note)}</p>` : ''}${mapBtns(s)}</div>`).join('') || `<div class="empty">${t('no_stops')}</div>`}
        ${canT ? `<button class="btn wide" id="ns">${icon('plus')}${t('add_stop')}</button>` : ''}`;
      const near = locField(body.querySelector('#near-loc'), null);
      const showNear = from => {
        const list = d.stops.map(s => ({ s, m: dist(from, s) })).filter(x => x.m != null).sort((a, b) => a.m - b.m).slice(0, 3);
        body.querySelector('#near-res').innerHTML = list.length ? `<div class="list">${list.map(x => `<div class="row"><span class="grow"><b>${esc(x.s.name)}</b><small>${esc(fmtDist(x.m))} ${t('in_straight_line')}</small></span>
          <a class="btn small" href="https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${x.s.lat},${x.s.lng}&travelmode=walking" target="_blank" rel="noopener">${t('map_route')}</a></div>`).join('')}</div>` : `<p class="muted small">${t('nearest_none')}</p>`;
      };
      body.querySelector('#near-go').onclick = () => { const p = near.get(); if (p.lat == null) return toast(t('addr_pick_first'), 'bad'); showNear(p); };
      body.querySelector('#near-me').onclick = () => navigator.geolocation ? navigator.geolocation.getCurrentPosition(pos => showNear({ lat: pos.coords.latitude, lng: pos.coords.longitude }), () => toast(t('geo_denied'), 'bad'), { enableHighAccuracy: true, timeout: 10000 }) : toast(t('geo_denied'), 'bad');
      const nrt = body.querySelector('#nrt'); if (nrt) nrt.onclick = () => editRoute(ctx, { project_id: pid, stops: [], runs: [{ label: 'Zmiana 1', start: '05:00' }] });
      $$('[data-ert]', body).forEach(b => b.onclick = () => editRoute(ctx, tr.routes.find(r => r.id === b.dataset.ert)));
      const ns = body.querySelector('#ns'); if (ns) ns.onclick = () => editStop(ctx, { project_id: pid, departures: [] });
      $$('[data-es]', body).forEach(b => b.onclick = () => editStop(ctx, d.stops.find(s => s.id === b.dataset.es)));
    } else {
      body.innerHTML = `<p class="muted small">${t('own_hint')}</p><div class="list">${d.own.map(o => `<div class="row"><span class="grow"><button class="link who" data-person="${o.user_id}"><b>${esc(o.name)}</b></button><small>${esc(o.address || '')}</small></span>
        <a class="btn small" href="${mapUrl(o)}" target="_blank" rel="noopener">${icon('pin')}${t('map_open')}</a></div>`).join('') || `<div class="empty">${t('own_none')}</div>`}</div>`;
      $$('[data-person]', body).forEach(b => b.onclick = () => openPersonHousing(ctx, b.dataset.person));
    }
  }
  function addDays(d, n) { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); }

  function routeCard(r, canEdit) {
    const { t, esc, icon } = U();
    const runs = r.runs || [], url = routeMapUrl(r);
    return `<div class="card route"><div class="dep-head"><span class="grow"><b>${esc(r.name)}</b><small>${esc([r.vehicle, r.driver ? t('driver_is', { name: r.driver.name }) : ''].filter(Boolean).join(' · '))}</small></span>
        ${canEdit ? `<button class="iconbtn sm" data-ert="${r.id}" aria-label="${t('edit')}">${icon('edit')}</button>` : ''}</div>
      ${r.driver && r.driver.phone ? `<a class="small" href="tel:${esc(r.driver.phone.replace(/\s+/g, ''))}">${icon('phone', 'sm')}${esc(r.driver.phone)}</a>` : ''}
      <div class="tbl-wrap"><table class="tbl route-tbl"><thead><tr><th>${t('stop')}</th>${runs.map(x => `<th>${esc(x.label || '')}</th>`).join('')}</tr></thead><tbody>
        ${(r.stops || []).map(st => `<tr><td><b>${esc(st.name)}</b>${st.riders ? `<br><small>${st.riders.length} ${t('riders_short')}</small>` : ''}</td>${runs.map(x => `<td class="mono">${esc(addMin(x.start, st.offset))}</td>`).join('')}</tr>`).join('')}
        ${r.dest_name || r.dest_address ? `<tr class="dest"><td><b>${icon('flag', 'sm')}${esc(r.dest_name || t('workplace_dest'))}</b></td>${runs.map(x => `<td class="mono">${esc(addMin(x.start, r.dest_offset))}</td>`).join('')}</tr>` : ''}
      </tbody></table></div>
      ${r.note ? `<p class="small muted">${esc(r.note)}</p>` : ''}
      ${url ? `<div class="map-btns"><a class="btn small" href="${url}" target="_blank" rel="noopener">${icon('pin')}${t('route_on_map')}</a></div>` : ''}</div>`;
  }

  async function editRoute(ctx, r) {
    const { ST, t, esc, icon, openSheet, closeSheet, guard, toast } = U();
    const stops = ctx.d.stops;
    const users = (await ST.api.users().catch(() => [])).filter(u => u.project_id === ctx.pid || u.work_function === 'transport');
    let order = (r.stops || []).map(x => ({ stop_id: x.stop_id, offset: x.offset || 0 }));
    const runRow = (x = {}) => `<div class="dep-line run"><input class="rl" value="${esc(x.label || '')}" placeholder="${t('dep_label_ph')}" aria-label="${t('dep_label')}"><input class="rs" type="time" value="${esc(x.start || '')}" aria-label="${t('run_start')}"></div>`;
    openSheet(`<h2>${r.id ? esc(r.name) : t('add_route')}</h2><form id="f-rt" class="form">
      <label for="rtn">${t('name')}</label><input id="rtn" required value="${esc(r.name || '')}" placeholder="${t('route_ph')}">
      <div class="two"><div><label for="rtv">${t('vehicle')}</label><input id="rtv" value="${esc(r.vehicle || '')}" placeholder="${t('vehicle_ph')}"></div>
      <div><label for="rtd">${t('driver')}</label><select id="rtd"><option value="">—</option>${users.sort((a, b) => (b.work_function === 'transport') - (a.work_function === 'transport') || a.full_name.localeCompare(b.full_name)).map(u => `<option value="${u.id}" ${u.id === r.driver_id ? 'selected' : ''}>${esc(u.full_name)}${u.work_function === 'transport' ? ' 🚐' : ''}</option>`).join('')}</select></div></div>
      <label>${t('route_runs')}</label><p class="muted small">${t('route_runs_hint')}</p><div id="rtr">${(r.runs || []).map(runRow).join('') || runRow()}</div>
      <button type="button" class="btn small ghost" id="rtr-add">${icon('plus')}${t('add_run')}</button>
      <label>${t('route_stops')}</label><p class="muted small">${t('route_stops_hint')}</p><div id="rto" class="list"></div>
      <div class="loc-row"><select id="rta"><option value="">${t('route_add_stop')}</option>${stops.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
      <label for="rtdn">${t('route_dest')}</label><input id="rtdn" value="${esc(r.dest_name || '')}" placeholder="${t('route_dest_ph')}">
      <div id="rtdl"></div>
      <label for="rtdo">${t('route_dest_offset')}</label><input id="rtdo" type="number" min="0" max="600" value="${r.dest_offset || 0}">
      <label for="rtno">${t('note')}</label><input id="rtno" value="${esc(r.note || '')}">
      ${r.id ? `<label class="switch"><input type="checkbox" id="rtact" checked><span>${t('active')}</span></label>` : ''}
      <button class="btn primary">${t('save')}</button></form>`, el => {
      const $ = q => el.querySelector(q);
      const dest = locField($('#rtdl'), { address: r.dest_address || '', lat: r.dest_lat, lng: r.dest_lng });
      const drawStops = () => {
        $('#rto').innerHTML = order.map((x, i) => { const s = stops.find(y => y.id === x.stop_id) || { name: '?' }; return `<div class="row rstop"><b class="num">${i + 1}</b><span class="grow">${esc(s.name)}</span>
          <input class="off" type="number" min="0" max="600" value="${x.offset}" data-i="${i}" aria-label="${t('minutes_from_first')}" title="${t('minutes_from_first')}"><small>${t('min')}</small>
          <button type="button" class="iconbtn sm" data-up="${i}" aria-label="↑">↑</button><button type="button" class="iconbtn sm" data-rm="${i}" aria-label="${t('remove')}">×</button></div>`; }).join('') || `<p class="muted small">${t('route_no_stops')}</p>`;
        el.querySelectorAll('.off').forEach(inp => inp.oninput = () => { order[Number(inp.dataset.i)].offset = Number(inp.value) || 0; });
        el.querySelectorAll('[data-up]').forEach(b => b.onclick = () => { const i = Number(b.dataset.up); if (i > 0) { [order[i - 1], order[i]] = [order[i], order[i - 1]]; drawStops(); } });
        el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { order.splice(Number(b.dataset.rm), 1); drawStops(); });
      };
      drawStops();
      $('#rta').onchange = e => { const id = e.target.value; if (id && !order.find(x => x.stop_id === id)) { const last = order.length ? order[order.length - 1].offset : -5; order.push({ stop_id: id, offset: last + 5 }); drawStops(); } e.target.value = ''; };
      $('#rtr-add').onclick = () => $('#rtr').insertAdjacentHTML('beforeend', runRow());
      $('#f-rt').onsubmit = async e => {
        e.preventDefault(); const dl = dest.get();
        const runs = [...el.querySelectorAll('.run')].map(x => ({ label: x.querySelector('.rl').value.trim(), start: x.querySelector('.rs').value })).filter(x => x.start);
        const ok = await guard(() => ST.api.saveRoute({ id: r.id, project_id: r.project_id || ctx.pid, name: $('#rtn').value, vehicle: $('#rtv').value, driver_id: $('#rtd').value,
          dest_name: $('#rtdn').value, dest_address: dl.address, dest_lat: dl.lat, dest_lng: dl.lng, dest_offset: $('#rtdo').value, stops: order, runs, note: $('#rtno').value,
          active: $('#rtact') ? $('#rtact').checked : true }));
        if (ok) { closeSheet(); toast(t('saved'), 'good'); ctx.render(); }
      };
    });
  }

  function editHostel(ctx, h) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast, targetProjects } = U();
    const projs = targetProjects(ST.me).filter(p => AL.can.housingEdit(ST.me, p.id) && p.kind !== 'office');
    openSheet(`<h2>${h.id ? esc(h.name) : t('add_hostel')}</h2><form id="f-h" class="form">
      <label for="hn">${t('name')}</label><input id="hn" required value="${esc(h.name || '')}" placeholder="${t('hostel_ph')}">
      <label>${t('address')}</label><div id="hl"></div>
      <label>${t('hostel_projects')}</label><div class="chips">${projs.map(p => `<label class="chip"><input type="checkbox" value="${p.id}" class="hpj" ${(h.project_ids || []).includes(p.id) ? 'checked' : ''}> ${esc(p.name)}</label>`).join('')}</div>
      <label for="hc">${t('hostel_contact')}</label><input id="hc" value="${esc(h.contact || '')}" placeholder="${t('hostel_contact_ph')}">
      <label for="hno">${t('note')}</label><input id="hno" value="${esc(h.note || '')}">
      ${h.id ? `<label class="switch"><input type="checkbox" id="hact" ${h.active === false ? '' : 'checked'}><span>${t('active')}</span></label>` : ''}
      <button class="btn primary">${t('save')}</button></form>`, el => {
      const loc = locField(el.querySelector('#hl'), h);
      el.querySelector('#f-h').onsubmit = async e => {
        e.preventDefault(); const l = loc.get();
        const ids = [...el.querySelectorAll('.hpj:checked')].map(x => x.value);
        if (!ids.length) return toast(t('hostel_pick_project'), 'bad');
        const ok = await guard(() => ST.api.saveHostel({ id: h.id, name: el.querySelector('#hn').value, address: l.address, lat: l.lat, lng: l.lng, project_ids: ids, contact: el.querySelector('#hc').value, note: el.querySelector('#hno').value, active: el.querySelector('#hact') ? el.querySelector('#hact').checked : true }));
        if (ok) { closeSheet(); toast(t('saved'), 'good'); ctx.render(); }
      };
    });
  }
  function editRoom(ctx, r) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast } = U();
    openSheet(`<h2>${r.id ? esc(r.name) : t('add_room')}</h2><form id="f-r" class="form">
      <div class="two"><div><label for="rn">${t('name')}</label><input id="rn" required value="${esc(r.name || '')}" placeholder="${t('room_ph')}"></div>
      <div><label for="rb">${t('beds')}</label><input id="rb" type="number" min="1" max="50" required value="${r.beds || 4}"></div></div>
      ${r.id ? `<label class="switch"><input type="checkbox" id="ract" checked><span>${t('active')}</span></label>` : ''}
      <button class="btn primary">${t('save')}</button></form>`, el => {
      el.querySelector('#f-r').onsubmit = async e => {
        e.preventDefault();
        const ok = await guard(() => ST.api.saveRoom({ id: r.id, hostel_id: r.hostel_id, name: el.querySelector('#rn').value, beds: el.querySelector('#rb').value, sort: r.sort, active: el.querySelector('#ract') ? el.querySelector('#ract').checked : true }));
        if (ok) { closeSheet(); toast(t('saved'), 'good'); ctx.render(); }
      };
    });
  }
  function editStop(ctx, s) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast, icon } = U();
    const dep = (x = {}) => `<div class="dep-line two"><input class="dl" value="${esc(x.label || '')}" placeholder="${t('dep_label_ph')}" aria-label="${t('dep_label')}"><input class="dt" type="time" value="${esc(x.time || '')}" aria-label="${t('dep_time')}"></div>`;
    openSheet(`<h2>${s.id ? esc(s.name) : t('add_stop')}</h2><form id="f-s" class="form">
      <label for="sn">${t('name')}</label><input id="sn" required value="${esc(s.name || '')}" placeholder="${t('stop_ph')}">
      <label>${t('address')}</label><div id="sl"></div>
      <label>${t('departures')}</label><div id="sd">${(s.departures || []).map(dep).join('') || dep()}</div>
      <button type="button" class="btn small ghost" id="sd-add">${icon('plus')}${t('add_departure')}</button>
      <label for="sno">${t('note')}</label><input id="sno" value="${esc(s.note || '')}" placeholder="${t('stop_note_ph')}">
      ${s.id ? `<label class="switch"><input type="checkbox" id="sact" checked><span>${t('active')}</span></label>` : ''}
      <button class="btn primary">${t('save')}</button></form>`, el => {
      const loc = locField(el.querySelector('#sl'), s);
      el.querySelector('#sd-add').onclick = () => el.querySelector('#sd').insertAdjacentHTML('beforeend', dep());
      el.querySelector('#f-s').onsubmit = async e => {
        e.preventDefault(); const l = loc.get();
        const departures = [...el.querySelectorAll('.dep-line')].map(x => ({ label: x.querySelector('.dl').value.trim(), time: x.querySelector('.dt').value })).filter(x => x.time);
        const ok = await guard(() => ST.api.saveStop({ id: s.id, project_id: s.project_id, name: el.querySelector('#sn').value, address: l.address, lat: l.lat, lng: l.lng, departures, note: el.querySelector('#sno').value, sort: s.sort, active: el.querySelector('#sact') ? el.querySelector('#sact').checked : true }));
        if (ok) { closeSheet(); toast(t('saved'), 'good'); ctx.render(); }
      };
    });
  }

  // Заселення: вибір людини (спершу ті, хто без житла)
  async function settleForm(ctx, o) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast, initials } = U();
    const users = (await ST.api.users()).filter(u => u.project_id === ctx.pid && ['worker', 'leader', 'manager'].includes(u.role)).sort((a, b) => a.full_name.localeCompare(b.full_name));
    const h = ctx.d.hostels.find(x => x.id === o.hostel_id), room = h.rooms.find(r => r.id === o.room_id);
    const housed = new Set(ctx.d.hostels.flatMap(x => x.stays.filter(s => liveAt(s, today())).map(s => s.user_id)).concat(ctx.d.own.map(x => x.user_id)));
    let q = '';
    openSheet(`<h2>${t('settle')}: ${esc(h.name)} · ${esc(room.name)}</h2>
      <div class="two"><div><label for="sf">${t('date_from')}</label><input id="sf" type="date" value="${today()}"></div><div><label for="st">${t('date_to_opt')}</label><input id="st" type="date"></div></div>
      <p class="muted small">${t('settle_hint')}</p>
      <input id="sq" type="search" placeholder="${t('search_name_id')}" aria-label="${t('search_name_id')}"><div class="list" id="sl2"></div>`, el => {
      const draw = () => {
        const list = users.filter(u => !q || u.full_name.toLowerCase().includes(q) || (u.employee_no || '').toLowerCase().includes(q))
          .sort((a, b) => (housed.has(a.id) - housed.has(b.id)) || a.full_name.localeCompare(b.full_name)).slice(0, 40);
        el.querySelector('#sl2').innerHTML = list.map(u => `<button class="row" data-u="${u.id}"><span class="av">${esc(initials(u.full_name))}</span><span class="grow"><b>${esc(u.full_name)}</b><small>${housed.has(u.id) ? t('has_housing') : t('no_housing_one')}${u.employee_no ? ' · ID ' + esc(u.employee_no) : ''}</small></span></button>`).join('') || `<div class="empty">${t('nobody')}</div>`;
        el.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => {
          const ok = await guard(() => ST.api.setResidence({ user_id: b.dataset.u, hostel_id: h.id, room_id: room.id, date_from: el.querySelector('#sf').value, date_to: el.querySelector('#st').value }));
          if (ok) { closeSheet(); toast(t('settled'), 'good'); ctx.render(); }
        });
      };
      el.querySelector('#sq').oninput = e => { q = e.target.value.toLowerCase().trim(); draw(); };
      draw();
    });
  }

  async function openPersonHousing(ctx, uid) {
    const { ST, t, esc, openSheet } = U();
    const users = await ST.api.users();
    const u = users.find(x => x.id === uid); if (!u) return;
    openSheet(`<h2>${esc(u.full_name)}</h2><div id="ph-box"><div class="loading"></div></div>`, el => personBlock(el.querySelector('#ph-box'), u, () => { U().closeSheet(); ctx.render(); }));
  }

  // ---------- блок у картці людини ----------
  async function personBlock(box, u, after) {
    const { ST, t, esc, icon, fDate, guard, toast } = U();
    let h;
    try { h = await ST.api.personHousing(u.id); } catch (e) { box.innerHTML = ''; return; }
    const resLine = r => r ? `<b>${esc(r.own ? t('own_flat') : r.hostel + (r.room ? ' · ' + r.room : ''))}</b><small>${esc(r.address || '')}</small><small>${t('from_date', { date: fDate(r.date_from) })}${r.date_to ? ' · ' + t('until', { date: fDate(r.date_to) }) : ''}${r.note ? ' · ' + esc(r.note) : ''}</small>` : `<small class="muted">${t('no_housing_one')}</small>`;
    box.innerHTML = `<div class="card calm housing-card"><h3>${icon('home')}${t('housing_title')}</h3>
      <div class="hrow">${resLine(h.current)}</div>${h.current ? mapBtns(h.current) : ''}
      ${h.planned.map(p => `<div class="hrow planned"><span class="pill amber">${t('planned')}</span>${resLine(p)}${h.can_edit ? `<button class="link small" data-cancel="${p.id}">${t('cancel_plan')}</button>` : ''}</div>`).join('')}
      <h3>${icon('flag')}${t('stop_title')}</h3>
      ${h.stop ? `<div class="hrow"><b>${esc(h.stop.name)}</b><small>${esc(h.stop.address || '')}</small>${(h.stop.departures || []).length ? `<small>${h.stop.departures.map(x => esc(x.time + (x.label ? ' · ' + x.label : ''))).join(' | ')}</small>` : ''}</div>${mapBtns(h.stop, 'walking')}` : `<small class="muted">${t('no_stop_one')}</small>`}
      ${h.can_edit ? `<div class="actions"><button class="btn small" id="ph-set">${t('housing_change')}</button>${h.current ? `<button class="btn small" id="ph-end">${t('checkout')}</button>` : ''}<button class="btn small" id="ph-stop">${t('stop_change')}</button></div>` : ''}
      ${h.history.length ? `<details><summary>${t('housing_history')}</summary>${h.history.map(r => `<div class="hrow">${resLine(r)}</div>`).join('')}</details>` : ''}</div>`;
    const b = id => box.querySelector(id);
    box.querySelectorAll('[data-cancel]').forEach(x => x.onclick = async () => { const ok = await guard(async () => { await ST.api.endResidence(x.dataset.cancel, null, true); return true; }); if (ok) { toast(t('saved'), 'good'); after ? after() : personBlock(box, u); } });
    if (b('#ph-end')) b('#ph-end').onclick = () => checkoutForm(box, u, h, after);
    if (b('#ph-set')) b('#ph-set').onclick = () => residenceForm(box, u, h, after);
    if (b('#ph-stop')) b('#ph-stop').onclick = () => stopForm(box, u, h, after);
  }
  function checkoutForm(box, u, h, after) {
    const { ST, t, guard, toast } = U();
    box.insertAdjacentHTML('beforeend', `<form class="card calm form" id="co"><label for="cod">${t('checkout_date')}</label><input id="cod" type="date" value="${today()}"><button class="btn primary">${t('checkout')}</button></form>`);
    box.querySelector('#co').onsubmit = async e => { e.preventDefault(); const ok = await guard(async () => { await ST.api.endResidence(h.current.id, box.querySelector('#cod').value, false); return true; }); if (ok) { toast(t('saved'), 'good'); after ? after() : personBlock(box, u); } };
  }
  async function residenceForm(box, u, h, after) {
    const { ST, t, esc, guard, toast } = U();
    const pid = u.project_id || u.last_project_id;
    const ov = await ST.api.housingOverview(pid);
    box.insertAdjacentHTML('beforeend', `<form class="card calm form" id="rf">
      <div class="seg"><button type="button" class="on" data-rk="hostel">${t('in_hostel')}</button><button type="button" data-rk="own">${t('own_flat')}</button></div>
      <div id="rf-h"><label for="rfh">${t('hostel')}</label><select id="rfh">${ov.hostels.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
        <label for="rfr">${t('room')}</label><select id="rfr"></select></div>
      <div id="rf-o" hidden><label>${t('address')}</label><div id="rfl"></div></div>
      <div class="two"><div><label for="rff">${t('date_from')}</label><input id="rff" type="date" value="${today()}"></div><div><label for="rft">${t('date_to_opt')}</label><input id="rft" type="date"></div></div>
      <label for="rfn">${t('note')}</label><input id="rfn">
      <p class="muted small">${t('residence_hint')}</p>
      <button class="btn primary">${t('save')}</button></form>`);
    const f = box.querySelector('#rf'); let kind = ov.hostels.length ? 'hostel' : 'own';
    const loc = locField(f.querySelector('#rfl'), null);
    const fillRooms = () => { const x = ov.hostels.find(y => y.id === f.querySelector('#rfh').value); f.querySelector('#rfr').innerHTML = `<option value="">—</option>` + (x ? x.rooms.map(r => { const n = x.stays.filter(s => s.room_id === r.id && liveAt(s, today())).length; return `<option value="${r.id}">${esc(r.name)} (${n}/${r.beds})</option>`; }).join('') : ''); };
    const setKind = k => { kind = k; f.querySelectorAll('[data-rk]').forEach(b => b.classList.toggle('on', b.dataset.rk === k)); f.querySelector('#rf-h').hidden = k !== 'hostel'; f.querySelector('#rf-o').hidden = k !== 'own'; };
    f.querySelectorAll('[data-rk]').forEach(b => b.onclick = () => setKind(b.dataset.rk));
    f.querySelector('#rfh').onchange = fillRooms; fillRooms(); setKind(kind);
    f.onsubmit = async e => {
      e.preventDefault(); const l = loc.get();
      const o = kind === 'hostel' ? { user_id: u.id, hostel_id: f.querySelector('#rfh').value, room_id: f.querySelector('#rfr').value } : { user_id: u.id, address: l.address, lat: l.lat, lng: l.lng };
      const ok = await guard(() => ST.api.setResidence({ ...o, date_from: f.querySelector('#rff').value, date_to: f.querySelector('#rft').value, note: f.querySelector('#rfn').value }));
      if (ok) { toast(t('saved'), 'good'); after ? after() : personBlock(box, u); }
    };
    f.scrollIntoView({ behavior: 'smooth' });
  }
  async function stopForm(box, u, h, after) {
    const { ST, t, esc, guard, toast } = U();
    const ov = await ST.api.housingOverview(u.project_id);
    const from = h.current && h.current.lat != null ? h.current : null;
    const list = ov.stops.map(s => ({ s, m: dist(from, s) })).sort((a, b) => (a.m == null) - (b.m == null) || (a.m || 0) - (b.m || 0));
    box.insertAdjacentHTML('beforeend', `<form class="card calm form" id="sf2"><label for="sfs">${t('stop_title')}</label>
      <select id="sfs"><option value="">—</option>${list.map((x, i) => `<option value="${x.s.id}" ${h.stop && h.stop.id === x.s.id ? 'selected' : ''}>${esc(x.s.name)}${x.m != null ? ' — ' + fmtDist(x.m) + (i === 0 ? ' · ' + t('nearest') : '') : ''}</option>`).join('')}</select>
      ${from ? `<p class="muted small">${t('stop_sorted_hint')}</p>` : ''}<button class="btn primary">${t('save')}</button></form>`);
    const f = box.querySelector('#sf2');
    f.onsubmit = async e => { e.preventDefault(); const ok = await guard(async () => { await ST.api.setUserStop(u.id, f.querySelector('#sfs').value); return true; }); if (ok) { toast(t('saved'), 'good'); after ? after() : personBlock(box, u); } };
  }

  // ---------- картка працівника «Мій дім і транспорт» ----------
  async function myCard(box) {
    const { ST, t, esc, icon } = U();
    if (!box || ST.api.mode === 'demo') return;
    let h, tr; try { [h, tr] = await Promise.all([ST.api.personHousing(null), ST.api.myTransport().catch(() => ({ routes: [], driving: [] }))]); } catch (e) { return; }
    const driving = (tr.driving || []).length ? `<div class="card my-home driver"><h3>${icon('flag')}${t('my_routes')}</h3>${tr.driving.map(r => routeCard(r, false) + `<details><summary>${t('riders_list')}</summary>${r.stops.map(s => `<p class="small"><b>${esc(s.name)}</b>: ${(s.riders || []).map(esc).join(', ') || '—'}</p>`).join('')}</details>`).join('')}</div>` : '';
    if (!h.current && !h.stop && !h.planned.length) { box.innerHTML = driving; return; }
    const myRoutes = (tr.routes || []).map(r => { const st = (r.stops || []).find(x => h.stop && x.stop_id === h.stop.id); return st ? `<div class="hrow"><b>${esc(r.name)}</b>${(r.runs || []).map(x => `<small>${icon('clock', 'sm')}${esc(x.label || '')}: ${t('pickup_at', { time: addMin(x.start, st.offset) })}${r.dest_name || r.dest_address ? ' → ' + t('arrive_at', { time: addMin(x.start, r.dest_offset) }) : ''}</small>`).join('')}
      ${r.vehicle ? `<small>${esc(r.vehicle)}</small>` : ''}${r.driver ? `<small>${t('driver_is', { name: r.driver.name })}${r.driver.phone ? ` · <a href="tel:${esc(r.driver.phone.replace(/\s+/g, ''))}">${esc(r.driver.phone)}</a>` : ''}</small>` : ''}</div>` : ''; }).join('');
    const r = h.current;
    box.innerHTML = `<div class="card my-home"><h3>${icon('home')}${t('my_home')}</h3>
      ${r ? `<p><b>${esc(r.own ? t('own_flat') : r.hostel + (r.room ? ' · ' + r.room : ''))}</b><br><small>${esc(r.address || '')}</small>${r.date_to ? `<br><small>${t('until', { date: U().fDate(r.date_to) })}</small>` : ''}${!r.own && r.contact ? `<br><small>${icon('phone', 'sm')}${esc(r.contact)}</small>` : ''}</p>${mapBtns(r, 'walking')}` : ''}
      ${h.planned.length ? `<p class="small"><span class="pill amber">${t('planned')}</span> ${esc(h.planned[0].own ? t('own_flat') : h.planned[0].hostel)} · ${t('from_date', { date: U().fDate(h.planned[0].date_from) })}</p>` : ''}
      ${h.stop ? `<h3>${icon('flag')}${t('my_stop')}</h3><p><b>${esc(h.stop.name)}</b>${h.stop.address ? `<br><small>${esc(h.stop.address)}</small>` : ''}</p>
        ${myRoutes || ((h.stop.departures || []).length ? `<div class="chips">${h.stop.departures.map(x => `<span class="chip static">${icon('clock', 'sm')}${esc(x.time)}${x.label ? ' · ' + esc(x.label) : ''}</span>`).join('')}</div>` : '')}
        ${mapBtns(h.stop, 'walking')}` : ''}
      <p class="muted small">${t('my_home_hint')}</p></div>${driving}`;
  }

  AL.housing = { personBlock, myCard, mapUrl, routeUrl };
  AL.screens = Object.assign(AL.screens || {}, { housing: renderHousing });
})();
