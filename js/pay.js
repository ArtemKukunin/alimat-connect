/* ALIMAT Connect — табель годин, акорд, ставки, премії/штрафи, відрахування, виплати + експорт даних.
   Порядок годин: бригадир вносить → керівник (kierownik) затверджує → години бачать кадри й людина (якщо їй увімкнено).
   Права перевіряє база (timesheet_day, save_hours, approve_hours, pay_statement …). */
(function () {
  const AL = window.AL;
  const U = () => AL.ui;
  const STAFF = ['coordinator', 'hr', 'admin_project', 'director', 'manager', 'owner'];
  AL.can.timesheet = me => AL.blockOf(me) !== 'full' && (me.role === 'leader' || STAFF.includes(me.role) || AL.GLOBAL.includes(me.role));
  AL.can.payroll = me => AL.blockOf(me) !== 'full' && (STAFF.includes(me.role) || AL.GLOBAL.includes(me.role));

  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const monthOf = d => (d || today()).slice(0, 7);
  const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  const lastDay = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
  const zl = v => v == null || v === '' ? '—' : Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł';
  const num = (v, d) => v == null ? '' : Number(v).toLocaleString('pl-PL', { maximumFractionDigits: d || 2 });
  const monthLabel = m => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 15).toLocaleDateString(U().ST.lang === 'uk' ? 'uk-UA' : U().ST.lang === 'en' ? 'en-GB' : 'pl-PL', { month: 'long', year: 'numeric' }); };

  // ---------- експорт (CSV для Excel: UTF-8 з BOM, роздільник «;») ----------
  function cell(v) {
    if (v == null) return '';
    if (typeof v === 'number') return String(v).replace('.', ',');
    if (typeof v === 'boolean') return v ? 'TAK' : 'NIE';
    if (typeof v === 'object') v = Array.isArray(v) ? v.map(x => typeof x === 'object' ? (x && (x.name || x.full_name)) || JSON.stringify(x) : x).join(', ') : JSON.stringify(v);
    v = String(v);
    if (/^-?\d+(\.\d+)?$/.test(v) && v.length < 15) v = v.replace('.', ',');
    else if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // захист від формул у Excel (CSV injection)
    return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  async function download(name, rows, skipLog) {
    // кожен експорт записується на сервері; понад 20 за годину — відмова (захист від масового вивантаження)
    const api = U().ST.api;
    if (!skipLog && api && api.logExport) { try { await api.logExport(String(name).slice(0, 80), Math.max(rows.length - 1, 0)); } catch (e) { U().toast(U().t(e.code === 'EXPORT_LIMIT' ? 'err_export_limit' : 'err_error'), 'bad'); return; } }
    const csv = '﻿' + rows.map(r => r.map(cell).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name.replace(/[^\p{L}\p{N}_.-]+/gu, '_') + '_' + today() + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  // будь-який список об'єктів → таблиця (колонки = усі ключі)
  function exportObjects(name, list, cols) {
    list = list || [];
    if (!cols) { const set = new Set(); list.forEach(o => Object.keys(o || {}).forEach(k => set.add(k))); cols = [...set]; }
    const head = cols.map(c => Array.isArray(c) ? c[1] : c);
    const keys = cols.map(c => Array.isArray(c) ? c[0] : c);
    download(name, [head, ...list.map(o => keys.map(k => typeof k === 'function' ? k(o) : (o || {})[k]))]);
  }
  AL.exportCSV = download;
  AL.exportObjects = exportObjects;

  // ---------- вибір проєкту / відділу / групи ----------
  function scopeOptions(me) {
    const { ST, targetProjects } = U();
    let projs = me.role === 'leader' || me.role === 'manager' ? ST.struct.projects.filter(p => p.id === me.project_id) : targetProjects(me);
    projs = projs.filter(p => p.kind !== 'office');
    const led = me.role === 'leader' ? AL.groupsLedBy(me) : null;
    return { projs, led };
  }
  function scopeBar(prefix, st, me) {
    const { ST, t, esc } = U();
    const { projs, led } = scopeOptions(me);
    if (!projs.find(p => p.id === st.p)) st.p = (projs.find(p => p.id === me.project_id) || projs[0] || {}).id;
    let deps = ST.struct.departments.filter(d => d.project_id === st.p);
    let grps = ST.struct.groups.filter(g => deps.some(d => d.id === g.department_id));
    if (led) { grps = grps.filter(g => led.includes(g.id)); deps = deps.filter(d => grps.some(g => g.department_id === d.id)); }
    if (st.d && !deps.find(d => d.id === st.d)) st.d = '';
    if (led && !st.d && deps.length === 1) st.d = deps[0].id;
    const gIn = grps.filter(g => !st.d || g.department_id === st.d);
    if (st.g && !gIn.find(g => g.id === st.g)) st.g = '';
    if (led && !st.g && gIn.length) st.g = (gIn.find(g => !g.parent_id || !led.includes(g.parent_id)) || gIn[0]).id;
    return `<div class="scopebar">
      <select id="${prefix}p" aria-label="${t('project')}">${projs.map(p => `<option value="${p.id}" ${p.id === st.p ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <select id="${prefix}d" aria-label="${t('department')}">${led ? '' : `<option value="">${t('all_departments')}</option>`}${deps.map(d => `<option value="${d.id}" ${d.id === st.d ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
      <select id="${prefix}g" aria-label="${t('group')}">${led ? '' : `<option value="">${t('all_groups')}</option>`}${gIn.map(g => `<option value="${g.id}" ${g.id === st.g ? 'selected' : ''}>${esc(U().gName(g.id))}</option>`).join('')}</select></div>`;
  }
  function bindScope(v, prefix, st) {
    const { render } = U();
    v.querySelector('#' + prefix + 'p').onchange = e => { st.p = e.target.value; st.d = ''; st.g = ''; render(); };
    v.querySelector('#' + prefix + 'd').onchange = e => { st.d = e.target.value; st.g = ''; render(); };
    v.querySelector('#' + prefix + 'g').onchange = e => { st.g = e.target.value; render(); };
  }

  const statusPill = (e, t) => !e ? `<span class="pill ghost">${t('ts_none')}</span>`
    : e.status === 'approved' ? `<span class="pill good">${t('ts_approved')}</span>` : `<span class="pill warn">${t('ts_submitted')}</span>`;

  // ---------- ТАБЕЛЬ ----------
  async function renderTimesheet(v) {
    const { ST, t, esc, icon, header, bindBack, render, $$, guard, toast } = U();
    const me = ST.me;
    const st = ST.ts || (ST.ts = { p: '', d: '', g: '', date: today() });
    const bar = scopeBar('ts', st, me);
    if (!st.p) { v.innerHTML = `${header(t('menu_timesheet'), null, true)}<div class="empty">${t('no_projects')}</div>`; bindBack(v, 'more'); return; }
    v.innerHTML = `${header(t('menu_timesheet'), t('menu_timesheet_sub'), true)}${bar}
      <div class="datebar"><button class="iconbtn" id="tsprev" aria-label="${t('prev_day')}">‹</button><input type="date" id="tsdate" value="${st.date}" max="${addDays(today(), 1)}"><button class="iconbtn" id="tsnext" aria-label="${t('next_day')}">›</button>
        ${st.date !== today() ? `<button class="link small" id="tstoday">${t('today')}</button>` : ''}</div>
      <div id="ts-body"><div class="skel"></div></div>`;
    bindBack(v, 'more'); bindScope(v, 'ts', st);
    v.querySelector('#tsdate').onchange = e => { st.date = e.target.value || today(); render(); };
    v.querySelector('#tsprev').onclick = () => { st.date = addDays(st.date, -1); render(); };
    v.querySelector('#tsnext').onclick = () => { if (st.date < addDays(today(), 1)) { st.date = addDays(st.date, 1); render(); } };
    if (v.querySelector('#tstoday')) v.querySelector('#tstoday').onclick = () => { st.date = today(); render(); };
    const body = v.querySelector('#ts-body');
    const d = await guard(() => ST.api.timesheetDay(st.p, st.d || null, st.g || null, st.date));
    if (!d) { body.innerHTML = ''; return; }
    const ppl = d.people;
    const entered = ppl.filter(p => p.entry), sumH = entered.reduce((n, p) => n + Number(p.entry.hours || 0), 0);
    const pending = entered.filter(p => p.entry.status === 'submitted');
    const canAny = ppl.some(p => p.can_enter);
    const pieceOf = id => d.pieces.find(x => x.id === id);
    body.innerHTML = `<div class="kpis"><div class="kpi"><small>${t('ts_people')}</small><b>${ppl.length}</b><span>${t('ts_entered', { n: entered.length })}</span></div>
        <div class="kpi"><small>${t('ts_hours')}</small><b>${num(sumH)}</b><span>${esc(U().fDate(st.date))}</span></div>
        <div class="kpi ${pending.length ? 'warn' : ''}"><small>${t('ts_pending')}</small><b>${pending.length}</b><span>${t('ts_pending_sub')}</span></div></div>
      ${d.pieces.map(pc => `<div class="card calm piece"><div class="row-between"><b>${icon('chart')}${t('piece')}: ${esc(pc.group || '')}</b>
          ${canAny ? `<span><button class="btn small" data-pe="${pc.id}">${icon('edit')}${t('edit')}</button> <button class="btn small ghost" data-pv="${pc.id}">${icon('trash')}</button></span>` : ''}</div>
        <p class="small">${num(pc.kg)} kg × ${num(pc.price_kg, 4)} zł = <b>${zl(pc.kg * pc.price_kg)}</b> · ${t('piece_people', { n: pc.people })} · ${t('piece_share')}: ${zl(pc.kg * pc.price_kg / Math.max(pc.people, 1))}</p>${pc.note ? `<small class="muted">${esc(pc.note)}</small>` : ''}</div>`).join('')}
      ${ppl.length ? `<form id="ts-form"><div class="list ts">${ppl.map(p => {
        const e = p.entry, piece = e && e.piece_id, locked = !p.can_enter || (e && e.status === 'approved' && !d.can_fix) || piece;
        return `<div class="row ts-row" data-u="${p.id}"><span class="grow"><b>${esc(p.name)}</b><small>${esc([p.group, p.position].filter(Boolean).join(' · '))}${e && e.by ? ' · ' + esc(t('ts_by', { name: e.by })) : ''}</small></span>
          ${piece ? `<span class="pill info">${t('piece')} ${num(e.pct)}%</span>` : statusPill(e, t)}
          <input class="hrs" type="number" inputmode="decimal" min="0" max="24" step="0.25" value="${e ? num(e.hours).replace(',', '.') : ''}" placeholder="0" aria-label="${t('ts_hours_of', { name: p.name })}" ${locked ? 'disabled' : ''} data-old="${e ? e.hours : ''}"></div>`;
      }).join('')}</div>
      <div class="actions sticky">
        ${canAny ? `<button type="button" class="btn" id="ts-fill">${t('ts_fill', { n: 8 })}</button><button class="btn primary">${icon('check')}${t('ts_save')}</button>` : ''}
        ${canAny ? `<button type="button" class="btn" id="ts-piece">${icon('chart')}${t('piece_add')}</button>` : ''}
        ${d.can_approve && pending.length ? `<button type="button" class="btn good" id="ts-appr">${icon('check')}${t('ts_approve_all', { n: pending.length })}</button>` : ''}
        ${d.can_fix && entered.some(p => p.entry.status === 'approved') ? `<button type="button" class="btn ghost" id="ts-unappr">${t('ts_unapprove')}</button>` : ''}
      </div></form>` : `<div class="empty">${t('ts_empty')}</div>`}
      <div class="actions"><button class="btn ghost" id="ts-xday">${icon('sheet')}${t('export_day')}</button><button class="btn ghost" id="ts-xmonth">${icon('sheet')}${t('export_month_hours')}</button></div>
      <p class="muted small">${t('ts_flow')}</p>`;
    const f = body.querySelector('#ts-form');
    if (f) f.onsubmit = async e => {
      e.preventDefault();
      const rows = $$('.ts-row', f).map(r => ({ user_id: r.dataset.u, inp: r.querySelector('.hrs') })).filter(x => !x.inp.disabled && String(x.inp.value) !== String(x.inp.dataset.old ? Number(x.inp.dataset.old) : ''))
        .map(x => ({ user_id: x.user_id, hours: x.inp.value === '' ? null : Number(x.inp.value) }));
      if (!rows.length) return toast(t('ts_nothing'));
      const r = await guard(() => ST.api.saveHours(st.date, rows));
      if (r) { toast(r.locked ? t('ts_saved_locked', { n: r.saved, l: r.locked }) : t('ts_saved', { n: r.saved }), r.locked ? '' : 'good'); render(); }
    };
    const b = id => body.querySelector('#' + id);
    if (b('ts-fill')) b('ts-fill').onclick = () => $$('.hrs', f).forEach(i => { if (!i.disabled && i.value === '') i.value = 8; });
    if (b('ts-appr')) b('ts-appr').onclick = async () => { const n = await guard(() => ST.api.approveHours(pending.map(p => p.entry.id))); if (n != null) { toast(t('ts_approved_n', { n }), 'good'); render(); } };
    if (b('ts-unappr')) b('ts-unappr').onclick = async () => { const n = await guard(() => ST.api.unapproveHours(entered.filter(p => p.entry.status === 'approved').map(p => p.entry.id))); if (n != null) { toast(t('saved'), 'good'); render(); } };
    if (b('ts-piece')) b('ts-piece').onclick = () => pieceForm(st, d, null);
    $$('[data-pe]', body).forEach(x => x.onclick = () => pieceForm(st, d, pieceOf(x.dataset.pe)));
    $$('[data-pv]', body).forEach(x => x.onclick = async () => { if (!confirm(t('piece_void_q'))) return; const ok = await guard(async () => { await ST.api.voidPiece(x.dataset.pv); return true; }); if (ok) { toast(t('saved'), 'good'); render(); } });
    b('ts-xday').onclick = () => download(`${t('menu_timesheet')}_${st.date}`, [[t('full_name'), t('employee_no'), t('department'), t('group'), t('ts_hours'), t('status'), t('piece')],
      ...ppl.map(p => [p.name, p.employee_no, p.department, p.group, p.entry ? Number(p.entry.hours) : '', p.entry ? t('ts_' + p.entry.status) : '', p.entry && p.entry.piece_id ? p.entry.pct + '%' : ''])]);
    b('ts-xmonth').onclick = () => exportMonthHours(st.p, monthOf(st.date), st);
  }

  async function exportMonthHours(pid, m, st) {
    const { ST, t, guard } = U();
    const list = await guard(() => ST.api.hoursList(pid, m + '-01', m + '-' + lastDay(m)));
    if (!list) return;
    const byU = new Map();
    list.filter(r => (!st || !st.g || true)).forEach(r => { if (!byU.has(r.user_id)) byU.set(r.user_id, { r, days: {} }); byU.get(r.user_id).days[r.date] = (byU.get(r.user_id).days[r.date] || 0) + Number(r.hours); });
    const days = Array.from({ length: lastDay(m) }, (_, i) => m + '-' + String(i + 1).padStart(2, '0'));
    const pname = (ST.struct.projects.find(p => p.id === pid) || {}).name || '';
    download(`${t('menu_timesheet')}_${pname}_${m}`, [[t('full_name'), t('employee_no'), t('department'), t('group'), ...days.map(d => d.slice(8)), t('total')],
      ...[...byU.values()].map(({ r, days: dd }) => [r.name, r.employee_no, r.department, r.group, ...days.map(d => dd[d] != null ? dd[d] : ''), Object.values(dd).reduce((a, b) => a + b, 0)])]);
    if (list.length) download(`${t('menu_timesheet')}_${pname}_${m}_${t('export_detail')}`, [[t('full_name'), t('employee_no'), t('date'), t('department'), t('group'), t('ts_hours'), t('status'), t('piece'), t('rate')],
      ...list.map(r => [r.name, r.employee_no, r.date, r.department, r.group, Number(r.hours), t('ts_' + r.status), r.piece ? r.pct + '%' : '', r.rate])]);
  }

  // ---------- акорд ----------
  function pieceForm(st, d, pc) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast, render, $$ } = U();
    const ppl = d.people.filter(p => p.can_enter);
    const gid0 = pc ? pc.group_id : st.g || (ppl[0] || {}).group_id || null;
    const inGrp = p => !gid0 || p.group_id === gid0 || ST.struct.groups.some(g => g.id === p.group_id && g.parent_id === gid0);
    const inPiece = id => { const p = d.people.find(x => x.id === id) || {}; return pc ? !!(p.entry && p.entry.piece_id === pc.id) : inGrp(p) && !(p.entry && p.entry.status === 'approved'); };
    const pctOf = id => { const p = d.people.find(x => x.id === id); return p && p.entry && pc && p.entry.piece_id === pc.id ? Number(p.entry.pct) : 100; };
    const hOf = id => { const p = d.people.find(x => x.id === id); return p && p.entry && Number(p.entry.hours) || 8; };
    const gid = pc ? pc.group_id : st.g || (ppl[0] || {}).group_id || null;
    const grp = ST.struct.groups.find(g => g.id === gid);
    openSheet(`<h2>${t('piece')}${grp ? ': ' + esc(U().gName(grp.id)) : ''} · ${esc(U().fDate(st.date))}</h2>
      <p class="muted small">${t('piece_hint')}</p>
      <form class="form" id="pf"><div class="two"><div><label for="pkg">${t('piece_kg')}</label><input id="pkg" type="number" min="0" step="0.01" required value="${pc ? pc.kg : ''}" placeholder="20000"></div>
        <div><label for="ppr">${t('piece_price')}</label><input id="ppr" type="number" min="0" step="0.0001" required value="${pc ? pc.price_kg : ''}" placeholder="0.135"></div></div>
        <div class="card calm small" id="psum"></div>
        <div class="list">${ppl.map(p => `<label class="row piece-row"><input type="checkbox" data-pu="${p.id}" ${inPiece(p.id) ? 'checked' : ''}><span class="grow"><b>${esc(p.name)}</b><small>${esc(p.group || '')}</small><small class="share" data-sh="${p.id}"></small></span>
          <input class="ph" type="number" min="0" max="24" step="0.25" value="${hOf(p.id)}" aria-label="${t('ts_hours')}" title="${t('ts_hours')}">
          <select class="pp" aria-label="${t('piece_pct')}">${[100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50].map(x => `<option value="${x}" ${x === pctOf(p.id) ? 'selected' : ''}>${x}%</option>`).join('')}</select></label>`).join('')}</div>
        <label for="pno">${t('note')}</label><input id="pno" value="${pc && pc.note ? esc(pc.note) : ''}" maxlength="300">
        <button class="btn primary">${t('save')}</button></form>`, el => {
      const f = el.querySelector('#pf');
      const calc = () => {
        const kg = Number(f.querySelector('#pkg').value) || 0, pr = Number(f.querySelector('#ppr').value) || 0;
        const rows = $$('.piece-row', f).filter(r => r.querySelector('[data-pu]').checked);
        const pool = kg * pr, share = pool / Math.max(rows.length, 1);
        let paid = 0;
        $$('.piece-row', f).forEach(r => { const on = r.querySelector('[data-pu]').checked, pct = Number(r.querySelector('.pp').value); const s = on ? share * pct / 100 : 0; paid += s; r.querySelector('.share').textContent = on ? zl(s) : ''; r.classList.toggle('off', !on); });
        f.querySelector('#psum').innerHTML = `${t('piece_pool')}: <b>${zl(pool)}</b> · ${t('piece_people', { n: rows.length })} · ${t('piece_share')}: <b>${zl(share)}</b><br>${t('piece_paid')}: ${zl(paid)} · ${t('piece_left')}: ${zl(pool - paid)}`;
      };
      f.addEventListener('input', calc); f.addEventListener('change', calc); calc();
      f.onsubmit = async e => {
        e.preventDefault();
        const rows = $$('.piece-row', f).filter(r => r.querySelector('[data-pu]').checked).map(r => ({ user_id: r.querySelector('[data-pu]').dataset.pu, hours: Number(r.querySelector('.ph').value) || 0, pct: Number(r.querySelector('.pp').value) }));
        if (!rows.length) return toast(t('piece_nobody'), 'bad');
        const g = ST.struct.groups.find(x => x.id === gid);
        const ok = await guard(() => ST.api.savePiece({ id: pc && pc.id, date: st.date, project_id: st.p, department_id: (g && g.department_id) || st.d || null, group_id: gid, kg: f.querySelector('#pkg').value, price: f.querySelector('#ppr').value, note: f.querySelector('#pno').value, rows }));
        if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
      };
    });
  }

  // ---------- ЗАРПЛАТИ (зведення по проєкту) ----------
  async function renderPayroll(v) {
    const { ST, t, esc, icon, header, bindBack, render, $$, guard, toast } = U();
    const me = ST.me;
    const st = ST.pr || (ST.pr = { p: '', d: '', g: '', m: monthOf() });
    const { projs } = scopeOptions(me);
    if (!projs.find(p => p.id === st.p)) st.p = (projs.find(p => p.id === me.project_id) || projs[0] || {}).id;
    if (!st.p) { v.innerHTML = `${header(t('menu_payroll'), null, true)}<div class="empty">${t('no_projects')}</div>`; bindBack(v, 'more'); return; }
    v.innerHTML = `${header(t('menu_payroll'), t('menu_payroll_sub'), true)}
      <div class="scopebar"><select id="prp" aria-label="${t('project')}">${projs.map(p => `<option value="${p.id}" ${p.id === st.p ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <input type="month" id="prm" value="${st.m}" aria-label="${t('month')}"><input type="search" id="prq" placeholder="${t('search_people')}" value="${esc(st.q || '')}" aria-label="${t('search_people')}"></div>
      <div id="pr-body"><div class="skel"></div></div>`;
    bindBack(v, 'more');
    v.querySelector('#prp').onchange = e => { st.p = e.target.value; render(); };
    v.querySelector('#prm').onchange = e => { st.m = e.target.value || monthOf(); render(); };
    const body = v.querySelector('#pr-body');
    const list = await guard(() => ST.api.payOverview(st.p, st.m + '-01'));
    if (!list) { body.innerHTML = ''; return; }
    const sum = k => list.reduce((n, x) => n + Number(x.calc.total[k] || 0), 0);
    const draw = () => {
      const q = (st.q || '').toLowerCase();
      const rows = list.filter(x => !q || (x.name + ' ' + (x.employee_no || '') + ' ' + (x.group || '')).toLowerCase().includes(q));
      body.innerHTML = `<div class="kpis"><div class="kpi"><small>${t('ts_hours')}</small><b>${num(list.reduce((n, x) => n + Number(x.calc.hours), 0))}</b><span>${t('pay_pending_h', { n: num(list.reduce((n, x) => n + Number(x.calc.hours_pending), 0)) })}</span></div>
          <div class="kpi"><small>${t('pay_earned')}</small><b>${zl(sum('earned'))}</b><span>${t('pay_deductions')}: ${zl(sum('fine') + sum('deductions'))}</span></div>
          <div class="kpi"><small>${t('pay_paid')}</small><b>${zl(sum('paid'))}</b><span>${t('pay_remaining')}: ${zl(sum('remaining'))}</span></div></div>
        <div class="tbl-wrap"><table class="tbl pay"><thead><tr><th><input type="checkbox" id="pr-all" aria-label="${t('select_all')}"></th><th>${t('full_name')}</th><th>${t('rate')}</th><th>${t('ts_hours')}</th><th>${t('pay_earned')}</th><th>${t('pay_deductions')}</th><th>${t('pay_due')}</th><th>${t('pay_paid')}</th><th>${t('pay_remaining')}</th><th title="${t('pay_visible')}">${icon('eye')}</th></tr></thead>
          <tbody>${rows.map(x => { const c = x.calc, T = c.total; return `<tr data-id="${x.id}"><td><input type="checkbox" data-sel="${x.id}" aria-label="${esc(x.name)}"></td>
            <td><button class="link" data-st="${x.id}">${esc(x.name)}</button><small>${esc([x.group, x.employee_no].filter(Boolean).join(' · '))}</small></td>
            <td>${x.rate != null ? zl(x.rate) : `<span class="bad small">${t('no_rate')}</span>`}</td>
            <td>${num(c.hours)}${Number(c.hours_pending) ? `<small class="warn">+${num(c.hours_pending)} ${t('ts_submitted_short')}</small>` : ''}</td>
            <td>${zl(T.earned)}</td><td>${zl(Number(T.fine) + Number(T.deductions))}</td><td><b>${zl(T.due)}</b></td><td>${zl(T.paid)}</td><td class="${Number(T.remaining) > 0 ? 'warn' : ''}"><b>${zl(T.remaining)}</b></td>
            <td>${x.pay_visible ? icon('eye') : '<span class="muted">—</span>'}</td></tr>`; }).join('') || `<tr><td colspan="10" class="muted">${t('pay_empty')}</td></tr>`}</tbody></table></div>
        <div class="actions"><button class="btn" id="pr-vis-on">${icon('eye')}${t('pay_show_sel')}</button><button class="btn ghost" id="pr-vis-off">${t('pay_hide_sel')}</button>
          <button class="btn ghost" id="pr-x">${icon('sheet')}${t('export')}</button><button class="btn ghost" id="pr-xh">${icon('sheet')}${t('export_month_hours')}</button></div>
        <p class="muted small">${t('pay_hint')}</p>`;
      $$('[data-st]', body).forEach(b => b.onclick = () => openStatement(b.dataset.st, st.m, () => render()));
      const all = body.querySelector('#pr-all'); all.onchange = () => $$('[data-sel]', body).forEach(c => { c.checked = all.checked; });
      const sel = () => $$('[data-sel]', body).filter(c => c.checked).map(c => c.dataset.sel);
      const vis = on => async () => { const ids = sel(); if (!ids.length) return toast(t('select_people')); const n = await guard(() => ST.api.setPayVisible(ids, on)); if (n != null) { toast(t('pay_vis_done', { n }), 'good'); render(); } };
      body.querySelector('#pr-vis-on').onclick = vis(true); body.querySelector('#pr-vis-off').onclick = vis(false);
      body.querySelector('#pr-x').onclick = () => {
        const pname = (ST.struct.projects.find(p => p.id === st.p) || {}).name || '';
        download(`${t('menu_payroll')}_${pname}_${st.m}`, [[t('full_name'), t('employee_no'), t('department'), t('group'), t('rate'), t('ts_hours'), t('ts_submitted'), t('pay_hourly'), t('piece'), t('pay_bonus'), t('pay_comp'), t('pay_earned'), t('pay_fine'), t('pay_deductions'), t('pay_due'), t('pay_paid'), t('pay_remaining'), t('pay_visible')],
          ...list.map(x => { const c = x.calc, T = c.total; return [x.name, x.employee_no, x.department, x.group, x.rate, Number(c.hours), Number(c.hours_pending), Number(T.hourly), Number(T.piece), Number(T.bonus), Number(T.comp_add || 0) - Number(T.comp_sub || 0), Number(T.earned), Number(T.fine), Number(T.deductions), Number(T.due), Number(T.paid), Number(T.remaining), x.pay_visible]; })]);
      };
      body.querySelector('#pr-xh').onclick = () => exportMonthHours(st.p, st.m);
    };
    draw();
    v.querySelector('#prq').oninput = e => { st.q = e.target.value; draw(); };
  }

  // ---------- розрахунок людини ----------
  function statementHtml(s, t, esc) {
    const T = s.total;
    const line = (l, val, cls) => `<div class="pay-line ${cls || ''}"><span>${l}</span><b>${val}</b></div>`;
    const fd = d => esc(U().fDate(d));
    return `<div class="pay-total">
        ${line(t('pay_hours_ok'), num(s.hours) + ' h')}
        ${Number(s.hours_pending) ? line(t('pay_hours_wait'), num(s.hours_pending) + ' h', 'muted') : ''}
        ${line(t('pay_hourly'), zl(T.hourly))}${Number(T.piece) ? line(t('piece'), zl(T.piece)) : ''}${Number(T.bonus) ? line(t('pay_bonus'), '+ ' + zl(T.bonus), 'good') : ''}${Number(T.comp_add) ? line(t('pay_comp'), '+ ' + zl(T.comp_add), 'good') : ''}${Number(T.comp_sub) ? line(t('pay_comp'), '− ' + zl(T.comp_sub), 'bad') : ''}
        ${line(t('pay_earned'), zl(T.earned), 'strong')}
        ${Number(T.fine) ? line(t('pay_fine'), '− ' + zl(T.fine), 'bad') : ''}${Number(T.deductions) ? line(t('pay_deductions'), '− ' + zl(T.deductions), 'bad') : ''}
        ${line(t('pay_due'), zl(T.due), 'strong')}
        ${line(t('pay_paid'), zl(T.paid), 'good')}
        ${line(t('pay_remaining'), zl(T.remaining), 'big')}</div>
      ${s.no_rate ? `<p class="bad small">${t('no_rate_warn')}</p>` : ''}
      <h3>${t('pay_hours_detail')}</h3>
      ${s.segments.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('period')}</th><th>${t('workplace')}</th><th>${t('ts_hours')}</th><th>${t('rate')}</th><th>${t('amount')}</th></tr></thead><tbody>
        ${s.segments.map(g => `<tr class="${g.status === 'submitted' ? 'pending' : ''}"><td>${fd(g.from)}${g.to !== g.from ? ' – ' + fd(g.to) : ''}<small>${t('days_n', { n: g.days })}${g.status === 'submitted' ? ' · ' + t('ts_submitted') : ''}</small></td>
          <td>${esc([g.project, g.department, g.group].filter(Boolean).join(' · '))}</td><td>${num(g.hours)}</td><td>${g.rate != null ? zl(g.rate) : '<span class="bad">—</span>'}</td><td>${zl(g.amount)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="muted small">${t('pay_no_hours')}</p>`}
      ${s.pieces.length ? `<h3>${t('piece')}</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('date')}</th><th>${t('piece_calc')}</th><th>%</th><th>${t('amount')}</th></tr></thead><tbody>
        ${s.pieces.map(p => `<tr class="${p.status === 'submitted' ? 'pending' : ''}"><td>${fd(p.date)}<small>${esc(p.group || '')} · ${num(p.hours)} h</small></td><td>${num(p.kg)} kg × ${num(p.price_kg, 4)} zł ÷ ${p.people}</td><td>${num(p.pct)}%</td><td>${zl(p.amount)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${AL.hcStatementHtml ? AL.hcStatementHtml(s) : ''}
      ${s.items.length ? `<h3>${t('pay_items')}</h3><div class="list">${s.items.map(i => `<div class="row"><span class="pill ${i.kind === 'bonus' ? 'good' : 'bad'}">${t('pay_' + i.kind)}</span><span class="grow">${esc(i.reason || '')}<small>${fd(i.date)}${i.by ? ' · ' + esc(i.by) : ''}</small></span><b>${i.kind === 'bonus' ? '+' : '−'} ${zl(i.amount)}</b>${s.can_edit ? `<button class="iconbtn" data-ci="${i.id}" aria-label="${t('cancel')}">×</button>` : ''}</div>`).join('')}</div>` : ''}
      ${s.fixed.length ? `<h3>${t('pay_fixed')}</h3><div class="list">${s.fixed.map(f => `<div class="row"><span class="pill">${t('fx_' + f.kind)}</span><span class="grow">${esc(f.hostel || f.note || '')}<small>${fd(f.from)} – ${fd(f.to)}${f.monthly != null ? ' · ' + zl(f.monthly) + ' / ' + t('per_month') : ''}${f.daily != null ? ' · ' + zl(f.daily) + ' / ' + t('per_day') : ''}${f.auto ? ' · ' + t('fx_auto') : ''}</small></span><b>− ${zl(f.amount)}</b></div>`).join('')}</div>` : ''}
      <h3>${t('pay_payouts')}</h3>${s.payouts.length ? `<div class="list">${s.payouts.map(o => `<div class="row"><span class="pill info">${t('po_' + o.kind)}</span><span class="grow">${t('pm_' + o.method)}${o.note ? ' · ' + esc(o.note) : ''}<small>${fd(o.paid_on)}${o.by ? ' · ' + esc(o.by) : ''}</small></span><b>${zl(o.amount)}</b>${s.can_edit ? `<button class="iconbtn" data-co="${o.id}" aria-label="${t('cancel')}">×</button>` : ''}</div>`).join('')}</div>` : `<p class="muted small">${t('pay_no_payouts')}</p>`}`;
  }

  async function openStatement(uid, m, onChange) {
    const { ST, t, esc, icon, openSheet, guard, toast } = U();
    m = m || monthOf();
    const s = await guard(() => ST.api.payStatement(uid, m + '-01'));
    if (!s) return;
    const actions = s.can_edit ? `<div class="actions wrap">
        <button class="btn" data-pa="rate">${icon('edit')}${t('rate_set')}</button>
        <button class="btn good" data-pa="bonus">+ ${t('pay_bonus')}</button>
        <button class="btn danger" data-pa="fine">− ${t('pay_fine')}</button>
        <button class="btn" data-pa="deduction">− ${t('pay_deduction')}</button>
        <button class="btn" data-pa="fixed">${icon('home')}${t('pay_fixed_set')}</button>
        <button class="btn primary" data-pa="payout">${icon('check')}${t('payout_add')}</button>
        ${s.can_visible ? `<button class="btn ghost" data-pa="vis">${icon('eye')}${s.pay_visible ? t('pay_hide_one') : t('pay_show_one')}</button>` : ''}
        <button class="btn ghost" data-pa="x">${icon('sheet')}${t('export')}</button></div><div id="pa-form"></div>` : '';
    openSheet(`<h2>${t('pay_title')}${s.name && !s.self ? ': ' + esc(s.name) : ''}</h2>
      <div class="datebar"><button class="iconbtn" id="sm-prev" aria-label="${t('prev_month')}">‹</button><b class="grow center">${esc(monthLabel(m))}</b><button class="iconbtn" id="sm-next" aria-label="${t('next_month')}">›</button></div>
      ${s.rate != null ? `<p class="small">${t('rate_now')}: <b>${zl(s.rate)}</b> / h</p>` : ''}
      ${s.staff ? `<p class="small muted">${s.pay_visible ? t('pay_visible_yes') : t('pay_visible_no')}</p>` : ''}
      ${actions}
      ${statementHtml(s, t, esc)}
      ${s.staff && s.rates && s.rates.length ? `<h3>${t('rate_history')}</h3><div class="list">${s.rates.map(r => `<div class="row"><span class="grow">${zl(r.rate)} / h<small>${t('from_date', { date: U().fDate(r.from) })}${r.by ? ' · ' + esc(r.by) : ''}${r.note ? ' · ' + esc(r.note) : ''}</small></span></div>`).join('')}</div>` : ''}
      ${s.self && !s.staff ? `<p class="muted small">${t('pay_self_hint')}</p>` : ''}`, el => {
      const shift = n => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 15); openStatement(uid, d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), onChange); };
      el.querySelector('#sm-prev').onclick = () => shift(-1);
      el.querySelector('#sm-next').onclick = () => shift(1);
      const reopen = () => { if (onChange) onChange(); openStatement(uid, m, onChange); };
      el.querySelectorAll('[data-ci]').forEach(b => b.onclick = async () => { if (!confirm(t('cancel_q'))) return; const ok = await guard(async () => { await ST.api.cancelPayItem(b.dataset.ci); return true; }); if (ok) reopen(); });
      el.querySelectorAll('[data-co]').forEach(b => b.onclick = async () => { if (!confirm(t('cancel_q'))) return; const ok = await guard(async () => { await ST.api.cancelPayout(b.dataset.co); return true; }); if (ok) reopen(); });
      const pf = el.querySelector('#pa-form');
      const m1 = m + '-01', dflt = monthOf() === m ? today() : m + '-' + lastDay(m);
      el.querySelectorAll('[data-pa]').forEach(b => b.onclick = async () => {
        const a = b.dataset.pa;
        if (a === 'x') return exportStatement(s, m);
        if (a === 'vis') { const n = await guard(() => ST.api.setPayVisible([uid], !s.pay_visible)); if (n != null) { toast(t('saved'), 'good'); reopen(); } return; }
        let html = '';
        if (a === 'rate') html = `<h3>${t('rate_set')}</h3><div class="two"><div><label for="fa">${t('rate_net')}</label><input id="fa" type="number" min="0" step="0.01" required value="${s.rate != null ? s.rate : ''}"></div>
          <div><label for="fd">${t('valid_from')}</label><input id="fd" type="date" required value="${m1}"></div></div><label for="fn">${t('note')}</label><input id="fn" maxlength="200" placeholder="${t('rate_note_ph')}">`;
        if (['bonus', 'fine', 'deduction'].includes(a)) html = `<h3>${t('pay_' + a)}</h3><div class="two"><div><label for="fa">${t('amount')} (zł)</label><input id="fa" type="number" min="0.01" step="0.01" required></div>
          <div><label for="fd">${t('date')}</label><input id="fd" type="date" required value="${dflt}"></div></div><label for="fn">${t('reason')}</label><input id="fn" maxlength="300" required placeholder="${t('reason_ph_' + a)}">`;
        if (a === 'fixed') html = `<h3>${t('pay_fixed_set')}</h3><p class="muted small">${t('pay_fixed_hint')}</p><label for="fk">${t('pay_kind')}</label><select id="fk">${['transport', 'housing', 'other'].map(k => `<option value="${k}">${t('fx_' + k)}</option>`).join('')}</select>
          <div class="two"><div><label for="fa">${t('amount_month')} (zł)</label><input id="fa" type="number" min="0" step="0.01" required></div><div><label for="fd">${t('valid_from')}</label><input id="fd" type="date" required value="${m1}"></div></div>
          <label for="fn">${t('note')}</label><input id="fn" maxlength="200">
          ${(s.fixed_now || []).length ? `<p class="small">${t('pay_fixed_now')}: ${(s.fixed_now || []).map(f => `${t('fx_' + f.kind)} ${zl(f.amount)}`).join(', ')}</p>` : ''}`;
        if (a === 'payout') html = `<h3>${t('payout_add')}</h3><p class="muted small">${t('payout_for', { month: monthLabel(m) })} · ${t('pay_remaining')}: <b>${zl(s.total.remaining)}</b></p>
          <div class="two"><div><label for="fa">${t('amount')} (zł)</label><input id="fa" type="number" min="0.01" step="0.01" required value="${Number(s.total.remaining) > 0 ? s.total.remaining : ''}"></div><div><label for="fd">${t('paid_on')}</label><input id="fd" type="date" required value="${today()}"></div></div>
          <div class="two"><div><label for="fm">${t('pay_method')}</label><select id="fm">${['card', 'cash', 'transfer'].map(k => `<option value="${k}">${t('pm_' + k)}</option>`).join('')}</select></div>
          <div><label for="fk">${t('pay_kind')}</label><select id="fk">${['salary', 'advance', 'bonus'].map(k => `<option value="${k}">${t('po_' + k)}</option>`).join('')}</select></div></div><label for="fn">${t('note')}</label><input id="fn" maxlength="200">`;
        pf.innerHTML = `<form class="form card calm" id="paf">${html}<button class="btn primary">${t('save')}</button></form>`;
        pf.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        const g = id => (pf.querySelector('#' + id) || {}).value;
        pf.querySelector('#paf').onsubmit = async e => {
          e.preventDefault();
          const ok = await guard(async () => {
            if (a === 'rate') await ST.api.setPayRate(uid, g('fa'), g('fd'), g('fn'));
            else if (a === 'fixed') await ST.api.setPayFixed(uid, g('fk'), g('fa'), g('fd'), g('fn'));
            else if (a === 'payout') await ST.api.addPayout(uid, m1, g('fa'), g('fd'), g('fm'), g('fk'), g('fn'));
            else await ST.api.addPayItem(uid, a, g('fa'), g('fd'), g('fn'));
            return true;
          });
          if (ok) { toast(t('saved'), 'good'); reopen(); }
        };
      });
    });
  }

  function exportStatement(s, m) {
    const { t } = U();
    const T = s.total, rows = [[t('pay_title'), s.name || U().ST.me.full_name], [t('month'), m], [t('rate_now'), s.rate], [], [t('period'), t('workplace'), t('ts_hours'), t('rate'), t('amount'), t('status')],
      ...s.segments.map(g => [g.from + ' – ' + g.to, [g.project, g.department, g.group].filter(Boolean).join(' · '), Number(g.hours), g.rate, Number(g.amount), t('ts_' + g.status)]), [],
      ...(s.pieces.length ? [[t('date'), t('piece_kg'), t('piece_price'), t('piece_people_h'), '%', t('amount')], ...s.pieces.map(p => [p.date, Number(p.kg), Number(p.price_kg), p.people, Number(p.pct), Number(p.amount)]), []] : []),
      ...s.items.map(i => [t('pay_' + i.kind), i.date, i.reason, Number(i.amount)]),
      ...(s.components || []).map(c => [c.name || t('hc_other'), c.from ? c.from + ' – ' + c.to : '', c.qty != null ? Number(c.qty) : '', (c.op === 'add' ? 1 : c.op === 'info' ? 0 : -1) * Number(c.amount)]),
      ...s.fixed.map(f => [t('fx_' + f.kind), f.from + ' – ' + f.to, f.hostel || f.note || '', Number(f.amount)]),
      ...s.payouts.map(o => [t('po_' + o.kind), o.paid_on, t('pm_' + o.method), Number(o.amount)]), [],
      [t('pay_hours_ok'), Number(s.hours)], [t('pay_earned'), Number(T.earned)], [t('pay_fine'), Number(T.fine)], [t('pay_deductions'), Number(T.deductions)], [t('pay_due'), Number(T.due)], [t('pay_paid'), Number(T.paid)], [t('pay_remaining'), Number(T.remaining)]];
    download(`${t('pay_title')}_${s.name || 'moje'}_${m}`, rows);
  }

  // ---------- картка працівника на головній ----------
  async function myCard(el) {
    if (!el) return;
    const { ST, t, icon } = U();
    if (!ST.me.pay_visible) { el.innerHTML = ''; return; }
    const m = monthOf();
    const s = await ST.api.payStatement(ST.me.id, m + '-01').catch(() => null);
    if (!s) { el.innerHTML = ''; return; }
    el.innerHTML = `<button class="card row-card pay-card" id="my-pay-open">${icon('chart')}<span class="grow"><b>${t('pay_my')}</b>
      <small>${esc2(monthLabel(m))}: ${num(s.hours)} h · ${t('pay_earned')} ${zl(s.total.earned)}</small><small>${t('pay_remaining')}: <b>${zl(s.total.remaining)}</b></small></span>${icon('back', 'flip')}</button>`;
    el.querySelector('#my-pay-open').onclick = () => openStatement(ST.me.id, m);
  }
  const esc2 = s => U().esc(s);

  // ---------- ЕКСПОРТ ДАНИХ ----------
  async function renderExport(v) {
    const { ST, t, esc, icon, header, bindBack, guard, toast, targetProjects } = U();
    const me = ST.me;
    const projs = targetProjects(me);
    const st = ST.xp || (ST.xp = { p: (projs.find(p => p.id === me.project_id) || projs[0] || {}).id, m: monthOf() });
    const pn = () => (ST.struct.projects.find(p => p.id === st.p) || {}).name || '';
    const sets = [
      AL.can.people && AL.can.people(me) && ['people', 'people'],
      ['structure', 'tree'],
      AL.can.timesheet(me) && ['hours', 'clock'],
      AL.can.payroll(me) && ['payroll', 'chart'],
      AL.can.housing && AL.can.housing(me) && ['housing_people', 'home'],
      AL.can.housing && AL.can.housing(me) && ['housing_stays', 'home'],
      (AL.can.invites(me) || AL.isOverseer(me)) && ['invites', 'key'],
      AL.can.consentReport && AL.can.consentReport(me) && ['consents', 'lock'],
      AL.can.audit(me) && ['audit', 'log'],
    ].filter(Boolean);
    v.innerHTML = `${header(t('menu_export'), t('menu_export_sub'), true)}
      <div class="scopebar"><select id="xp" aria-label="${t('project')}">${projs.map(p => `<option value="${p.id}" ${p.id === st.p ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><input type="month" id="xm" value="${st.m}" aria-label="${t('month')}"></div>
      <div class="list menu">${sets.map(([k, ic]) => `<button class="row" data-x="${k}">${icon(ic)}<span class="grow"><b>${t('x_' + k)}</b><small>${t('x_' + k + '_sub')}</small></span>${icon('sheet')}</button>`).join('')}</div>
      <p class="muted small">${t('export_hint')}</p>`;
    bindBack(v, 'more');
    v.querySelector('#xp').onchange = e => { st.p = e.target.value; };
    v.querySelector('#xm').onchange = e => { st.m = e.target.value || monthOf(); };
    const X = {
      async people() {
        const list = (await ST.api.users()).filter(u => !st.p || u.project_id === st.p);
        exportObjects(t('x_people') + '_' + pn(), list, [['full_name', t('full_name')], ['employee_no', t('employee_no')], [u => t('role_' + u.role), t('role')], ['position', t('position')], ['phone', t('phone')], ['email', t('email')],
          [u => U().pName(u.project_id), t('project')], [u => U().dName(u.department_id), t('department')], [u => U().gName(u.group_id), t('group')], [u => u.status === 'newcomer' ? t('newcomer') : t('working'), t('status')], ['created_at', t('created')]]);
      },
      async structure() {
        const S = ST.struct, rows = [];
        S.projects.filter(p => !st.p || p.id === st.p).forEach(p => {
          const deps = S.departments.filter(d => d.project_id === p.id);
          if (!deps.length) rows.push([p.name, '', '', '']);
          deps.forEach(d => { const gs = S.groups.filter(g => g.department_id === d.id); if (!gs.length) rows.push([p.name, d.name, '', '']); gs.forEach(g => rows.push([p.name, d.name, U().gName(g.id), g.kind || ''])); });
        });
        download(t('x_structure') + '_' + pn(), [[t('project'), t('department'), t('group'), t('kind')], ...rows]);
      },
      async hours() { await exportMonthHours(st.p, st.m); },
      async payroll() {
        const list = await ST.api.payOverview(st.p, st.m + '-01');
        download(`${t('menu_payroll')}_${pn()}_${st.m}`, [[t('full_name'), t('employee_no'), t('department'), t('group'), t('rate'), t('ts_hours'), t('ts_submitted'), t('pay_hourly'), t('piece'), t('pay_bonus'), t('pay_earned'), t('pay_fine'), t('pay_deductions'), t('pay_due'), t('pay_paid'), t('pay_remaining')],
          ...list.map(x => { const c = x.calc, T = c.total; return [x.name, x.employee_no, x.department, x.group, x.rate, Number(c.hours), Number(c.hours_pending), Number(T.hourly), Number(T.piece), Number(T.bonus), Number(T.earned), Number(T.fine), Number(T.deductions), Number(T.due), Number(T.paid), Number(T.remaining)]; })]);
      },
      async housing_people() {
        const list = await ST.api.personsList(st.p);
        exportObjects(t('x_housing_people') + '_' + pn(), list);
      },
      async housing_stays() {
        const d = await ST.api.housingOverview(st.p), rows = [];
        d.hostels.forEach(h => (h.stays || []).forEach(s => rows.push([h.name, h.address, s.room || (h.rooms.find(r => r.id === s.room_id) || {}).name || '', s.name || '', s.nationality || '', s.date_from, s.date_to || '', s.price, s.price_unit ? t(s.price_unit === 'day' ? 'per_day' : 'per_month') : '', s.cancelled ? t('cancelled') : ''])));
        download(t('x_housing_stays') + '_' + pn(), [[t('hostel'), t('address'), t('room'), t('full_name'), t('nationality'), t('date_from'), t('date_to'), t('price_bed'), t('price_unit'), t('status')], ...rows]);
      },
      async invites() { exportObjects(t('x_invites') + '_' + pn(), flat(await ST.api.inviteStats(st.p))); },
      async consents() { exportObjects(t('x_consents') + '_' + pn(), flat(await ST.api.consentReport(st.p))); },
      async audit() { exportObjects(t('x_audit'), await ST.api.audit()); },
    };
    v.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => { const ok = await guard(async () => { await X[b.dataset.x](); return true; }); if (ok) toast(t('export_done'), 'good'); });
  }
  // відповідь-об'єкт → перший масив усередині (для звітів, що повертають {rows: [...]})
  function flat(r) {
    if (Array.isArray(r)) return r;
    if (r && typeof r === 'object') { const arr = Object.values(r).find(Array.isArray); if (arr) return arr; return [r]; }
    return [];
  }

  AL.pay = { openStatement, myCard, exportMonthHours };
  AL.screens = Object.assign(AL.screens || {}, { timesheet: renderTimesheet, payroll: renderPayroll, export: renderExport });
})();
