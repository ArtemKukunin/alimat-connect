/* ALIMAT Connect — двоетапний вхід (TOTP) і журнал безпеки.
   Сервер сам вимагає 2FA (MFA_REQUIRED / MFA_STALE) — тут лише інтерфейс для коду. */
(function () {
  const AL = window.AL;
  const U = () => AL.ui;
  const GATE_ROLES = ['superadmin', 'admin_global', 'owner'];
  let pending = null;

  // Відкриває вікно з кодом; повертає true, якщо код підтверджено
  function prompt(reason, opts) {
    if (pending) return pending;
    const { ST } = U();
    if (!ST.api || ST.api.mode === 'demo' || !ST.api.mfaState) return Promise.resolve(false);
    pending = new Promise(resolve => {
      let done = false;
      const finish = ok => { if (done) return; done = true; pending = null; resolve(ok); };
      run(reason, opts || {}, finish);
    });
    return pending;
  }

  async function run(reason, opts, finish) {
    const { ST, t, esc, openSheet, closeSheet, toast } = U();
    let st;
    try { st = await ST.api.mfaState(); } catch (e) { toast(t('err_error'), 'bad'); return finish(false); }
    const watchClose = el => {
      const sheet = document.getElementById('sheet');
      const obs = new MutationObserver(() => { if (sheet.hidden || !sheet.contains(el)) { obs.disconnect(); finish(false); } });
      obs.observe(sheet, { attributes: true, childList: true });
    };
    const codeForm = (factorId, intro) => {
      openSheet(`<div class="mfa"><h2>${t('mfa_title')}</h2><p class="muted">${intro}</p>
        <form id="mfa-f" class="form" autocomplete="off"><label for="mfa-c">${t('mfa_code')}</label>
          <input id="mfa-c" class="mfa-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required placeholder="000 000">
          <button class="btn primary">${t('mfa_confirm')}</button></form>
        <p class="muted small">${t('mfa_lost')}</p></div>`, el => {
        watchClose(el);
        const inp = el.querySelector('#mfa-c'); setTimeout(() => inp.focus(), 50);
        el.querySelector('#mfa-f').onsubmit = async e => {
          e.preventDefault();
          const b = el.querySelector('button.primary'); b.disabled = true;
          try { await ST.api.mfaVerify(factorId, inp.value); done(); }
          catch (er) { b.disabled = false; inp.value = ''; inp.focus(); toast(t(er.code === 'MFA_BAD_CODE' ? 'mfa_bad' : 'err_error'), 'bad'); }
        };
      }, { center: true });
    };
    const done = async () => {
      finish(true); closeSheet(); toast(t('mfa_ok'), 'good');
      if (opts.reload) U().boot();
    };
    if (st.factor) {
      const intro = reason === 'MFA_STALE' ? t('mfa_stale') : opts.gate ? t('mfa_gate') : t('mfa_need');
      return codeForm(st.factor.id, intro);
    }
    // ще немає 2FA — налаштування (заборонено під час «Увійти як»: другий фактор налаштовує лише сама людина)
    if (ST.api.impersonating && ST.api.impersonating()) { toast(t('mfa_no_imp'), 'bad'); return finish(false); }
    let en;
    try { en = await ST.api.mfaEnroll(); } catch (e) { toast(t('err_error'), 'bad'); return finish(false); }
    openSheet(`<div class="mfa"><h2>${t('mfa_setup_title')}</h2>
      <p class="muted">${opts.gate ? t('mfa_gate') : t('mfa_setup_why')}</p>
      <ol class="steps"><li>${t('mfa_step1')}</li><li>${t('mfa_step2')}</li><li>${t('mfa_step3')}</li></ol>
      <div class="mfa-qr"><img src="${esc(en.qr)}" alt="${t('mfa_qr_alt')}" width="200" height="200"></div>
      <p class="small center">${t('mfa_secret')}<br><code class="mono sel">${esc(en.secret.replace(/(.{4})/g, '$1 ').trim())}</code></p>
      <form id="mfa-f" class="form" autocomplete="off"><label for="mfa-c">${t('mfa_code')}</label>
        <input id="mfa-c" class="mfa-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required placeholder="000 000">
        <button class="btn primary">${t('mfa_enable')}</button></form></div>`, el => {
      watchClose(el);
      el.querySelector('#mfa-f').onsubmit = async e => {
        e.preventDefault();
        const b = el.querySelector('button.primary'); b.disabled = true;
        try { await ST.api.mfaVerify(en.id, el.querySelector('#mfa-c').value); done(); }
        catch (er) { b.disabled = false; toast(t(er.code === 'MFA_BAD_CODE' ? 'mfa_bad' : 'err_error'), 'bad'); }
      };
    }, { center: true });
  }

  // після входу: записати IP; для власників і суперадміна — одразу попросити 2FA
  async function afterLogin() {
    const { ST } = U();
    if (!ST.api || ST.api.mode === 'demo' || !ST.me) return;
    ST.api.touchSession().catch(() => {});
    testPill();
    if (!GATE_ROLES.includes(ST.me.role)) return;
    const st = await ST.api.mfaState().catch(() => null);
    if (st && st.level !== 'aal2') setTimeout(() => prompt('MFA_REQUIRED', { gate: true, reload: true }), 300);
  }

  // ---------- екран «Безпека» ----------
  async function renderSecurity(v) {
    const { ST, t, esc, icon, header, bindBack, guard, render, fDate, fTime } = U();
    const me = ST.me;
    const st = ST.api.mfaState ? await ST.api.mfaState().catch(() => null) : null;
    const admin = ['superadmin', 'admin_global', 'owner'].includes(me.role);
    v.innerHTML = `${header(t('menu_security'), t('menu_security_sub'), true)}
      <div class="card ${st && st.factor ? 'calm' : 'hl'}"><h3>${icon('shield')}${t('mfa_title')}</h3>
        <p>${st && st.factor ? t('mfa_on', { date: fDate(st.factor.created_at) }) : t('mfa_off')}</p>
        ${st && st.factor ? `<p class="muted small">${t(st.level === 'aal2' ? 'mfa_session_ok' : 'mfa_session_no')}</p>` : ''}
        <div class="actions">${!st || !st.factor ? `<button class="btn primary" id="mfa-on">${t('mfa_enable')}</button>` : st.level !== 'aal2' ? `<button class="btn primary" id="mfa-now">${t('mfa_confirm')}</button>` : ''}</div>
        <p class="muted small">${t('mfa_who')}</p></div>
      ${me.role === 'superadmin' || /@alimat-test\.pl$/i.test(me.email || '') ? `<div class="card calm"><h3>${icon('people')}${t('test_title')}</h3><p class="muted small">${t('test_intro')}</p><button class="btn primary" id="test-open">${t('test_switch')}</button></div>` : ''}
      ${admin ? `<h3 class="sec-h">${t('sec_events')}</h3><div id="sec-ev"><div class="skel"></div></div>` : ''}`;
    bindBack(v, 'more');
    const on = v.querySelector('#mfa-on') || v.querySelector('#mfa-now');
    if (on) on.onclick = async () => { if (await prompt('MFA_REQUIRED')) render(); };
    const to = v.querySelector('#test-open'); if (to) to.onclick = testSheet;
    if (!admin) return;
    const box = v.querySelector('#sec-ev');
    const list = await guard(() => ST.api.securityEvents(60));
    if (!list) { box.innerHTML = `<p class="muted small">${t('sec_need_mfa')}</p>`; return; }
    box.innerHTML = list.length ? `<div class="list">${list.map(e => `<div class="row ${e.seen ? '' : 'unseen'}"><span class="pill ${/blocked|limit|big/.test(e.kind) ? 'bad' : 'info'}">${esc(t('sev_' + e.kind) === 'sev_' + e.kind ? e.kind : t('sev_' + e.kind))}</span>
        <span class="grow"><b>${esc(e.user || '—')}</b><small>${esc(fDate(e.at))} ${esc(fTime(e.at))}${e.ip ? ' · IP ' + esc(e.ip) : ''}${e.details && e.details.target ? ' · ' + esc(e.details.target) : ''}${e.details && e.details.user ? ' · ' + esc(e.details.user) : ''}${e.details && e.details.what ? ' · ' + esc(e.details.what) : ''}${e.details && e.details.rows ? ' · ' + esc(String(e.details.rows)) : ''}</small></span></div>`).join('')}</div>`
      : `<p class="muted small">${t('sec_none')}</p>`;
    if (list.some(e => !e.seen)) ST.api.securitySeen().catch(() => {});
  }

  // ---------- тестові акаунти ----------
  async function testSheet() {
    const { ST, t, esc, openSheet, closeSheet, guard, toast } = U();
    const info = await guard(() => ST.api.testInfo());
    if (!info) return;
    openSheet(`<h2>${t('test_title')}</h2><p class="muted small">${t('test_hint', { date: U().fDate(info.until) })}</p>
      <div class="list">${info.accounts.map(a => `<button class="row" data-te="${esc(a.email)}" ${ST.me.email === a.email ? 'disabled' : ''}><span class="grow"><b>${esc(a.name)}</b><small>${esc(t('role_' + a.role))} · ${esc(a.email)}</small></span>${ST.me.email === a.email ? `<span class="pill good">${t('test_now')}</span>` : ''}</button>`).join('')}</div>
      ${info.is_test ? `<p class="muted small">${t('test_back')}</p>` : ''}`, el => {
      el.querySelectorAll('[data-te]').forEach(b => b.onclick = async () => {
        b.disabled = true;
        const ok = await guard(async () => { await ST.api.testSwitch(b.dataset.te); return true; });
        if (ok) { closeSheet(); toast(t('test_switched'), 'good'); ST.tab = 'home'; U().boot(); } else b.disabled = false;
      });
    }, { center: true });
  }
  async function testPill() {
    const { ST, t, esc } = U();
    const old = document.getElementById('test-pill'); if (old) old.remove();
    if (!ST.api || ST.api.mode === 'demo' || !ST.api.testInfo || !ST.me) return;
    if (!/@alimat-test\.pl$/i.test(ST.me.email || '')) return;
    const b = document.createElement('button');
    b.id = 'test-pill'; b.className = 'test-pill'; b.type = 'button';
    b.innerHTML = `TEST · ${esc((ST.me.email || '').split('@')[0])} · ${t('test_switch')}`;
    b.onclick = testSheet;
    document.body.appendChild(b);
  }

  AL.mfa = { prompt };
  AL.security = { afterLogin };
  AL.screens = Object.assign(AL.screens || {}, { security: renderSecurity });
})();
