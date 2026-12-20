/* ALIMAT Connect v2 — комунікати з типами й адресатами, конструктор груп (вручну + імпорт з Excel),
   аналітика запрошень, згоди RODO, кабінет колишнього працівника.
   Права остаточно перевіряє база (функції v2_* у Supabase); тут — лише інтерфейс. */
(function () {
  const AL = window.AL;
  const U = () => AL.ui;
  const LOC = { pl: 'pl-PL', uk: 'uk-UA', en: 'en-GB', ru: 'ru-RU', es: 'es-ES', ro: 'ro-RO', ne: 'ne-NP' };
  const KINDS = ['info', 'important', 'urgent', 'schedule', 'ack', 'event', 'recruitment'];
  const GROUP_KINDS = ['shift', 'brigade', 'team', 'other'];
  const norm = s => String(s == null ? '' : s).toLowerCase().trim();

  // ---------- структура: допоміжне ----------
  const S = () => U().ST.struct;
  const grp = id => S().groups.find(g => g.id === id);
  function subtree(id) {
    const out = [id]; let i = 0;
    while (i < out.length) { const cur = out[i++]; S().groups.filter(g => g.parent_id === cur).forEach(g => out.push(g.id)); }
    return out;
  }
  const inSubtree = (child, anc) => !!child && !!anc && subtree(anc).includes(child);
  function groupsLedBy(me) {
    const roots = S().groups.filter(g => g.leader_id === me.id).map(g => g.id);
    if (me.role === 'leader' && me.group_id) roots.push(me.group_id);
    return [...new Set(roots.flatMap(subtree))];
  }
  AL.groupsLedBy = groupsLedBy;
  const projOf = pid => S().projects.find(p => p.id === pid) || {};
  const depOf = did => S().departments.find(d => d.id === did) || {};
  const divName = id => (S().divisions || []).find(d => d.id === id);

  // ---------- комунікати ----------
  function matchTarget(p, x) {
    if (!p) return false;
    if (x.type === 'former') return p.role === 'former';
    if (x.type === 'candidates') return p.role === 'candidate';
    if (AL.OUTSIDE.includes(p.role)) return false;
    switch (x.type) {
      case 'all': return true;
      case 'role': return p.role === x.text;
      case 'division': return p.division_id === x.id || projOf(p.project_id).division_id === x.id || depOf(p.department_id).division_id === x.id;
      case 'project': return p.project_id === x.id || (p.staff_projects || []).includes(x.id);
      case 'department': return p.department_id === x.id;
      case 'group': return inSubtree(p.group_id, x.id);
      case 'position': return p.project_id === x.project_id && norm(p.position) === norm(x.text);
      default: return false;
    }
  }
  function isFor(p, a) {
    if (a.scope === 'multi') return (a.targets || []).some(x => matchTarget(p, x));
    if (AL.OUTSIDE.includes(p.role)) return false;
    return a.scope === 'all' || (a.scope === 'project' && p.project_id === a.project_id) ||
      (a.scope === 'department' && p.department_id === a.department_id) || (a.scope === 'group' && inSubtree(p.group_id, a.group_id));
  }
  const isRecipient = a => isFor(U().ST.me, a);

  function targetName(x) {
    const { t, pName, dName, gName } = U();
    switch (x.type) {
      case 'all': return t('scope_all');
      case 'former': return t('tg_former');
      case 'candidates': return t('tg_candidates');
      case 'role': return t('tg_role', { role: t('role_' + x.text) });
      case 'division': return (divName(x.id) || {}).name || t('division');
      case 'project': return pName(x.id);
      case 'department': { const d = depOf(x.id); return [pName(d.project_id), d.name].filter(Boolean).join(' · '); }
      case 'group': { const g = grp(x.id); const d = g ? depOf(g.department_id) : {}; return [pName(d.project_id), d.name, gName(x.id)].filter(Boolean).join(' · '); }
      case 'position': return pName(x.project_id) + ' · ' + x.text;
      default: return '';
    }
  }
  function targetLabel(a) {
    if (a.scope !== 'multi') return U().scopeLabel(a);
    const list = (a.targets || []).map(targetName).filter(Boolean);
    return list.length > 2 ? list.slice(0, 2).join(', ') + ' +' + (list.length - 2) : list.join(', ');
  }

  // an announcement stays on top until the person confirms it: needs-ack → "I have read it", others → "Read"
  function isPending(a, me) {
    if (a.author_id === me.id || !isRecipient(a)) return false;
    return (a.require_ack && !a.acked_at) || !a.read;
  }
  function alerts(anns) {
    const { t, esc, icon, annCard } = U();
    const me = U().ST.me, now = new Date();
    const pending = anns.filter(a => isPending(a, me));
    const pinned = anns.filter(a => a.pinned_until && new Date(a.pinned_until) > now && isRecipient(a) && !isPending(a, me));
    let h = '';
    if (pending.length) {
      const reminded = pending.some(a => a.reminded_at);
      h += `<div class="card alert-ack"><h3>${icon('bell')}${t('ack_pending_title', { n: pending.length })}</h3>
        <p class="muted small">${t(reminded ? 'ack_pending_reminded' : 'ack_pending_sub')}</p>
        <div class="stack">${pending.slice(0, 5).map(a => annCard(a, null)).join('')}</div></div>`;
    }
    if (pinned.length) h += `<h2 class="sec">${icon('pin', 'sm')}${t('pinned')}</h2><div class="stack">${pinned.map(a => annCard(a, null)).join('')}</div>`;
    return h;
  }

  async function history(el) {
    const { ST, t, esc, icon, annCard, bindAnn, $$, render } = U();
    const [anns, stats] = await Promise.all([ST.api.announcements2(), ST.api.announcementStats2().catch(() => ({}))]);
    const me = ST.me, q = norm(ST.cmQ), k = ST.cmK || '', f = ST.cmF || 'all';
    const list = anns.filter(a => !k || (a.kind || 'info') === k)
      .filter(a => !q || norm(a.title).includes(q) || norm(a.body).includes(q) || norm(a.author_name).includes(q))
      .filter(a => f === 'all' || (f === 'unread' && !a.read && a.author_id !== me.id) ||
        (f === 'ack' && a.require_ack && !a.acked_at && isRecipient(a)) || (f === 'mine' && a.author_id === me.id));
    el.innerHTML = `<div class="searchbar"><input id="cq" type="search" placeholder="${t('comms_search')}" value="${esc(ST.cmQ || '')}" aria-label="${t('comms_search')}"></div>
      <div class="chips">${['all', 'unread', 'ack', ...(AL.can.post(me) ? ['mine'] : [])].map(x => `<button class="chip ${f === x ? 'on' : ''}" data-cf="${x}">${t('cf_' + x)}</button>`).join('')}</div>
      <div class="chips kinds"><button class="chip ${!k ? 'on' : ''}" data-ck="">${t('all')}</button>${KINDS.map(x => `<button class="chip k-${x} ${k === x ? 'on' : ''}" data-ck="${x}"><i class="dot k-${x}"></i>${t('kind_' + x)}</button>`).join('')}</div>
      <p class="muted small">${t('comms_count', { n: list.length })}</p>
      <div class="stack">${list.map(a => annCard(a, stats[a.id])).join('') || `<div class="empty">${t('no_announcements')}</div>`}</div>`;
    bindAnn(el, anns);
    const cq = el.querySelector('#cq');
    cq.oninput = () => { ST.cmQ = cq.value; clearTimeout(cq.t); cq.t = setTimeout(() => render().then(() => { const x = document.querySelector('#cq'); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }), 300); };
    $$('[data-cf]', el).forEach(b => b.onclick = () => { ST.cmF = b.dataset.cf; render(); });
    $$('[data-ck]', el).forEach(b => b.onclick = () => { ST.cmK = b.dataset.ck; render(); });
  }

  // Дерево груп відділу для вибору (адресати / розстановка)
  function groupTree(did, render, depth = 0, parent = null) {
    return S().groups.filter(g => g.department_id === did && (g.parent_id || null) === parent)
      .sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name))
      .map(g => render(g, depth) + groupTree(did, render, depth + 1, g.id)).join('');
  }

  async function compose(el) {
    const { ST, t, esc, icon, toast, guard, targetProjects, render, $$ } = U();
    const me = ST.me;
    const users = await ST.api.users().catch(() => []);
    const sel = new Map();
    const key = x => x.type + ':' + (x.id || '') + ':' + (x.text || '') + ':' + (x.project_id || '');
    const over = AL.isOverseer(me);
    const led = me.role === 'leader' ? groupsLedBy(me) : null;
    let projs = me.role === 'leader' ? [] : targetProjects(me);
    if (me.role === 'manager') projs = projs.filter(p => p.id === me.project_id);
    const officeDep = me.role === 'manager' && projOf(me.project_id).kind === 'office' && me.department_id ? me.department_id : null;
    const st = { kind: 'info', ack: false, pin: 0 };

    function cb(x, label, cls) {
      return `<label class="tgt ${cls || ''}"><input type="checkbox" data-t='${esc(JSON.stringify(x))}' ${sel.has(key(x)) ? 'checked' : ''}><span>${esc(label)}</span></label>`;
    }
    function positionsOf(pid) {
      return [...new Set(users.filter(u => u.project_id === pid && u.position).map(u => u.position.trim()))].sort((a, b) => a.localeCompare(b));
    }
    function picker() {
      let h = '';
      if (over) {
        h += `<div class="tgt-block"><b>${t('tg_company')}</b>${cb({ type: 'all' }, t('scope_all'))}
          ${(S().divisions || []).map(d => cb({ type: 'division', id: d.id }, d.name)).join('')}
          <details><summary>${t('tg_by_role')}</summary>${['manager', 'leader', 'coordinator', 'hr', 'director', 'worker'].map(r => cb({ type: 'role', text: r }, t('role_' + r))).join('')}</details>
          ${cb({ type: 'former' }, t('tg_former'))}</div>`;
      } else if (me.role === 'director' && me.division_id) {
        h += `<div class="tgt-block">${cb({ type: 'division', id: me.division_id }, (divName(me.division_id) || {}).name || t('division'))}</div>`;
      }
      if (led) {
        h += `<div class="tgt-block"><b>${t('tg_my_groups')}</b>${S().groups.filter(g => led.includes(g.id)).map(g => cb({ type: 'group', id: g.id }, targetName({ type: 'group', id: g.id }))).join('') || `<p class="muted small">${t('tg_no_groups')}</p>`}</div>`;
      }
      h += projs.map(p => {
        const deps = S().departments.filter(d => d.project_id === p.id && (!officeDep || d.id === officeDep));
        const pos = positionsOf(p.id);
        return `<details class="tgt-block" ${projs.length === 1 ? 'open' : ''}><summary><b>${esc(p.name)}</b></summary>
          ${officeDep ? '' : cb({ type: 'project', id: p.id }, t('tg_whole_project'), 'strong')}
          ${deps.map(d => cb({ type: 'department', id: d.id }, d.name, 'dep') + groupTree(d.id, (g, depth) => cb({ type: 'group', id: g.id }, g.name + ' · ' + t('gk_' + (g.kind || 'shift')), 'lvl' + Math.min(depth + 1, 4)))).join('')}
          ${pos.length && !officeDep ? `<details><summary>${t('tg_by_position')}</summary>${pos.map(x => cb({ type: 'position', project_id: p.id, text: x }, x)).join('')}</details>` : ''}</details>`;
      }).join('');
      return h || `<p class="muted">${t('tg_none')}</p>`;
    }
    function summary() {
      const xs = [...sel.values()];
      const n = users.filter(u => xs.some(x => matchTarget(u, x))).length;
      return xs.length ? `<div class="chips">${xs.map(x => `<span class="chip static">${esc(targetName(x))} <button type="button" class="x" data-un='${esc(key(x))}' aria-label="${t('remove')}">×</button></span>`).join('')}</div>
        <p class="muted small">${t('tg_estimate', { n })}</p>` : `<p class="muted small">${t('tg_pick')}</p>`;
    }
    el.innerHTML = `<form id="f-cm" class="card form">
      <label>${t('kind')}</label>
      <div class="chips kinds" id="kinds">${KINDS.filter(x => x !== 'recruitment' || over || ['hr', 'admin_project'].includes(me.role)).map(x => `<button type="button" class="chip k-${x} ${st.kind === x ? 'on' : ''}" data-kd="${x}"><i class="dot k-${x}"></i>${t('kind_' + x)}</button>`).join('')}</div>
      <p class="muted small" id="kind-hint">${t('kind_hint_info')}</p>
      <label for="cm-title">${t('title')}</label><input id="cm-title" required maxlength="150" placeholder="${t('ann_title_ph')}">
      <label for="cm-body">${t('text')}</label><textarea id="cm-body" rows="6" required maxlength="5000" placeholder="${t('ann_body_ph')}"></textarea>
      <label>${t('recipients')}</label>
      <div id="tg-sum"></div>
      <div class="tgt-picker" id="tg-pick">${picker()}</div>
      <label class="switch"><input type="checkbox" id="cm-ack"><span>${t('require_ack')}</span></label>
      <p class="muted small">${t('require_ack_hint')}</p>
      <label for="cm-pin">${t('pin_for')}</label>
      <select id="cm-pin">${[0, 1, 3, 7, 14, 30].map(d => `<option value="${d}">${d ? t('pin_days', { n: d }) : t('pin_none')}</option>`).join('')}</select>
      <button class="btn primary wide">${icon('megaphone')}${t('publish')}</button></form>`;
    const sum = el.querySelector('#tg-sum'), pick = el.querySelector('#tg-pick');
    const drawSum = () => { sum.innerHTML = summary(); $$('[data-un]', sum).forEach(b => b.onclick = () => { sel.delete(b.dataset.un); pick.querySelectorAll('[data-t]').forEach(c => { if (key(JSON.parse(c.dataset.t)) === b.dataset.un) c.checked = false; }); drawSum(); }); };
    pick.addEventListener('change', e => { const c = e.target.closest('[data-t]'); if (!c) return; const x = JSON.parse(c.dataset.t); if (c.checked) sel.set(key(x), x); else sel.delete(key(x)); drawSum(); });
    drawSum();
    const ackBox = el.querySelector('#cm-ack'), pin = el.querySelector('#cm-pin');
    $$('[data-kd]', el).forEach(b => b.onclick = () => {
      st.kind = b.dataset.kd; $$('[data-kd]', el).forEach(x => x.classList.toggle('on', x === b));
      el.querySelector('#kind-hint').textContent = t('kind_hint_' + st.kind);
      if (st.kind === 'ack') { ackBox.checked = true; ackBox.disabled = true; } else ackBox.disabled = false;
      if (st.kind === 'urgent' && pin.value === '0') pin.value = '3';
    });
    el.querySelector('#f-cm').onsubmit = async e => {
      e.preventDefault();
      if (!sel.size) return toast(t('tg_pick'), 'bad');
      const btn = e.submitter || el.querySelector('#f-cm button.primary'); btn.disabled = true;
      const id = await guard(() => ST.api.createAnnouncement2({ targets: [...sel.values()], title: el.querySelector('#cm-title').value, body: el.querySelector('#cm-body').value, kind: st.kind, require_ack: ackBox.checked, pin_days: Number(pin.value) }));
      const ok = !!id;
      if (id && ST.api.translate) ST.api.translate('announcement', id).catch(() => { });
      btn.disabled = false;
      if (ok) { toast(t('published'), 'good'); ST.createSeg = 'history'; render(); }
    };
  }

  async function report(a) {
    if (!a) return;
    const { ST, t, esc, icon, openSheet, guard, toast, fDate, fTime, pName, gName } = U();
    const r = await guard(() => ST.api.announcementReport(a.id)); if (!r) return;
    const ppl = r.people || [];
    const acked = ppl.filter(p => p.acked_at), read = ppl.filter(p => p.read_at && !p.acked_at), none = ppl.filter(p => !p.read_at && !p.acked_at);
    const row = p => `<div class="row"><span class="grow"><b>${esc(p.name)}</b><small>${esc([p.position, gName(p.group_id) || pName(p.project_id)].filter(Boolean).join(' · '))}</small></span><small>${p.acked_at ? fDate(p.acked_at) + ' ' + fTime(p.acked_at) : p.read_at ? fDate(p.read_at) : ''}</small></div>`;
    const pendingN = r.require_ack ? ppl.length - acked.length : none.length;
    openSheet(`<h2>${esc(a.title)}</h2><p class="muted">${esc(targetLabel(a))}</p>
      <div class="kpis"><div class="kpi"><small>${t('rep_audience')}</small><b>${ppl.length}</b></div>
      <div class="kpi"><small>${t('rep_read')}</small><b>${ppl.length - none.length}</b></div>
      ${r.require_ack ? `<div class="kpi"><small>${t('rep_acked')}</small><b>${acked.length}</b></div>` : ''}</div>
      ${r.require_ack && pendingN ? `<button class="btn primary" id="remind">${icon('bell')}${t('remind_btn', { n: pendingN })}</button>${r.reminded_at ? `<p class="muted small">${t('reminded_at', { date: fDate(r.reminded_at) + ' ' + fTime(r.reminded_at) })}</p>` : ''}` : ''}
      ${none.length ? `<h3 class="sec">${t('rep_not_read')} · ${none.length}</h3><div class="list">${none.map(row).join('')}</div>` : ''}
      ${read.length ? `<h3 class="sec">${t(r.require_ack ? 'rep_read_not_acked' : 'rep_read')} · ${read.length}</h3><div class="list">${read.map(row).join('')}</div>` : ''}
      ${acked.length ? `<h3 class="sec">${t('rep_acked')} · ${acked.length}</h3><div class="list">${acked.map(row).join('')}</div>` : ''}`, el => {
      const b = el.querySelector('#remind');
      if (b) b.onclick = async () => { const ok = await guard(async () => { await ST.api.remindAnnouncement(a.id); return true; }); if (ok) { toast(t('reminded'), 'good'); b.disabled = true; } };
    });
  }

  function acksList(list) {
    const { t, esc, fDate, icon } = U();
    return list.length ? `<div class="list">${list.map(a => `<div class="row"><i class="dot k-${a.kind}"></i><span class="grow"><b>${esc(a.title)}</b><small>${esc(a.author_name || '')} · ${esc(fDate(a.created_at))}</small></span>
      ${a.acked_at ? `<span class="pill green">${icon('check', 'sm')}${esc(fDate(a.acked_at))}</span>` : `<span class="pill amber">${t('ack_not_yet')}</span>`}</div>`).join('')}</div>` : `<div class="empty">${t('acks_empty')}</div>`;
  }
  async function personAcks(pf, u) {
    const { ST, t, esc, guard } = U();
    const list = await guard(() => ST.api.myAcks(u.id)); if (!list) return;
    pf.innerHTML = `<div class="card calm"><h3>${t('acks_person')}: ${esc(u.full_name)}</h3>${acksList(list)}</div>`;
    pf.scrollIntoView({ behavior: 'smooth' });
  }
  async function myAcksSheet() {
    const { ST, t, guard, openSheet } = U();
    const list = await guard(() => ST.api.myAcks(null)); if (!list) return;
    openSheet(`<h2>${t('my_acks')}</h2><p class="muted">${t('my_acks_sub')}</p>${acksList(list)}`);
  }

  AL.comms = { alerts, history, compose, report, personAcks, myAcksSheet, targetLabel, isRecipient, isPending, KINDS };

  // ---------- конструктор груп ----------
  const DAYS = [1, 2, 3, 4, 5, 6, 7];
  function dayName(d) { return new Date(2024, 0, d).toLocaleDateString(LOC[U().ST.lang] || 'pl-PL', { weekday: 'short' }); }
  function schedText(s) {
    if (!s || (!s.days && !s.start)) return '';
    const ds = (s.days || []).slice().sort();
    let dtxt = '';
    if (ds.length) {
      const runs = []; let a = ds[0], b = ds[0];
      for (let i = 1; i <= ds.length; i++) { if (ds[i] === b + 1) b = ds[i]; else { runs.push(a === b ? dayName(a) : dayName(a) + '–' + dayName(b)); a = b = ds[i]; } }
      dtxt = runs.join(', ');
    }
    return [dtxt, s.start && s.end ? s.start + '–' + s.end : '', s.note || ''].filter(Boolean).join(' · ');
  }

  async function renderBuilder(v) {
    const { ST, t, esc, icon, header, bindBack, guard, toast, render, $$, targetProjects, initials } = U();
    const me = ST.me;
    ST.struct = await ST.api.structure2();
    const projs = AL.isOverseer(me) ? ST.struct.projects : targetProjects(me);
    if (!projs.find(p => p.id === ST.bP)) ST.bP = (projs.find(p => p.id === me.project_id) || projs[0] || {}).id;
    const pid = ST.bP, p = projOf(pid);
    const users = await ST.api.users().catch(() => []);
    const inP = users.filter(u => u.project_id === pid && !AL.OUTSIDE.includes(u.role));
    const can = !!pid && AL.can.build(me, pid);
    const uName = id => (users.find(u => u.id === id) || {}).full_name || '';
    const cnt = gid => inP.filter(u => inSubtree(u.group_id, gid)).length;
    const deps = ST.struct.departments.filter(d => d.project_id === pid).sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name));
    const noPlace = inP.filter(u => !u.department_id && !u.group_id && ['worker', 'leader'].includes(u.role));

    const gRow = (g, depth) => `<div class="g-row lvl${Math.min(depth, 4)}"><span class="gk gk-${g.kind || 'shift'}">${t('gk_' + (g.kind || 'shift'))}</span>
      <span class="grow"><b>${esc(g.name)}</b><small>${esc([schedText(g.schedule), g.leader_id ? t('leader_is', { name: uName(g.leader_id) }) : ''].filter(Boolean).join(' · ') || ' ')}</small></span>
      <button class="pill" data-mem="${g.id}">${icon('people', 'sm')}${cnt(g.id)}</button>
      ${can ? `<button class="iconbtn sm" data-eg="${g.id}" aria-label="${t('edit')}">${icon('edit')}</button><button class="iconbtn sm" data-ng-parent="${g.id}" aria-label="${t('add_subgroup')}">${icon('plus')}</button>` : ''}</div>`;

    v.innerHTML = `${header(t('menu_structure'), t('builder_sub'), true)}
      <div class="searchbar"><select id="bp" aria-label="${t('project')}">${projs.map(x => `<option value="${x.id}" ${x.id === pid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      ${AL.isGlobal(me) ? `<button class="btn" id="np">${icon('plus')}${t('new_project')}</button>` : ''}</div>
      ${pid ? `<div class="card proj-card"><div class="grow"><b>${esc(p.name)}</b>
        <small>${t('pk_' + (p.kind || 'production'))}${p.division_id ? ' · ' + esc((divName(p.division_id) || {}).name || '') : ''}</small>
        <small>${p.kind === 'office' ? '' : t('prod_manager') + ': ' + esc(uName(p.manager_id) || '—')} · ${t('people_count', { n: inP.length })}</small></div>
        <div class="actions">${can ? `<button class="btn small" id="ep">${icon('edit')}${t('edit')}</button><button class="btn small primary" id="imp">${icon('upload')}${t('import_btn')}</button>` : ''}</div></div>
      ${deps.map(d => `<div class="card dep-card"><div class="dep-head"><span class="grow"><b>${esc(d.name)}</b>
          <small>${esc([d.manager_id ? t('dep_manager_is', { name: uName(d.manager_id) }) : '', d.division_id && p.kind === 'office' ? (divName(d.division_id) || {}).name : ''].filter(Boolean).join(' · ') || t('dep_people', { n: inP.filter(u => u.department_id === d.id).length }))}</small></span>
          <button class="pill" data-mem-d="${d.id}">${icon('people', 'sm')}${inP.filter(u => u.department_id === d.id).length}</button>
          ${can ? `<button class="iconbtn sm" data-ed="${d.id}" aria-label="${t('edit')}">${icon('edit')}</button>` : ''}</div>
        <div class="g-tree">${groupTree(d.id, gRow) || `<p class="muted small">${t('no_groups_yet')}</p>`}</div>
        ${can ? `<button class="btn small ghost" data-ng-dep="${d.id}">${icon('plus')}${t('add_group')}</button>` : ''}</div>`).join('') || `<div class="empty">${t('no_departments')}</div>`}
      ${can ? `<form id="f-nd" class="inline-form"><input id="nd" required placeholder="${t('new_department')}" aria-label="${t('new_department')}"><button class="btn">${icon('plus')}${t('add')}</button></form>` : ''}
      ${noPlace.length ? `<button class="card row-card warnish" id="noplace">${icon('people')}<span class="grow"><b>${t('no_place', { n: noPlace.length })}</b><small>${t('no_place_sub')}</small></span></button>` : ''}
      ${!can ? `<p class="muted small">${t('builder_readonly')}</p>` : ''}` : `<div class="empty">${t('no_projects')}</div>`}`;
    bindBack(v, 'more');
    const bp = v.querySelector('#bp'); if (bp) bp.onchange = () => { ST.bP = bp.value; render(); };
    const np = v.querySelector('#np'); if (np) np.onclick = () => U().openSheet(`<h2>${t('new_project')}</h2><form id="f-np" class="form"><input id="npn" required><button class="btn primary">${t('save')}</button></form>`, el => {
      el.querySelector('#f-np').onsubmit = async e => { e.preventDefault(); const id = await guard(() => ST.api.createProject(el.querySelector('#npn').value.trim())); if (id) { ST.bP = id; U().closeSheet(); render(); } };
    });
    if (!pid) return;
    const ctx = { pid, p, users, inP, uName, render };
    const ep = v.querySelector('#ep'); if (ep) ep.onclick = () => editProject(ctx);
    const im = v.querySelector('#imp'); if (im) im.onclick = () => importSheet(ctx);
    const nd = v.querySelector('#f-nd'); if (nd) nd.onsubmit = async e => { e.preventDefault(); const ok = await guard(() => ST.api.saveDepartment({ project_id: pid, name: v.querySelector('#nd').value.trim() })); if (ok) render(); };
    $$('[data-ed]', v).forEach(b => b.onclick = () => editDepartment(ctx, depOf(b.dataset.ed)));
    $$('[data-eg]', v).forEach(b => b.onclick = () => editGroup(ctx, grp(b.dataset.eg)));
    $$('[data-ng-dep]', v).forEach(b => b.onclick = () => editGroup(ctx, { department_id: b.dataset.ngDep, kind: 'shift' }));
    $$('[data-ng-parent]', v).forEach(b => { const g = grp(b.dataset.ngParent); b.onclick = () => editGroup(ctx, { department_id: g.department_id, parent_id: g.id, kind: (g.kind || 'shift') === 'shift' ? 'brigade' : 'team' }); });
    $$('[data-mem]', v).forEach(b => b.onclick = () => members(ctx, { group: grp(b.dataset.mem) }));
    $$('[data-mem-d]', v).forEach(b => b.onclick = () => members(ctx, { dep: depOf(b.dataset.memD) }));
    const npl = v.querySelector('#noplace'); if (npl) npl.onclick = () => members(ctx, { none: true });
  }

  const userOpts = (list, sel) => `<option value="">—</option>` + list.slice().sort((a, b) => a.full_name.localeCompare(b.full_name)).map(u => `<option value="${u.id}" ${u.id === sel ? 'selected' : ''}>${U().esc(u.full_name)}${u.position ? ' — ' + U().esc(u.position) : ''}</option>`).join('');

  function editProject(ctx) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast } = U();
    const p = ctx.p, glob = AL.isGlobal(ST.me);
    openSheet(`<h2>${esc(p.name)}</h2><form id="f-ep" class="form">
      ${glob ? `<label for="epn">${t('name')}</label><input id="epn" value="${esc(p.name)}" required>
      <label for="epk">${t('project_kind')}</label><select id="epk">${['production', 'office'].map(k => `<option value="${k}" ${p.kind === k ? 'selected' : ''}>${t('pk_' + k)}</option>`).join('')}</select>
      <label for="epd">${t('division')}</label><select id="epd"><option value="">—</option>${(ST.struct.divisions || []).map(d => `<option value="${d.id}" ${p.division_id === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>` : ''}
      <label for="epm">${t('prod_manager')}</label><select id="epm">${userOpts(ctx.inP, p.manager_id)}</select>
      <p class="muted small">${t('prod_manager_hint')}</p>
      <button class="btn primary">${t('save')}</button></form>`, el => {
      el.querySelector('#f-ep').onsubmit = async e => {
        e.preventDefault(); const $ = s => el.querySelector(s);
        const ok = await guard(async () => { await ST.api.saveProjectMeta({ id: p.id, name: glob ? $('#epn').value : null, kind: glob ? $('#epk').value : p.kind, division_id: glob ? $('#epd').value : p.division_id, manager_id: $('#epm').value }); return true; });
        if (ok) { closeSheet(); toast(t('saved'), 'good'); ctx.render(); }
      };
    });
  }

  function editDepartment(ctx, d) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast, icon } = U();
    openSheet(`<h2>${esc(d.name)}</h2><form id="f-ed" class="form">
      <label for="edn">${t('name')}</label><input id="edn" value="${esc(d.name)}" required>
      <label for="edm">${t('dep_manager')}</label><select id="edm">${userOpts(ctx.inP, d.manager_id)}</select>
      ${ctx.p.kind === 'office' || d.division_id ? `<label for="edv">${t('division')}</label><select id="edv"><option value="">—</option>${(ST.struct.divisions || []).map(x => `<option value="${x.id}" ${d.division_id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}
      <label for="eds">${t('sort_order')}</label><input id="eds" type="number" value="${d.sort == null ? 100 : d.sort}">
      <button class="btn primary">${t('save')}</button>
      <button type="button" class="btn danger" id="edx">${icon('trash')}${t('delete_unit')}</button>
      <p class="muted small">${t('delete_unit_hint')}</p></form>`, el => {
      const $ = s => el.querySelector(s);
      $('#f-ed').onsubmit = async e => { e.preventDefault(); const ok = await guard(async () => { await ST.api.saveDepartment({ id: d.id, name: $('#edn').value, manager_id: $('#edm').value, division_id: $('#edv') ? $('#edv').value : d.division_id, sort: $('#eds').value }); return true; }); if (ok) { closeSheet(); toast(t('saved'), 'good'); ctx.render(); } };
      $('#edx').onclick = async () => { if (!confirm(t('delete_unit_q', { name: d.name }))) return; const ok = await guard(async () => { await ST.api.deleteUnit('department', d.id); return true; }); if (ok) { closeSheet(); toast(t('deleted'), 'good'); ctx.render(); } };
    });
  }

  function editGroup(ctx, g) {
    const { ST, t, esc, openSheet, closeSheet, guard, toast, icon } = U();
    const isNew = !g.id, s = g.schedule || {};
    const excl = g.id ? subtree(g.id) : [];
    const parents = ST.struct.groups.filter(x => x.department_id === g.department_id && !excl.includes(x.id));
    openSheet(`<h2>${isNew ? t('add_group') : esc(g.name)}</h2><p class="muted">${esc(depOf(g.department_id).name || '')}</p><form id="f-eg" class="form">
      <div class="two"><div><label for="egn">${t('name')}</label><input id="egn" value="${esc(g.name || '')}" required placeholder="${t('group_name_ph')}"></div>
      <div><label for="egk">${t('group_kind')}</label><select id="egk">${GROUP_KINDS.map(k => `<option value="${k}" ${g.kind === k ? 'selected' : ''}>${t('gk_' + k)}</option>`).join('')}</select></div></div>
      <label for="egp">${t('parent_group')}</label><select id="egp"><option value="">${t('top_level')}</option>${parents.map(x => `<option value="${x.id}" ${g.parent_id === x.id ? 'selected' : ''}>${esc(U().gName(x.id))}</option>`).join('')}</select>
      <label for="egl">${t('group_leader')}</label><select id="egl">${userOpts(ctx.inP, g.leader_id)}</select>
      <p class="muted small">${t('group_leader_hint')}</p>
      <label>${t('schedule')}</label>
      <div class="chips" id="egd">${DAYS.map(d => `<button type="button" class="chip ${(s.days || []).includes(d) ? 'on' : ''}" data-day="${d}">${esc(dayName(d))}</button>`).join('')}</div>
      <div class="two"><div><label for="egs">${t('start_time')}</label><input id="egs" type="time" value="${esc(s.start || '')}"></div><div><label for="ege">${t('end_time')}</label><input id="ege" type="time" value="${esc(s.end || '')}"></div></div>
      <label for="egno">${t('schedule_note')}</label><input id="egno" maxlength="120" value="${esc(s.note || '')}" placeholder="${t('schedule_note_ph')}">
      <label for="egso">${t('sort_order')}</label><input id="egso" type="number" value="${g.sort == null ? 100 : g.sort}">
      <button class="btn primary">${t('save')}</button>
      ${!isNew ? `<button type="button" class="btn danger" id="egx">${icon('trash')}${t('delete_unit')}</button><p class="muted small">${t('delete_unit_hint')}</p>` : ''}</form>`, el => {
      const $ = q => el.querySelector(q);
      el.querySelectorAll('[data-day]').forEach(b => b.onclick = () => b.classList.toggle('on'));
      $('#f-eg').onsubmit = async e => {
        e.preventDefault();
        const days = [...el.querySelectorAll('[data-day].on')].map(b => Number(b.dataset.day));
        const sched = days.length || $('#egs').value || $('#egno').value ? { days, start: $('#egs').value || null, end: $('#ege').value || null, note: $('#egno').value.trim() || null } : null;
        const ok = await guard(async () => { await ST.api.saveGroup({ id: g.id, department_id: g.department_id, parent_id: $('#egp').value || null, name: $('#egn').value, kind: $('#egk').value, schedule: sched, leader_id: $('#egl').value || null, sort: $('#egso').value }); return true; });
        if (ok) { closeSheet(); toast(t('saved'), 'good'); ctx.render(); }
      };
      const x = $('#egx'); if (x) x.onclick = async () => { if (!confirm(t('delete_unit_q', { name: g.name }))) return; const ok = await guard(async () => { await ST.api.deleteUnit('group', g.id); return true; }); if (ok) { closeSheet(); toast(t('deleted'), 'good'); ctx.render(); } };
    });
  }

  function members(ctx, o) {
    const { ST, t, esc, icon, openSheet, closeSheet, guard, toast, gName, initials } = U();
    const can = AL.can.build(ST.me, ctx.pid);
    const g = o.group, d = o.dep || (g ? depOf(g.department_id) : null);
    const inside = u => o.none ? (!u.department_id && !u.group_id) : g ? inSubtree(u.group_id, g.id) : u.department_id === d.id;
    const title = o.none ? t('no_place_title') : g ? gName(g.id) : d.name;
    let q = '';
    const draw = el => {
      const mem = ctx.inP.filter(inside).sort((a, b) => a.full_name.localeCompare(b.full_name));
      const cand = q.length >= 2 ? ctx.inP.filter(u => !inside(u) && ['worker', 'leader', 'manager'].includes(u.role) && (norm(u.full_name).includes(q) || norm(u.employee_no) === q || norm(u.employee_no).startsWith(q))).slice(0, 12) : [];
      el.querySelector('#mem-list').innerHTML = mem.map(u => `<div class="row"><span class="av">${esc(initials(u.full_name))}</span><span class="grow"><b>${esc(u.full_name)}</b><small>${esc([u.employee_no ? 'ID ' + u.employee_no : '', u.position, g && u.group_id !== g.id ? gName(u.group_id) : ''].filter(Boolean).join(' · ') || t('role_' + u.role))}</small></span>
        ${can && !o.none ? `<button class="iconbtn sm" data-rm="${u.id}" aria-label="${t('remove')}">×</button>` : ''}</div>`).join('') || `<div class="empty">${t('nobody')}</div>`;
      el.querySelector('#mem-cand').innerHTML = cand.map(u => `<button class="row" data-add="${u.id}"><span class="av">${esc(initials(u.full_name))}</span><span class="grow"><b>${esc(u.full_name)}</b><small>${esc([u.employee_no ? 'ID ' + u.employee_no : '', U().place(u)].filter(Boolean).join(' · ') || '—')}</small></span>${icon('plus')}</button>`).join('') || (q.length >= 2 ? `<p class="muted small">${t('nobody')}</p>` : '');
      el.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
        const u = ctx.inP.find(x => x.id === b.dataset.rm);
        const ok = await guard(async () => { await ST.api.assignPlace(u.id, { department_id: g ? g.department_id : null, group_id: null, position: u.position, employee_no: u.employee_no }); return true; });
        if (ok) { u.group_id = null; if (!g) u.department_id = null; draw(el); changed = true; }
      });
      el.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => {
        const u = ctx.inP.find(x => x.id === b.dataset.add);
        const ok = await guard(async () => { await ST.api.assignPlace(u.id, { department_id: d.id, group_id: g ? g.id : null, position: u.position, employee_no: u.employee_no }); return true; });
        if (ok) { u.department_id = d.id; u.group_id = g ? g.id : null; toast(t('added_to', { name: u.full_name }), 'good'); draw(el); changed = true; }
      });
    };
    let changed = false;
    openSheet(`<h2>${esc(title)}</h2>${g && g.schedule ? `<p class="muted">${esc(schedText(g.schedule))}</p>` : ''}
      <div class="list" id="mem-list"></div>
      ${can && !o.none ? `<h3 class="sec">${t('add_people')}</h3><input id="mem-q" type="search" placeholder="${t('search_name_id')}" aria-label="${t('search_name_id')}"><div class="list" id="mem-cand"></div>` : '<div id="mem-cand"></div>'}
      ${o.none ? `<p class="muted small">${t('no_place_hint')}</p>` : ''}`, el => {
      draw(el);
      const mq = el.querySelector('#mem-q'); if (mq) mq.oninput = () => { q = norm(mq.value); draw(el); };
      const s = document.querySelector('#sheet'); const obs = new MutationObserver(() => { if (s.hidden) { obs.disconnect(); if (changed) ctx.render(); } }); obs.observe(s, { attributes: true });
    });
  }

  function placeForm(pf, u) {
    const { ST, t, esc, guard, toast, closeSheet, render, gName } = U();
    const deps = ST.struct.departments.filter(d => d.project_id === u.project_id);
    const pos = [...new Set((ST.lastUsers || []).filter(x => x.project_id === u.project_id && x.position).map(x => x.position))];
    pf.innerHTML = `<form id="f-pl" class="form card calm"><h3>${t('place_set')}</h3>
      <label for="pld">${t('department')}</label><select id="pld"><option value="">—</option>${deps.map(d => `<option value="${d.id}" ${u.department_id === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
      <label for="plg">${t('group')}</label><select id="plg"></select>
      <div class="two"><div><label for="plp">${t('position')}</label><input id="plp" list="pl-pos" value="${esc(u.position || '')}"><datalist id="pl-pos">${pos.map(x => `<option value="${esc(x)}">`).join('')}</datalist></div>
      <div><label for="pln">${t('employee_no')}</label><input id="pln" value="${esc(u.employee_no || '')}" class="mono"></div></div>
      <button class="btn primary">${t('save')}</button></form>`;
    const d = pf.querySelector('#pld'), g = pf.querySelector('#plg');
    const fill = () => { g.innerHTML = `<option value="">—</option>` + groupTree(d.value, (x, depth) => `<option value="${x.id}" ${u.group_id === x.id ? 'selected' : ''}>${'  '.repeat(depth)}${esc(x.name)} (${t('gk_' + (x.kind || 'shift'))})</option>`); };
    d.onchange = fill; fill();
    pf.querySelector('#f-pl').onsubmit = async e => {
      e.preventDefault();
      const ok = await guard(async () => { await ST.api.assignPlace(u.id, { department_id: d.value || null, group_id: g.value || null, position: pf.querySelector('#plp').value, employee_no: pf.querySelector('#pln').value }); return true; });
      if (ok) { closeSheet(); toast(t('saved'), 'good'); render(); }
    };
    pf.scrollIntoView({ behavior: 'smooth' });
  }

  function rehireForm(pf, u) {
    const { ST, t, esc, guard, toast, closeSheet, render, targetProjects } = U();
    const projs = targetProjects(ST.me);
    pf.innerHTML = `<form id="f-rh" class="form card calm"><h3>${t('rehire')}: ${esc(u.full_name)}</h3>
      <label for="rhp">${t('project')}</label><select id="rhp">${projs.map(p => `<option value="${p.id}" ${p.id === u.last_project_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <label for="rhd">${t('department')}</label><select id="rhd"></select>
      <label for="rhg">${t('group')}</label><select id="rhg"></select>
      <label for="rhpos">${t('position')}</label><input id="rhpos" value="${esc(u.position || '')}">
      <p class="muted small">${t('rehire_hint')}</p>
      <button class="btn primary">${t('rehire')}</button></form>`;
    const $ = s => pf.querySelector(s);
    const fillD = () => { $('#rhd').innerHTML = `<option value="">—</option>` + ST.struct.departments.filter(d => d.project_id === $('#rhp').value).map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join(''); fillG(); };
    const fillG = () => { $('#rhg').innerHTML = `<option value="">—</option>` + groupTree($('#rhd').value, (x, depth) => `<option value="${x.id}">${'  '.repeat(depth)}${esc(x.name)}</option>`); };
    $('#rhp').onchange = fillD; $('#rhd').onchange = fillG; fillD();
    $('#f-rh').onsubmit = async e => {
      e.preventDefault();
      const ok = await guard(async () => { await ST.api.rehire(u.id, { project_id: $('#rhp').value, department_id: $('#rhd').value || null, group_id: $('#rhg').value || null, position: $('#rhpos').value }); return true; });
      if (ok) { closeSheet(); toast(t('rehired', { name: u.full_name }), 'good'); render(); }
    };
    pf.scrollIntoView({ behavior: 'smooth' });
  }

  // ---------- імпорт з Excel / CSV ----------
  async function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('ZIP');
    const n = dv.getUint16(eocd + 10, true); let off = dv.getUint32(eocd + 16, true);
    const files = {}, dec = new TextDecoder();
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true);
      const nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lo = dv.getUint32(off + 42, true);
      const name = dec.decode(u8.subarray(off + 46, off + 46 + nl));
      files[name] = { method, csize, lo };
      off += 46 + nl + el + cl;
    }
    async function read(name) {
      const f = files[name]; if (!f) return null;
      const start = f.lo + 30 + dv.getUint16(f.lo + 26, true) + dv.getUint16(f.lo + 28, true);
      const data = u8.subarray(start, start + f.csize);
      if (f.method === 0) return dec.decode(data);
      const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(ds).text();
    }
    return { names: Object.keys(files), read };
  }
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
  async function readXlsx(file) {
    const z = await unzip(await file.arrayBuffer());
    let sheet = 'xl/worksheets/sheet1.xml';
    try {
      const wb = xml(await z.read('xl/workbook.xml')), rels = xml(await z.read('xl/_rels/workbook.xml.rels'));
      const first = tags(wb, 'sheet')[0];
      const rid = first && (first.getAttribute('r:id') || first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
      const rel = tags(rels, 'Relationship').find(r => r.getAttribute('Id') === rid);
      if (rel) { const tg = rel.getAttribute('Target').replace(/^\//, ''); sheet = tg.startsWith('xl/') ? tg : 'xl/' + tg; }
    } catch (e) { /* беремо sheet1 */ }
    const ssTxt = await z.read('xl/sharedStrings.xml');
    const ss = ssTxt ? tags(xml(ssTxt), 'si').map(si => tags(si, 't').map(x => x.textContent).join('')) : [];
    const sh = xml(await z.read(sheet) || await z.read('xl/worksheets/sheet1.xml'));
    const colIdx = ref => { const m = /^[A-Z]+/.exec(ref || 'A')[0]; let n = 0; for (const ch of m) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
    return tags(sh, 'row').map(r => {
      const out = [];
      tags(r, 'c').forEach(c => {
        const tp = c.getAttribute('t'), v = tags(c, 'v')[0];
        let val = '';
        if (tp === 's') val = ss[Number(v && v.textContent)] || '';
        else if (tp === 'inlineStr') val = tags(c, 't').map(x => x.textContent).join('');
        else val = v ? v.textContent : '';
        out[colIdx(c.getAttribute('r'))] = String(val).trim();
      });
      return Array.from(out, x => x == null ? '' : x);
    });
  }
  function readCsv(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const sep = [';', '\t', ','].map(s => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cur = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; } else cur += ch; }
      else if (ch === '"') inQ = true;
      else if (ch === sep) { row.push(cur.trim()); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
    return rows;
  }
  const fold = s => norm(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-zа-яіїєґ0-9]+/g, ' ').trim();
  const HEAD = {
    name: ['imie i nazwisko', 'nazwisko i imie', 'pracownik', 'name', 'full name', 'пiб', 'піб', 'имя и фамилия', "iм я та прiзвище", 'ім я та прізвище', 'прізвище та ім я', 'фио', 'osoba'],
    first: ['imie', 'first name', 'ім я', 'имя'], last: ['nazwisko', 'last name', 'surname', 'прізвище', 'фамилия'],
    employee_no: ['id', 'nr', 'numer', 'nr pracownika', 'numer pracownika', 'employee id', 'employee no', 'айді', 'номер', 'табельний номер', 'nr ewidencyjny', 'id pracownika'],
    department: ['dzial', 'відділ', 'отдел', 'department', 'wydzial'],
    shift: ['zmiana', 'зміна', 'смена', 'shift'],
    brigade: ['brygada', 'бригада', 'brigade', 'team', 'zespol'],
    position: ['stanowisko', 'посада', 'должность', 'position'],
    phone: ['telefon', 'tel', 'phone', 'телефон', 'nr telefonu', 'numer telefonu'],
    email: ['email', 'e mail', 'mail', 'пошта', 'почта', 'adres e mail'],
  };
  function mapHeader(row) {
    const m = {};
    row.forEach((h, i) => { const f = fold(h); Object.keys(HEAD).forEach(k => { if (m[k] == null && HEAD[k].map(fold).includes(f)) m[k] = i; }); });
    return m;
  }
  function toRows(table) {
    const hi = table.findIndex(r => { const m = mapHeader(r); return m.name != null || (m.first != null && m.last != null) || m.employee_no != null; });
    if (hi < 0) return { error: 'HEADER' };
    const m = mapHeader(table[hi]);
    const get = (r, k) => m[k] == null ? '' : String(r[m[k]] || '').trim();
    const rows = table.slice(hi + 1).map(r => ({
      name: get(r, 'name') || [get(r, 'first'), get(r, 'last')].filter(Boolean).join(' '),
      employee_no: get(r, 'employee_no'), department: get(r, 'department'), shift: get(r, 'shift'),
      brigade: get(r, 'brigade'), position: get(r, 'position'), phone: get(r, 'phone'), email: get(r, 'email'),
    })).filter(r => r.name || r.employee_no);
    const cols = Object.keys(m).filter(k => !['first', 'last'].includes(k));
    if (m.name == null) cols.unshift('name');
    return { rows, cols };
  }
  function templateCsv() {
    const csv = '﻿Imię i nazwisko;ID;Dział;Zmiana;Brygada;Stanowisko;Telefon;E-mail\nJan Kowalski;1001;Ubój;Zmiana 1;Brygada A;Pracownik produkcji;+48 500 000 000;\n';
    return URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  }
  function importSheet(ctx) {
    const { ST, t, esc, icon, openSheet, guard, toast, closeSheet } = U();
    let rows = null;
    openSheet(`<h2>${t('import_title')}</h2><p class="muted">${esc(ctx.p.name)}</p>
      <div class="card calm small"><p>${t('import_how')}</p><p class="mono-sm">Imię i nazwisko · ID · Dział · Zmiana · Brygada · Stanowisko · Telefon · E-mail</p>
      <a class="btn small" id="tpl" download="alimat_import_szablon.csv">${icon('sheet')}${t('import_template')}</a></div>
      <label class="btn wide" for="imf">${icon('upload')}${t('import_choose')}</label><input id="imf" type="file" accept=".xlsx,.csv,.txt" hidden>
      <div id="im-out"></div>`, el => {
      el.querySelector('#tpl').href = templateCsv();
      const out = el.querySelector('#im-out');
      el.querySelector('#imf').onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        out.innerHTML = '<div class="loading"></div>';
        let table;
        try { table = /\.xlsx$/i.test(f.name) ? await readXlsx(f) : readCsv(await f.text()); }
        catch (err) { console.error(err); out.innerHTML = `<div class="card warn">${t('import_bad_file')}</div>`; return; }
        const r = toRows(table);
        if (r.error) { out.innerHTML = `<div class="card warn">${t('import_no_header')}</div>`; return; }
        rows = r.rows;
        out.innerHTML = `<p><b>${t('import_rows', { n: rows.length })}</b> · ${t('import_cols')}: ${r.cols.map(c => t('col_' + c)).join(', ')}</p>
          <div class="tbl-wrap"><table class="tbl"><thead><tr>${['name', 'employee_no', 'department', 'shift', 'brigade', 'position'].map(c => `<th>${t('col_' + c)}</th>`).join('')}</tr></thead>
          <tbody>${rows.slice(0, 15).map(x => `<tr>${['name', 'employee_no', 'department', 'shift', 'brigade', 'position'].map(c => `<td>${esc(x[c])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
          ${rows.length > 15 ? `<p class="muted small">${t('import_more', { n: rows.length - 15 })}</p>` : ''}
          <button class="btn primary wide" id="im-check">${t('import_check')}</button><div id="im-res"></div>`;
        el.querySelector('#im-check').onclick = () => run(true);
      };
      async function run(dry) {
        const res = await guard(() => ST.api.importRoster(ctx.pid, rows, dry)); if (!res) return;
        const box = el.querySelector('#im-res');
        box.innerHTML = `<div class="card calm"><h3>${t(dry ? 'import_preview' : 'import_done')}</h3>
          <dl class="kv"><dt>${t('import_new_deps')}</dt><dd>${res.new_departments}</dd><dt>${t('import_new_groups')}</dt><dd>${res.new_groups}</dd>
          <dt>${t('import_assigned')}</dt><dd>${res.assigned}</dd><dt>${t('import_prepared')}</dt><dd>${res.prepared}</dd>
          <dt>${t('import_unmatched')}</dt><dd>${res.unmatched.length}</dd>${res.errors.length ? `<dt>${t('import_errors')}</dt><dd class="bad">${res.errors.length}</dd>` : ''}</dl>
          ${res.errors.length ? `<div class="list">${res.errors.map(x => `<div class="row"><span class="grow"><b>${esc(x.name || '')}</b><small>${t('line_n', { n: x.line })} · ${t('imperr_' + x.error)}</small></span></div>`).join('')}</div>` : ''}
          ${res.unmatched.length ? `<details><summary>${t('import_unmatched_list', { n: res.unmatched.length })}</summary><p class="muted small">${t('import_unmatched_hint')}</p><div class="list">${res.unmatched.map(x => `<div class="row"><span class="grow"><b>${esc(x.name || '')}</b><small>${esc([x.employee_no && 'ID ' + x.employee_no, x.department, x.shift, x.brigade].filter(Boolean).join(' · '))}</small></span></div>`).join('')}</div></details>` : ''}
          ${dry ? `<button class="btn primary wide" id="im-go">${icon('upload')}${t('import_apply')}</button>` : `<button class="btn wide" id="im-inv">${icon('key')}${t('import_make_invite')}</button>`}</div>`;
        const go = box.querySelector('#im-go'); if (go) go.onclick = () => { go.disabled = true; run(false); };
        const inv = box.querySelector('#im-inv'); if (inv) inv.onclick = () => { closeSheet(); ST.tab = 'invites'; U().render(); };
        if (!dry) { toast(t('import_done'), 'good'); ST.struct = await ST.api.structure2(); }
      }
      const s = document.querySelector('#sheet'); const obs = new MutationObserver(() => { if (s.hidden) { obs.disconnect(); ctx.render(); } }); obs.observe(s, { attributes: true });
    });
  }

  AL.builder = { placeForm, rehireForm, readXlsx, readCsv, toRows };

  // ---------- аналітика запрошень ----------
  async function renderInvStats(v) {
    const { ST, t, esc, icon, header, bindBack, render, fDate, targetProjects, pName } = U();
    const me = ST.me;
    const projs = AL.isOverseer(me) ? ST.struct.projects : targetProjects(me);
    const d = await ST.api.inviteStats(ST.isP || null);
    const m = d.mine, newc = m.people.filter(p => p.status === 'newcomer' && p.role !== 'former').length;
    const maxW = Math.max(1, ...m.by_week.map(x => x.n));
    v.innerHTML = `${header(t('menu_invstats'), t('menu_invstats_sub'), true)}
      <h2 class="sec">${t('inv_mine')}</h2>
      <div class="kpis"><div class="kpi"><small>${t('inv_registered')}</small><b>${m.registered}</b><span>${t('inv_by_link')}</span></div>
        <div class="kpi"><small>${t('inv_working')}</small><b>${m.working}</b><span>${m.registered ? Math.round(m.working / m.registered * 100) + '%' : '—'}</span></div>
        <div class="kpi"><small>${t('inv_waiting')}</small><b>${newc}</b><span>${t('newcomer')}</span></div>
        <div class="kpi"><small>${t('inv_former')}</small><b>${m.former}</b><span>${t('role_former')}</span></div></div>
      ${m.by_week.length ? `<div class="card bars">${m.by_week.map(w => `<div class="bar-row"><span class="bl">${esc(fDate(w.week))}</span><span class="bt"><i style="width:${w.n / maxW * 100}%"></i></span><b>${w.n}</b></div>`).join('')}</div>` : ''}
      <div class="list">${m.people.map(p => `<div class="row"><span class="grow"><b>${esc(p.name)}</b><small>${esc(fDate(p.registered_at))} · ${esc(pName(p.project_id) || '')}${p.code ? ' · ' + esc(p.code) : ''}</small></span>
        ${p.role === 'former' ? `<span class="pill">${t('role_former')}</span>` : p.status === 'newcomer' ? `<span class="pill amber">${t('newcomer')}</span>` : `<span class="pill green">${t('working')}</span>`}</div>`).join('') || `<div class="empty">${t('inv_none')}</div>`}</div>
      ${AL.can.invites(me) ? `<button class="btn wide" id="go-inv">${icon('key')}${t('menu_invites')}</button>` : ''}
      ${d.by_inviter.length || AL.isOverseer(me) ? `<h2 class="sec">${t('inv_team')}</h2>
        ${projs.length > 1 ? `<select id="isp" aria-label="${t('project')}"><option value="">${t('all_projects')}</option>${projs.map(p => `<option value="${p.id}" ${ST.isP === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('inv_who')}</th><th>${t('inv_registered')}</th><th>${t('inv_working')}</th><th>${t('inv_waiting')}</th><th>${t('inv_last')}</th></tr></thead>
        <tbody>${d.by_inviter.map(r => `<tr><td><b>${esc(r.name)}</b><br><small>${esc(t('role_' + r.role))}</small></td><td>${r.registered}</td><td>${r.working}</td><td>${r.newcomers}</td><td>${esc(fDate(r.last))}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">${t('inv_none')}</td></tr>`}</tbody></table></div>` : ''}
      <p class="muted small">${t('inv_note')}</p>`;
    bindBack(v, 'more');
    const gi = v.querySelector('#go-inv'); if (gi) gi.onclick = () => { ST.tab = 'invites'; render(); };
    const isp = v.querySelector('#isp'); if (isp) isp.onchange = () => { ST.isP = isp.value; render(); };
  }

  // ---------- згоди RODO ----------
  AL.consentGate = async () => {
    const { ST } = U();
    if (ST.api.mode === 'demo' || !ST.me) return null;
    const texts = await ST.api.consentTexts(ST.lang);
    const info = texts.find(x => x.kind === 'info_clause');
    if (!info || (info.granted && info.my_version >= info.version)) return null;
    const fut = texts.find(x => x.kind === 'recruitment_future');
    return { info, fut: fut && fut.granted == null && !AL.OUTSIDE.includes(ST.me.role) ? fut : null };
  };
  function renderConsentGate(v) {
    const { ST, t, esc, icon, guard, toast } = U();
    const g = ST.consentGate;
    const md = x => AL.md ? AL.md(x) : esc(x);
    v.innerHTML = `<div class="auth consent">
      <div class="card consent-box">
        <h2>${icon('lock')}${t('consent_gate_title')}</h2>
        <p>${t('consent_gate_short')}</p>
        <button type="button" class="link" id="cg-read">${t('consent_read_info')} →</button>
        <div class="md consent-full" id="cg-full" hidden><h3>${esc(g.info.title)}</h3>${md(g.info.body)}</div>
        ${g.fut ? `<div class="consent-opt"><label class="switch"><input type="checkbox" id="cg-fut"><span>${t('consent_future_short')}</span></label>
          <button type="button" class="link small" id="cg-read2">${t('read_full')}</button>
          <div class="md consent-full" id="cg-full2" hidden>${md(g.fut.body)}</div></div>` : ''}
        <button class="btn primary wide" id="cg-ok">${icon('check')}${t('consent_agree')}</button>
        <button class="btn ghost small" id="cg-lo">${t('logout')}</button>
      </div></div>`;
    const tog = (b, el) => { b.onclick = () => { el.hidden = !el.hidden; }; };
    tog(v.querySelector('#cg-read'), v.querySelector('#cg-full'));
    if (g.fut) tog(v.querySelector('#cg-read2'), v.querySelector('#cg-full2'));
    v.querySelector('#cg-ok').onclick = async () => {
      const ok = await guard(async () => {
        await ST.api.setConsent('info_clause', true);
        if (g.fut) await ST.api.setConsent('recruitment_future', v.querySelector('#cg-fut').checked);
        return true;
      });
      if (ok) { ST.consentGate = null; toast(t('saved'), 'good'); U().render(); }
    };
    v.querySelector('#cg-lo').onclick = async () => { await ST.api.signOut(); location.reload(); };
  }

  async function renderConsents(v) {
    const { ST, t, esc, icon, header, bindBack, guard, toast, render, openSheet, closeSheet, fDate, $$, targetProjects } = U();
    const me = ST.me;
    const segs = ['mine', ...(AL.can.consentReport(me) ? ['report'] : []), ...(AL.can.consentsAdmin(me) ? ['texts'] : [])];
    if (!segs.includes(ST.csSeg)) ST.csSeg = 'mine';
    const seg = ST.csSeg;
    v.innerHTML = `${header(t('menu_consents'), t('menu_consents_sub'), true)}
      ${segs.length > 1 ? `<div class="seg">${segs.map(s => `<button class="${seg === s ? 'on' : ''}" data-cs2="${s}">${t('cs_' + s)}</button>`).join('')}</div>` : ''}<div id="cs-body"><div class="loading"></div></div>`;
    bindBack(v, ['worker', 'partner', ...AL.OUTSIDE].includes(me.role) ? 'profile' : 'more');
    $$('[data-cs2]', v).forEach(b => b.onclick = () => { ST.csSeg = b.dataset.cs2; render(); });
    const body = v.querySelector('#cs-body');
    if (seg === 'mine') {
      const texts = await ST.api.consentTexts(ST.lang);
      body.innerHTML = texts.map(c => `<div class="card consent-card"><h3>${esc(c.title)}</h3>
        <p>${c.kind === 'info_clause' ? (c.granted ? `<span class="pill green">${icon('check', 'sm')}${t('cs_read')} ${esc(fDate(c.decided_at))}</span>` : `<span class="pill amber">${t('cs_not_read')}</span>`)
          : c.granted ? `<span class="pill green">${icon('check', 'sm')}${t('cs_granted')} ${esc(fDate(c.decided_at))}</span>` : c.granted === false ? `<span class="pill red">${t('cs_refused')} ${esc(fDate(c.decided_at))}</span>` : `<span class="pill">${t('cs_none')}</span>`}
          <small class="muted"> · v${c.version}${c.my_version && c.my_version < c.version ? ' · ' + t('cs_new_version') : ''}</small></p>
        <details><summary>${t('read_full')}</summary><div class="md">${AL.md ? AL.md(c.body) : esc(c.body)}</div></details>
        ${c.kind !== 'info_clause' ? (c.granted ? `<button class="btn danger small" data-wd="${c.kind}">${t('cs_withdraw')}</button>` : `<button class="btn primary small" data-gv="${c.kind}">${t('cs_give')}</button>`) : ''}</div>`).join('') || `<div class="empty">${t('cs_empty')}</div>`;
      $$('[data-gv]', body).forEach(b => b.onclick = async () => { const ok = await guard(async () => { await ST.api.setConsent(b.dataset.gv, true); return true; }); if (ok) { toast(t('saved'), 'good'); render(); } });
      $$('[data-wd]', body).forEach(b => b.onclick = () => {
        const erase = AL.OUTSIDE.includes(me.role);
        openSheet(`<h2>${t('cs_withdraw')}</h2><p>${t(erase ? 'cs_withdraw_erase' : 'cs_withdraw_text')}</p>
          <div class="actions"><button class="btn ${erase ? 'danger' : 'primary'}" id="wd-yes">${t(erase ? 'cs_withdraw_erase_btn' : 'cs_withdraw')}</button><button class="btn" data-close>${t('cancel')}</button></div>`, el => {
          el.querySelector('#wd-yes').onclick = async () => {
            const r = await guard(() => ST.api.setConsent(b.dataset.wd, false)); if (!r) return;
            closeSheet();
            if (r.erased) { toast(t('cs_erased'), 'good'); await ST.api.signOut(); setTimeout(() => location.reload(), 1200); return; }
            toast(t('saved'), 'good'); render();
          };
        });
      });
    } else if (seg === 'report') {
      const projs = AL.isOverseer(me) ? ST.struct.projects : targetProjects(me);
      if (ST.csP === undefined) ST.csP = AL.isOverseer(me) ? '' : (projs[0] || {}).id;
      const rows = await ST.api.consentReport(ST.csP || null);
      const mark = c => !c ? '<span class="muted">—</span>' : c.granted ? `<span class="ok">✓</span><small> ${esc(fDate(c.at))}</small>` : `<span class="bad">✗</span>`;
      const nInfo = rows.filter(r => r.info_clause && r.info_clause.granted).length, nFut = rows.filter(r => r.recruitment_future && r.recruitment_future.granted).length;
      body.innerHTML = `<select id="csp" aria-label="${t('project')}">${AL.isOverseer(me) ? `<option value="">${t('all_projects')}</option>` : ''}${projs.map(p => `<option value="${p.id}" ${ST.csP === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <div class="kpis"><div class="kpi"><small>${t('tab_people')}</small><b>${rows.length}</b></div><div class="kpi"><small>${t('cs_info_short')}</small><b>${nInfo}</b></div><div class="kpi"><small>${t('cs_future_short')}</small><b>${nFut}</b></div></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('full_name')}</th><th>${t('cs_info_short')}</th><th>${t('cs_future_short')}</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${esc(r.name)}<br><small class="muted">${esc(t('role_' + r.role))}</small></td><td>${mark(r.info_clause)}</td><td>${mark(r.recruitment_future)}</td></tr>`).join('')}</tbody></table></div>`;
      body.querySelector('#csp').onchange = e => { ST.csP = e.target.value; render(); };
    } else {
      const docs = await ST.api.consentDocs();
      const K = ['info_clause', 'recruitment_future', 'candidate_processing'];
      body.innerHTML = `<p class="muted small">${t('cs_texts_hint')}</p><form id="f-cd" class="card form">
        <div class="two"><div><label for="cdk">${t('cs_kind')}</label><select id="cdk">${K.map(k => `<option value="${k}">${t('csk_' + k)}</option>`).join('')}</select></div>
        <div><label for="cdl">${t('language')}</label><select id="cdl">${AL.LANGS.map(([c, n]) => `<option value="${c}">${n}</option>`).join('')}</select></div></div>
        <label for="cdt">${t('title')}</label><input id="cdt" required maxlength="200">
        <label for="cdb">${t('text')}</label><textarea id="cdb" rows="14" required></textarea>
        <label class="switch"><input type="checkbox" id="cdn"><span>${t('cs_new_version_toggle')}</span></label>
        <p class="muted small">${t('cs_new_version_hint')}</p>
        <button class="btn primary">${t('save')}</button></form>
        <h2 class="sec">${t('cs_versions')}</h2><div class="list">${docs.map(d => `<div class="row"><span class="grow"><b>${esc(t('csk_' + d.kind))} · v${d.version} · ${esc(d.lang.toUpperCase())}</b><small>${esc(d.title)} · ${esc(fDate(d.created_at))}</small></span></div>`).join('')}</div>`;
      const $ = s => body.querySelector(s);
      const load = () => { const d = docs.filter(x => x.kind === $('#cdk').value && x.lang === $('#cdl').value)[0]; $('#cdt').value = d ? d.title : ''; $('#cdb').value = d ? d.body_md : ''; };
      $('#cdk').onchange = load; $('#cdl').onchange = load; $('#cdl').value = 'pl'; load();
      $('#f-cd').onsubmit = async e => { e.preventDefault(); const v2 = await guard(() => ST.api.saveConsentDoc({ kind: $('#cdk').value, lang: $('#cdl').value, title: $('#cdt').value, body: $('#cdb').value, new_version: $('#cdn').checked })); if (v2) { toast(t('saved') + ' · v' + v2, 'good'); render(); } };
    }
  }

  // ---------- кабінет колишнього працівника ----------
  async function renderFormerHome(v) {
    const { ST, t, esc, icon, header, guard, toast, render, openSheet, closeSheet, annCard, bindAnn, companyCard, fDate, statusPill, pName } = U();
    const me = ST.me;
    const [anns, reqs, texts] = await Promise.all([ST.api.announcements2().catch(() => []), ST.api.requests().catch(() => ({ mine: [] })), ST.api.consentTexts(ST.lang).catch(() => [])]);
    const fut = texts.find(x => x.kind === 'recruitment_future');
    const mine = reqs.mine.filter(r => r.category === 'return_to_work');
    v.innerHTML = `${header(t('hello', { name: me.full_name.split(' ')[0] }), t('former_cab'))}
      <div class="card former-hero"><h3>${t('former_title')}</h3><p>${t('former_text', { project: pName(me.last_project_id) || 'Alimat Group' })}</p>
        <button class="btn primary wide" id="back-to-work">${icon('return_to_work')}${t('return_btn')}</button></div>
      ${mine.length ? `<h2 class="sec">${t('return_mine')}</h2><div class="stack">${mine.map(r => `<button class="card req" data-req="${r.id}"><span class="cat cat-return_to_work">${icon('return_to_work')}</span><span class="grow"><span class="meta"><b>${t('cat_return_to_work')}</b>${statusPill(r.status)}</span><span class="excerpt">${esc(r.body)}</span><small class="when">${esc(fDate(r.created_at))}</small></span></button>`).join('')}</div>` : ''}
      <h2 class="sec">${t('former_news')}</h2>
      <div class="stack">${anns.map(a => annCard(a, null)).join('') || `<div class="empty">${t('former_news_empty')}</div>`}</div>
      ${fut ? `<div class="card calm"><b>${esc(fut.title)}</b><p class="muted small">${fut.granted ? t('former_consent_on', { date: fDate(fut.decided_at) }) : t('former_consent_off')}</p><button class="btn small" id="go-cs">${t('menu_consents')}</button></div>` : ''}
      ${companyCard()}`;
    bindAnn(v, anns);
    v.querySelectorAll('[data-req]').forEach(b => b.onclick = () => { ST.detail = b.dataset.req; render(); });
    const gc = v.querySelector('#go-cs'); if (gc) gc.onclick = () => { ST.tab = 'consents'; render(); };
    v.querySelector('#back-to-work').onclick = () => openSheet(`<h2>${t('return_btn')}</h2><form id="f-rw" class="form">
      <p class="muted">${t('return_hint')}</p>
      <label for="rwb">${t('describe')}</label><textarea id="rwb" rows="5" required maxlength="1500" placeholder="${t('return_ph')}"></textarea>
      <button class="btn primary wide">${t('send')}</button></form>`, el => {
      el.querySelector('#f-rw').onsubmit = async e => {
        e.preventDefault();
        const ok = await guard(async () => { await ST.api.createRequest({ category: 'return_to_work', body: el.querySelector('#rwb').value.trim() }); return true; });
        if (ok) { closeSheet(); toast(t('return_sent'), 'good'); render(); }
      };
    });
  }

  AL.screens = Object.assign(AL.screens || {}, {
    structure: renderBuilder, invstats: renderInvStats, consents: renderConsents,
    consentGate: renderConsentGate, formerHome: renderFormerHome,
  });
})();
