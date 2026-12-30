/* ALIMAT Connect — Kadry: elastyczne kolumny płacowe (szablon firmy + kolumny projektu), rodzaj umowy,
   L4 i urlop wpisywane „od – do” i liczone jak w Optimie, premie, kary i własne kolumny.
   Kolumny tworzą tylko główny administrator i główna kadrowa; wpisy robi kadrowa projektu. Uprawnienia sprawdza baza (comp_*, contract_*). */
(function () {
  const AL = window.AL;
  const U = () => AL.ui;
  const KINDS = ['uop', 'zlecenie', 'b2b', 'other'];
  const INPUTS = ['amount', 'hours', 'days', 'range'];
  const OPS = ['add', 'sub', 'sub_due', 'info'];
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const monthOf = d => (d || today()).slice(0, 7);
  const zl = v => v == null || v === '' ? '—' : Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł';
  const num = v => v == null ? '' : Number(v).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
  const st = () => { const S = U().ST; if (!S.hc) S.hc = { seg: 'grid', p: '', m: monthOf(), q: '' }; return S.hc; };
  const val = (el, id) => { const x = el.querySelector('#' + id); return x ? (x.type === 'checkbox' ? x.checked : x.value.trim()) : ''; };
  const sign = op => op === 'add' ? '+' : op === 'info' ? '' : '−';
  const err = e => { const { t, toast } = U(); toast(e && e.code === 'DUPLICATE' ? t('hc_err_dup') : t('err_' + String((e && e.code) || 'error').toLowerCase()), 'bad'); };

  function projects() {
    const { ST, targetProjects } = U();
    return targetProjects(ST.me).filter(p => p.kind !== 'office');
  }

  // ---------- wyjaśnienie wyliczenia ----------
  function calcText(c, comp) {
    const { t } = U();
    if (!c) return '';
    if (c.contract && Number(c.pct) === 0) return t('hc_calc_zero', { k: t('hc_k_' + c.contract) });
    if (comp && comp.kind === 'l4' || c.daily != null) return t('hc_calc_l4', { months: c.months || 0, avg: zl(c.avg), base: zl(c.base), daily: zl(c.daily), pct: num(c.pct), days: c.days, amount: zl(c.amount) });
    if (comp && comp.kind === 'urlop' || c.workdays != null) return t('hc_calc_urlop', { rate: zl(c.rate), wd: c.workdays, h: num(c.hours), pct: num(c.pct), amount: zl(c.amount) });
    return t('hc_calc_simple', { pct: num(c.pct), amount: zl(c.amount) });
  }

  // ---------- umowa osoby ----------
  async function contractSheet(row, canEdit, after) {
    const { t, esc, openSheet, closeSheet, guard, toast, ST, fDate } = U();
    const hist = await guard(() => ST.api.contractHistory(row.id)); if (!hist) return;
    openSheet(`<h2>${t('hc_contract')}: ${esc(row.name)}</h2>
      ${canEdit ? `<form class="form" id="kf"><div class="two"><div><label for="kk">${t('hc_contract_kind')}</label><select id="kk">${KINDS.map(k => `<option value="${k}" ${row.contract && row.contract.kind === k ? 'selected' : ''}>${t('hc_k_' + k)}</option>`).join('')}</select></div>
        <div><label for="kd">${t('valid_from')}</label><input id="kd" type="date" required value="${st().m}-01"></div></div>
        <div class="two"><div><label for="kh">${t('hc_hpd')}</label><input id="kh" type="number" min="1" max="24" step="0.5" value="${row.contract ? row.contract.hpd : 8}"></div>
        <div><label for="kn">${t('note')}</label><input id="kn" maxlength="200"></div></div>
        <p class="muted small">${t('hc_contract_hint')}</p><button class="btn primary">${t('save')}</button></form>` : ''}
      <h3>${t('hc_history')}</h3>${hist.length ? `<div class="list">${hist.map(h => `<div class="row"><span class="pill">${t('hc_k_' + h.kind)}</span><span class="grow">${t('from_date', { date: fDate(h.from) })} · ${num(h.hpd)} h/${t('per_day')}<small>${esc([h.by, h.note].filter(Boolean).join(' · '))}</small></span></div>`).join('')}</div>` : `<p class="muted small">${t('hc_no_contract')}</p>`}`, el => {
      const f = el.querySelector('#kf'); if (!f) return;
      f.onsubmit = async e => {
        e.preventDefault();
        const ok = await guard(async () => { await ST.api.contractSet(row.id, val(f, 'kk'), val(f, 'kh'), val(f, 'kd'), val(f, 'kn')); return true; });
        if (ok) { closeSheet(); toast(t('saved'), 'good'); after(); }
      };
    });
  }

  // ---------- wpisy osoby w kolumnie ----------
  function entrySheet(row, comp, g, after) {
    const { t, esc, openSheet, closeSheet, toast, ST, fDate } = U();
    const S = st();
    const list = row.entries.filter(e => e.component_id === comp.id);
    const range = comp.input === 'range';
    const m0 = S.m + '-01';
    const unit = { amount: t('hc_in_amount'), hours: t('hc_in_hours'), days: t('hc_in_days') }[comp.input];
    openSheet(`<h2>${esc(comp.name)}: ${esc(row.name)}</h2>
      <p class="small muted">${t('hc_contract')}: <b>${row.contract ? t('hc_k_' + row.contract.kind) : t('hc_no_contract_short')}</b> · ${t('hc_pct_for')}: ${KINDS.map(k => `${t('hc_k_' + k)} ${num((comp.pct || {})[k])}%`).join(', ')}</p>
      ${!row.contract && (comp.kind === 'l4' || comp.kind === 'urlop') ? `<p class="warn small">${t('hc_need_contract')}</p>` : ''}
      ${list.length ? `<div class="list">${list.map(e => `<div class="row"><span class="grow">${e.from ? esc(fDate(e.from) + ' – ' + fDate(e.to)) : num(e.qty) + (unit ? ' ' + esc(unit) : '')}
          <small>${esc(calcText(e.calc, comp))}${e.override ? ' · ' + t('hc_override_on') : ''}${e.note ? ' · ' + esc(e.note) : ''}</small></span>
          <b>${sign(comp.op)} ${zl(e.amount)}</b>${g.can_edit ? `<button class="iconbtn" data-x="${e.id}" aria-label="${t('cancel')}">×</button>` : ''}</div>`).join('')}</div>` : `<p class="muted small">${t('hc_no_entries')}</p>`}
      ${g.can_edit ? `<form class="form card calm" id="ef"><h3>${t('hc_add_entry')}</h3>
        ${range ? `<div class="two"><div><label for="ea">${t('date_from')}</label><input id="ea" type="date" required value="${m0}"></div><div><label for="eb">${t('date_to')}</label><input id="eb" type="date" required value="${m0}"></div></div>`
          : `<label for="eq">${esc(unit)}</label><input id="eq" type="number" min="0" step="0.01" required>`}
        <div class="card calm small" id="epv">${t('hc_preview_hint')}</div>
        <details><summary class="small">${t('hc_override')}</summary><label for="eo">${t('hc_override_amount')}</label><input id="eo" type="number" min="0" step="0.01"><p class="muted small">${t('hc_override_hint')}</p></details>
        <label for="en">${t('note')}</label><input id="en" maxlength="300">
        <div class="actions"><button type="button" class="btn" id="epb">${t('hc_preview')}</button><button class="btn primary">${t('save')}</button></div></form>` : ''}`, el => {
      el.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => {
        const r = prompt(t('hc_cancel_reason')); if (r == null) return;
        try { await ST.api.compEntryCancel(b.dataset.x, r); toast(t('saved'), 'good'); closeSheet(); after(); } catch (e) { err(e); }
      });
      const f = el.querySelector('#ef'); if (!f) return;
      const body = () => ({ user_id: row.id, component_id: comp.id, date_from: range ? val(f, 'ea') : null, date_to: range ? val(f, 'eb') : null, qty: range ? null : val(f, 'eq'), month: m0, override_amount: val(f, 'eo') || null, note: val(f, 'en') });
      const pv = f.querySelector('#epv');
      f.querySelector('#epb').onclick = async () => {
        const b = body();
        if (range && (!b.date_from || !b.date_to || b.date_to < b.date_from)) return toast(t('err_invalid'), 'bad');
        if (range && b.date_from.slice(0, 7) !== b.date_to.slice(0, 7)) { pv.textContent = t('hc_split_months'); return; }
        try { const c = await ST.api.compPreview(b); pv.innerHTML = `<b>${zl(c.amount)}</b><br>${esc(calcText(c, comp))}`; } catch (e) { err(e); }
      };
      f.onsubmit = async e => {
        e.preventDefault();
        const b = body();
        if (range && b.date_to < b.date_from) return toast(t('err_invalid'), 'bad');
        try { const ids = await ST.api.compEntrySave(b); toast(ids && ids.length > 1 ? t('hc_saved_split', { n: ids.length }) : t('saved'), 'good'); closeSheet(); after(); } catch (x) { err(x); }
      };
    });
  }

  // ---------- tabela miesiąca ----------
  async function gridView(box) {
    const { ST, t, esc, icon, guard, render, $$ } = U();
    const S = st();
    const g = await guard(() => ST.api.compGrid(S.p, S.m + '-01'));
    if (!g) { box.innerHTML = ''; return; }
    const cols = g.columns;
    const sumOf = (r, c) => r.entries.filter(e => e.component_id === c.id).reduce((n, e) => n + Number(e.amount || 0), 0);
    const daysOf = (r, c) => r.entries.filter(e => e.component_id === c.id && e.from).reduce((n, e) => n + ((new Date(e.to) - new Date(e.from)) / 864e5 + 1), 0);
    const net = r => cols.reduce((n, c) => n + (c.op === 'add' ? 1 : c.op === 'info' ? 0 : -1) * sumOf(r, c), 0);
    const draw = () => {
      const q = (S.q || '').toLowerCase();
      const rows = g.rows.filter(r => !q || (r.name + ' ' + (r.employee_no || '')).toLowerCase().includes(q));
      const noK = g.rows.filter(r => !r.contract).length;
      box.innerHTML = `${noK ? `<p class="warn small">${t('hc_missing_contracts', { n: noK })}</p>` : ''}
        <div class="tbl-wrap"><table class="tbl hc"><thead><tr><th>${t('full_name')}</th><th>${t('hc_contract')}</th><th>${t('ts_hours')}</th>
          ${cols.map(c => `<th title="${esc(t('hc_op_' + c.op))}">${esc(c.name)}<small>${sign(c.op)}</small></th>`).join('')}<th>${t('hc_net')}</th></tr></thead>
          <tbody>${rows.map(r => `<tr><td><b>${esc(r.name)}</b><small>${esc(r.employee_no || '')}</small></td>
            <td><button class="link" data-k="${r.id}">${r.contract ? t('hc_k_' + r.contract.kind) : `<span class="warn">${t('hc_set')}</span>`}</button></td>
            <td>${num(r.hours)}</td>
            ${cols.map(c => { const s = sumOf(r, c), d = daysOf(r, c); return `<td><button class="cellbtn ${s ? '' : 'empty'}" data-e="${r.id}|${c.id}" aria-label="${esc(c.name + ' — ' + r.name)}">${s || d ? zl(s) : (g.can_edit ? '+' : '·')}${d ? `<small>${t('days_n', { n: d })}</small>` : ''}</button></td>`; }).join('')}
            <td><b>${zl(net(r))}</b></td></tr>`).join('') || `<tr><td colspan="${cols.length + 4}" class="muted">${t('pay_empty')}</td></tr>`}</tbody></table></div>
        <div class="actions"><button class="btn ghost" id="hc-x">${icon('sheet')}${t('export')}</button><button class="btn ghost" id="hc-xd">${icon('sheet')}${t('hc_export_detail')}</button></div>
        <p class="muted small">${t('hc_grid_hint')}</p>`;
      $$('[data-k]', box).forEach(b => b.onclick = () => contractSheet(g.rows.find(r => r.id === b.dataset.k), g.can_edit, render));
      $$('[data-e]', box).forEach(b => b.onclick = () => { const [u, c] = b.dataset.e.split('|'); entrySheet(g.rows.find(r => r.id === u), cols.find(x => x.id === c), g, render); });
      const pname = (ST.struct.projects.find(p => p.id === S.p) || {}).name || '';
      box.querySelector('#hc-x').onclick = () => AL.exportCSV(`${t('menu_hrcomp')}_${pname}_${S.m}`, [[t('full_name'), t('employee_no'), t('hc_contract'), t('ts_hours'), t('rate'), ...cols.map(c => c.name + ' (' + sign(c.op) + ')'), t('hc_net')],
        ...g.rows.map(r => [r.name, r.employee_no, r.contract ? t('hc_k_' + r.contract.kind) : '', Number(r.hours), r.rate, ...cols.map(c => sumOf(r, c)), net(r)])]);
      box.querySelector('#hc-xd').onclick = () => AL.exportCSV(`${t('menu_hrcomp')}_${pname}_${S.m}_${t('export_detail')}`, [[t('full_name'), t('employee_no'), t('hc_column'), t('date_from'), t('date_to'), t('hc_qty'), t('amount'), t('hc_override'), t('hc_calc'), t('note')],
        ...g.rows.flatMap(r => r.entries.map(e => { const c = cols.find(x => x.id === e.component_id) || {}; return [r.name, r.employee_no, c.name || e.code, e.from, e.to, e.qty, Number(e.amount), !!e.override, calcText(e.calc, c), e.note]; }))]);
    };
    draw();
    const qi = document.getElementById('hcq'); if (qi) qi.oninput = e => { S.q = e.target.value; draw(); };
  }

  // ---------- kolumny ----------
  function compForm(c, projectId, after) {
    const { t, esc, openSheet, closeSheet, toast, ST } = U();
    const kind = c ? c.kind : 'manual', pct = (c && c.pct) || { uop: 100, zlecenie: 100, b2b: 100, other: 100 };
    const sys = kind !== 'manual';
    openSheet(`<h2>${c ? t('hc_col_edit') : t('hc_col_add')}</h2>
      <p class="small muted">${c && c.project_id || projectId ? t('hc_scope_project', { p: esc(U().pName(c ? c.project_id : projectId)) }) : t('hc_scope_template')}</p>
      <form class="form" id="cf"><label for="cn">${t('hc_col_name')}</label><input id="cn" required maxlength="80" value="${c ? esc(c.name) : ''}">
        ${sys ? `<p class="small card calm">${t('hc_sys_' + kind)}</p>` : `<div class="two"><div><label for="ci">${t('hc_input')}</label><select id="ci">${INPUTS.map(x => `<option value="${x}" ${c && c.input === x ? 'selected' : ''}>${t('hc_in_' + x)}</option>`).join('')}</select></div>
          <div><label for="co">${t('hc_op')}</label><select id="co">${OPS.map(x => `<option value="${x}" ${c && c.op === x ? 'selected' : ''}>${t('hc_op_' + x)}</option>`).join('')}</select></div></div>
          <label class="check"><input type="checkbox" id="cr" ${c && c.uses_rate ? 'checked' : ''}> ${t('hc_uses_rate')}</label>`}
        <label>${t('hc_pct_title')}</label><div class="two">${KINDS.map(k => `<div><label for="cp-${k}" class="small">${t('hc_k_' + k)}</label><input id="cp-${k}" type="number" min="0" max="1000" step="0.01" value="${num(pct[k]).replace(',', '.')}"></div>`).join('')}</div>
        <p class="muted small">${t('hc_pct_hint')}</p>
        ${kind === 'l4' ? `<div class="two"><div><label for="cx">${t('hc_reduction')}</label><input id="cx" type="number" min="0" max="100" step="0.01" value="${c.reduction}"></div><div><label for="cb">${t('hc_min_base')}</label><input id="cb" type="number" min="0" step="0.01" value="${c.min_base == null ? '' : c.min_base}"></div></div>` : ''}
        ${sys ? `<label for="cm">${t('hc_months')}</label><input id="cm" type="number" min="1" max="12" value="${c.months}">` : ''}
        <label class="check"><input type="checkbox" id="cv" ${!c || c.visible_to_worker ? 'checked' : ''}> ${t('hc_visible')}</label>
        ${c ? `<label class="check"><input type="checkbox" id="ca" ${c.active ? 'checked' : ''}> ${t('hc_active')}</label>` : ''}
        <label for="cs">${t('hc_sort')}</label><input id="cs" type="number" min="0" max="999" value="${c ? c.sort : 100}">
        <button class="btn primary">${t('save')}</button></form>`, el => {
      const f = el.querySelector('#cf');
      f.onsubmit = async e => {
        e.preventDefault();
        const p = { id: c ? c.id : null, project_id: c ? c.project_id : projectId || null, name: val(f, 'cn'), pct: Object.fromEntries(KINDS.map(k => [k, Number(val(f, 'cp-' + k) || 0)])),
          visible_to_worker: val(f, 'cv'), sort: Number(val(f, 'cs') || 100) };
        if (!sys) Object.assign(p, { input: val(f, 'ci'), op: val(f, 'co'), uses_rate: val(f, 'cr') });
        if (kind === 'l4') Object.assign(p, { reduction: Number(val(f, 'cx') || 0), min_base: val(f, 'cb') });
        if (sys) p.months = Number(val(f, 'cm') || 3);
        if (c) p.active = val(f, 'ca');
        try { await ST.api.compSave(p); toast(t('saved'), 'good'); closeSheet(); after(); } catch (x) { err(x); }
      };
    });
  }

  async function colsView(box) {
    const { ST, t, esc, icon, guard, render, $$, toast } = U();
    const S = st();
    const d = await guard(() => ST.api.compList(S.p)); if (!d) { box.innerHTML = ''; return; }
    const ownCodes = new Set(d.project.map(c => c.code));
    const row = (c, tpl) => `<div class="row rowwrap ${c.active ? '' : 'off'}"><span class="grow"><b>${esc(c.name)}</b>
        <small>${t('hc_op_' + c.op)} · ${t('hc_in_' + c.input)}${c.uses_rate ? ' · ' + t('hc_uses_rate_short') : ''} · ${KINDS.map(k => `${t('hc_k_' + k)} ${num((c.pct || {})[k])}%`).join(', ')}${c.visible_to_worker ? '' : ' · ' + t('hc_hidden')}${c.active ? '' : ' · ' + t('hc_inactive')}${tpl && ownCodes.has(c.code) ? ' · ' + t('hc_overridden') : ''}</small></span>
        ${d.can_edit ? `<button class="btn small" data-ed="${c.id}">${icon('edit')}${t('edit')}</button>${tpl && S.p && !ownCodes.has(c.code) ? ` <button class="btn small ghost" data-cp="${c.id}">${t('hc_copy_to_project')}</button>` : ''}` : ''}</div>`;
    box.innerHTML = `<p class="muted small">${t('hc_cols_hint')}</p>
      <h3>${t('hc_template')}</h3><div class="list">${d.template.map(c => row(c, true)).join('')}</div>
      ${d.can_edit ? `<div class="actions"><button class="btn" id="hc-addt">+ ${t('hc_col_add_template')}</button></div>` : ''}
      <h3>${t('hc_project_cols', { p: esc(U().pName(S.p)) })}</h3>${d.project.length ? `<div class="list">${d.project.map(c => row(c, false)).join('')}</div>` : `<p class="muted small">${t('hc_no_project_cols')}</p>`}
      ${d.can_edit ? `<div class="actions"><button class="btn" id="hc-addp">+ ${t('hc_col_add_project')}</button></div>` : `<p class="muted small">${t('hc_who_edits')}</p>`}
      <div class="actions"><button class="btn ghost" id="hc-xc">${icon('sheet')}${t('export')}</button></div>`;
    const all = [...d.template, ...d.project];
    $$('[data-ed]', box).forEach(b => b.onclick = () => compForm(all.find(c => c.id === b.dataset.ed), null, render));
    $$('[data-cp]', box).forEach(b => b.onclick = async () => { try { await ST.api.compCopy(b.dataset.cp, S.p); toast(t('saved'), 'good'); render(); } catch (e) { err(e); } });
    const a1 = box.querySelector('#hc-addt'); if (a1) a1.onclick = () => compForm(null, null, render);
    const a2 = box.querySelector('#hc-addp'); if (a2) a2.onclick = () => compForm(null, S.p, render);
    box.querySelector('#hc-xc').onclick = () => AL.exportObjects(`${t('hc_seg_cols')}_${U().pName(S.p)}`, all.map(c => ({ scope: c.project_id ? U().pName(c.project_id) : t('hc_template'), name: c.name, code: c.code, kind: c.kind, input: t('hc_in_' + c.input), op: t('hc_op_' + c.op),
      uses_rate: c.uses_rate, ...Object.fromEntries(KINDS.map(k => ['%' + k, (c.pct || {})[k]])), reduction: c.reduction, min_base: c.min_base, months: c.months, visible_to_worker: c.visible_to_worker, active: c.active })));
  }

  // ---------- dostęp: główna kadrowa ----------
  async function accessView(box) {
    const { ST, t, esc, guard, render, $$, toast } = U();
    const res = await guard(() => Promise.all([ST.api.compAdmins(), ST.api.users()])); if (!res) { box.innerHTML = ''; return; }
    const [admins, users] = res;
    const ids = new Set(admins.map(a => a.id));
    const cand = users.filter(u => !ids.has(u.id) && ['hr', 'admin_project', 'admin_global', 'director', 'owner'].includes(u.role));
    box.innerHTML = `<p class="muted small">${t('hc_access_hint')}</p>
      <div class="list">${admins.map(a => `<div class="row"><span class="grow"><b>${esc(a.name)}</b><small>${esc(t('role_' + a.role))}</small></span><button class="btn small ghost" data-off="${a.id}">${t('hc_revoke')}</button></div>`).join('') || `<p class="muted small">${t('hc_no_admins')}</p>`}</div>
      <form class="form inline-form" id="haf"><select id="hau" aria-label="${t('full_name')}">${cand.map(u => `<option value="${u.id}">${esc(u.full_name)} · ${esc(t('role_' + u.role))}</option>`).join('')}</select><button class="btn primary" ${cand.length ? '' : 'disabled'}>${t('hc_grant')}</button></form>`;
    const set = async (u, on) => { try { await ST.api.compAdminSet(u, on); toast(t('saved'), 'good'); render(); } catch (e) { err(e); } };
    $$('[data-off]', box).forEach(b => b.onclick = () => set(b.dataset.off, false));
    box.querySelector('#haf').onsubmit = e => { e.preventDefault(); set(val(box, 'hau'), true); };
  }

  async function renderHrComp(v) {
    const { ST, t, esc, header, bindBack, render } = U();
    const S = st();
    const projs = projects();
    if (!projs.find(p => p.id === S.p)) S.p = (projs.find(p => p.id === ST.me.project_id) || projs[0] || {}).id || '';
    const segs = ['grid', 'cols', ST.me.role === 'superadmin' && 'access'].filter(Boolean);
    if (!segs.includes(S.seg)) S.seg = 'grid';
    v.innerHTML = `${header(t('menu_hrcomp'), t('menu_hrcomp_sub'), true)}
      <div class="seg wrap">${segs.map(s => `<button class="${S.seg === s ? 'on' : ''}" data-seg="${s}">${t('hc_seg_' + s)}</button>`).join('')}</div>
      ${S.seg !== 'access' ? `<div class="scopebar"><select id="hcp" aria-label="${t('project')}">${projs.map(p => `<option value="${p.id}" ${p.id === S.p ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        ${S.seg === 'grid' ? `<input type="month" id="hcm" value="${S.m}" aria-label="${t('month')}"><input type="search" id="hcq" placeholder="${t('search_people')}" value="${esc(S.q || '')}" aria-label="${t('search_people')}">` : ''}</div>` : ''}
      <div id="hcb"><div class="skel"></div></div>`;
    bindBack(v, 'more');
    v.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { S.seg = b.dataset.seg; render(); });
    const p = v.querySelector('#hcp'); if (p) p.onchange = e => { S.p = e.target.value; render(); };
    const m = v.querySelector('#hcm'); if (m) m.onchange = e => { S.m = e.target.value || monthOf(); render(); };
    const box = v.querySelector('#hcb');
    if (S.seg !== 'access' && !S.p) { box.innerHTML = `<div class="empty">${t('no_projects')}</div>`; return; }
    if (S.seg === 'grid') await gridView(box);
    else if (S.seg === 'cols') await colsView(box);
    else await accessView(box);
  }

  // składniki kadrowe w rozliczeniu osoby (pay.js)
  AL.hcStatementHtml = function (s) {
    const { t, esc, fDate } = U();
    const list = s.components || [];
    if (!list.length) return '';
    return `<h3>${t('hc_in_statement')}</h3><div class="list">${list.map(c => `<div class="row"><span class="pill ${c.op === 'add' ? 'good' : c.op === 'info' ? '' : 'bad'}">${esc(c.name || t('hc_other'))}</span>
      <span class="grow">${c.from ? esc(fDate(c.from) + ' – ' + fDate(c.to)) : c.qty != null ? num(c.qty) : ''}<small>${c.calc ? esc(calcText(c.calc, c)) : ''}</small></span><b>${sign(c.op)} ${zl(c.amount)}</b></div>`).join('')}</div>`;
  };

  AL.screens = Object.assign(AL.screens || {}, { hrcomp: renderHrComp });
})();
