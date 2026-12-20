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
  const fmtPrice = (v, u) => v == null || v === '' ? '' : `${Number(v).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} zł / ${U().t(u === 'day' ? 'per_day' : 'per_month')}`;
  const priceFields = (prefix, price, unit, ph) => { const { t, esc } = U(); return `<div class="two"><div><label for="${prefix}pr">${t('price_bed')}</label><input id="${prefix}pr" type="number" min="0" step="0.01" value="${price == null ? '' : esc(price)}" placeholder="${esc(ph || '')}"></div>
    <div><label for="${prefix}pu">${t('price_unit')}</label><select id="${prefix}pu"><option value="month" ${unit !== 'day' ? 'selected' : ''}>${t('per_month')}</option><option value="day" ${unit === 'day' ? 'selected' : ''}>${t('per_day')}</option></select></div></div>`; };
  const KIND_NOTE = ['damage', 'need', 'info'];
  async function notesSheet(o, title, onAdd) {
    const { ST, t, esc, openSheet, guard, toast, fDate, fTime } = U();
    openSheet(`<h2>${t('notes')}: ${esc(title)}</h2><p class="muted small">${t('notes_hint')}</p><div id="nt"></div>`, el => notesBox(el.querySelector('#nt'), o, onAdd));
  }
  async function notesBox(box, o, onAdd) {
    const { ST, t, esc, guard, toast, fDate, fTime } = U();
    const list = await ST.api.housingNotes(o).catch(() => []);
    box.innerHTML = `<form class="form note-form"><div class="chips">${KIND_NOTE.map((k, i) => `<label class="chip nk-${k}"><input type="radio" name="nk" value="${k}" ${i === 2 ? 'checked' : ''}> ${t('nk_' + k)}</label>`).join('')}</div>
      <textarea rows="2" required maxlength="2000" placeholder="${t('note_ph')}" aria-label="${t('notes')}"></textarea><button class="btn small primary">${t('add_note')}</button></form>
      <div class="list">${list.map(n => `<div class="row note nk-${n.kind}"><span class="pill nk-${n.kind}">${t('nk_' + n.kind)}</span><span class="grow"><span class="pre">${esc(n.body)}</span><small>${esc(n.author || '')} · ${esc(fDate(n.created_at))} ${esc(fTime(n.created_at))}</small></span></div>`).join('') || `<p class="muted small">${t('notes_empty')}</p>`}</div>`;
    box.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const ok = await guard(() => ST.api.addHousingNote({ ...o, kind: box.querySelector('input[name=nk]:checked').value, body: box.querySelector('textarea').value }));
      if (ok) { toast(t('saved'), 'good'); notesBox(box, o, onAdd); if (onAdd) onAdd(); }
    };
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
    const can = d.can_edit, seg = ['hostels', 'stops', 'people'].includes(ST.hSeg) ? ST.hSeg : 'hostels';
    const day = ST.hDate || today();
    const totalBeds = d.hostels.reduce((n, h) => n + h.rooms.reduce((k, r) => k + r.beds, 0), 0);
    const usedBeds = d.hostels.reduce((n, h) => n + h.stays.filter(s => s.room_id && liveAt(s, day)).length, 0);
    v.innerHTML = `${header(t('menu_housing'), t('menu_housing_sub'), true)}
      <div class="searchbar"><select id="hp" aria-label="${t('project')}">${projs.map(p => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
      <div class="kpis"><div class="kpi"><small>${t('beds_free')}</small><b>${totalBeds - usedBeds}</b><span>${t('beds_of', { n: totalBeds })} · ${esc(fDate(day))}</span></div>
        <div class="kpi"><small>${t('no_housing')}</small><b>${d.no_housing}</b><span>${t('no_housing_sub')}</span></div>
        <div class="kpi"><small>${t('no_stop')}</small><b>${d.no_stop}</b><span>${t('no_stop_sub')}</span></div></div>
      <div class="seg">${['hostels', 'stops', 'people'].map(s => `<button class="${seg === s ? 'on' : ''}" data-hs="${s}">${t('hseg_' + s)}</button>`).join('')}</div>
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
            ${h.price_bed != null ? `<p class="small">${U().icon('sheet', 'sm')}${t('price_bed')}: <b>${esc(fmtPrice(h.price_bed, h.price_unit))}</b></p>` : ''}
            <div class="map-btns">${mapBtns(h).replace('<div class="map-btns">', '').replace(/<\/div>$/, '')}<button class="btn small" data-hn="${h.id}">${icon('edit')}${t('notes')}${h.notes_count ? ` (${h.notes_count})` : ''}</button></div>
            ${h.rooms.map(r => { const inR = live.filter(s => s.room_id === r.id); return `<div class="g-row room"><span class="gk">${esc(r.name)}</span>
              <span class="grow occs">${inR.map(s => `<span class="occ"><button class="link who" data-person="${s.person_id}">${esc(s.name)}</button>${s.gender ? `<small>${s.gender === 'f' ? '♀' : '♂'}</small>` : ''}${s.partner_id && inR.some(y => y.person_id === s.partner_id) ? `<small title="${t('partner')}">💑</small>` : ''}${s.nationality ? `<small class="muted">${esc(s.nationality)}</small>` : ''}${s.date_to ? `<small>${t('until', { date: fDate(s.date_to) })}</small>` : ''}</span>`).join('') || `<small class="muted">${t('room_empty')}</small>`}</span>
              <span class="pill ${inR.length < r.beds ? 'green' : ''}">${inR.length}/${r.beds}</span>
              ${can ? `<button class="iconbtn sm" data-er="${r.id}" data-h="${h.id}" aria-label="${t('edit')}">${icon('edit')}</button>${inR.length < r.beds ? `<button class="iconbtn sm" data-settle="${r.id}" data-h="${h.id}" aria-label="${t('settle')}">${icon('plus')}</button>` : ''}` : ''}</div>`; }).join('') || `<p class="muted small">${t('no_rooms')}</p>`}
            ${live.filter(s => !s.room_id).length ? `<p class="small">${t('no_room_assigned')}: ${live.filter(s => !s.room_id).map(s => `<button class="link who" data-person="${s.person_id}">${esc(s.name)}</button>`).join(', ')}</p>` : ''}
            ${planned.length ? `<p class="small"><b>${t('planned_in')}:</b> ${planned.map(s => `<button class="link who" data-person="${s.person_id}">${esc(s.name)}</button> (${esc(fDate(s.date_from))})`).join(', ')}</p>` : ''}
            ${leaving.length ? `<p class="small"><b>${t('leaving_7')}:</b> ${leaving.map(s => `<button class="link who" data-person="${s.person_id}">${esc(s.name)}</button> (${esc(fDate(s.date_to))})`).join(', ')}</p>` : ''}
            ${can ? `<button class="btn small ghost" data-nr="${h.id}">${icon('plus')}${t('add_room')}</button>` : ''}</div>`;
        }).join('') || `<div class="empty">${t('no_hostels')}</div>`}
        ${can ? `<button class="btn wide" id="nh">${icon('plus')}${t('add_hostel')}</button>` : ''}`;
      body.querySelector('#hd').onchange = e => { ST.hDate = e.target.value; ST.keepScroll = true; render(); };
      const nh = body.querySelector('#nh'); if (nh) nh.onclick = () => editHostel(ctx, { project_ids: [pid] });
      $$('[data-eh]', body).forEach(b => b.onclick = () => editHostel(ctx, d.hostels.find(h => h.id === b.dataset.eh)));
      $$('[data-hn]', body).forEach(b => b.onclick = () => { const h = d.hostels.find(x => x.id === b.dataset.hn); notesSheet({ hostel_id: h.id }, h.name, () => { }); });
      $$('[data-nr]', body).forEach(b => b.onclick = () => editRoom(ctx, { hostel_id: b.dataset.nr, beds: 4 }));
      $$('[data-er]', body).forEach(b => b.onclick = () => { const h = d.hostels.find(x => x.id === b.dataset.h); editRoom(ctx, { ...h.rooms.find(r => r.id === b.dataset.er), hostel_id: h.id }); });
      $$('[data-settle]', body).forEach(b => b.onclick = () => settleForm(ctx, { hostel_id: b.dataset.h, room_id: b.dataset.settle }));
      $$('[data-person]', body).forEach(b => b.onclick = () => openPersonCard(b.dataset.person, () => ctx.render()));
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
      const list = await ST.api.personsList(pid);
      const f = ST.pF || 'all', q = (ST.pQ || '').toLowerCase();
      const rows = list.filter(x => f === 'all' || (f === 'hostel' && x.stay && !x.stay.own) || (f === 'own' && x.stay && x.stay.own) || (f === 'none' && !x.stay))
        .filter(x => !q || x.name.toLowerCase().includes(q) || (x.phone || '').includes(q) || (x.nationality || '').toLowerCase().includes(q));
      body.innerHTML = `<div class="searchbar"><input id="pq" type="search" value="${esc(ST.pQ || '')}" placeholder="${t('search_people')}" aria-label="${t('search_people')}">${can ? `<button class="btn" id="np">${icon('plus')}${t('person_new')}</button>` : ''}</div>
        <div class="chips">${['all', 'hostel', 'own', 'none'].map(x => `<button class="chip ${f === x ? 'on' : ''}" data-pf="${x}">${t('pf_' + x)} (${list.filter(y => x === 'all' || (x === 'hostel' && y.stay && !y.stay.own) || (x === 'own' && y.stay && y.stay.own) || (x === 'none' && !y.stay)).length})</button>`).join('')}</div>
        <div class="list">${rows.map(x => `<button class="row" data-person="${x.id}"><span class="av">${esc(U().initials(x.name))}</span><span class="grow"><b>${esc(x.name)}</b>
          <small>${esc([x.gender ? t('gender_' + x.gender) : '', x.nationality, x.position].filter(Boolean).join(' · '))}${x.partner ? ' · 💑 ' + esc(x.partner) : ''}</small>
          <small>${x.stay ? esc(x.stay.own ? t('own_flat') + ' · ' + (x.stay.address || '') : x.stay.hostel + (x.stay.room ? ' · ' + x.stay.room : '')) : `<span class="bad">${t('no_housing_one')}</span>`}</small></span>
          ${x.has_account ? `<span class="pill green" title="${t('app_account')}">${icon('check', 'sm')}</span>` : ''}</button>`).join('') || `<div class="empty">${t('nobody')}</div>`}</div>`;
      const pq = body.querySelector('#pq'); pq.oninput = () => { ST.pQ = pq.value; clearTimeout(pq.t); pq.t = setTimeout(() => { ST.keepScroll = true; render().then(() => { const x = document.querySelector('#pq'); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }); }, 300); };
      $$('[data-pf]', body).forEach(b => b.onclick = () => { ST.pF = b.dataset.pf; ST.keepScroll = true; render(); });
      $$('[data-person]', body).forEach(b => b.onclick = () => openPersonCard(b.dataset.person, () => { ST.keepScroll = true; render(); }));
      const np = body.querySelector('#np'); if (np) np.onclick = () => newPersonSheet(ctx);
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
        const lastOff = order.length ? Math.max(...order.map(x => Number(x.offset) || 0)) : 0;
        if (($('#rtdn').value || dl.address) && Number($('#rtdo').value) <= lastOff) { toast(t('route_dest_after_stops', { min: lastOff + 1 }), 'bad'); $('#rtdo').focus(); return; }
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
      ${priceFields('h', h.price_bed, h.price_unit)}
      <label for="hc">${t('hostel_contact')}</label><input id="hc" value="${esc(h.contact || '')}" placeholder="${t('hostel_contact_ph')}">
      <label for="hno">${t('note')}</label><input id="hno" value="${esc(h.note || '')}">
      ${h.id ? `<label class="switch"><input type="checkbox" id="hact" ${h.active === false ? '' : 'checked'}><span>${t('active')}</span></label>` : ''}
      <button class="btn primary">${t('save')}</button></form>`, el => {
      const loc = locField(el.querySelector('#hl'), h);
      el.querySelector('#f-h').onsubmit = async e => {
        e.preventDefault(); const l = loc.get();
        const ids = [...el.querySelectorAll('.hpj:checked')].map(x => x.value);
        if (!ids.length) return toast(t('hostel_pick_project'), 'bad');
        const ok = await guard(() => ST.api.saveHostel({ id: h.id, name: el.querySelector('#hn').value, address: l.address, lat: l.lat, lng: l.lng, project_ids: ids, contact: el.querySelector('#hc').value, note: el.querySelector('#hno').value, price_bed: el.querySelector('#hpr').value, price_unit: el.querySelector('#hpu').value, active: el.querySelector('#hact') ? el.querySelector('#hact').checked : true }));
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

  // ---------- картотека: картка людини, заселення, переїзди ----------
  const NATIONS = ['Polska', 'Ukraina', 'Białoruś', 'Mołdawia', 'Gruzja', 'Kolumbia', 'Wenezuela', 'Brazylia', 'Peru', 'Meksyk', 'Argentyna', 'Ekwador', 'Nepal', 'Indie', 'Filipiny', 'Uzbekistan', 'Kazachstan', 'Kirgistan', 'Tadżykistan', 'Bangladesz', 'Indonezja', 'Wietnam'];
  const natList = () => `<datalist id="nat-list">${NATIONS.map(n => `<option value="${n}">`).join('')}</datalist>`;
  const telHref = ph => 'tel:' + String(ph || '').replace(/[^\d+]/g, '');
  const waHref = ph => 'https://wa.me/' + String(ph || '').replace(/\D/g, '');

  function personFields(prefix, x = {}) {
    const { t, esc } = U();
    return `<div class="two"><div><label for="${prefix}fn">${t('first_name')}</label><input id="${prefix}fn" required value="${esc(x.first_name || '')}"></div>
      <div><label for="${prefix}ln">${t('last_name')}</label><input id="${prefix}ln" required value="${esc(x.last_name || '')}"></div></div>
      <div class="two"><div><label for="${prefix}g">${t('gender')}</label><select id="${prefix}g"><option value="">—</option><option value="m" ${x.gender === 'm' ? 'selected' : ''}>${t('gender_m')}</option><option value="f" ${x.gender === 'f' ? 'selected' : ''}>${t('gender_f')}</option></select></div>
      <div><label for="${prefix}nat">${t('nationality')}</label><input id="${prefix}nat" list="nat-list" value="${esc(x.nationality || '')}"></div></div>
      <div class="two"><div><label for="${prefix}ph">${t('phone')}</label><input id="${prefix}ph" type="tel" value="${esc(x.phone || '')}" placeholder="+48 …"></div>
      <div><label for="${prefix}em">${t('email')}</label><input id="${prefix}em" type="email" value="${esc(x.email || '')}"></div></div>
      <div class="two"><div><label for="${prefix}pos">${t('position')}</label><input id="${prefix}pos" value="${esc(x.position || '')}"></div>
      <div><label for="${prefix}no">${t('employee_no')}</label><input id="${prefix}no" value="${esc(x.employee_no || '')}"></div></div>`;
  }
  const readPerson = (el, prefix) => { const g = id => el.querySelector('#' + prefix + id).value; return { first_name: g('fn'), last_name: g('ln'), gender: g('g'), nationality: g('nat'), phone: g('ph'), email: g('em'), position: g('pos'), employee_no: g('no') }; };

  // Заселення в кімнату: існуюча людина з картотеки або нова (можна парою)
  async function settleForm(ctx, o) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast, initials, icon } = U();
    const list = await ST.api.personsList(ctx.pid);
    const h = ctx.d.hostels.find(x => x.id === o.hostel_id), room = h.rooms.find(r => r.id === o.room_id);
    let q = '', mode = 'new';
    openSheet(`<h2>${t('settle')}: ${esc(h.name)} · ${esc(room.name)}</h2>
      <div class="two"><div><label for="sf">${t('date_from')}</label><input id="sf" type="date" value="${today()}"></div><div><label for="st">${t('date_to_opt')}</label><input id="st" type="date"></div></div>
      ${priceFields('s', null, h.price_unit, h.price_bed != null ? String(h.price_bed) : '')}
      <div class="seg"><button type="button" class="on" data-sm="new">${t('person_new')}</button><button type="button" data-sm="old">${t('person_existing')}</button></div>
      <div id="sm-new"><form id="f-np" class="form">${personFields('a')}
        <label class="switch"><input type="checkbox" id="couple"><span>${t('couple_settle')}</span></label>
        <div id="pb" hidden><h3>${t('partner')}</h3>${personFields('b')}</div>${natList()}
        <button class="btn primary">${icon('plus')}${t('settle')}</button></form></div>
      <div id="sm-old" hidden><input id="sq" type="search" placeholder="${t('search_name_id')}" aria-label="${t('search_name_id')}"><div class="list" id="sl2"></div></div>`, el => {
      const $ = s => el.querySelector(s);
      const dates = () => ({ date_from: $('#sf').value, date_to: $('#st').value, price: $('#spr').value, price_unit: $('#spu').value });
      el.querySelectorAll('[data-sm]').forEach(b => b.onclick = () => { mode = b.dataset.sm; el.querySelectorAll('[data-sm]').forEach(x => x.classList.toggle('on', x === b)); $('#sm-new').hidden = mode !== 'new'; $('#sm-old').hidden = mode !== 'old'; });
      $('#couple').onchange = e => { $('#pb').hidden = !e.target.checked; $('#pb').querySelectorAll('#bfn,#bln').forEach(i => { i.required = e.target.checked; }); };
      $('#pb').querySelectorAll('#bfn,#bln').forEach(i => { i.required = false; });
      $('#f-np').onsubmit = async e => {
        e.preventDefault();
        const ok = await guard(async () => {
          const a = await ST.api.savePerson({ ...readPerson(el, 'a'), project_id: ctx.pid });
          await ST.api.setStay({ person_id: a, hostel_id: h.id, room_id: room.id, ...dates() });
          if ($('#couple').checked) {
            const b = await ST.api.savePerson({ ...readPerson(el, 'b'), project_id: ctx.pid, partner_id: a });
            await ST.api.setStay({ person_id: b, hostel_id: h.id, room_id: room.id, ...dates() });
          }
          return true;
        });
        if (ok) { closeSheet(); toast(t('settled'), 'good'); ctx.render(); }
      };
      const draw = () => {
        const rows = list.filter(x => !q || x.name.toLowerCase().includes(q) || (x.phone || '').includes(q))
          .sort((a, b) => (!!a.stay - !!b.stay) || a.name.localeCompare(b.name)).slice(0, 40);
        $('#sl2').innerHTML = rows.map(x => `<button class="row" data-p="${x.id}"><span class="av">${esc(initials(x.name))}</span><span class="grow"><b>${esc(x.name)}</b><small>${esc([x.nationality, x.stay ? (x.stay.own ? t('own_flat') : x.stay.hostel + (x.stay.room ? ' · ' + x.stay.room : '')) : t('no_housing_one')].filter(Boolean).join(' · '))}</small></span></button>`).join('') || `<div class="empty">${t('nobody')}</div>`;
        el.querySelectorAll('[data-p]').forEach(b => b.onclick = async () => {
          const ok = await guard(() => ST.api.setStay({ person_id: b.dataset.p, hostel_id: h.id, room_id: room.id, ...dates() }));
          if (ok) { closeSheet(); toast(t('settled'), 'good'); ctx.render(); }
        });
      };
      $('#sq').oninput = e => { q = e.target.value.toLowerCase().trim(); draw(); };
      draw();
    });
  }

  function newPersonSheet(ctx) {
    const { ST, t, openSheet, closeSheet, guard, toast } = U();
    openSheet(`<h2>${t('person_new')}</h2><form id="f-pn" class="form">${personFields('n')}${natList()}<button class="btn primary">${t('save')}</button></form>`, el => {
      el.querySelector('#f-pn').onsubmit = async e => {
        e.preventDefault();
        const id = await guard(() => ST.api.savePerson({ ...readPerson(el, 'n'), project_id: ctx.pid }));
        if (id) { toast(t('saved'), 'good'); closeSheet(); openPersonCard(id, () => ctx.render()); }
      };
    });
  }

  // Картка людини (відкривається з будь-якого імені)
  async function openPersonCard(personId, onChange) {
    const { openSheet } = U();
    openSheet(`<div id="pc"><div class="loading"></div></div>`, el => renderPersonCard(el.querySelector('#pc'), personId, onChange));
  }
  async function renderPersonCard(box, personId, onChange) {
    const { ST, t, esc, icon, fDate, guard, toast, initials, pName } = U();
    let c; try { c = await ST.api.personCard(personId); } catch (e) { box.innerHTML = `<div class="card warn">${t('err_forbidden')}</div>`; return; }
    const x = c.person, can = c.can_edit;
    const stayLine = s => `<b>${esc(s.own ? t('own_flat') : s.hostel + (s.room ? ' · ' + s.room : ''))}</b><small>${esc(s.address || '')}</small>`;
    const period = s => `${esc(fDate(s.date_from))} – ${s.date_to ? esc(fDate(s.date_to)) : t('now')}`;
    box.innerHTML = `<div class="person"><span class="av lg">${esc(initials(x.full_name))}</span><div><h2>${esc(x.full_name)}</h2>
        <p class="muted">${esc([x.position, c.project].filter(Boolean).join(' · '))}</p></div></div>
      <dl class="kv">
        <dt>${t('gender')}</dt><dd>${x.gender ? t('gender_' + x.gender) : '—'}</dd>
        <dt>${t('nationality')}</dt><dd>${esc(x.nationality || '—')}</dd>
        <dt>${t('phone')}</dt><dd>${x.phone ? `<a href="${telHref(x.phone)}">${esc(x.phone)}</a> · <a href="${waHref(x.phone)}" target="_blank" rel="noopener">WhatsApp</a>` : '—'}</dd>
        <dt>${t('email')}</dt><dd class="selectable">${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : '—'}</dd>
        <dt>${t('project')}</dt><dd>${esc(c.project || '—')}</dd>
        <dt>${t('position')}</dt><dd>${esc(x.position || '—')}</dd>
        ${x.employee_no ? `<dt>${t('employee_no')}</dt><dd class="mono">${esc(x.employee_no)}</dd>` : ''}
        <dt>${t('partner')}</dt><dd>${c.partner ? `<button class="link who" data-open="${c.partner.id}">${esc(c.partner.name)}</button>` : '—'}</dd>
        <dt>${t('app_account')}</dt><dd>${c.account ? `<span class="pill green">${icon('check', 'sm')}${esc(t('role_' + c.account.role))}</span> <button class="link small" id="pc-acc">${t('open_profile')}</button>` : `<span class="muted">${t('no_account')}</span>`}</dd>
        ${x.note ? `<dt>${t('note')}</dt><dd>${esc(x.note)}</dd>` : ''}</dl>
      ${can ? `<div class="actions"><button class="btn small" id="pc-edit">${icon('edit')}${t('edit_data')}</button></div>` : ''}
      <div class="card calm housing-card"><h3>${icon('home')}${t('housing_title')}</h3>
        ${c.current ? `<div class="hrow">${stayLine(c.current)}<small>${t('from_date', { date: fDate(c.current.date_from) })}${c.current.date_to ? ' · ' + t('until', { date: fDate(c.current.date_to) }) : ''}</small>
          ${c.staff ? `<small>${t('price_bed')}: <b>${esc(fmtPrice(c.current.price, c.current.price_unit) || '—')}</b>${can ? ` <button class="link small" id="pc-price">${t('change')}</button>` : ''}</small>` : ''}</div>${mapBtns(c.current)}` : `<small class="muted">${t('no_housing_one')}</small>`}
        ${c.planned.map(s => `<div class="hrow planned"><span class="pill amber">${t('planned')} ${esc(fDate(s.date_from))}</span>${stayLine(s)}${can ? `<button class="link small" data-cancel="${s.id}">${t('cancel_plan')}</button>` : ''}</div>`).join('')}
        ${can ? `<div class="actions"><button class="btn small primary" id="pc-move">${icon('return_to_work')}${c.current ? t('move') : t('settle')}</button>${c.current ? `<button class="btn small" id="pc-out">${t('checkout')}</button>` : ''}</div>` : ''}
        <h3>${icon('flag')}${t('stop_title')}</h3>
        ${c.stop ? `<div class="hrow"><b>${esc(c.stop.name)}</b><small>${esc(c.stop.address || '')}</small></div>${mapBtns(c.stop, 'walking')}` : `<small class="muted">${t('no_stop_one')}</small>`}
        ${can ? `<div class="actions"><button class="btn small" id="pc-stop">${t('stop_change')}</button></div>` : ''}
        <h3>${icon('log')}${t('housing_history')}</h3>
        ${c.history.length ? `<div class="timeline">${c.history.map(s => `<div class="tl ${s.cancelled ? 'cancelled' : ''}"><span class="tl-d">${s.cancelled ? t('cancelled') : period(s)}</span><span class="tl-t">${stayLine(s)}${s.price != null ? `<small>${esc(fmtPrice(s.price, s.price_unit))}</small>` : ''}${s.note ? `<small>${esc(s.note)}</small>` : ''}${s.by ? `<small class="muted">${t('changed_by', { name: s.by })}</small>` : ''}</span></div>`).join('')}</div>` : `<small class="muted">${t('history_empty')}</small>`}
      </div>
      ${c.staff ? `<div class="card calm"><h3>${icon('edit')}${t('notes')}</h3><p class="muted small">${t('notes_hint')}</p><div id="pc-notes"></div></div>` : ''}
      <div id="pc-form"></div>`;
    const refresh = () => { renderPersonCard(box, personId, onChange); if (onChange) onChange(); };
    const b = s => box.querySelector(s), form = box.querySelector('#pc-form');
    box.querySelectorAll('[data-open]').forEach(a => a.onclick = () => renderPersonCard(box, a.dataset.open, onChange));
    if (b('#pc-acc')) b('#pc-acc').onclick = async () => { const us = await ST.api.users(); const u = us.find(y => y.id === c.account.id); if (u) { U().closeSheet(); U().openPerson(u); } };
    box.querySelectorAll('[data-cancel]').forEach(a => a.onclick = async () => { const ok = await guard(async () => { await ST.api.endStay(a.dataset.cancel, null, true); return true; }); if (ok) { toast(t('saved'), 'good'); refresh(); } });
    if (b('#pc-notes')) notesBox(b('#pc-notes'), { person_id: x.id });
    if (b('#pc-price')) b('#pc-price').onclick = () => {
      form.innerHTML = `<form class="card calm form" id="pp">${priceFields('p', c.current.price, c.current.price_unit)}<button class="btn primary">${t('save')}</button></form>`;
      form.querySelector('#pp').onsubmit = async e => { e.preventDefault(); const ok = await guard(async () => { await ST.api.setStayPrice(c.current.id, form.querySelector('#ppr').value, form.querySelector('#ppu').value); return true; }); if (ok) { toast(t('saved'), 'good'); refresh(); } };
      form.scrollIntoView({ behavior: 'smooth' });
    };
    if (b('#pc-edit')) b('#pc-edit').onclick = () => editPersonForm(form, x, c, refresh);
    if (b('#pc-out')) b('#pc-out').onclick = () => {
      form.innerHTML = `<form class="card calm form" id="co"><label for="cod">${t('checkout_date')}</label><input id="cod" type="date" value="${today()}"><button class="btn primary">${t('checkout')}</button></form>`;
      form.querySelector('#co').onsubmit = async e => { e.preventDefault(); const ok = await guard(async () => { await ST.api.endStay(c.current.id, form.querySelector('#cod').value, false); return true; }); if (ok) { toast(t('saved'), 'good'); refresh(); } };
      form.scrollIntoView({ behavior: 'smooth' });
    };
    if (b('#pc-move')) b('#pc-move').onclick = () => moveForm(form, x, refresh);
    if (b('#pc-stop')) b('#pc-stop').onclick = () => stopForm(form, x, c, refresh);
  }

  async function editPersonForm(form, x, c, done) {
    const { ST, t, esc, guard, toast } = U();
    const others = (await ST.api.personsList(x.project_id)).filter(p => p.id !== x.id);
    form.innerHTML = `<form class="card calm form" id="pe">${personFields('e', x)}${natList()}
      <label for="epa">${t('partner')}</label><select id="epa"><option value="">—</option>${others.map(p => `<option value="${p.id}" ${p.id === x.partner_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <label for="eno">${t('note')}</label><input id="eno" value="${esc(x.note || '')}">
      <button class="btn primary">${t('save')}</button></form>`;
    form.querySelector('#pe').onsubmit = async e => {
      e.preventDefault();
      const ok = await guard(() => ST.api.savePerson({ id: x.id, ...readPerson(form, 'e'), project_id: x.project_id, partner_id: form.querySelector('#epa').value, note: form.querySelector('#eno').value }));
      if (ok) { toast(t('saved'), 'good'); done(); }
    };
    form.scrollIntoView({ behavior: 'smooth' });
  }

  async function moveForm(form, x, done) {
    const { ST, t, esc, guard, toast } = U();
    const ov = await ST.api.housingOverview(x.project_id);
    form.innerHTML = `<form class="card calm form" id="rf">
      <div class="seg"><button type="button" class="on" data-rk="hostel">${t('in_hostel')}</button><button type="button" data-rk="own">${t('own_flat')}</button></div>
      <div id="rf-h"><label for="rfh">${t('hostel')}</label><select id="rfh">${ov.hostels.map(h => `<option value="${h.id}">${esc(h.name)}</option>`).join('')}</select>
        <label for="rfr">${t('room')}</label><select id="rfr"></select></div>
      <div id="rf-o" hidden><label>${t('address')}</label><div id="rfl"></div></div>
      <div class="two"><div><label for="rff">${t('date_from')}</label><input id="rff" type="date" value="${today()}"></div><div><label for="rft">${t('date_to_opt')}</label><input id="rft" type="date"></div></div>
      <div id="rf-price"></div>
      <label for="rfn">${t('move_reason')}</label><input id="rfn" placeholder="${t('move_reason_ph')}">
      <p class="muted small">${t('residence_hint')}</p><button class="btn primary">${t('save')}</button></form>`;
    const f = form.querySelector('#rf'); let kind = ov.hostels.length ? 'hostel' : 'own';
    const loc = locField(f.querySelector('#rfl'), null);
    const fillRooms = () => { const h = ov.hostels.find(y => y.id === f.querySelector('#rfh').value); f.querySelector('#rfr').innerHTML = `<option value="">—</option>` + (h ? h.rooms.map(r => { const n = h.stays.filter(s => s.room_id === r.id && liveAt(s, today())).length; return `<option value="${r.id}">${esc(r.name)} (${n}/${r.beds})</option>`; }).join('') : ''); };
    const setKind = k => { kind = k; f.querySelectorAll('[data-rk]').forEach(b => b.classList.toggle('on', b.dataset.rk === k)); f.querySelector('#rf-h').hidden = k !== 'hostel'; f.querySelector('#rf-o').hidden = k !== 'own'; };
    f.querySelectorAll('[data-rk]').forEach(b => b.onclick = () => setKind(b.dataset.rk));
    const fillPrice = () => { const h = ov.hostels.find(y => y.id === f.querySelector('#rfh').value); f.querySelector('#rf-price').innerHTML = kind === 'hostel' ? priceFields('m', null, h && h.price_unit, h && h.price_bed != null ? String(h.price_bed) : '') : ''; };
    f.querySelector('#rfh').onchange = () => { fillRooms(); fillPrice(); }; fillRooms(); setKind(kind); fillPrice();
    f.querySelectorAll('[data-rk]').forEach(b => b.addEventListener('click', fillPrice));
    f.onsubmit = async e => {
      e.preventDefault(); const l = loc.get();
      const o = kind === 'hostel' ? { hostel_id: f.querySelector('#rfh').value, room_id: f.querySelector('#rfr').value, price: f.querySelector('#mpr') ? f.querySelector('#mpr').value : null, price_unit: f.querySelector('#mpu') ? f.querySelector('#mpu').value : null } : { address: l.address, lat: l.lat, lng: l.lng };
      const ok = await guard(() => ST.api.setStay({ person_id: x.id, ...o, date_from: f.querySelector('#rff').value, date_to: f.querySelector('#rft').value, note: f.querySelector('#rfn').value }));
      if (ok) { toast(t('saved'), 'good'); done(); }
    };
    form.scrollIntoView({ behavior: 'smooth' });
  }

  async function stopForm(form, x, c, done) {
    const { ST, t, esc, guard, toast } = U();
    const ov = await ST.api.housingOverview(x.project_id);
    const from = c.current && c.current.lat != null ? c.current : null;
    const list = ov.stops.map(s => ({ s, m: dist(from, s) })).sort((a, b) => (a.m == null) - (b.m == null) || (a.m || 0) - (b.m || 0));
    form.innerHTML = `<form class="card calm form" id="sf2"><label for="sfs">${t('stop_title')}</label>
      <select id="sfs"><option value="">—</option>${list.map((y, i) => `<option value="${y.s.id}" ${c.stop && c.stop.id === y.s.id ? 'selected' : ''}>${esc(y.s.name)}${y.m != null ? ' — ' + fmtDist(y.m) + (i === 0 ? ' · ' + t('nearest') : '') : ''}</option>`).join('')}</select>
      ${from ? `<p class="muted small">${t('stop_sorted_hint')}</p>` : ''}<button class="btn primary">${t('save')}</button></form>`;
    const f = form.querySelector('#sf2');
    f.onsubmit = async e => { e.preventDefault(); const ok = await guard(async () => { await ST.api.setPersonStop(x.id, f.querySelector('#sfs').value); return true; }); if (ok) { toast(t('saved'), 'good'); done(); } };
    form.scrollIntoView({ behavior: 'smooth' });
  }

  // Блок у картці людини з «Людей» (акаунт у додатку)
  async function personBlock(box, u) {
    const { ST, t, icon, guard } = U();
    let h; try { h = await ST.api.personHousing(u.id); } catch (e) { box.innerHTML = ''; return; }
    if (h.person_id) { box.innerHTML = `<div class="card calm"><div id="pb-in"></div></div>`; return renderPersonCard(box.querySelector('#pb-in'), h.person_id); }
    box.innerHTML = `<div class="card calm housing-card"><h3>${icon('home')}${t('housing_title')}</h3><small class="muted">${t('no_housing_one')}</small>
      ${h.can_edit ? `<div class="actions"><button class="btn small primary" id="pb-new">${t('make_card')}</button></div>` : ''}</div>`;
    const nb = box.querySelector('#pb-new');
    if (nb) nb.onclick = async () => { const id = await guard(() => ST.api.personForProfile(u.id)); if (id) { box.innerHTML = `<div class="card calm"><div id="pb-in"></div></div>`; renderPersonCard(box.querySelector('#pb-in'), id); } };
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

  AL.housing = { personBlock, myCard, mapUrl, routeUrl, openPersonCard };
  AL.screens = Object.assign(AL.screens || {}, { housing: renderHousing });
})();
