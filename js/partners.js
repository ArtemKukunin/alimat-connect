/* ALIMAT Connect — Partnerzy (pośrednicy): dane firm, stawki, wakaty i zapotrzebowanie, deklaracje,
   kandydaci ze statusami i historią, naliczenia, płatności i potwierdzenia. Uprawnienia sprawdza baza (partner_*, candidate_*, vacancy_*). */
(function () {
  const AL = window.AL;
  const U = () => AL.ui;
  const CUR = ['PLN', 'EUR', 'USD', 'UAH', 'GBP', 'CZK'];
  const STATUSES = ['new', 'accepted', 'awaiting', 'working', 'dismissed', 'resigned', 'rejected'];
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const money = (v, c) => (v == null ? '—' : Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (c === 'PLN' ? 'zł' : c || ''));
  const st = () => { const S = U().ST; if (!S.pt) S.pt = { seg: 'partners', partner: null, cStatus: '', cPartner: '', pseg: 'vacancies' }; return S.pt; };
  const cls = s => ({ new: 'info', accepted: 'info', awaiting: 'warn', working: 'good', dismissed: 'ghost', resigned: 'ghost', rejected: 'bad', duplicate: 'bad',
    due: 'warn', paid: 'info', confirmed: 'good', sent: 'info', disputed: 'bad' }[s] || 'ghost');
  const pill = (s, prefix) => `<span class="pill ${cls(s)}">${U().esc(U().t((prefix || 'pt_st_') + s))}</span>`;
  const f = (el, id) => el.querySelector('#' + id);
  const val = (el, id) => (f(el, id) ? f(el, id).value.trim() : '');
  const sums = list => { const o = {}; list.forEach(a => { o[a.currency] = (o[a.currency] || 0) + Number(a.amount); }); return Object.entries(o).map(([c, v]) => money(v, c)).join(' · ') || '—'; };
  function exp(name, list, cols) { if (AL.exportObjects) AL.exportObjects(name, list, cols); }

  // ---------- wspólne: formularz kandydata ----------
  function candidateForm(c, opts) {
    const { t, esc, openSheet, closeSheet, guard, toast, render, ST } = U();
    const vacs = (opts.vacancies || []).filter(v => v.active);
    const partners = opts.partners || [];
    openSheet(`<h2>${c ? t('pt_cand_edit') : t('pt_cand_add')}</h2>
      <form class="form" id="cf">
        ${!c ? `<label for="cv">${t('pt_vacancy')}${opts.partnerSide ? ' *' : ''}</label><select id="cv" ${opts.partnerSide ? 'required' : ''}><option value="">—</option>${vacs.map(v => `<option value="${v.id}" ${opts.vacancy === v.id ? 'selected' : ''}>${esc(v.title)}${v.project ? ' · ' + esc(v.project) : ''}</option>`).join('')}</select>` : ''}
        ${!c && !opts.partnerSide ? `<label for="cp">${t('pt_partner')}</label><select id="cp"><option value="">${t('pt_own')}</option>${partners.map(p => `<option value="${p.id}" ${opts.partner === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
        <div class="two"><div><label for="cfn">${t('pt_first')} *</label><input id="cfn" required maxlength="100" value="${esc(c ? c.first_name : '')}"></div>
          <div><label for="cln">${t('pt_last')} *</label><input id="cln" required maxlength="100" value="${esc(c ? c.last_name : '')}"></div></div>
        <div class="two"><div><label for="cb">${t('pt_birth')}</label><input id="cb" type="date" value="${esc(c && c.birth_date || '')}"></div>
          <div><label for="cg">${t('pt_gender')}</label><select id="cg"><option value="">—</option><option value="m" ${c && c.gender === 'm' ? 'selected' : ''}>${t('gender_m')}</option><option value="f" ${c && c.gender === 'f' ? 'selected' : ''}>${t('gender_f')}</option></select></div></div>
        <div class="two"><div><label for="cn">${t('pt_nationality')}</label><input id="cn" maxlength="60" value="${esc(c && c.nationality || '')}"></div>
          <div><label for="cph">${t('pt_phone')}</label><input id="cph" type="tel" maxlength="40" value="${esc(c && c.phone || '')}"></div></div>
        <label for="ce">${t('email')}</label><input id="ce" type="email" maxlength="120" value="${esc(c && c.email || '')}">
        <div class="two"><div><label for="cdt">${t('pt_doc_type')}</label><select id="cdt">${['passport', 'id_card', 'other'].map(d => `<option value="${d}" ${c && c.doc_type === d ? 'selected' : ''}>${t('pt_doc_' + d)}</option>`).join('')}</select></div>
          <div><label for="cdn">${t('pt_doc_no')}</label><input id="cdn" maxlength="40" value="${esc(c && c.doc_no || '')}"></div></div>
        ${!opts.partnerSide ? `<label for="cno">${t('pt_note_internal')}</label><textarea id="cno" rows="2" maxlength="2000">${esc(c && c.note || '')}</textarea>` : ''}
        <p class="muted small">${t('pt_dup_hint')}</p>
        <button class="btn primary">${t('save')}</button></form>`, el => {
      f(el, 'cf').onsubmit = async e => {
        e.preventDefault();
        const p = { first_name: val(el, 'cfn'), last_name: val(el, 'cln'), birth_date: val(el, 'cb'), gender: val(el, 'cg'), nationality: val(el, 'cn'),
          phone: val(el, 'cph'), email: val(el, 'ce'), doc_type: val(el, 'cdt'), doc_no: val(el, 'cdn') };
        if (f(el, 'cno')) p.note = val(el, 'cno');
        let r;
        if (c) r = await guard(async () => { await ST.api.candidateUpdate({ ...p, id: c.id }); return {}; });
        else { p.vacancy_id = val(el, 'cv'); if (f(el, 'cp')) p.partner_id = val(el, 'cp'); r = await guard(() => ST.api.candidateAdd(p)); }
        if (!r) return;
        closeSheet();
        if (r.duplicate) toast(t('pt_dup_found'), 'bad'); else toast(t('saved'), 'good');
        render();
      };
    });
  }

  async function candidateSheet(c, opts) {
    const { t, esc, openSheet, closeSheet, guard, toast, render, ST, fDate } = U();
    const hist = await guard(() => ST.api.candidateHistory(c.id)) || [];
    const projs = (ST.struct && ST.struct.projects) || [];
    openSheet(`<h2>${esc(c.first_name + ' ' + c.last_name)}</h2>
      <p>${pill(c.status)}${c.partner ? ` <span class="muted small">${esc(c.partner)}</span>` : ` <span class="muted small">${t('pt_own')}</span>`}</p>
      ${c.duplicate_note ? `<p class="note bad">${esc(t('pt_dup_note'))}</p>` : ''}
      <dl class="kv">
        <dt>${t('pt_vacancy')}</dt><dd>${esc(c.vacancy || '—')}</dd><dt>${t('project')}</dt><dd>${esc(c.project || '—')}</dd>
        <dt>${t('pt_birth')}</dt><dd>${esc(c.birth_date ? fDate(c.birth_date) : '—')}</dd><dt>${t('pt_nationality')}</dt><dd>${esc(c.nationality || '—')}</dd>
        <dt>${t('pt_phone')}</dt><dd>${esc(c.phone || '—')}</dd><dt>${t('email')}</dt><dd>${esc(c.email || '—')}</dd>
        <dt>${t('pt_doc_no')}</dt><dd>${esc(c.doc_no ? t('pt_doc_' + (c.doc_type || 'other')) + ' ' + c.doc_no : '—')}</dd>
        <dt>${t('pt_period')}</dt><dd>${c.start_date ? esc(fDate(c.start_date)) + ' – ' + esc(c.end_date ? fDate(c.end_date) : t('pt_now')) : '—'}</dd>
        ${opts.staff ? `<dt>${t('pt_account')}</dt><dd>${esc(c.profile || t('pt_no_account'))}</dd>${c.note ? `<dt>${t('pt_note_internal')}</dt><dd class="pre">${esc(c.note)}</dd>` : ''}` : ''}
      </dl>
      <h3>${t('pt_history')}</h3><div class="list">${hist.map(h => `<div class="row"><span class="grow"><b>${esc(t('pt_st_' + h.status))}</b><small>${esc(fDate(h.at))}${h.project ? ' · ' + esc(h.project) : ''}${h.by ? ' · ' + esc(h.by) : ''}${h.note ? ' · ' + esc(h.note) : ''}</small></span></div>`).join('') || `<p class="muted small">—</p>`}</div>
      ${opts.staff && c.status !== 'duplicate' ? `<h3>${t('pt_change_status')}</h3><form class="form" id="sf">
        <div class="two"><div><label for="ss">${t('status')}</label><select id="ss">${STATUSES.map(s => `<option value="${s}" ${s === c.status ? 'selected' : ''}>${esc(t('pt_st_' + s))}</option>`).join('')}</select></div>
          <div><label for="sd">${t('date')}</label><input id="sd" type="date" value="${today()}"></div></div>
        <label for="sp">${t('project')}</label><select id="sp"><option value="">—</option>${projs.map(p => `<option value="${p.id}" ${p.id === c.project_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <label for="sn">${t('note')}</label><input id="sn" maxlength="300">
        <button class="btn primary">${t('save')}</button></form>
        <div class="actions wrap"><button class="btn" id="lk">${t('pt_link_account')}</button></div>` : ''}
      <div class="actions wrap">${(opts.staff || (opts.partnerSide && c.status === 'new')) ? `<button class="btn" id="ed">${t('edit')}</button>` : ''}</div>`, el => {
      const ed = f(el, 'ed'); if (ed) ed.onclick = () => { closeSheet(); candidateForm(c, opts); };
      const sf = f(el, 'sf'); if (sf) sf.onsubmit = async e => {
        e.preventDefault();
        const ok = await guard(async () => { await ST.api.candidateStatus(c.id, val(el, 'ss'), val(el, 'sp'), val(el, 'sd'), val(el, 'sn')); return true; });
        if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
      };
      const lk = f(el, 'lk'); if (lk) lk.onclick = () => { closeSheet(); linkSheet(c); };
    });
  }

  async function linkSheet(c) {
    const { t, esc, openSheet, closeSheet, guard, toast, render, ST } = U();
    const users = ((await guard(() => ST.api.users())) || []).filter(u => ['worker', 'leader', 'former'].includes(u.role));
    openSheet(`<h2>${t('pt_link_account')}</h2><p class="muted small">${t('pt_link_hint')}</p>
      <input id="lq" placeholder="${t('search')}" aria-label="${t('search')}"><div class="list" id="ll"></div>
      ${c.linked ? `<button class="btn ghost" id="un">${t('pt_unlink')}</button>` : ''}`, el => {
      const draw = () => {
        const q = val(el, 'lq').toLowerCase();
        f(el, 'll').innerHTML = users.filter(u => !q || (u.full_name || '').toLowerCase().includes(q) || (u.phone || '').includes(q)).slice(0, 30)
          .map(u => `<button class="row" data-u="${u.id}"><span class="grow"><b>${esc(u.full_name)}</b><small>${esc([u.phone, u.employee_no].filter(Boolean).join(' · '))}</small></span></button>`).join('') || `<p class="muted small">—</p>`;
        el.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => {
          const ok = await guard(async () => { await ST.api.candidateLink(c.id, b.dataset.u); return true; });
          if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
        });
      };
      f(el, 'lq').oninput = draw; draw();
      const un = f(el, 'un'); if (un) un.onclick = async () => { const ok = await guard(async () => { await ST.api.candidateLink(c.id, null); return true; }); if (ok) { closeSheet(); render(); } };
    });
  }

  function candRows(list, staff) {
    const { esc, t, fDate } = U();
    return `<div class="list">${list.map(c => `<button class="row" data-c="${c.id}"><span class="grow"><b>${esc(c.first_name + ' ' + c.last_name)}</b>
      <small>${esc([c.vacancy || c.project, staff ? (c.partner || t('pt_own')) : null, c.nationality, c.start_date ? t('pt_since', { date: fDate(c.start_date) }) : null].filter(Boolean).join(' · '))}</small></span>${pill(c.status)}</button>`).join('') || `<p class="muted">${t('pt_no_candidates')}</p>`}</div>`;
  }
  const candCols = t => [['first_name', t('pt_first')], ['last_name', t('pt_last')], ['partner', t('pt_partner')], ['vacancy', t('pt_vacancy')], ['project', t('project')],
    [c => t('pt_st_' + c.status), t('status')], ['start_date', t('pt_start')], ['end_date', t('pt_end')], ['nationality', t('pt_nationality')], ['phone', t('pt_phone')], ['doc_no', t('pt_doc_no')], ['created_at', t('pt_added')]];

  // ---------- naliczenia i płatności (finanse albo partner) ----------
  function financeBlock(fin, partnerId, partnerSide) {
    const { t, esc, fDate } = U();
    const due = fin.accruals.filter(a => a.status === 'due');
    const kindTxt = a => a.kind === 'one_time' ? t('pt_one_time') : t('pt_hourly') + ' · ' + esc(a.period ? a.period.slice(0, 7) : '') + ' · ' + Number(a.hours) + ' h';
    return `<h3>${t('pt_due')}: ${esc(sums(due))}</h3>
      <div class="list">${due.map(a => `<label class="row">${!partnerSide && fin.fin ? `<input type="checkbox" data-acc="${a.id}" data-cur="${a.currency}">` : ''}<span class="grow"><b>${esc(a.candidate)}</b><small>${kindTxt(a)}${a.project ? ' · ' + esc(a.project) : ''}</small></span><b>${money(a.amount, a.currency)}</b></label>`).join('') || `<p class="muted small">${t('pt_nothing_due')}</p>`}</div>
      ${!partnerSide && fin.fin && due.length ? `<button class="btn primary" id="pay">${t('pt_register_payment')}</button>` : ''}
      <h3>${t('pt_payments')}</h3>
      <div class="list">${fin.payments.map(p => `<div class="row"><span class="grow"><b>${money(p.amount, p.currency)}</b><small>${esc(fDate(p.paid_on))}${p.invoice_no ? ' · ' + esc(p.invoice_no) : ''} · ${t('pt_people_n', { n: p.count })}${p.note ? ' · ' + esc(p.note) : ''}${p.response_note ? ' · ' + esc(p.response_note) : ''}</small></span>${pill(p.status, 'pt_pay_')}
        ${partnerSide && p.status !== 'confirmed' ? `<button class="btn small good" data-ok="${p.id}">${t('pt_confirm_received')}</button><button class="btn small" data-no="${p.id}">${t('pt_not_received')}</button>` : ''}
        ${!partnerSide && fin.fin && p.status === 'disputed' ? `<button class="btn small" data-rs="${p.id}">${t('pt_resend')}</button>` : ''}</div>`).join('') || `<p class="muted small">—</p>`}</div>
      <h3>${t('pt_archive')}</h3>
      <div class="list">${fin.accruals.filter(a => a.status !== 'due').map(a => `<div class="row"><span class="grow"><b>${esc(a.candidate)}</b><small>${kindTxt(a)}</small></span><b>${money(a.amount, a.currency)}</b>${pill(a.status, 'pt_acc_')}</div>`).join('') || `<p class="muted small">—</p>`}</div>
      <div class="actions wrap"><button class="btn ghost" id="fexp">${U().icon('sheet')}${t('menu_export')}</button></div>`;
  }
  function bindFinance(v, fin, partnerId, partnerSide) {
    const { t, openSheet, closeSheet, guard, toast, render, ST } = U();
    const pay = f(v, 'pay');
    if (pay) pay.onclick = () => {
      const ids = [...v.querySelectorAll('[data-acc]:checked')];
      if (!ids.length) return toast(t('pt_select_rows'), 'bad');
      if (new Set(ids.map(x => x.dataset.cur)).size > 1) return toast(t('err_one_currency'), 'bad');
      const sel = fin.accruals.filter(a => ids.some(x => x.dataset.acc === a.id));
      openSheet(`<h2>${t('pt_register_payment')}</h2><p><b>${sums(sel)}</b> · ${t('pt_people_n', { n: sel.length })}</p>
        <form class="form" id="pf"><label for="pd">${t('pt_paid_on')}</label><input id="pd" type="date" required value="${today()}">
        <label for="pi">${t('pt_invoice')}</label><input id="pi" maxlength="80"><label for="pn">${t('note')}</label><input id="pn" maxlength="300">
        <button class="btn primary">${t('save')}</button></form>`, el => {
        f(el, 'pf').onsubmit = async e => {
          e.preventDefault();
          const ok = await guard(async () => { await ST.api.partnerPay(partnerId, sel.map(a => a.id), val(el, 'pd'), val(el, 'pi'), val(el, 'pn')); return true; });
          if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
        };
      });
    };
    v.querySelectorAll('[data-ok]').forEach(b => b.onclick = async () => { const ok = await guard(async () => { await ST.api.partnerPayRespond(b.dataset.ok, true, null); return true; }); if (ok) { toast(t('saved'), 'good'); render(); } });
    v.querySelectorAll('[data-no]').forEach(b => b.onclick = async () => { const n = prompt(t('pt_not_received_q')); if (!n || !n.trim()) return; const ok = await guard(async () => { await ST.api.partnerPayRespond(b.dataset.no, false, n); return true; }); if (ok) render(); });
    v.querySelectorAll('[data-rs]').forEach(b => b.onclick = async () => { const ok = await guard(async () => { await ST.api.partnerPayResend(b.dataset.rs, null); return true; }); if (ok) render(); });
    const fx = f(v, 'fexp'); if (fx) fx.onclick = () => exp('naliczenia', fin.accruals, [['candidate', t('pt_candidate')], [a => t(a.kind === 'one_time' ? 'pt_one_time' : 'pt_hourly'), t('pt_kind')], ['period', t('pt_month')], ['hours', 'h'], ['rate', t('pt_rate')], ['amount', t('pt_amount')], ['currency', t('pt_currency')], [a => t('pt_acc_' + a.status), t('status')], ['project', t('project')]]);
  }

  // ---------- panel pracowników firmy ----------
  async function renderStaff(v) {
    const { ST, t, esc, header, guard, render, icon } = U();
    const S = st(), me = ST.partnerMe || {};
    if (S.partner) return renderPartnerCard(v, S.partner);
    const segs = ['partners', 'vacancies', 'candidates', 'stats'];
    v.innerHTML = `${header(t('menu_partners'), t('menu_partners_sub'))}
      <div class="seg wrap">${segs.map(s => `<button class="${S.seg === s ? 'on' : ''}" data-seg="${s}">${t('pt_seg_' + s)}</button>`).join('')}</div><div id="pv"><div class="loading"></div></div>`;
    v.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { S.seg = b.dataset.seg; render(); });
    const pv = f(v, 'pv');
    if (S.seg === 'partners') {
      const list = await guard(() => ST.api.partnerList()) || [];
      pv.innerHTML = `${me.admin ? `<button class="btn primary" id="np">+ ${t('pt_add_partner')}</button>` : ''}
        <div class="list">${list.map(p => `<button class="row" data-p="${p.id}"><span class="grow"><b>${esc(p.name)}</b><small>${esc([p.country, p.manager ? t('pt_manager') + ': ' + p.manager : null].filter(Boolean).join(' · '))}</small>
          <small>${t('pt_working_n', { n: p.working })} · ${t('pt_delivered_n', { n: p.delivered })} · ${t('pt_pledged_n', { n: p.pledged })}${p.due && Object.keys(p.due).length ? ' · ' + t('pt_due') + ': ' + esc(Object.entries(p.due).map(([c, a]) => money(a, c)).join(', ')) : ''}</small></span>${p.status !== 'active' ? pill(p.status, 'pt_ps_') : ''}</button>`).join('') || `<p class="muted">${t('pt_no_partners')}</p>`}</div>
        <div class="actions wrap"><button class="btn ghost" id="pexp">${icon('sheet')}${t('menu_export')}</button></div>`;
      pv.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { S.partner = b.dataset.p; render(); });
      const np = f(pv, 'np'); if (np) np.onclick = () => partnerForm(null);
      f(pv, 'pexp').onclick = () => exp('partnerzy', list, [['name', t('pt_name')], ['country', t('pt_country')], ['tax_id', t('pt_tax_id')], ['rep_name', t('pt_rep')], ['rep_phone', t('pt_phone')], ['rep_email', t('email')], ['manager', t('pt_manager')], ['working', t('pt_working')], ['delivered', t('pt_delivered')], ['pledged', t('pt_pledged')]]);
    } else if (S.seg === 'vacancies') {
      const list = await guard(() => ST.api.vacancyList()) || [];
      pv.innerHTML = `<button class="btn primary" id="nv">+ ${t('pt_add_vacancy')}</button>
        <div class="list">${list.map(x => `<button class="row" data-v="${x.id}"><span class="grow"><b>${esc(x.title)}</b><small>${esc([x.project, x.location].filter(Boolean).join(' · '))}</small>
          <small>${t('pt_need_line', { need: x.needed, filled: x.filled, open: x.open })} · ${t('pt_pledged_n', { n: x.pledged_total || 0 })}</small></span>${x.active ? '' : pill('inactive', 'pt_v_')}</button>`).join('') || `<p class="muted">${t('pt_no_vacancies')}</p>`}</div>
        <div class="actions wrap"><button class="btn ghost" id="vexp">${icon('sheet')}${t('menu_export')}</button></div>`;
      f(pv, 'nv').onclick = () => vacancyForm(null);
      pv.querySelectorAll('[data-v]').forEach(b => b.onclick = () => vacancyForm(list.find(x => x.id === b.dataset.v)));
      f(pv, 'vexp').onclick = () => exp('wakaty', list, [['title', t('pt_title')], ['project', t('project')], ['location', t('pt_location')], ['start_date', t('pt_start')], ['needed', t('pt_needed')], ['filled', t('pt_filled')], ['open', t('pt_open')], ['pledged_total', t('pt_pledged')], [x => x.active ? '1' : '0', t('pt_active')]]);
    } else if (S.seg === 'candidates') {
      const [list, partners, vacs] = await Promise.all([guard(() => ST.api.candidateList(S.cPartner || null, S.cStatus || null)), guard(() => ST.api.partnerList()), guard(() => ST.api.vacancyList())]);
      pv.innerHTML = `<div class="scopebar"><select id="fp" aria-label="${t('pt_partner')}"><option value="">${t('pt_all_partners')}</option>${(partners || []).map(p => `<option value="${p.id}" ${S.cPartner === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <select id="fs" aria-label="${t('status')}"><option value="">${t('pt_all_statuses')}</option>${[...STATUSES, 'duplicate'].map(s => `<option value="${s}" ${S.cStatus === s ? 'selected' : ''}>${esc(t('pt_st_' + s))}</option>`).join('')}</select></div>
        <button class="btn primary" id="nc">+ ${t('pt_cand_add')}</button>${candRows(list || [], true)}
        <div class="actions wrap"><button class="btn ghost" id="cexp">${icon('sheet')}${t('menu_export')}</button></div>`;
      f(pv, 'fp').onchange = e => { S.cPartner = e.target.value; render(); };
      f(pv, 'fs').onchange = e => { S.cStatus = e.target.value; render(); };
      f(pv, 'nc').onclick = () => candidateForm(null, { vacancies: vacs || [], partners: partners || [], partner: S.cPartner });
      pv.querySelectorAll('[data-c]').forEach(b => b.onclick = () => candidateSheet((list || []).find(c => c.id === b.dataset.c), { staff: true, vacancies: vacs || [], partners: partners || [] }));
      f(pv, 'cexp').onclick = () => exp('kandydaci', list || [], candCols(t));
    } else {
      const s = await guard(() => ST.api.vacancyStats()) || { vacancies: [], partners: [] };
      pv.innerHTML = `<h3>${t('pt_by_vacancy')}</h3>${s.vacancies.filter(x => x.active).map(x => `<div class="card"><b>${esc(x.title)}</b><small class="muted"> ${esc(x.project || '')}</small>
          <p>${t('pt_need_line', { need: x.needed, filled: x.filled, open: x.open })}</p>
          <div class="tablewrap"><table class="tbl"><tr><th>${t('pt_partner')}</th><th>${t('pt_p30')}</th><th>${t('pt_plater')}</th><th>${t('pt_delivered')}</th></tr>
          ${x.partners.map(p => `<tr><td>${esc(p.partner)}</td><td>${p.p30}</td><td>${p.plater}</td><td>${p.delivered}</td></tr>`).join('') || `<tr><td colspan="4" class="muted">—</td></tr>`}
          <tr><td><b>${t('pt_total')}</b></td><td><b>${x.partners.reduce((a, p) => a + p.p30, 0)}</b></td><td><b>${x.partners.reduce((a, p) => a + p.plater, 0)}</b></td><td><b>${x.partners.reduce((a, p) => a + p.delivered, 0)}</b></td></tr></table></div></div>`).join('') || `<p class="muted">${t('pt_no_vacancies')}</p>`}
        <h3>${t('pt_ranking')}</h3><div class="tablewrap"><table class="tbl"><tr><th>${t('pt_partner')}</th><th>${t('pt_pledged')}</th><th>${t('pt_delivered')}</th><th>%</th><th>${t('pt_working')}</th><th>${t('pt_past30')}</th><th>${t('pt_dups')}</th></tr>
        ${s.partners.map(p => ({ ...p, pct: p.pledged ? Math.round(100 * p.delivered / p.pledged) : null })).sort((a, b) => (b.pct || 0) - (a.pct || 0) || b.delivered - a.delivered)
          .map(p => `<tr><td>${esc(p.partner)}</td><td>${p.pledged}</td><td>${p.delivered}</td><td>${p.pct == null ? '—' : p.pct + '%'}</td><td>${p.working}</td><td>${p.past30}</td><td>${p.duplicates}</td></tr>`).join('')}</table></div>
        <p class="muted small">${t('pt_ranking_hint')}</p>
        <div class="actions wrap"><button class="btn ghost" id="sexp">${icon('sheet')}${t('menu_export')}</button></div>`;
      f(pv, 'sexp').onclick = () => exp('partnerzy-ranking', s.partners, [['partner', t('pt_partner')], ['pledged', t('pt_pledged')], ['delivered', t('pt_delivered')], ['working', t('pt_working')], ['past30', t('pt_past30')], ['duplicates', t('pt_dups')]]);
    }
  }

  function partnerForm(p) {
    const { t, esc, openSheet, closeSheet, guard, toast, render, ST } = U();
    const fields = ['name', 'legal_name', 'tax_id', 'registry_no', 'country', 'address', 'bank_account', 'rep_name', 'rep_position', 'rep_phone', 'rep_email'];
    openSheet(`<h2>${p ? t('pt_edit_partner') : t('pt_add_partner')}</h2><form class="form" id="pf">
      ${fields.map(k => `<label for="pf_${k}">${t('pt_f_' + k)}${k === 'name' ? ' *' : ''}</label><input id="pf_${k}" maxlength="200" ${k === 'name' ? 'required' : ''} value="${esc(p && p[k] || '')}">`).join('')}
      <label for="pf_contacts">${t('pt_f_contacts')}</label><textarea id="pf_contacts" rows="3" maxlength="2000" placeholder="${t('pt_contacts_ph')}">${esc(p && Array.isArray(p.contacts) ? p.contacts.join('\n') : '')}</textarea>
      <label for="pf_status">${t('status')}</label><select id="pf_status">${['active', 'paused', 'ended'].map(s => `<option value="${s}" ${(p ? p.status : 'active') === s ? 'selected' : ''}>${t('pt_ps_' + s)}</option>`).join('')}</select>
      <label for="pf_note">${t('pt_note_internal')}</label><textarea id="pf_note" rows="2" maxlength="2000">${esc(p && p.note || '')}</textarea>
      <button class="btn primary">${t('save')}</button></form>`, el => {
      f(el, 'pf').onsubmit = async e => {
        e.preventDefault();
        const o = { id: p ? p.id : null, manager_id: p ? p.manager_id : null, status: val(el, 'pf_status'), note: val(el, 'pf_note'),
          contacts: val(el, 'pf_contacts').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 20) };
        fields.forEach(k => { o[k] = val(el, 'pf_' + k); });
        const id = await guard(() => ST.api.partnerSave(o));
        if (id) { closeSheet(); toast(t('saved'), 'good'); render(); }
      };
    });
  }

  function vacancyForm(x) {
    const { t, esc, openSheet, closeSheet, guard, toast, render, ST } = U();
    const projs = (ST.struct && ST.struct.projects) || [];
    openSheet(`<h2>${x ? t('pt_edit_vacancy') : t('pt_add_vacancy')}</h2><form class="form" id="vf">
      <label for="vt">${t('pt_title')} *</label><input id="vt" required maxlength="200" value="${esc(x && x.title || '')}">
      <div class="two"><div><label for="vp">${t('project')}</label><select id="vp"><option value="">—</option>${projs.map(p => `<option value="${p.id}" ${x && x.project_id === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        <div><label for="vn">${t('pt_needed')}</label><input id="vn" type="number" min="0" max="100000" value="${x ? x.needed : 0}"></div></div>
      <div class="two"><div><label for="vl">${t('pt_location')}</label><input id="vl" maxlength="200" value="${esc(x && x.location || '')}"></div>
        <div><label for="vs">${t('pt_start')}</label><input id="vs" type="date" value="${esc(x && x.start_date || '')}"></div></div>
      <label for="vd">${t('pt_description')}</label><textarea id="vd" rows="4" maxlength="5000">${esc(x && x.description || '')}</textarea>
      <label for="vc">${t('pt_conditions')}</label><textarea id="vc" rows="3" maxlength="3000">${esc(x && x.conditions || '')}</textarea>
      <label for="vh">${t('pt_housing')}</label><textarea id="vh" rows="2" maxlength="2000">${esc(x && x.housing || '')}</textarea>
      <label class="switch"><input type="checkbox" id="va" ${!x || x.active ? 'checked' : ''}><span>${t('pt_active_hint')}</span></label>
      ${x ? `<p class="muted small">${t('pt_need_line', { need: x.needed, filled: x.filled, open: x.open })}</p>` : ''}
      <button class="btn primary">${t('save')}</button></form>`, el => {
      f(el, 'vf').onsubmit = async e => {
        e.preventDefault();
        const id = await guard(() => ST.api.vacancySave({ id: x ? x.id : null, title: val(el, 'vt'), project_id: val(el, 'vp'), needed: Number(val(el, 'vn')) || 0, location: val(el, 'vl'),
          start_date: val(el, 'vs'), description: val(el, 'vd'), conditions: val(el, 'vc'), housing: val(el, 'vh'), active: f(el, 'va').checked }));
        if (id) { closeSheet(); toast(t('saved'), 'good'); render(); }
      };
    });
  }

  async function renderPartnerCard(v, id) {
    const { ST, t, esc, header, bindBack, guard, render, openSheet, closeSheet, toast, icon, fDate } = U();
    const S = st(), me = ST.partnerMe || {};
    const [p, cands, vacs] = await Promise.all([guard(() => ST.api.partnerGet(id)), guard(() => ST.api.candidateList(id, null)), guard(() => ST.api.vacancyList())]);
    if (!p) { S.partner = null; return; }
    const fin = me.fin ? await guard(() => ST.api.partnerFinance(id)) : null;
    const projs = (ST.struct && ST.struct.projects) || [];
    const rateTxt = r => `${r.kind === 'one_time' ? t('pt_one_time') + ' (' + t('pt_after_days', { n: r.days }) + ')' : t('pt_hourly')}: ${money(r.amount, r.currency)}${r.kind === 'hourly' ? '/h' : ''}`;
    v.innerHTML = `${header(p.name, p.country || '', true)}
      <div class="card"><dl class="kv">
        ${['legal_name', 'tax_id', 'registry_no', 'address', 'bank_account'].map(k => p[k] ? `<dt>${t('pt_f_' + k)}</dt><dd>${esc(p[k])}</dd>` : '').join('')}
        <dt>${t('pt_rep')}</dt><dd>${esc([p.rep_name, p.rep_position].filter(Boolean).join(', ') || '—')}<br>${esc([p.rep_phone, p.rep_email].filter(Boolean).join(' · '))}</dd>
        ${Array.isArray(p.contacts) && p.contacts.length ? `<dt>${t('pt_f_contacts')}</dt><dd class="pre">${esc(p.contacts.join('\n'))}</dd>` : ''}
        <dt>${t('pt_manager')}</dt><dd>${esc(p.manager || '—')}</dd><dt>${t('status')}</dt><dd>${pill(p.status, 'pt_ps_')}</dd>
        ${p.note ? `<dt>${t('pt_note_internal')}</dt><dd class="pre">${esc(p.note)}</dd>` : ''}</dl>
        ${p.can_admin ? `<button class="btn small" id="pe">${icon('edit')}${t('edit')}</button>` : ''}</div>
      <h3>${t('pt_rates')}</h3><p class="muted small">${t('pt_rates_hint')}</p>
      <div class="list">${(p.rates || []).map(r => `<div class="row"><span class="grow"><b>${esc(rateTxt(r))}</b><small>${esc(r.project || t('pt_all_projects'))} · ${esc(fDate(r.from))} – ${esc(r.to ? fDate(r.to) : t('pt_now'))}</small></span>
        ${p.can_admin && !r.to ? `<button class="btn small" data-end="${r.id}">${t('pt_end_rate')}</button>` : ''}</div>`).join('') || `<p class="muted small">${t('pt_no_rates')}</p>`}</div>
      ${p.can_admin ? `<button class="btn" id="ra">+ ${t('pt_add_rate')}</button>` : ''}
      ${p.can_admin ? `<h3>${t('pt_accounts')}</h3><div class="list">${(p.users || []).map(u => `<div class="row"><span class="grow"><b>${esc(u.name)}</b><small>${esc(u.email || '')}</small></span>
          <button class="btn small" data-ua="${u.id}" data-on="${u.active ? '0' : '1'}">${u.active ? t('pt_block_access') : t('pt_restore_access')}</button></div>`).join('') || `<p class="muted small">${t('pt_no_accounts')}</p>`}</div>
        <button class="btn" id="inv">${icon('key')}${t('pt_invite_link')}</button>` : ''}
      <h3>${t('pt_seg_candidates')} (${(cands || []).length})</h3>${candRows(cands || [], false)}
      ${fin ? `<h2 class="sec">${t('pt_finance')}</h2>${financeBlock(fin, id, false)}` : ''}`;
    bindBack(v); f(v, 'back').onclick = () => { S.partner = null; render(); };
    const pe = f(v, 'pe'); if (pe) pe.onclick = () => partnerForm(p);
    v.querySelectorAll('[data-end]').forEach(b => b.onclick = async () => { if (!confirm(t('pt_end_rate_q'))) return; const ok = await guard(async () => { await ST.api.partnerRateEnd(b.dataset.end, today()); return true; }); if (ok) render(); });
    v.querySelectorAll('[data-ua]').forEach(b => b.onclick = async () => { const ok = await guard(async () => { await ST.api.partnerUserSet(id, b.dataset.ua, b.dataset.on === '1'); return true; }); if (ok) render(); });
    v.querySelectorAll('[data-c]').forEach(b => b.onclick = () => candidateSheet((cands || []).find(c => c.id === b.dataset.c), { staff: true, vacancies: vacs || [] }));
    const inv = f(v, 'inv'); if (inv) inv.onclick = async () => {
      const code = await guard(() => ST.api.partnerInvite(id)); if (!code) return;
      const url = location.origin + location.pathname + '?invite=' + code;
      openSheet(`<h2>${t('pt_invite_link')}</h2><p class="muted small">${t('pt_invite_hint')}</p><input readonly id="iu" value="${esc(url)}"><button class="btn primary" id="cp">${t('copy')}</button>`, el => {
        f(el, 'cp').onclick = async () => { try { await navigator.clipboard.writeText(url); toast(t('copied'), 'good'); } catch (e) { f(el, 'iu').select(); } };
      });
    };
    const ra = f(v, 'ra'); if (ra) ra.onclick = () => openSheet(`<h2>${t('pt_add_rate')}</h2><form class="form" id="rf">
        <label for="rk">${t('pt_kind')}</label><select id="rk"><option value="one_time">${t('pt_one_time')}</option><option value="hourly">${t('pt_hourly')}</option></select>
        <div class="two"><div><label for="rm">${t('pt_amount')}</label><input id="rm" type="number" min="0.01" step="0.01" required></div>
          <div><label for="rc">${t('pt_currency')}</label><select id="rc">${CUR.map(c => `<option>${c}</option>`).join('')}</select></div></div>
        <div class="two"><div><label for="rd">${t('pt_days')}</label><input id="rd" type="number" min="1" max="365" value="30"></div>
          <div><label for="rf_from">${t('pt_from')}</label><input id="rf_from" type="date" value="${today()}"></div></div>
        <label for="rp">${t('project')}</label><select id="rp"><option value="">${t('pt_all_projects')}</option>${projs.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
        <p class="muted small">${t('pt_rate_private')}</p><button class="btn primary">${t('save')}</button></form>`, el => {
      f(el, 'rf').onsubmit = async e => {
        e.preventDefault();
        const ok = await guard(async () => { await ST.api.partnerRateSave({ partner_id: id, kind: val(el, 'rk'), amount: val(el, 'rm'), currency: val(el, 'rc'), days: val(el, 'rd'), from: val(el, 'rf_from'), project_id: val(el, 'rp') }); return true; });
        if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
      };
    });
    if (fin) bindFinance(v, fin, id, false);
  }

  // ---------- panel partnera ----------
  async function renderPartnerHome(v) {
    const { ST, t, esc, header, guard, render, icon, fDate } = U();
    const S = st();
    const me = ST.partnerMe || await guard(() => ST.api.partnerMe()) || {};
    if (!me.partner) { v.innerHTML = `${header(t('menu_partners'))}<div class="card"><p>${t('pt_not_linked')}</p></div>`; return; }
    const segs = ['vacancies', 'candidates', 'finance', 'contact'];
    v.innerHTML = `${header(me.partner.name, t('pt_panel_sub'))}
      <div class="seg wrap">${segs.map(s => `<button class="${S.pseg === s ? 'on' : ''}" data-ps="${s}">${t('pt_pseg_' + s)}</button>`).join('')}</div><div id="pv"><div class="loading"></div></div>`;
    v.querySelectorAll('[data-ps]').forEach(b => b.onclick = () => { S.pseg = b.dataset.ps; render(); });
    const pv = f(v, 'pv');
    if (S.pseg === 'vacancies') {
      const list = await guard(() => ST.api.vacancyList()) || [];
      pv.innerHTML = list.map(x => `<div class="card vac"><h3>${esc(x.title)}</h3><p class="muted small">${esc([x.project, x.location, x.start_date ? t('pt_start') + ': ' + fDate(x.start_date) : null].filter(Boolean).join(' · '))}</p>
          <p><b>${t('pt_open_now', { n: x.open })}</b> <span class="muted small">${t('pt_of_needed', { n: x.needed })}</span></p>
          ${x.description ? `<p class="pre">${esc(x.description)}</p>` : ''}${x.conditions ? `<p class="pre"><b>${t('pt_conditions')}:</b> ${esc(x.conditions)}</p>` : ''}${x.housing ? `<p class="pre"><b>${t('pt_housing')}:</b> ${esc(x.housing)}</p>` : ''}
          <form class="form pledge" data-vac="${x.id}"><p class="small"><b>${t('pt_my_pledge')}</b> · ${t('pt_my_delivered', { n: x.my_delivered || 0 })}</p>
            <div class="two"><div><label for="p30_${x.id}">${t('pt_p30')}</label><input id="p30_${x.id}" type="number" min="0" max="10000" value="${x.my_30d == null ? '' : x.my_30d}"></div>
              <div><label for="pl_${x.id}">${t('pt_plater')}</label><input id="pl_${x.id}" type="number" min="0" max="10000" value="${x.my_later == null ? '' : x.my_later}"></div></div>
            <div class="actions wrap"><button class="btn primary small">${t('pt_save_pledge')}</button><button type="button" class="btn small" data-addc="${x.id}">+ ${t('pt_cand_add')}</button></div></form></div>`).join('') || `<p class="muted">${t('pt_no_vacancies')}</p>`;
      pv.querySelectorAll('form.pledge').forEach(fm => fm.onsubmit = async e => {
        e.preventDefault(); const id = fm.dataset.vac;
        const a = f(fm, 'p30_' + id).value, b = f(fm, 'pl_' + id).value;
        const ok = await guard(async () => { if (a !== '') await ST.api.pledgeSave(id, '30d', a, null); if (b !== '') await ST.api.pledgeSave(id, 'later', b, null); return true; });
        if (ok) { U().toast(t('saved'), 'good'); render(); }
      });
      pv.querySelectorAll('[data-addc]').forEach(b => b.onclick = () => candidateForm(null, { partnerSide: true, vacancies: list, vacancy: b.dataset.addc }));
    } else if (S.pseg === 'candidates') {
      const [list, vacs] = await Promise.all([guard(() => ST.api.candidateList(null, null)), guard(() => ST.api.vacancyList())]);
      pv.innerHTML = `<button class="btn primary" id="nc">+ ${t('pt_cand_add')}</button>${candRows(list || [], false)}
        <div class="actions wrap"><button class="btn ghost" id="cexp">${icon('sheet')}${t('menu_export')}</button></div>`;
      f(pv, 'nc').onclick = () => candidateForm(null, { partnerSide: true, vacancies: vacs || [] });
      pv.querySelectorAll('[data-c]').forEach(b => b.onclick = () => candidateSheet((list || []).find(c => c.id === b.dataset.c), { partnerSide: true, vacancies: vacs || [] }));
      f(pv, 'cexp').onclick = () => exp('moi-kandydaci', list || [], candCols(t).filter(c => c[0] !== 'partner'));
    } else if (S.pseg === 'finance') {
      const fin = await guard(() => ST.api.partnerFinance(null));
      pv.innerHTML = `<div class="card"><b>${t('pt_my_rates')}</b>${(me.rates || []).map(r => `<p>${r.kind === 'one_time' ? t('pt_one_time') + ' (' + t('pt_after_days', { n: r.days }) + ')' : t('pt_hourly')}: <b>${money(r.amount, r.currency)}${r.kind === 'hourly' ? '/h' : ''}</b>${r.project ? ' · ' + esc(r.project) : ''}</p>`).join('') || `<p class="muted small">${t('pt_no_rates')}</p>`}</div>
        ${fin ? financeBlock(fin, me.partner.id, true) : `<p class="muted">${t('pt_need_2fa')}</p>`}`;
      if (fin) bindFinance(pv, fin, me.partner.id, true);
    } else {
      const m = me.manager;
      pv.innerHTML = `<div class="card"><h3>${t('pt_your_manager')}</h3>${m ? `<p><b>${esc(m.name)}</b></p>${m.phone ? `<p><a href="tel:${esc(m.phone)}">${esc(m.phone)}</a></p>` : ''}${m.email ? `<p><a href="mailto:${esc(m.email)}">${esc(m.email)}</a></p>` : ''}` : `<p class="muted">${t('pt_no_manager')}</p>`}</div>`;
    }
  }

  AL.screens = Object.assign(AL.screens || {}, { partners: renderStaff, partnerHome: renderPartnerHome });
})();
