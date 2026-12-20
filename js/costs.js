/* ALIMAT Connect — Koszty: видані кошти, витрати з фактурами, баланс, нагляд і доступи.
   Усе перевіряє база (cost_*); кожна дія вимагає підтвердженого 2FA не старше 15 хв. */
(function () {
  const AL = window.AL;
  const U = () => AL.ui;
  const CUR = ['PLN', 'EUR', 'UAH', 'USD', 'CZK', 'GBP'];
  const VAT = ['23', '8', '5', '0', 'zw', 'np'];
  const METHODS = ['advance', 'company_card', 'own', 'transfer'];
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const mStart = m => m + '-01';
  const mEnd = m => { const [y, mo] = m.split('-').map(Number); return m + '-' + String(new Date(y, mo, 0).getDate()).padStart(2, '0'); };
  const money = (v, c) => (v == null ? '—' : Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (c === 'PLN' ? 'zł' : c || ''));
  const catName = c => { if (!c) return ''; const L = U().ST.lang; return c[L] || c.pl || ''; };
  let CATS = null;
  async function cats() { if (!CATS) CATS = await U().ST.api.costCategories(); return CATS; }

  // ---------- період ----------
  function periodBar(st) {
    const { t } = U();
    return `<div class="scopebar"><select id="cp-mode" aria-label="${t('period')}"><option value="month" ${st.mode === 'month' ? 'selected' : ''}>${t('c_month')}</option><option value="range" ${st.mode === 'range' ? 'selected' : ''}>${t('c_range')}</option><option value="year" ${st.mode === 'year' ? 'selected' : ''}>${t('c_year')}</option></select>
      ${st.mode === 'month' ? `<input type="month" id="cp-m" value="${st.m}" aria-label="${t('month')}">` : st.mode === 'year' ? `<input type="number" id="cp-y" min="2024" max="2100" value="${st.y}" aria-label="${t('c_year')}">`
      : `<input type="date" id="cp-f" value="${st.from}" aria-label="${t('date_from')}"><input type="date" id="cp-t" value="${st.to}" aria-label="${t('date_to')}">`}</div>`;
  }
  function bindPeriod(v, st) {
    const { render } = U();
    const q = id => v.querySelector('#' + id);
    q('cp-mode').onchange = e => { st.mode = e.target.value; render(); };
    if (q('cp-m')) q('cp-m').onchange = e => { st.m = e.target.value || st.m; render(); };
    if (q('cp-y')) q('cp-y').onchange = e => { st.y = Number(e.target.value) || st.y; render(); };
    if (q('cp-f')) q('cp-f').onchange = e => { st.from = e.target.value || st.from; render(); };
    if (q('cp-t')) q('cp-t').onchange = e => { st.to = e.target.value || st.to; render(); };
  }
  const range = st => st.mode === 'month' ? [mStart(st.m), mEnd(st.m)] : st.mode === 'year' ? [st.y + '-01-01', st.y + '-12-31'] : [st.from, st.to];
  const newPeriod = () => ({ mode: 'month', m: today().slice(0, 7), y: new Date().getFullYear(), from: today().slice(0, 8) + '01', to: today() });

  const statusPill = (s, t) => `<span class="pill ${s === 'approved' ? 'good' : s === 'pending' ? 'warn' : s === 'rejected' ? 'bad' : 'ghost'}">${t('cs_' + s)}</span>`;

  // ---------- екран людини (свій або підлеглого) ----------
  async function renderPerson(v, uid) {
    const { ST, t, esc, icon, header, bindBack, guard, render, $$, fDate } = U();
    const own = !uid || uid === ST.me.id;
    uid = uid || ST.me.id;
    const st = ST.cst || (ST.cst = newPeriod());
    const f = ST.cflt || (ST.cflt = { kind: '', status: '', category: '' });
    const [from, to] = range(st);
    v.innerHTML = `${header(own ? t('menu_costs') : t('menu_costs_sup'), own ? t('menu_costs_sub') : null, true)}<div id="c-body"><div class="skel"></div></div>`;
    bindBack(v, own ? 'home' : 'costs_sup');
    if (!own) v.querySelector('#back').onclick = () => { ST.costUser = null; ST.tab = 'costs_sup'; render(); };
    const body = v.querySelector('#c-body');
    const res = await guard(() => Promise.all([ST.api.costSummary(uid, from, to), ST.api.costList(uid, from, to, { kind: f.kind, status: f.status, category: f.category }), cats()]));
    if (!res) { body.innerHTML = `<div class="empty">${t('c_need_mfa')}<div class="actions center"><button class="btn primary" id="c-retry">${icon('shield')}${t('mfa_confirm')}</button></div></div>`; body.querySelector('#c-retry').onclick = () => render(); return; }
    const [S, list, C] = res;
    const canAdd = (own && S.enabled) || S.manage;
    body.innerHTML = `${!own ? `<div class="person"><span class="av">${esc(U().initials(S.user.name))}</span><div><h2>${esc(S.user.name)}</h2><p class="muted">${esc([S.user.project, S.user.employee_no].filter(Boolean).join(' · '))}</p></div></div>` : ''}
      ${S.balance.length ? `<div class="bal-grid">${S.balance.map(b => `<div class="card bal">
        <small>${t('c_balance')} · ${esc(b.currency)}</small><b class="${Number(b.balance) < 0 ? 'neg' : ''}">${money(b.balance, b.currency)}</b>
        <div class="bal-lines"><span>${t('c_received')}: <b>${money(b.received, b.currency)}</b></span><span>${t('c_spent_adv')}: <b>${money(b.spent_advance, b.currency)}</b></span>
        ${Number(b.pending_advance) ? `<span class="warn">${t('c_pending_adv')}: <b>${money(b.pending_advance, b.currency)}</b></span>` : ''}
        ${Number(b.own_to_return) ? `<span>${t('c_own_return')}: <b>${money(b.own_to_return, b.currency)}</b></span>` : ''}
        ${Number(b.company_card) ? `<span class="muted">${t('c_company_card')}: ${money(b.company_card, b.currency)}</span>` : ''}</div></div>`).join('')}</div>`
        : `<div class="card calm"><p>${t('c_no_balance')}</p></div>`}
      <div class="actions">${canAdd ? `<button class="btn primary" id="c-add">+ ${t('c_add_expense')}</button>` : ''}${S.manage ? `<button class="btn good" id="c-top">+ ${t('c_add_topup')}</button>` : ''}
        <button class="btn ghost" id="c-x">${icon('sheet')}${t('export')}</button></div>
      ${!S.enabled && own ? `<p class="muted small">${t('c_disabled')}</p>` : ''}
      ${periodBar(st)}
      <div class="scopebar"><select id="cf-k" aria-label="${t('kind')}"><option value="">${t('c_all_kinds')}</option><option value="expense" ${f.kind === 'expense' ? 'selected' : ''}>${t('c_expenses')}</option><option value="topup" ${f.kind === 'topup' ? 'selected' : ''}>${t('c_topups')}</option></select>
        <select id="cf-s" aria-label="${t('status')}"><option value="">${t('c_all_status')}</option>${['pending', 'approved', 'rejected', 'cancelled'].map(s => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${t('cs_' + s)}</option>`).join('')}</select>
        <select id="cf-c" aria-label="${t('c_category')}"><option value="">${t('c_all_cats')}</option>${C.filter(c => c.active).map(c => `<option value="${c.id}" ${f.category === c.id ? 'selected' : ''}>${esc(catName(c))}</option>`).join('')}</select></div>
      ${S.period.length ? `<div class="kpis">${S.period.map(p => `<div class="kpi"><small>${t('c_period_spent')} · ${esc(p.currency)}</small><b>${money(p.gross, p.currency)}</b><span>netto ${money(p.net, p.currency)} · ${t('c_n_entries', { n: p.count })}${Number(p.pending) ? ' · ' + t('c_pending_short') + ' ' + money(p.pending, p.currency) : ''}</span></div>`).join('')}</div>` : ''}
      ${S.categories.length ? `<details class="card calm"><summary><b>${t('c_by_category')}</b></summary><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('c_category')}</th><th>netto</th><th>VAT</th><th>brutto</th></tr></thead><tbody>
        ${S.categories.map(c => `<tr><td>${esc(catName(c.category))}<small>${t('c_n_entries', { n: c.count })}</small></td><td>${money(c.net, c.currency)}</td><td>${money(c.vat, c.currency)}</td><td><b>${money(c.gross, c.currency)}</b></td></tr>`).join('')}</tbody></table></div></details>` : ''}
      <div class="list cost-list">${list.map(e => `<button class="row cost-row ${e.kind}" data-e="${e.id}">
        <span class="cdate">${esc(fDate(e.date))}</span>
        <span class="grow"><b>${e.kind === 'topup' ? t('c_topup') + (e.given_by ? ' · ' + esc(e.given_by) : '') : esc(catName(e.category))}</b>
          <small>${esc([e.kind === 'expense' ? t('pm2_' + e.method) : '', e.invoice_no, e.description].filter(Boolean).join(' · '))}${e.files.length ? ' · 📎' + e.files.length : ''}</small></span>
        <span class="amt ${e.kind === 'topup' ? 'in' : 'out'}">${e.kind === 'topup' ? '+' : '−'}${money(e.gross, e.currency)}</span>${statusPill(e.status, t)}</button>`).join('') || `<p class="muted small">${t('c_empty')}</p>`}</div>
      <p class="muted small">${t('c_hint')}</p>`;
    const q = id => body.querySelector('#' + id);
    bindPeriod(body, st);
    q('cf-k').onchange = e => { f.kind = e.target.value; render(); };
    q('cf-s').onchange = e => { f.status = e.target.value; render(); };
    q('cf-c').onchange = e => { f.category = e.target.value; render(); };
    if (q('c-add')) q('c-add').onclick = () => expenseForm(uid, null, C);
    if (q('c-top')) q('c-top').onclick = () => topupForm(uid, S.user.name);
    q('c-x').onclick = () => doExport(uid, from, to, S.user.name);
    $$('[data-e]', body).forEach(b => b.onclick = () => openEntry(list.find(e => e.id === b.dataset.e), S, C));
  }

  // ---------- форма витрати ----------
  function expenseForm(uid, e, C) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast, render } = U();
    // a person sees only the projects they work in; supervisors and overseers see all
    const all = ST.struct.projects || [];
    const mineOnly = uid === ST.me.id && !AL.isOverseer(ST.me);
    const ownIds = mineOnly ? AL.myProjects(ST.me) : null;
    const projs = mineOnly ? all.filter(p => ownIds.includes(p.id) || (e && e.project_id === p.id)) : all;
    openSheet(`<h2>${e ? (e.status === 'rejected' ? t('c_resubmit') : t('c_edit_expense')) : t('c_add_expense')}</h2>${e && e.status === 'rejected' && e.reason ? `<p class="muted small">${t('c_rejected_because')}: ${esc(e.reason)}</p>` : ''}
      <form class="form" id="xf">
        <div class="two"><div><label for="xd">${t('date')}</label><input id="xd" type="date" required max="${today()}" value="${e ? e.date : today()}"></div>
          <div><label for="xc">${t('c_category')}</label><select id="xc" required>${C.filter(c => c.active || (e && c.id === e.category_id)).map(c => `<option value="${c.id}" ${e && e.category_id === c.id ? 'selected' : ''}>${esc(catName(c))}</option>`).join('')}</select></div></div>
        <div class="three"><div><label for="xn">netto</label><input id="xn" type="number" inputmode="decimal" min="0" step="0.01" value="${e && e.net != null ? e.net : ''}"></div>
          <div><label for="xv">VAT</label><select id="xv"><option value="">—</option>${VAT.map(x => `<option value="${x}" ${e && e.vat === x ? 'selected' : ''}>${/\d/.test(x) ? x + '%' : x}</option>`).join('')}</select></div>
          <div><label for="xg">brutto *</label><input id="xg" type="number" inputmode="decimal" min="0.01" step="0.01" required value="${e ? e.gross : ''}"></div></div>
        <div class="two"><div><label for="xcu">${t('c_currency')}</label><select id="xcu">${CUR.map(c => `<option ${(e ? e.currency : 'PLN') === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
          <div><label for="xm">${t('c_method')}</label><select id="xm">${METHODS.map(m => `<option value="${m}" ${(e ? e.method : 'advance') === m ? 'selected' : ''}>${t('pm2_' + m)}</option>`).join('')}</select></div></div>
        <div class="two"><div><label for="xi">${t('c_invoice_no')}</label><input id="xi" maxlength="80" value="${e && e.invoice_no ? esc(e.invoice_no) : ''}" placeholder="FV 12/2026"></div>
          <div><label for="xp">${t('project')}</label><select id="xp"><option value="">—</option>${projs.map(p => `<option value="${p.id}" ${e && e.project_id === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div></div>
        <label for="xds">${t('c_description')}</label><textarea id="xds" rows="2" maxlength="2000" placeholder="${t('c_desc_ph')}">${e && e.description ? esc(e.description) : ''}</textarea>
        <label for="xfile">${t('c_invoice_file')}</label><input id="xfile" type="file" accept="image/*,application/pdf" multiple>
        <small class="muted">${t('c_file_hint')}</small>
        <button class="btn primary">${t('save')}</button></form>`, el => {
      const g = id => el.querySelector('#' + id);
      let last = 'net';
      const calc = () => {
        const v = g('xv').value, r = /^\d+$/.test(v) ? Number(v) / 100 : null;
        if (r == null) return;
        if (last === 'net' && g('xn').value !== '') g('xg').value = (Number(g('xn').value) * (1 + r)).toFixed(2);
        if (last === 'gross' && g('xg').value !== '') g('xn').value = (Number(g('xg').value) / (1 + r)).toFixed(2);
      };
      g('xn').oninput = () => { last = 'net'; calc(); };
      g('xg').oninput = () => { last = 'gross'; calc(); };
      g('xv').onchange = calc;
      g('xf').onsubmit = async ev => {
        ev.preventDefault();
        const files = [...g('xfile').files];
        if (files.some(x => x.size > 10 * 1024 * 1024)) return toast(t('err_too_big'), 'bad');
        if (files.length > 5) return toast(t('err_too_many'), 'bad');
        if (g('xn').value !== '' && Number(g('xn').value) > Number(g('xg').value)) return toast(t('c_net_gt'), 'bad');
        const btn = g('xf').querySelector('button.primary'); btn.disabled = true;
        const id = await guard(() => ST.api.costSaveExpense({ id: e && e.id, user_id: uid === ST.me.id ? null : uid, date: g('xd').value, category_id: g('xc').value, net: g('xn').value, vat: g('xv').value, gross: g('xg').value,
          currency: g('xcu').value, method: g('xm').value, invoice_no: g('xi').value, project_id: g('xp').value, description: g('xds').value }));
        if (!id) { btn.disabled = false; return; }
        let bad = 0;
        for (const fl of files) { const ok = await guard(() => ST.api.costUpload(id, fl)); if (!ok) bad++; }
        closeSheet(); toast(bad ? t('c_saved_files_bad', { n: bad }) : t('saved'), bad ? 'bad' : 'good'); render();
      };
    });
  }

  // ---------- поповнення ----------
  function topupForm(uid, name) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast, render } = U();
    openSheet(`<h2>${t('c_add_topup')}: ${esc(name)}</h2><p class="muted small">${t('c_topup_hint')}</p>
      <form class="form" id="tf"><div class="three"><div><label for="ta">${t('amount')}</label><input id="ta" type="number" inputmode="decimal" min="0.01" step="0.01" required></div>
        <div><label for="tc">${t('c_currency')}</label><select id="tc">${CUR.map(c => `<option>${c}</option>`).join('')}</select></div>
        <div><label for="td">${t('date')}</label><input id="td" type="date" required value="${today()}"></div></div>
        <div class="two"><div><label for="tg">${t('c_given_by')}</label><input id="tg" required maxlength="200" value="${esc(ST.me.full_name)}"></div>
          <div><label for="tm">${t('c_how')}</label><select id="tm"><option value="advance">${t('c_cash')}</option><option value="transfer">${t('pm2_transfer')}</option></select></div></div>
        <label for="tds">${t('c_description')}</label><input id="tds" maxlength="2000" placeholder="${t('c_topup_ph')}">
        <button class="btn primary">${t('save')}</button></form>`, el => {
      const g = id => el.querySelector('#' + id);
      g('tf').onsubmit = async ev => {
        ev.preventDefault();
        const ok = await guard(() => ST.api.costAddTopup({ user_id: uid, amount: g('ta').value, currency: g('tc').value, date: g('td').value, given_by: g('tg').value, method: g('tm').value, description: g('tds').value }));
        if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
      };
    });
  }

  // ---------- запис: деталі, фактури, дії, історія ----------
  function openEntry(e, S, C) {
    const { ST, t, esc, icon, openSheet, closeSheet, guard, toast, render, fDate, fTime } = U();
    const mine = S.own && e.kind === 'expense' && e.status === 'pending';
    const canEdit = e.kind === 'expense' && ((mine) || (S.manage && ['pending', 'approved'].includes(e.status)));
    const canFiles = e.kind === 'expense' && e.status === 'pending' && (mine || S.manage);
    const resub = S.own && e.kind === 'expense' && e.status === 'rejected' && e.mine_created;
    openSheet(`<h2>${e.kind === 'topup' ? t('c_topup') : esc(catName(e.category))}</h2>
      <div class="pay-total"><div class="pay-line big"><span>brutto</span><b>${money(e.gross, e.currency)}</b></div>
        ${e.net != null ? `<div class="pay-line"><span>netto${e.vat ? ' · VAT ' + esc(/\d/.test(e.vat) ? e.vat + '%' : e.vat) : ''}</span><b>${money(e.net, e.currency)}</b></div>` : ''}</div>
      <dl class="kv"><dt>${t('date')}</dt><dd>${esc(fDate(e.date))}</dd><dt>${t('status')}</dt><dd>${statusPill(e.status, t)}${e.reason ? ' ' + esc(e.reason) : ''}${e.status_by ? `<small> · ${esc(e.status_by)} ${esc(fDate(e.status_at))}</small>` : ''}</dd>
        ${e.kind === 'expense' ? `<dt>${t('c_method')}</dt><dd>${t('pm2_' + e.method)}</dd>` : `<dt>${t('c_given_by')}</dt><dd>${esc(e.given_by || '—')}</dd>`}
        ${e.invoice_no ? `<dt>${t('c_invoice_no')}</dt><dd>${esc(e.invoice_no)}</dd>` : ''}${e.project ? `<dt>${t('project')}</dt><dd>${esc(e.project)}</dd>` : ''}
        ${e.description ? `<dt>${t('c_description')}</dt><dd class="pre">${esc(e.description)}</dd>` : ''}
        <dt>${t('c_added_by')}</dt><dd>${esc(e.created_by || '')} · ${esc(fDate(e.created_at))} ${esc(fTime(e.created_at))}${e.edited ? ' · ' + t('c_edited') : ''}</dd></dl>
      ${e.kind === 'expense' ? `<h3>${t('c_invoices')}</h3><div class="list">${e.files.map(f => `<div class="row"><span class="grow"><b>${esc(f.name || 'plik')}</b><small>${Math.round(f.size / 1024)} KB</small></span>
          <button class="btn small" data-of="${f.id}">${icon('eye')}${t('open')}</button>${canFiles ? `<button class="iconbtn" data-rf="${f.id}" aria-label="${t('remove')}">×</button>` : ''}</div>`).join('') || `<p class="muted small">${t('c_no_invoice')}</p>`}</div>
        ${canFiles ? `<label class="btn small ghost filebtn">${icon('plus')}${t('c_attach')}<input type="file" id="ef" accept="image/*,application/pdf" hidden></label>` : ''}` : ''}
      <div class="actions wrap">
        ${S.manage && e.status === 'pending' && e.mine_created ? `<p class="muted small">${t('c_four_eyes')}</p>` : ''}
        ${S.manage && e.status === 'pending' && !e.mine_created ? `<button class="btn good" data-a="approved">${icon('check')}${t('c_approve')}</button><button class="btn danger" data-a="rejected">${t('c_reject')}</button>` : ''}
        ${canEdit ? `<button class="btn" data-a="edit">${icon('edit')}${t('edit')}</button>` : ''}
        ${resub ? `<button class="btn primary" data-a="edit">${icon('edit')}${t('c_resubmit')}</button>` : ''}
        ${(mine || (S.manage && e.status !== 'cancelled')) ? `<button class="btn ghost" data-a="cancelled">${t('c_cancel_entry')}</button>` : ''}
        <button class="btn ghost" data-a="hist">${icon('clock')}${t('c_history')}</button></div><div id="eh"></div>`, el => {
      el.querySelectorAll('[data-of]').forEach(b => b.onclick = async () => {
        const w = window.open('', '_blank');
        const r = await guard(() => ST.api.costFile(b.dataset.of, 'open'));
        if (r && r.url && w) { w.opener = null; w.location.href = r.url; } else if (w) w.close();
      });
      el.querySelectorAll('[data-rf]').forEach(b => b.onclick = async () => { if (!confirm(t('cancel_q'))) return; const ok = await guard(() => ST.api.costFile(b.dataset.rf, 'remove')); if (ok) { closeSheet(); render(); } });
      const ef = el.querySelector('#ef');
      if (ef) ef.onchange = async () => { const fl = ef.files[0]; if (!fl) return; if (fl.size > 10 * 1024 * 1024) return toast(t('err_too_big'), 'bad'); const ok = await guard(() => ST.api.costUpload(e.id, fl)); if (ok) { toast(t('saved'), 'good'); closeSheet(); render(); } };
      el.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
        const a = b.dataset.a;
        if (a === 'edit') return expenseForm(e.user_id, e, C);
        if (a === 'hist') {
          const h = await guard(() => ST.api.costHistory(e.id));
          if (h) el.querySelector('#eh').innerHTML = `<h3>${t('c_history')}</h3><div class="list">${h.map(x => `<div class="row"><span class="grow"><b>${esc(x.by || '—')}</b><small>${esc(fDate(x.at))} ${esc(fTime(x.at))} · ${t('c_before')}: ${money(x.old.amount_gross, x.old.currency)} · ${t('cs_' + x.old.status)}${x.old.description ? ' · ' + esc(x.old.description) : ''}</small></span></div>`).join('') || `<p class="muted small">${t('c_no_changes')}</p>`}</div>`;
          return;
        }
        let reason = null;
        if (a === 'rejected' || (a === 'cancelled' && S.manage)) { reason = prompt(t('c_reason_q')); if (!reason || !reason.trim()) return; }
        else if (a === 'cancelled' && !confirm(t('cancel_q'))) return;
        let changed = false;
        const ok = await guard(async () => { try { await ST.api.costSetStatus(e.id, a, reason, e.version); } catch (er) { if (er.code === 'CHANGED') { changed = true; return false; } throw er; } return true; });
        if (changed) { closeSheet(); toast(t('err_changed'), 'bad'); render(); return; }
        if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
      });
    });
  }

  async function doExport(uid, from, to, name) {
    const { ST, t, guard, toast } = U();
    const rows = await guard(() => ST.api.costExport(uid, from, to));
    if (!rows) return;
    await AL.exportCSV(`${t('menu_costs')}_${name || ''}_${from}_${to}`, [[t('full_name'), t('employee_no'), t('date'), t('kind'), t('c_category'), 'netto', 'VAT', 'brutto', t('c_currency'), t('c_method'), t('c_invoice_no'), t('project'), t('c_description'), t('c_given_by'), t('status'), t('c_reason'), t('c_invoices'), t('c_added_by')],
      ...rows.map(e => [e.person, e.employee_no, e.date, e.kind === 'topup' ? t('c_topup') : t('c_expense'), catName(e.category), e.net, e.vat, Number(e.gross), e.currency, e.method ? t('pm2_' + e.method) : '', e.invoice_no, e.project, e.description, e.given_by, t('cs_' + e.status), e.reason, (e.files || []).length, e.created_by])], true);
    toast(t('export_done'), 'good');
  }

  // ---------- наглядач: усі підопічні ----------
  async function renderSup(v) {
    const { ST, t, esc, icon, header, bindBack, guard, render, $$ } = U();
    if (ST.costUser) { const u = ST.costUser; return renderPerson(v, u); }
    const st = ST.cst || (ST.cst = newPeriod());
    const [from, to] = range(st);
    v.innerHTML = `${header(t('menu_costs_sup'), t('menu_costs_sup_sub'), true)}${periodBar(st)}<div id="cs-body"><div class="skel"></div></div>`;
    bindBack(v, 'more'); bindPeriod(v, st);
    const body = v.querySelector('#cs-body');
    const list = await guard(() => ST.api.costOverview(from, to));
    if (!list) { body.innerHTML = `<div class="empty">${t('c_need_mfa')}</div>`; return; }
    const tot = {};
    list.forEach(p => p.currencies.forEach(c => { const x = tot[c.currency] || (tot[c.currency] = { balance: 0, spent: 0, pending: 0, n: 0 }); x.balance += Number(c.balance); x.spent += Number(c.spent_period); x.pending += Number(c.pending); x.n += c.pending_count; }));
    body.innerHTML = `${Object.keys(tot).length ? `<div class="kpis">${Object.entries(tot).map(([c, x]) => `<div class="kpi ${x.n ? 'warn' : ''}"><small>${t('c_total_balance')} · ${c}</small><b>${money(x.balance, c)}</b><span>${t('c_period_spent')}: ${money(x.spent, c)}${x.n ? ' · ' + t('c_to_check', { n: x.n }) : ''}</span></div>`).join('')}</div>` : ''}
      <div class="list">${list.map(p => `<button class="row" data-u="${p.id}"><span class="av">${esc(U().initials(p.name))}</span><span class="grow"><b>${esc(p.name)}</b><small>${esc([p.project, p.employee_no].filter(Boolean).join(' · '))}${p.enabled ? '' : ' · ' + t('c_off')}</small></span>
        <span class="right">${p.currencies.map(c => `<b class="${Number(c.balance) < 0 ? 'neg' : ''}">${money(c.balance, c.currency)}</b>${c.pending_count ? `<small class="warn">${t('c_to_check', { n: c.pending_count })}</small>` : ''}`).join('') || '<small class="muted">—</small>'}</span></button>`).join('') || `<p class="muted">${t('c_sup_empty')}</p>`}</div>
      <div class="actions"><button class="btn ghost" id="cs-x">${icon('sheet')}${t('c_export_all')}</button></div>`;
    $$('[data-u]', body).forEach(b => b.onclick = () => { ST.costUser = b.dataset.u; render(); });
    body.querySelector('#cs-x').onclick = () => doExport(null, from, to, t('c_all_people'));
  }

  // ---------- адміністрування доступів ----------
  async function renderAdmin(v) {
    const { ST, t, esc, icon, header, bindBack, guard, render, $$, openSheet, closeSheet, toast } = U();
    v.innerHTML = `${header(t('menu_costs_admin'), t('menu_costs_admin_sub'), true)}<div id="ca-body"><div class="skel"></div></div>`;
    bindBack(v, 'more');
    const body = v.querySelector('#ca-body');
    const res = await guard(() => Promise.all([ST.api.costAdminList(), ST.api.users(), cats()]));
    if (!res) { body.innerHTML = `<div class="empty">${t('c_need_mfa')}</div>`; return; }
    const [D, users, C] = res;
    const nameOf = id => (users.find(u => u.id === id) || {}).full_name || '';
    body.innerHTML = `<h3>${t('ca_accounts')}</h3><p class="muted small">${t('ca_accounts_hint')}</p>
      <div class="list">${D.accounts.map(a => `<div class="row"><span class="grow"><b>${esc(a.name)}</b><small>${esc([t('role_' + a.role), a.project, a.employee_no, a.note].filter(Boolean).join(' · '))}</small></span>
        <span class="pill ${a.enabled ? 'good' : 'ghost'}">${a.enabled ? t('c_on') : t('c_off')}</span><button class="btn small ghost" data-tg="${a.user_id}" data-on="${a.enabled ? 0 : 1}">${a.enabled ? t('c_turn_off') : t('c_turn_on')}</button></div>`).join('') || `<p class="muted small">${t('ca_none')}</p>`}</div>
      <div class="actions"><button class="btn primary" id="ca-add">+ ${t('ca_add_person')}</button></div>
      <h3>${t('ca_sups')}</h3><p class="muted small">${t('ca_sups_hint')}</p>
      <div class="list">${D.supervisors.map(s => `<div class="row"><span class="grow"><b>${esc(s.name)}</b><small>${s.scope === 'all' ? t('ca_scope_all') : t('ca_scope_sel', { n: s.people.length }) + (s.people.length ? ': ' + esc(s.people.map(p => p.name).join(', ')) : '')} · ${s.can_manage ? t('ca_manage') : t('ca_view')}</small></span>
        <button class="btn small" data-es="${s.user_id}">${icon('edit')}${t('edit')}</button></div>`).join('') || `<p class="muted small">${t('ca_none')}</p>`}</div>
      <div class="actions"><button class="btn primary" id="ca-sup">+ ${t('ca_add_sup')}</button></div>
      <p class="muted small">${t('ca_auto')}</p>
      <h3>${t('ca_cats')}</h3><div class="chips">${C.map(c => `<button class="chip ${c.active ? '' : 'off'}" data-cat="${c.id}">${esc(catName(c))}</button>`).join('')}<button class="chip" data-cat="">+ ${t('ca_add_cat')}</button></div>`;
    const pick = (title, list, onPick) => openSheet(`<h2>${title}</h2><input type="search" id="pq" placeholder="${t('ca_search')}" aria-label="${t('ca_search')}"><div class="list" id="pl"></div>`, el => {
      const draw = () => { const q = el.querySelector('#pq').value.toLowerCase(); el.querySelector('#pl').innerHTML = list.filter(u => !q || (u.full_name + ' ' + (u.employee_no || '') + ' ' + (u.email || '') + ' ' + (u.phone || '')).toLowerCase().includes(q)).slice(0, 50)
        .map(u => `<button class="row" data-p="${u.id}"><span class="grow"><b>${esc(u.full_name)}</b><small>${esc([t('role_' + u.role), U().pName(u.project_id), u.employee_no].filter(Boolean).join(' · '))}</small></span></button>`).join('') || `<p class="muted small">—</p>`;
        el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => onPick(b.dataset.p)); };
      el.querySelector('#pq').oninput = draw; draw(); setTimeout(() => el.querySelector('#pq').focus(), 50);
    });
    body.querySelector('#ca-add').onclick = () => pick(t('ca_add_person'), users.filter(u => !['former', 'candidate', 'partner'].includes(u.role) && !D.accounts.some(a => a.user_id === u.id)), async id => {
      const note = prompt(t('ca_note_q'), '') || null;
      const ok = await guard(async () => { await ST.api.costAdminSetAccount(id, true, note); return true; });
      if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
    });
    $$('[data-tg]', body).forEach(b => b.onclick = async () => { const ok = await guard(async () => { await ST.api.costAdminSetAccount(b.dataset.tg, b.dataset.on === '1', null); return true; }); if (ok) render(); });
    const supForm = uid => {
      const s = D.supervisors.find(x => x.user_id === uid) || { scope: 'selected', can_manage: false, people: [] };
      openSheet(`<h2>${t('ca_sup')}: ${esc(nameOf(uid))}</h2><form class="form" id="sf">
        <label>${t('ca_scope')}</label><div class="seg"><button type="button" data-sc="all" class="${s.scope === 'all' ? 'on' : ''}">${t('ca_scope_all')}</button><button type="button" data-sc="selected" class="${s.scope === 'selected' ? 'on' : ''}">${t('ca_scope_pick')}</button></div>
        <div id="sp" ${s.scope === 'all' ? 'hidden' : ''}><div class="list">${D.accounts.map(a => `<label class="row"><input type="checkbox" value="${a.user_id}" ${s.people.some(p => p.id === a.user_id) ? 'checked' : ''}><span class="grow">${esc(a.name)}</span></label>`).join('') || `<p class="muted small">${t('ca_none')}</p>`}</div></div>
        <label class="row"><input type="checkbox" id="sm" ${s.can_manage ? 'checked' : ''}><span class="grow"><b>${t('ca_manage')}</b><small>${t('ca_manage_hint')}</small></span></label>
        <button class="btn primary">${t('save')}</button>${D.supervisors.some(x => x.user_id === uid) ? `<button type="button" class="btn ghost" id="soff">${t('ca_remove_sup')}</button>` : ''}</form>`, el => {
        let scope = s.scope;
        el.querySelectorAll('[data-sc]').forEach(b => b.onclick = () => { scope = b.dataset.sc; el.querySelectorAll('[data-sc]').forEach(x => x.classList.toggle('on', x === b)); el.querySelector('#sp').hidden = scope === 'all'; });
        el.querySelector('#sf').onsubmit = async ev => {
          ev.preventDefault();
          const people = [...el.querySelectorAll('#sp input:checked')].map(i => i.value);
          const ok = await guard(async () => { await ST.api.costAdminSetSupervisor(uid, scope, el.querySelector('#sm').checked, true, people); return true; });
          if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
        };
        const off = el.querySelector('#soff');
        if (off) off.onclick = async () => { if (!confirm(t('ca_remove_sup') + '?')) return; const ok = await guard(async () => { await ST.api.costAdminSetSupervisor(uid, 'selected', false, false, []); return true; }); if (ok) { closeSheet(); render(); } };
      });
    };
    body.querySelector('#ca-sup').onclick = () => pick(t('ca_add_sup'), users.filter(u => !['worker', 'former', 'candidate', 'partner'].includes(u.role)), id => supForm(id));
    $$('[data-es]', body).forEach(b => b.onclick = () => supForm(b.dataset.es));
    $$('[data-cat]', body).forEach(b => b.onclick = () => {
      const c = C.find(x => x.id === b.dataset.cat) || {};
      openSheet(`<h2>${c.id ? t('ca_edit_cat') : t('ca_add_cat')}</h2><form class="form" id="cf">
        <label for="c1">PL *</label><input id="c1" required maxlength="80" value="${esc(c.pl || '')}"><label for="c2">UK</label><input id="c2" maxlength="80" value="${esc(c.uk || '')}"><label for="c3">EN</label><input id="c3" maxlength="80" value="${esc(c.en || '')}">
        ${c.id ? `<label class="row"><input type="checkbox" id="c4" ${c.active ? 'checked' : ''}><span class="grow">${t('c_on')}</span></label>` : ''}
        <button class="btn primary">${t('save')}</button></form>`, el => {
        el.querySelector('#cf').onsubmit = async ev => {
          ev.preventDefault();
          const ok = await guard(() => ST.api.costAdminSaveCategory({ id: c.id, pl: el.querySelector('#c1').value, uk: el.querySelector('#c2').value, en: el.querySelector('#c3').value, active: c.id ? el.querySelector('#c4').checked : true }));
          if (ok) { CATS = null; closeSheet(); toast(t('saved'), 'good'); render(); }
        };
      });
    });
  }

  // ---------- картка на головній ----------
  async function myCard(el) {
    if (!el) return;
    const { ST, t, icon, render } = U();
    if (!ST.costMe || !ST.costMe.enabled) { el.innerHTML = ''; return; }
    el.innerHTML = `<button class="card row-card" id="my-costs-open">${icon('wallet')}<span class="grow"><b>${t('menu_costs')}</b><small>${t('menu_costs_sub')}</small></span></button>`;
    el.querySelector('#my-costs-open').onclick = () => { ST.tab = 'costs'; render(); };
  }

  AL.costs = { myCard };
  let last = null;
  AL.screens = Object.assign(AL.screens || {}, {
    costs: v => { last = 'costs'; U().ST.costUser = null; return renderPerson(v, null); },
    costs_sup: v => { if (last !== 'costs_sup') U().ST.costUser = null; last = 'costs_sup'; return renderSup(v); },
    costs_admin: v => { last = 'costs_admin'; return renderAdmin(v); },
  });
})();
