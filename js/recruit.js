/* ALIMAT Connect — Dział rekrutacji (jak w Hrappce): wakaty z opisami i tłumaczeniami, kandydaci z ankietą,
   duplikaty (twarde: paszport / imię+nazwisko+data ur.; miękkie: telefon / e-mail → zatwierdza rekruter),
   linki polecające do wakatów, publiczny formularz zgłoszenia, odczyt i kontrola strefy MRZ paszportu.
   Uprawnienia sprawdza baza (recruit_*, vacancy_save, candidate_*, ref_link_get, apply_*). */
(function () {
  const AL = window.AL;
  const U = () => AL.ui;
  const P = () => AL.pt;
  const f = (el, id) => el.querySelector('#' + id);
  const val = (el, id) => (f(el, id) ? f(el, id).value.trim() : '');
  const st = () => { const S = U().ST; if (!S.rc) S.rc = { seg: 'vacancies', vac: '', status: '', q: '', review: false }; return S.rc; };

  // ---------- MRZ (strefa do odczytu maszynowego) — sprawdzenie cyfr kontrolnych, bez wysyłania danych ----------
  const MRZ = {
    val(ch) { if (ch === '<') return 0; if (/[0-9]/.test(ch)) return +ch; return ch.charCodeAt(0) - 55; },
    check(s) { const w = [7, 3, 1]; let n = 0; for (let i = 0; i < s.length; i++) n += MRZ.val(s[i]) * w[i % 3]; return String(n % 10); },
    date(s, future) {
      if (!/^\d{6}$/.test(s)) return '';
      let y = +s.slice(0, 2); const now = new Date().getFullYear() % 100;
      y += future ? 2000 : (y > now ? 1900 : 2000);
      return `${y}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
    },
    names(s) { const [a, b] = s.split('<<'); const cl = x => (x || '').replace(/</g, ' ').trim().replace(/\s+/g, ' '); return { last: cl(a), first: cl(b) }; },
    norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9-]/g, ''); },
    // poprawki typowych pomyłek odczytu (O/0, I/1, S/5, B/8, Z/2) według pozycji w strefie MRZ
    toDigits(s) { return s.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6'); },
    toLetters(s) { return s.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B').replace(/2/g, 'Z').replace(/6/g, 'G'); },
    fixField(s, chk) {
      // numer dokumentu bywa literowo-cyfrowy: próbujemy zamian, aż cyfra kontrolna się zgodzi
      if (MRZ.check(s) === chk) return s;
      const sw = { O: '0', '0': 'O', I: '1', '1': 'I', S: '5', '5': 'S', B: '8', '8': 'B', Z: '2', '2': 'Z' };
      const pos = [...s].map((c, i) => sw[c] ? i : -1).filter(i => i >= 0).slice(0, 8);
      for (let m = 1; m < (1 << pos.length); m++) {
        const a = [...s]; pos.forEach((p, k) => { if (m & (1 << k)) a[p] = sw[a[p]]; });
        if (MRZ.check(a.join('')) === chk) return a.join('');
      }
      return s;
    },
    clean(text) {
      const raw = String(text || '').toUpperCase().replace(/[«‹(\[{]/g, '<').replace(/[^A-Z0-9<\n]/g, '').split(/\n/).filter(l => l.length >= 25 && (l.match(/</g) || []).length >= 2);
      if (raw.length >= 2 && raw[raw.length - 2][0] === 'P') {
        let a = (raw[raw.length - 2] + '<'.repeat(44)).slice(0, 44), b = (raw[raw.length - 1] + '<'.repeat(44)).slice(0, 44);
        a = 'P' + a[1] + MRZ.toLetters(a.slice(2));
        const d = MRZ.toDigits, L = MRZ.toLetters;
        const chkDoc = d(b[9]);
        b = MRZ.fixField(b.slice(0, 9), chkDoc) + chkDoc + L(b.slice(10, 13)) + d(b.slice(13, 20)) + b[20].replace('0', 'O').replace('H', 'M') + d(b.slice(21, 28)) + b.slice(28, 42) + d(b.slice(42, 44));
        return a + '\n' + b;
      }
      if (raw.length >= 3) {
        const [a0, b0, c0] = raw.slice(-3).map(x => (x + '<'.repeat(30)).slice(0, 30));
        const d = MRZ.toDigits;
        const a = a0.slice(0, 5) + MRZ.fixField(a0.slice(5, 14), d(a0[14])) + d(a0[14]) + a0.slice(15);
        const b = d(b0.slice(0, 7)) + b0[7] + d(b0.slice(8, 15)) + MRZ.toLetters(b0.slice(15, 18)) + b0.slice(18, 29) + d(b0[29]);
        return a + '\n' + b + '\n' + MRZ.toLetters(c0);
      }
      return raw.join('\n');
    },
    worker: null,
    // zdjęcie → tekst MRZ (odczyt lokalny w przeglądarce)
    async fromPhoto(file) {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
      const W = Math.min(1800, img.naturalWidth), H = Math.round(img.naturalHeight * W / img.naturalWidth);
      const shot = (y0, y1) => {
        const c = document.createElement('canvas'); c.width = W; c.height = Math.round(H * (y1 - y0));
        const x = c.getContext('2d'); x.filter = 'grayscale(1) contrast(1.6)'; x.drawImage(img, 0, -H * y0, W, H);
        return new Promise(r => c.toBlob(b => b.arrayBuffer().then(ab => r(new Uint8Array(ab))), 'image/png'));
      };
      if (!MRZ.worker) MRZ.worker = new Worker('js/ocr-worker.js');
      const run = png => new Promise((res, rej) => { const id = Math.random(); const h = e => { if (e.data.id !== id) return; MRZ.worker.removeEventListener('message', h); e.data.error ? rej(new Error(e.data.error)) : res(e.data.text); };
        MRZ.worker.addEventListener('message', h); MRZ.worker.postMessage({ id, png }, [png.buffer]); });
      let best = '';
      for (const [a, b] of [[0.6, 1], [0.4, 1], [0, 1]]) {
        const txt = MRZ.clean(await run(await shot(a, b)));
        const r = MRZ.parse(txt);
        if (r && r.ok) { URL.revokeObjectURL(img.src); return txt; }
        if (txt.length > best.length) best = txt;
      }
      URL.revokeObjectURL(img.src);
      return best;
    },
    parse(text) {
      const lines = String(text || '').toUpperCase().replace(/[«‹]/g, '<').split(/\r?\n/).map(l => l.replace(/\s/g, '')).filter(Boolean);
      if (!lines.length) return null;
      if (lines.length >= 2 && lines[0].length === 44 && lines[1].length === 44 && lines[0][0] === 'P') {
        const [a, b] = lines, n = MRZ.names(a.slice(5));
        const doc = b.slice(0, 9), birth = b.slice(13, 19), exp = b.slice(21, 27);
        const ok = MRZ.check(doc) === b[9] && MRZ.check(birth) === b[19] && MRZ.check(exp) === b[27]
          && MRZ.check(b.slice(0, 10) + b.slice(13, 20) + b.slice(21, 43)) === b[43];
        return { ok, type: 'passport', last: n.last, first: n.first, doc: doc.replace(/</g, ''), nat: b.slice(10, 13).replace(/</g, ''), birth: MRZ.date(birth), sex: b[20] === 'M' ? 'm' : b[20] === 'F' ? 'f' : '', expiry: MRZ.date(exp, true) };
      }
      if (lines.length >= 3 && lines.every(l => l.length === 30)) {
        const [a, b, c] = lines, n = MRZ.names(c);
        const doc = a.slice(5, 14), birth = b.slice(0, 6), exp = b.slice(8, 14);
        const ok = MRZ.check(doc) === a[14] && MRZ.check(birth) === b[6] && MRZ.check(exp) === b[14]
          && MRZ.check(a.slice(5, 30) + b.slice(0, 7) + b.slice(8, 15) + b.slice(18, 29)) === b[29];
        return { ok, type: 'id_card', last: n.last, first: n.first, doc: doc.replace(/</g, ''), nat: b.slice(15, 18).replace(/</g, ''), birth: MRZ.date(birth), sex: b[7] === 'M' ? 'm' : b[7] === 'F' ? 'f' : '', expiry: MRZ.date(exp, true) };
      }
      return { ok: false };
    },
  };
  AL.mrz = MRZ;

  const salary = x => {
    if (x.salary_from == null && x.salary_to == null) return '';
    const n = v => Number(v).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
    return (x.salary_from != null ? n(x.salary_from) : '') + (x.salary_to != null && x.salary_to !== x.salary_from ? '–' + n(x.salary_to) : '') + ' ' + (x.currency || 'PLN') + ' / ' + U().t('rc_su_' + (x.salary_unit || 'h'));
  };

  // ---------- link polecający ----------
  async function refSheet(vac) {
    const { t, esc, openSheet, toast, ST } = U();
    let code;
    try { code = await ST.api.refLink(vac.id); } catch (e) { return toast(t('err_' + String(e.code || 'error').toLowerCase()), 'bad'); }
    const url = location.origin + location.pathname + '?apply=' + code;
    openSheet(`<h2>${t('rc_ref_title')}</h2><p><b>${esc(vac.title)}</b></p><p class="muted small">${t('rc_ref_hint')}</p>
      <input readonly id="ru" value="${esc(url)}" aria-label="${t('rc_ref_title')}"><div class="actions wrap"><button class="btn primary" id="rcp">${t('copy')}</button>
      ${navigator.share ? `<button class="btn" id="rsh">${t('rc_share')}</button>` : ''}</div><div id="rqr" class="qr"></div>`, el => {
      f(el, 'rcp').onclick = async () => { try { await navigator.clipboard.writeText(url); toast(t('copied'), 'good'); } catch (e) { f(el, 'ru').select(); } };
      const sh = f(el, 'rsh'); if (sh) sh.onclick = () => navigator.share({ title: vac.title, url }).catch(() => {});
      try { if (window.QRCode) new window.QRCode(f(el, 'rqr'), { text: url, width: 180, height: 180 }); } catch (e) { /* */ }
    });
  }

  // ---------- import ofert z Hrappki (plik JSON z formularzy rekrutacji) ----------
  function mapHrappka(o, projs) {
    const clean = x => String(x || '').replace(/•\s*\n\s*/g, '• ').replace(/\n{3,}/g, '\n\n').trim();
    const byName = n => (projs.find(p => p.name.toLowerCase() === n.toLowerCase()) || {}).id || null;
    let loc = String(o.location || '').trim(), client = String(o.client || '').trim(), pid = null;
    if (/\bK3\b/.test(loc)) { pid = byName('Animex K3'); loc = loc.replace(/^K3\s*/, '') + ' (Animex K3)'; }
    else if (/\bK2\b/.test(loc)) { pid = byName('Animex K2'); loc = loc.replace(/^K2\s*/, '') + ' (Animex K2)'; }
    else if (/suwałki/i.test(loc)) pid = byName('Animex Suwałki');
    else if (/bida/i.test(client)) pid = projs.filter(p => /bida/i.test(p.name)).map(p => p).find(p => loc && p.name.toLowerCase().includes(loc.toLowerCase().slice(0, 5)))?.id || null;
    else { const p = projs.find(p => client && p.name.toLowerCase().includes(client.toLowerCase())); pid = p ? p.id : null; }
    if (loc === 'Trybunalski') loc = 'Piotrków Trybunalski';
    loc = loc.replace(/^(\S+)\s+\1$/, '$1');
    const sf = o.sf ? Number(o.sf) : null, st2 = o.st ? Number(o.st) : null;
    const i18n = {}; Object.entries(o.i18n || {}).forEach(([l, x]) => { i18n[l] = {}; Object.entries(x).forEach(([k, v]) => { i18n[l][k] = clean(v); }); });
    return { hrappka_id: o.hid, title: String(o.title || '').trim(), client, project_id: pid, location: loc, description: clean(o.description), requirements: clean(o.requirements), offer: clean(o.offer),
      contract_type: /o pracę/i.test(o.contract || '') ? 'uop' : /zlecenie/i.test(o.contract || '') ? 'zlecenie' : 'other', salary_from: sf, salary_to: st2, salary_unit: (sf || 0) >= 1000 ? 'month' : 'h',
      currency: o.cur || 'PLN', work_hours: o.hf && !(o.hf === '00:00' && o.ht === '00:00') ? o.hf + '–' + o.ht : '', needed: Number(o.qty) || 0,
      start_date: o.df || '', end_date: o.dt || '', active: !(o.dt && o.dt < new Date().toISOString().slice(0, 10)), extra: clean(o.extra), i18n };
  }
  async function importHrappka() {
    const { t, toast, render, ST } = U();
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const file = inp.files && inp.files[0]; if (!file) return;
      if (file.size > 3e6) return toast(t('err_too_big'), 'bad');
      let list; try { list = JSON.parse(await file.text()); } catch (e) { return toast(t('rc_imp_bad'), 'bad'); }
      if (!Array.isArray(list) || !list.length || !list.every(o => o && o.hid && o.title)) return toast(t('rc_imp_bad'), 'bad');
      if (!confirm(t('rc_imp_q', { n: list.length }))) return;
      const projs = (ST.struct && ST.struct.projects) || [];
      let ok = 0, bad = 0;
      for (const o of list) { try { await ST.api.vacancySave(mapHrappka(o, projs)); ok++; } catch (e) { bad++; console.warn('import', o.hid, e); } toast(t('rc_imp_progress', { n: ok + bad, all: list.length })); }
      toast(t('rc_imp_done', { n: ok, bad }), bad ? 'bad' : 'good'); render();
    };
    inp.click();
  }

  // ---------- ekran działu rekrutacji ----------
  async function renderRecruit(v) {
    const { ST, t, esc, header, guard, render, icon, fDate } = U();
    const S = st(), me = ST.recruitMe || {};
    const segs = ['vacancies', 'candidates', me.head && 'access'].filter(Boolean);
    if (!segs.includes(S.seg)) S.seg = 'vacancies';
    v.innerHTML = `${header(t('menu_recruit'), t('menu_recruit_sub'))}
      <div class="seg wrap">${segs.map(s => `<button class="${S.seg === s ? 'on' : ''}" data-seg="${s}">${t('rc_seg_' + s)}</button>`).join('')}</div><div id="rv"><div class="loading"></div></div>`;
    v.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { S.seg = b.dataset.seg; render(); });
    const rv = f(v, 'rv');
    if (S.seg === 'vacancies') {
      const list = await guard(() => ST.api.vacancyList()) || [];
      const q = (S.vq || '').toLowerCase();
      const shown = list.filter(x => (S.vall || x.active) && (!q || [x.title, x.location, x.client, x.project].join(' ').toLowerCase().includes(q)));
      rv.innerHTML = `<div class="scopebar"><input type="search" id="vq" placeholder="${t('search')}" value="${esc(S.vq || '')}" aria-label="${t('search')}">
          <label class="check"><input type="checkbox" id="vall" ${S.vall ? 'checked' : ''}> ${t('rc_show_closed')}</label></div>
        ${me.editor ? `<div class="actions wrap"><button class="btn primary" id="nv">+ ${t('pt_add_vacancy')}</button><button class="btn" id="vimp">${icon('upload')}${t('rc_imp')}</button></div>` : `<p class="muted small">${t('rc_vac_readonly')}</p>`}
        <div class="vac-grid">${shown.map(x => `<div class="card vac-card ${x.active ? '' : 'off'}">
          <div class="row-between"><b class="grow">${esc(x.title)} <small class="muted">#${x.ref_no || ''}</small></b>${x.active ? '' : P().pill('inactive', 'pt_v_')}</div>
          <small class="muted">${esc([x.client || x.project, x.location, x.owner].filter(Boolean).join(' · '))}</small>
          ${salary(x) ? `<small>${esc(salary(x))}</small>` : ''}
          <div class="vac-stats"><span><b>${x.cand_new || 0}</b><small>${t('rc_new')}</small></span><span><b>${x.cand_process || 0}</b><small>${t('rc_in_process')}</small></span>
            <span class="${x.cand_review ? 'warn' : ''}"><b>${x.cand_review || 0}</b><small>${t('rc_to_review')}</small></span><span><b>${x.filled}</b><small>${t('pt_filled')}</small></span><span><b>${x.needed}</b><small>${t('rc_places')}</small></span><span><b>${x.open}</b><small>${t('rc_missing')}</small></span></div>
          <div class="actions wrap"><button class="btn small" data-vo="${x.id}">${me.editor ? icon('edit') + t('edit') : t('rc_details')}</button>
            <button class="btn small" data-vc="${x.id}">${t('rc_candidates')}</button><button class="btn small" data-va="${x.id}">+ ${t('pt_candidate')}</button>
            ${x.active ? `<button class="btn small ghost" data-vr="${x.id}">${icon('key')}${t('rc_ref_short')}</button>` : ''}</div></div>`).join('') || `<p class="muted">${t('pt_no_vacancies')}</p>`}</div>
        <div class="actions wrap"><button class="btn ghost" id="vexp">${icon('sheet')}${t('menu_export')}</button></div>`;
      f(rv, 'vq').oninput = e => { S.vq = e.target.value; clearTimeout(S.vt); S.vt = setTimeout(render, 350); };
      f(rv, 'vall').onchange = e => { S.vall = e.target.checked; render(); };
      if (f(rv, 'nv')) f(rv, 'nv').onclick = () => P().vacancyForm(null);
      if (f(rv, 'vimp')) f(rv, 'vimp').onclick = importHrappka;
      const by = id => list.find(x => x.id === id);
      rv.querySelectorAll('[data-vo]').forEach(b => b.onclick = () => P().vacancyForm(by(b.dataset.vo)));
      rv.querySelectorAll('[data-vc]').forEach(b => b.onclick = () => { S.seg = 'candidates'; S.vac = b.dataset.vc; render(); });
      rv.querySelectorAll('[data-va]').forEach(b => b.onclick = async () => { const partners = await ST.api.partnerList().catch(() => []); P().candidateForm(null, { vacancies: list, partners, vacancy: b.dataset.va }); });
      rv.querySelectorAll('[data-vr]').forEach(b => b.onclick = () => refSheet(by(b.dataset.vr)));
      f(rv, 'vexp').onclick = () => AL.exportObjects('wakaty', list, [['ref_no', '#'], ['title', t('pt_title')], ['client', t('rc_client')], ['project', t('project')], ['position', t('rc_position')], ['location', t('pt_location')],
        ['owner', t('rc_owner')], [x => x.contract_type ? t('rc_ct_' + x.contract_type) : '', t('rc_contract')], [x => salary(x), t('rc_salary')], ['work_hours', t('rc_work_hours')], ['start_date', t('pt_start')], ['end_date', t('pt_end')],
        ['needed', t('pt_needed')], ['filled', t('pt_filled')], ['open', t('pt_open')], ['cand_new', t('rc_new')], ['cand_process', t('rc_in_process')], ['cand_review', t('rc_to_review')], [x => x.active ? '1' : '0', t('pt_active')],
        ['description', t('pt_description')], ['requirements', t('rc_requirements')], ['offer', t('rc_offer')]]);
    } else if (S.seg === 'candidates') {
      const [list, vacs, partners] = await Promise.all([guard(() => ST.api.candidateList(null, S.review ? 'review' : (S.status || null))), guard(() => ST.api.vacancyList()), ST.api.partnerList().catch(() => [])]);
      const q = (S.q || '').toLowerCase();
      const rows = (list || []).filter(c => (!S.vac || c.vacancy_id === S.vac) && (!q || [c.first_name, c.last_name, c.phone, c.email, c.doc_no, c.nationality].join(' ').toLowerCase().includes(q)));
      const pend = (list || []).filter(c => c.review === 'pending').length;
      rv.innerHTML = `<div class="scopebar"><select id="fv" aria-label="${t('pt_vacancy')}"><option value="">${t('rc_all_vacancies')}</option>${(vacs || []).map(x => `<option value="${x.id}" ${S.vac === x.id ? 'selected' : ''}>${esc(x.title)}${x.location ? ' · ' + esc(x.location) : ''}</option>`).join('')}</select>
          <select id="fs" aria-label="${t('status')}" ${S.review ? 'disabled' : ''}><option value="">${t('pt_all_statuses')}</option>${[...P().STATUSES, 'duplicate'].map(s => `<option value="${s}" ${S.status === s ? 'selected' : ''}>${esc(t('pt_st_' + s))}</option>`).join('')}</select>
          <input type="search" id="fq" placeholder="${t('rc_search_cand')}" value="${esc(S.q || '')}" aria-label="${t('rc_search_cand')}"></div>
        <div class="actions wrap"><button class="btn ${S.review ? 'primary' : ''}" id="frv">${t('rc_review_queue')}${pend && !S.review ? ' (' + pend + ')' : ''}</button><button class="btn primary" id="nc">+ ${t('pt_cand_add')}</button></div>
        ${P().candRows(rows, true)}
        <div class="actions wrap"><button class="btn ghost" id="cexp">${icon('sheet')}${t('menu_export')}</button></div>`;
      f(rv, 'fv').onchange = e => { S.vac = e.target.value; render(); };
      f(rv, 'fs').onchange = e => { S.status = e.target.value; render(); };
      f(rv, 'fq').oninput = e => { S.q = e.target.value; clearTimeout(S.ct); S.ct = setTimeout(render, 350); };
      f(rv, 'frv').onclick = () => { S.review = !S.review; render(); };
      f(rv, 'nc').onclick = () => P().candidateForm(null, { vacancies: vacs || [], partners: partners || [], vacancy: S.vac });
      rv.querySelectorAll('[data-c]').forEach(b => b.onclick = () => P().candidateSheet(rows.find(c => c.id === b.dataset.c), { staff: true, vacancies: vacs || [], partners: partners || [] }));
      const qk = ['position', 'residence', 'education', 'languages', 'profession', 'planned_arrival', 'actual_arrival', 'referrer', 'permit_status', 'pesel', 'whatsapp'];
      f(rv, 'cexp').onclick = () => AL.exportObjects('kandydaci', rows, [...P().candCols(t), ['email', t('email')], ['birth_date', t('pt_birth')], [c => t('rc_src_' + (c.source || 'own')), t('rc_source')], ['ref', t('rc_ref_short')], ['recruiter', t('rc_recruiter')],
        [c => c.review ? t('rc_rv_' + c.review) : '', t('rc_review_title')], ...qk.map(k => [c => (c.data || {})[k] || '', t('rc_q_' + k)])]);
    } else {
      const [perms, users] = await Promise.all([guard(() => ST.api.recruitPerms()), ST.api.users().catch(() => [])]);
      const ids = new Set((perms || []).map(p => p.id));
      const cand = (users || []).filter(u => !ids.has(u.id) && !['worker', 'leader', 'partner', 'former', 'candidate'].includes(u.role));
      rv.innerHTML = `<p class="muted small">${t('rc_access_hint')}</p>
        <div class="list">${(perms || []).map(p => `<div class="row"><span class="grow"><b>${esc(p.name)}</b><small>${p.head ? t('rc_head') : t('rc_editor')}</small></span>
          ${me.super ? `<button class="btn small" data-hd="${p.id}" data-on="${p.head ? 0 : 1}">${p.head ? t('rc_unset_head') : t('rc_set_head')}</button>` : ''}
          <button class="btn small ghost" data-off="${p.id}">${t('hc_revoke')}</button></div>`).join('') || `<p class="muted small">—</p>`}</div>
        <form class="form inline-form" id="raf"><select id="rau" aria-label="${t('full_name')}">${cand.map(u => `<option value="${u.id}">${esc(u.full_name)} · ${esc(t('role_' + u.role))}</option>`).join('')}</select><button class="btn primary" ${cand.length ? '' : 'disabled'}>${t('rc_grant_edit')}</button></form>`;
      const set = async (u, edit, head) => { const ok = await guard(async () => { await ST.api.recruitPermSet(u, edit, head); return true; }); if (ok) { U().toast(t('saved'), 'good'); render(); } };
      rv.querySelectorAll('[data-off]').forEach(b => b.onclick = () => set(b.dataset.off, false, false));
      rv.querySelectorAll('[data-hd]').forEach(b => b.onclick = () => set(b.dataset.hd, true, b.dataset.on === '1'));
      f(rv, 'raf').onsubmit = e => { e.preventDefault(); set(val(rv, 'rau'), true, false); };
    }
  }

  // ---------- publiczny formularz zgłoszenia (bez logowania) ----------
  const APPLY_LANGS = [['pl', 'Polski'], ['uk', 'Українська'], ['en', 'English'], ['ru', 'Русский'], ['es', 'Español'], ['pt', 'Português'], ['ne', 'नेपाली'], ['ro', 'Română']];
  async function renderApply(code, api) {
    const { t, esc } = U();
    const ST = U().ST;
    const root = document.getElementById('apply-root') || document.querySelector('main') || document.body;
    let info = null;
    try { info = await api.applyInfo(code); } catch (e) { info = null; }
    const draw = () => {
      if (!info) { root.innerHTML = `<div class="apply"><div class="card"><h2>${t('ap_not_found')}</h2><p>${t('ap_not_found_text')}</p></div></div>`; return; }
      const tr = (info.i18n || {})[ST.lang] || {};
      const pick = k => tr[k] || info[k] || '';
      root.innerHTML = `<div class="apply"><div class="row-between"><img src="logo.webp" alt="Alimat Group" class="apply-logo"><select id="al" aria-label="Language">${APPLY_LANGS.map(([k, n]) => `<option value="${k}" ${ST.lang === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="card"><h1>${esc(pick('title'))}</h1><p class="muted">${esc([info.location, salary(info), info.work_hours].filter(Boolean).join(' · '))}</p>
          ${pick('description') ? `<h3>${t('pt_description')}</h3><p class="pre">${esc(pick('description'))}</p>` : ''}
          ${pick('requirements') ? `<h3>${t('rc_requirements')}</h3><p class="pre">${esc(pick('requirements'))}</p>` : ''}
          ${pick('offer') ? `<h3>${t('rc_offer')}</h3><p class="pre">${esc(pick('offer'))}</p>` : ''}
          ${info.housing ? `<h3>${t('pt_housing')}</h3><p class="pre">${esc(info.housing)}</p>` : ''}</div>
        <form class="form card" id="af"><h2>${t('ap_form')}</h2>
          <div class="two"><div><label for="a1">${t('pt_first')} *</label><input id="a1" required maxlength="100" autocomplete="given-name"></div><div><label for="a2">${t('pt_last')} *</label><input id="a2" required maxlength="100" autocomplete="family-name"></div></div>
          <p class="muted small">${t('ap_name_hint')}</p>
          <div class="two"><div><label for="a3">${t('pt_phone')} *</label><input id="a3" type="tel" required maxlength="30" autocomplete="tel" placeholder="+48…"></div><div><label for="a4">${t('email')}</label><input id="a4" type="email" maxlength="120" autocomplete="email"></div></div>
          <div class="two"><div><label for="a5">${t('pt_birth')}</label><input id="a5" type="date"></div><div><label for="a6">${t('pt_nationality')}</label><input id="a6" maxlength="60"></div></div>
          <div class="two"><div><label for="a7">${t('rc_q_residence')}</label><input id="a7" maxlength="100"></div><div><label for="a8">${t('rc_q_planned_arrival')}</label><input id="a8" type="date"></div></div>
          <label for="a9">${t('rc_q_languages')}</label><input id="a9" maxlength="200">
          <label for="a10">${t('ap_message')}</label><textarea id="a10" rows="3" maxlength="1000"></textarea>
          <label class="check"><input type="checkbox" id="ac" required> <span>${t('ap_consent')}</span></label>
          <button class="btn primary wide">${t('ap_send')}</button></form></div>`;
      f(root, 'al').onchange = e => { ST.lang = e.target.value; try { localStorage.setItem('alimat-lang', ST.lang); } catch (x) { /* */ } draw(); };
      f(root, 'af').onsubmit = async e => {
        e.preventDefault();
        const b = e.target.querySelector('button'); b.disabled = true;
        try {
          await api.applyPublic(code, { first_name: val(root, 'a1'), last_name: val(root, 'a2'), phone: val(root, 'a3'), email: val(root, 'a4'), birth_date: val(root, 'a5'), nationality: val(root, 'a6'),
            residence: val(root, 'a7'), planned_arrival: val(root, 'a8'), languages: val(root, 'a9'), message: val(root, 'a10'), consent: f(root, 'ac').checked, lang: ST.lang });
          root.innerHTML = `<div class="apply"><div class="card"><h2>${t('ap_thanks')}</h2><p>${t('ap_thanks_text')}</p></div></div>`;
        } catch (x) { b.disabled = false; U().toast(t(x && x.code === 'TOO_MANY' ? 'err_too_many' : 'ap_error'), 'bad'); }
      };
    };
    draw();
  }

  AL.rc = { refSheet, renderApply };
  AL.screens = Object.assign(AL.screens || {}, { recruit: renderRecruit });
})();
