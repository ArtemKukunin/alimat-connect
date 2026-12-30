/* Робочий сервер: Supabase (PostgreSQL + вхід через email-код).
   Права перевіряє база даних (RLS + функції в supabase/schema.sql). */
(function () {
  const AL = window.AL;
  let sb, uidCache = null, meCache = null;

  function err(e) {
    const msg = (e && (e.message || e.error_description)) || String(e);
    if (msg.startsWith('RATE_LIMIT|')) return new AL.ApiError('RATE_LIMIT', msg.split('|')[1]);
    const code = ['TEST_OFF', 'MFA_REQUIRED', 'MFA_STALE', 'MFA_SUSPECT', 'NEEDS_MFA', 'FOUR_EYES', 'CHANGED', 'EXPORT_LIMIT', 'LOCKED', 'HIDDEN', 'REASON', 'NOT_ENABLED', 'TOO_MANY', 'PROTECTED', 'FORBIDDEN', 'BLOCKED', 'INVALID', 'INVITE_INVALID', 'ALREADY_VOTED', 'CLOSED', 'ALREADY_REGISTERED', 'NOT_FOUND', 'TOO_BIG', 'BAD_TYPE', 'NOT_EMPTY', 'DUPLICATE', 'CLAIMED', 'NEED_CONTACT', 'NEED_VACANCY', 'ONE_CURRENCY', 'TAKEN', 'OVERLAP', 'NEED_REASON', 'DUP_HARD']
      .find(c => msg.includes(c));
    return new AL.ApiError(code || 'ERROR', msg);
  }
  async function q(promise) { const { data, error } = await promise; if (error) throw err(error); return data; }
  const rpc = (fn, args) => q(sb.rpc(fn, args || {}));

  const api = {
    mode: 'live',
    async init(cfg) {
      sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true } });
      // Одноразовий вхід з QR-коду (?login=…): відкрито на телефоні після сканування
      let tk = null;
      try { const u = new URL(location.href); tk = u.searchParams.get('login'); if (tk) { u.searchParams.delete('login'); history.replaceState(null, '', u); } } catch (e) { /* */ }
      if (tk) {
        await sb.auth.signOut({ scope: 'local' }).catch(() => { });
        const v = await sb.auth.verifyOtp({ token_hash: tk, type: 'magiclink' });
        if (v.error) AL.loginLinkError = true;
      }
      const { data } = await sb.auth.getSession();
      uidCache = data.session ? data.session.user.id : null;
      sb.auth.onAuthStateChange((_e, s) => { uidCache = s ? s.user.id : null; meCache = null; });
    },
    async currentUserId() { return uidCache; },
    async sendCode(email) { const back = location.href.split('#')[0]; await q(sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: back } })); },
    async verifyCode(email, token) {
      const d = await q(sb.auth.verifyOtp({ email, token, type: 'email' }));
      uidCache = d.user ? d.user.id : null;
    },
    async signInPassword(email, password) { const { data: d, error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw new AL.ApiError(/invalid/i.test(error.message) ? 'BAD_LOGIN' : 'ERROR'); uidCache = d.user ? d.user.id : null; },
    // ----- «Увійти як» (лише суперадмін; перевіряє серверна функція impersonate) -----
    async impersonate(email) {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) throw new AL.ApiError('AUTH');
      const r = await sb.functions.invoke('impersonate', { body: { email } });
      if (r.error) { let c = 'ERROR'; try { c = (await r.error.context.json()).error || c; } catch (e) { /* */ } throw new AL.ApiError(c); }
      // токени адміністратора НЕ зберігаються: після «Увійти як» адміністратор входить заново (зі своїм 2FA)
      await sb.auth.signOut({ scope: 'local' }).catch(() => {});
      try { localStorage.setItem('alimat-admin-session', JSON.stringify({ name: (meCache && meCache.full_name) || session.user.email, at: Date.now() })); } catch (e) { /* */ }
      const v = await sb.auth.verifyOtp({ token_hash: r.data.token_hash, type: 'magiclink' });
      if (v.error) { localStorage.removeItem('alimat-admin-session'); throw err(v.error); }
      uidCache = v.data.user ? v.data.user.id : null; meCache = null;
      if (uidCache) { const c = await sb.rpc('claim_prepared_account', { p_lang: 'pl' }); if (c.error) console.warn(c.error); }
    },
    // ----- тестовий режим (до дати в базі; лише test1..test12@alimat-test.pl) -----
    async testInfo() { return rpc('test_mode_info'); },
    async testSwitch(email) {
      const r = await sb.functions.invoke('test-switch', { body: { action: 'switch', email } });
      if (r.error) { let c = 'ERROR'; try { c = (await r.error.context.json()).error || c; } catch (e) { /* */ } throw new AL.ApiError(c); }
      await sb.auth.signOut({ scope: 'local' }).catch(() => {});
      const v = await sb.auth.verifyOtp({ token_hash: r.data.token_hash, type: 'magiclink' });
      if (v.error) throw err(v.error);
      uidCache = v.data.user ? v.data.user.id : null; meCache = null;
    },
    async deviceLoginLink() {
      const r = await sb.functions.invoke('impersonate', { body: { self: true } });
      if (r.error) { let c = 'ERROR'; try { c = (await r.error.context.json()).error || c; } catch (e) { /* */ } throw new AL.ApiError(c); }
      return location.origin + location.pathname + '?login=' + encodeURIComponent(r.data.token_hash);
    },
    impersonating() { try { const s = localStorage.getItem('alimat-admin-session'); return s ? JSON.parse(s) : null; } catch (e) { return null; } },
    async stopImpersonation() {
      await sb.auth.signOut({ scope: 'local' }).catch(() => {});
      localStorage.removeItem('alimat-admin-session');
      uidCache = null; meCache = null;
    },
    async signOut() { await sb.auth.signOut(); uidCache = null; meCache = null; },

    async inviteInfo(code) { return rpc('get_invite_info', { p_code: String(code || '').toUpperCase().trim() }); },
    async register({ code, full_name, phone, lang }) {
      return rpc('register_with_invite', { p_code: String(code).toUpperCase().trim(), p_full_name: full_name, p_phone: phone, p_lang: lang });
    },

    async me() {
      if (!uidCache) return null;
      const rows = await q(sb.from('profiles').select('*').eq('id', uidCache));
      if (!rows.length) return null;
      const sp = await q(sb.from('staff_projects').select('project_id').eq('user_id', uidCache));
      meCache = { ...rows[0], staff_projects: sp.map(x => x.project_id) };
      return meCache;
    },
    async structure() {
      const [projects, departments, groups] = await Promise.all([
        q(sb.from('projects').select('*').order('name')),
        q(sb.from('departments').select('*').order('name')),
        q(sb.from('groups').select('*').order('name'))]);
      return { projects, departments, groups };
    },
    async setLang(lang) { await rpc('set_my_lang', { p_lang: lang }); },

    async announcements() {
      const [list, reads] = await Promise.all([
        q(sb.from('announcements').select('*').order('created_at', { ascending: false }).limit(200)),
        q(sb.from('announcement_reads').select('announcement_id').eq('user_id', uidCache))]);
      const r = new Set(reads.map(x => x.announcement_id));
      return list.map(a => ({ ...a, read: r.has(a.id) }));
    },
    async markRead(id) { await rpc('mark_read', { p_id: id }); },
    async announcementStats() {
      const rows = await rpc('announcement_stats');
      const out = {}; (rows || []).forEach(x => { out[x.announcement_id] = { reads: Number(x.reads), audience: Number(x.audience) }; });
      return out;
    },
    async createAnnouncement(o) {
      await rpc('create_announcement', { p_scope: o.scope, p_project: o.project_id || null, p_department: o.department_id || null, p_group: o.group_id || null, p_title: o.title, p_body: o.body });
    },

    async polls() {
      const [list, voted] = await Promise.all([
        q(sb.from('polls').select('*').order('created_at', { ascending: false }).limit(100)),
        q(sb.from('poll_voters').select('poll_id').eq('user_id', uidCache))]);
      const v = new Set(voted.map(x => x.poll_id));
      return list.map(p => ({ ...p, voted: v.has(p.id) }));
    },
    async vote(id, idx) { await rpc('vote', { p_poll: id, p_option: idx }); },
    async pollResults(id) { return rpc('poll_results', { p_poll: id }); },
    async createPoll(o) {
      await rpc('create_poll', { p_scope: o.scope, p_project: o.project_id || null, p_department: o.department_id || null, p_group: o.group_id || null, p_question: o.question, p_options: o.options, p_anonymous: !!o.anonymous });
    },

    async tasks() { return q(sb.from('tasks').select('*').order('created_at', { ascending: false }).limit(200)); },
    async createTask(o) { await rpc('create_task', { p_assignee: o.assignee_id, p_title: o.title, p_body: o.body || '', p_due: o.due_date || null }); },
    async completeTask(id) { await rpc('complete_task', { p_task: id }); },

    async requests() {
      const [list, owned] = await Promise.all([
        q(sb.from('requests').select('*').order('created_at', { ascending: false }).limit(500)),
        q(sb.from('request_owners').select('request_id').eq('user_id', uidCache))]);
      const own = new Set(owned.map(x => x.request_id));
      const all = list.map(r => ({ ...r, is_owner: own.has(r.id) }));
      return { mine: all.filter(r => r.is_owner), visible: all.filter(r => !r.is_owner) };
    },
    async nextAllowedAt() { const d = await rpc('next_request_allowed_at'); return d ? new Date(d) : null; },
    async createRequest(o) {
      return rpc('create_request', { p_category: o.category, p_target: o.complaint_target || null, p_anonymous: !!o.anonymous, p_from: o.date_from || null, p_to: o.date_to || null, p_body: o.body });
    },
    async requestDetail(id) {
      const [rows, messages, owned] = await Promise.all([
        q(sb.from('requests').select('*').eq('id', id)),
        q(sb.from('request_messages').select('*').eq('request_id', id).order('created_at')),
        q(sb.from('request_owners').select('request_id').eq('request_id', id))]);
      if (!rows.length) throw new AL.ApiError('FORBIDDEN');
      return { request: { ...rows[0], is_owner: owned.length > 0 }, messages };
    },
    async addMessage(id, body) { await rpc('add_request_message', { p_request: id, p_body: body }); },
    async setStatus(id, status) { await rpc('set_request_status', { p_request: id, p_status: status }); },

    async onboarding() { return q(sb.from('onboarding').select('*')); },
    async saveOnboarding(o) {
      await rpc('save_onboarding', { p_project: o.project_id, p_department: o.department_id || null, p_first_day: o.first_day || null, p_start_time: o.start_time, p_place: o.place, p_instructions: o.instructions, p_contact: o.contact });
    },

    async users() {
      const [list, sp] = await Promise.all([
        q(sb.from('profiles').select('*').order('full_name')),
        AL.isGlobal(meCache) ? q(sb.from('staff_projects').select('*')) : Promise.resolve([])]);
      return list.map(u => ({ ...u, staff_projects: sp.filter(x => x.user_id === u.id).map(x => x.project_id) }));
    },
    async updateUser(id, o) {
      await rpc('update_user', { p_user: id, p_role: o.role, p_project: o.project_id || null, p_department: o.department_id || null, p_group: o.group_id || null, p_position: o.position || null, p_status: o.status });
    },
    async blockUser(id, level, until, reason) { await rpc('block_user', { p_user: id, p_level: level, p_until: until, p_reason: reason }); },
    async dismissUser(id, reason) { await rpc('dismiss_user', { p_user: id, p_reason: reason }); },

    async invites() { return q(sb.from('invites').select('*').order('created_at', { ascending: false })); },
    async createInvite(o) {
      return rpc('create_invite', { p_project: o.project_id, p_department: o.department_id || null, p_group: o.group_id || null, p_role: o.role, p_position: o.position || null, p_newcomer: !!o.newcomer, p_max_uses: o.max_uses || 500, p_days: o.days || null, p_function: o.work_function || null });
    },
    async createProject(name) { return rpc('create_project', { p_name: name }); },
    async createDepartment(pid, name) { return rpc('create_department', { p_project: pid, p_name: name }); },
    async createGroup(did, name) { return rpc('create_group', { p_department: did, p_name: name }); },

    async analytics(pid) { return rpc('analytics', { p_project: pid || null }); },
    async setUserFunction(id, fn) { await rpc('set_user_function', { p_user: id, p_function: fn || null }); },

    // ----- «Важливе»: пам'ятки -----
    async guides(lang) { return rpc('list_guides', { p_lang: lang }); },
    async guide(id, lang) { return rpc('get_guide', { p_id: id, p_lang: lang }); },
    async ackGuide(id) { await rpc('ack_guide', { p_id: id }); },
    async saveGuide(o) {
      return rpc('save_guide', { p_id: o.id || null, p_title: o.title, p_summary: o.summary || null, p_body: o.body_md || '', p_require_ack: !!o.require_ack, p_published: !!o.published, p_new_version: !!o.new_version, p_sort: o.sort || 100 });
    },
    async saveGuideTranslation(id, lang, o) { await rpc('save_guide_translation', { p_guide: id, p_lang: lang, p_title: o.title, p_summary: o.summary || null, p_body: o.body_md || '' }); },
    async deleteGuide(id) { await rpc('delete_guide', { p_id: id }); },
    async guideReport(id) { return rpc('guide_ack_report', { p_id: id }); },

    // ----- доступи -----
    async grants(type, id) { return rpc('object_grants', { p_type: type, p_id: id }); },
    async grant(type, id, subjectType, subject, canEdit) { return rpc('grant_access', { p_type: type, p_id: id, p_subject_type: subjectType, p_subject: subject || '', p_can_edit: !!canEdit }); },
    async findPeople(type, id, q) { return rpc('find_people', { p_type: type, p_id: id, p_query: q }); },
    async revoke(grantId) { await rpc('revoke_access', { p_grant: grantId }); },

    // ----- «Документи» -----
    async folders() { return rpc('list_folders'); },
    async createFolder(parent, name, description) { return rpc('create_folder', { p_parent: parent || null, p_name: name, p_description: description || null }); },
    async deleteFolder(id) { await rpc('delete_folder', { p_id: id }); },
    async documents(folder, owner) { return rpc('list_documents', { p_folder: folder || null, p_owner: owner || null }); },
    async expiring(days) { return rpc('expiring_documents', { p_days: days }); },
    async uploadDocument(o, file) {
      const r = await rpc('begin_upload', { p_folder: o.folder_id || null, p_owner: o.owner_id || null, p_title: o.title, p_doc_type: o.doc_type, p_file_name: file.name, p_mime: file.type || null, p_size: file.size, p_valid_until: o.valid_until || null, p_note: o.note || null });
      const up = await sb.storage.from('documents').upload(r.path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (up.error) throw err(up.error);
      await rpc('finish_upload', { p_id: r.id });
    },
    async openDocument(id) {
      const path = await rpc('open_document', { p_id: id });
      const { data, error } = await sb.storage.from('documents').createSignedUrl(path, 60);
      if (error) throw err(error);
      return data.signedUrl;
    },
    async deleteDocument(id) {
      const path = await rpc('delete_document', { p_id: id });
      await sb.storage.from('documents').remove([path]);
    },
    async documentLog(id) { return rpc('document_log', { p_id: id }); },

    async claimAccount(lang) { return rpc('claim_prepared_account', { p_lang: lang }); },
    async preparedAccounts() { return rpc('list_prepared_accounts'); },
    async savePrepared(o) { return rpc('save_prepared_account', { p_id: o.id || null, p_full_name: o.full_name, p_phone: o.phone, p_emails: o.emails, p_role: o.role, p_function: o.work_function, p_position: o.position || null, p_project: o.project_id, p_projects: o.staff_projects || [] }); },
    async deletePrepared(id) { await rpc('delete_prepared_account', { p_id: id }); },
    async setStaffProjects(id, ids) { await rpc('set_staff_projects', { p_user: id, p_projects: ids }); },
    async myCoordinators() { return rpc('my_coordinators'); },
    async audit() { return q(sb.from('audit_log').select('*').order('id', { ascending: false }).limit(300)); },

    // ----- v2: структура, комунікати, RODO, колишні працівники, аналітика запрошень -----
    async structure2() {
      const [projects, departments, groups, divisions] = await Promise.all([
        q(sb.from('projects').select('*').order('name')),
        q(sb.from('departments').select('*').order('sort').order('name')),
        q(sb.from('groups').select('*').order('sort').order('name')),
        q(sb.from('divisions').select('*').order('sort'))]);
      return { projects, departments, groups, divisions };
    },
    async saveDepartment(o) { return rpc('save_department', { p_id: o.id || null, p_project: o.project_id || null, p_name: o.name, p_manager: o.manager_id || null, p_division: o.division_id || null, p_sort: o.sort == null ? null : Number(o.sort) }); },
    async saveGroup(o) { return rpc('save_group', { p_id: o.id || null, p_department: o.department_id || null, p_parent: o.parent_id || null, p_name: o.name, p_kind: o.kind, p_schedule: o.schedule || null, p_leader: o.leader_id || null, p_sort: o.sort == null ? null : Number(o.sort) }); },
    async deleteUnit(type, id) { await rpc('delete_unit', { p_type: type, p_id: id }); },
    async saveProjectMeta(o) { await rpc('save_project_meta', { p_project: o.id, p_name: o.name || null, p_kind: o.kind || null, p_division: o.division_id || null, p_manager: o.manager_id || null }); },
    async assignPlace(id, o) { await rpc('assign_place', { p_user: id, p_department: o.department_id || null, p_group: o.group_id || null, p_position: o.position || null, p_employee_no: o.employee_no || null }); },
    async importRoster(pid, rows, dry) { return rpc('import_roster', { p_project: pid, p_rows: rows, p_dry_run: !!dry }); },
    async inviteStats(pid) { return rpc('invite_stats', { p_project: pid || null }); },

    async announcements2() {
      const [list, reads, acks] = await Promise.all([
        q(sb.from('announcements').select('*').order('created_at', { ascending: false }).limit(400)),
        q(sb.from('announcement_reads').select('announcement_id').eq('user_id', uidCache)),
        q(sb.from('announcement_acks').select('announcement_id, acked_at').eq('user_id', uidCache)).catch(e => { console.warn(e); return []; })]);
      const r = new Set(reads.map(x => x.announcement_id)), k = {};
      acks.forEach(x => { k[x.announcement_id] = x.acked_at; });
      return list.map(a => ({ ...a, read: r.has(a.id), acked_at: k[a.id] || null }));
    },
    async announcementStats2() {
      const rows = await rpc('announcement_stats2');
      const out = {}; (rows || []).forEach(x => { out[x.announcement_id] = { reads: Number(x.reads), audience: Number(x.audience), acks: Number(x.acks) }; });
      return out;
    },
    async createAnnouncement2(o) { return rpc('create_announcement2', { p_targets: o.targets, p_title: o.title, p_body: o.body, p_kind: o.kind, p_require_ack: !!o.require_ack, p_pin_days: o.pin_days || 0 }); },
    async ackAnnouncement(id) { await rpc('ack_announcement', { p_id: id }); },
    async announcementReport(id) { return rpc('announcement_report', { p_id: id }); },
    async remindAnnouncement(id) { await rpc('remind_announcement', { p_id: id }); },
    async myAcks(uid) { return rpc('my_acks', { p_user: uid || null }); },

    async consentTexts(lang) { return rpc('consent_texts', { p_lang: lang }); },
    async setConsent(kind, granted) { return rpc('set_consent', { p_kind: kind, p_granted: !!granted }); },
    async saveConsentDoc(o) { return rpc('save_consent_doc', { p_kind: o.kind, p_lang: o.lang, p_title: o.title, p_body: o.body, p_new_version: !!o.new_version }); },
    async createPoll2(o) { return rpc('create_poll2', { p_scope: o.scope, p_project: o.project_id || null, p_department: o.department_id || null, p_group: o.group_id || null, p_title: o.title, p_questions: o.questions, p_anonymous: !!o.anonymous }); },
    async vote2(id, answers) { await rpc('vote2', { p_poll: id, p_answers: answers }); },
    async translate(type, id) {
      const r = await sb.functions.invoke('translate', { body: { type, id } });
      if (r.error) throw err(r.error);
      return r.data || {};
    },
    async housingOverview(pid) { return rpc('housing_overview', { p_project: pid }); },
    async personHousing(uid) { return rpc('person_housing', { p_user: uid || null }); },
    async saveHostel(o) { return rpc('save_hostel2', { p_price: o.price_bed === '' || o.price_bed == null ? null : Number(o.price_bed), p_price_unit: o.price_unit || 'month', p_id: o.id || null, p_name: o.name, p_address: o.address, p_lat: o.lat ?? null, p_lng: o.lng ?? null, p_project_ids: o.project_ids, p_contact: o.contact || null, p_note: o.note || null, p_active: o.active !== false }); },
    async saveRoom(o) { return rpc('save_room', { p_id: o.id || null, p_hostel: o.hostel_id || null, p_name: o.name, p_beds: Number(o.beds), p_sort: o.sort == null ? null : Number(o.sort), p_active: o.active !== false }); },
    async setResidence(o) { return rpc('set_residence', { p_user: o.user_id, p_hostel: o.hostel_id || null, p_room: o.room_id || null, p_address: o.address || null, p_lat: o.lat ?? null, p_lng: o.lng ?? null, p_from: o.date_from || null, p_to: o.date_to || null, p_note: o.note || null }); },
    async endResidence(id, to, cancel) { await rpc('end_residence', { p_id: id, p_to: to || null, p_cancel: !!cancel }); },
    async saveStop(o) { return rpc('save_stop', { p_id: o.id || null, p_project: o.project_id || null, p_name: o.name, p_address: o.address || null, p_lat: o.lat ?? null, p_lng: o.lng ?? null, p_departures: o.departures || [], p_note: o.note || null, p_sort: o.sort == null ? null : Number(o.sort), p_active: o.active !== false }); },
    async transportOverview(pid) { return rpc('transport_overview', { p_project: pid }); },
    async myTransport() { return rpc('my_transport'); },
    async saveRoute(o) { return rpc('save_route', { p_id: o.id || null, p_project: o.project_id || null, p_name: o.name, p_vehicle: o.vehicle || null, p_driver: o.driver_id || null, p_dest_name: o.dest_name || null, p_dest_address: o.dest_address || null, p_dest_lat: o.dest_lat ?? null, p_dest_lng: o.dest_lng ?? null, p_dest_offset: Number(o.dest_offset) || 0, p_stops: o.stops || [], p_runs: o.runs || [], p_note: o.note || null, p_active: o.active !== false }); },
    async personCard(id) { return rpc('person_card', { p_person: id }); },
    // ----- табель і зарплати -----
    async timesheetDay(pid, did, gid, date) { return rpc('timesheet_day', { p_project: pid, p_department: did, p_group: gid, p_date: date }); },
    async saveHours(date, rows) { return rpc('save_hours', { p_date: date, p_rows: rows }); },
    async savePiece(o) { return rpc('save_piece', { p_piece: o.id || null, p_date: o.date, p_project: o.project_id, p_department: o.department_id || null, p_group: o.group_id || null, p_kg: Number(o.kg), p_price: Number(o.price), p_note: o.note || null, p_rows: o.rows }); },
    async voidPiece(id) { await rpc('void_piece', { p_piece: id }); },
    async approveHours(ids) { return rpc('approve_hours', { p_ids: ids }); },
    async unapproveHours(ids) { return rpc('unapprove_hours', { p_ids: ids }); },
    async hoursList(pid, from, to) { return rpc('hours_list', { p_project: pid, p_from: from, p_to: to }); },
    async payStatement(uid, month) { return rpc('pay_statement', { p_user: uid, p_month: month }); },
    async payOverview(pid, month) { return rpc('pay_overview', { p_project: pid, p_month: month }); },
    async setPayRate(uid, rate, from, note) { await rpc('set_pay_rate', { p_user: uid, p_rate: Number(rate), p_from: from, p_note: note || null }); },
    async addPayItem(uid, kind, amount, date, reason) { return rpc('add_pay_item', { p_user: uid, p_kind: kind, p_amount: Number(amount), p_date: date, p_reason: reason || null }); },
    async cancelPayItem(id) { await rpc('cancel_pay_item', { p_id: id }); },
    async setPayFixed(uid, kind, amount, from, note) { await rpc('set_pay_fixed', { p_user: uid, p_kind: kind, p_amount: Number(amount), p_from: from, p_note: note || null }); },
    async addPayout(uid, period, amount, paidOn, method, kind, note) { return rpc('add_payout', { p_user: uid, p_period: period, p_amount: Number(amount), p_paid_on: paidOn, p_method: method, p_kind: kind, p_note: note || null }); },
    async cancelPayout(id) { await rpc('cancel_payout', { p_id: id }); },
    async setPayVisible(ids, on) { return rpc('set_pay_visible', { p_users: ids, p_on: !!on }); },
    // ----- 2FA (TOTP) і безпека -----
    async mfaState() {
      const a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      const f = await sb.auth.mfa.listFactors();
      const totp = ((f.data && f.data.totp) || []).filter(x => x.status === 'verified');
      return { level: a.data && a.data.currentLevel, next: a.data && a.data.nextLevel, factor: totp[0] || null };
    },
    async mfaEnroll() {
      const f = await sb.auth.mfa.listFactors();
      for (const x of ((f.data && f.data.all) || []).filter(x => x.factor_type === 'totp' && x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: x.id }).catch(() => {});
      const r = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'ALIMAT Connect ' + new Date().toISOString().slice(0, 10) });
      if (r.error) throw err(r.error);
      return { id: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret };
    },
    async mfaVerify(factorId, code) {
      const r = await sb.auth.mfa.challengeAndVerify({ factorId, code: String(code).replace(/\D/g, '') });
      if (r.error) throw new AL.ApiError(/invalid|expired/i.test(r.error.message) ? 'MFA_BAD_CODE' : 'ERROR', r.error.message);
      await sb.auth.refreshSession().catch(() => {});
      meCache = null;
      return true;
    },
    async touchSession() { return rpc('touch_session'); },
    // ----- kadry: kolumny płacowe, umowy, L4 i urlop -----
    async compList(pid) { return rpc('comp_list', { p_project: pid || null }); },
    async compSave(p) { return rpc('comp_save', { p }); },
    async compCopy(id, pid) { return rpc('comp_copy_to_project', { p_id: id, p_project: pid }); },
    async compAdmins() { return rpc('comp_admins'); },
    async compAdminSet(uid, on) { return rpc('comp_admin_set', { p_user: uid, p_on: !!on }); },
    async compGrid(pid, month) { return rpc('comp_grid', { p_project: pid, p_month: month }); },
    async compPreview(o) { return rpc('comp_preview', { p_user: o.user_id, p_component: o.component_id, p_from: o.date_from || null, p_to: o.date_to || null, p_qty: o.qty === '' || o.qty == null ? null : Number(o.qty), p_month: o.month || null }); },
    async compEntrySave(p) { return rpc('comp_entry_save', { p }); },
    async compEntryCancel(id, reason) { return rpc('comp_entry_cancel', { p_id: id, p_reason: reason }); },
    async contractSet(uid, kind, hpd, from, note) { return rpc('contract_set', { p_user: uid, p_kind: kind, p_hpd: Number(hpd) || 8, p_from: from, p_note: note || null }); },
    async contractHistory(uid) { return rpc('contract_history', { p_user: uid }); },
    // ----- dział rekrutacji -----
    async recruitMe() { return rpc('recruit_me'); },
    async recruitPerms() { return rpc('recruit_perms_list'); },
    async recruitPermSet(uid, edit, head) { return rpc('recruit_perm_set', { p_user: uid, p_edit: !!edit, p_head: !!head }); },
    async candidateCheck(p) { return rpc('candidate_check', { p }); },
    async candidateReview(id, ok, note) { return rpc('candidate_review', { p_id: id, p_approve: !!ok, p_note: note || null }); },
    async refLink(vid) { return rpc('ref_link_get', { p_vacancy: vid }); },
    async applicationDecide(id, action, note) { return rpc('application_decide', { p_id: id, p_action: action, p_note: note || null }); },
    async applicationsCount() { return rpc('applications_count'); },
    async applyInfo(code) { return rpc('apply_info', { p_code: code }); },
    async applyPublic(code, p) { return rpc('apply_public', { p_code: code, p }); },
    // ----- partnerzy (pośrednicy) -----
    async partnerMe() { return rpc('partner_me'); },
    async partnerList() { return rpc('partner_list'); },
    async partnerGet(id) { return rpc('partner_get', { p_id: id }); },
    async partnerSave(p) { return rpc('partner_save', { p }); },
    async partnerRateSave(r) { return rpc('partner_rate_save', { p_partner: r.partner_id, p_project: r.project_id || null, p_kind: r.kind, p_amount: Number(r.amount), p_currency: r.currency, p_days: Number(r.days) || 30, p_from: r.from || null }); },
    async partnerRateEnd(id, to) { return rpc('partner_rate_end', { p_id: id, p_to: to || null }); },
    async partnerInvite(id) { return rpc('partner_invite', { p_partner: id }); },
    async partnerUserSet(pid, uid, on) { return rpc('partner_user_set', { p_partner: pid, p_user: uid, p_active: on }); },
    async partnerFinAccess(uid, on) { return rpc('partner_fin_access', { p_user: uid, p_on: on }); },
    async vacancyList() { return rpc('vacancy_list'); },
    async vacancySave(p) { return rpc('vacancy_save', { p }); },
    async vacancyStats() { return rpc('vacancy_stats'); },
    async pledgeSave(vac, horizon, people, note) { return rpc('pledge_save', { p_vacancy: vac, p_horizon: horizon, p_people: Number(people) || 0, p_note: note || null }); },
    async candidateAdd(p) { return rpc('candidate_add', { p }); },
    async candidateList(partner, status) { return rpc('candidate_list', { p_partner: partner || null, p_status: status || null }); },
    async candidateUpdate(p) { return rpc('candidate_update', { p }); },
    async candidateStatus(id, status, project, date, note) { return rpc('candidate_set_status', { p_id: id, p_status: status, p_project: project || null, p_date: date || null, p_note: note || null }); },
    async candidateLink(id, profile) { return rpc('candidate_link_profile', { p_id: id, p_profile: profile || null }); },
    async candidateHistory(id) { return rpc('candidate_history_list', { p_id: id }); },
    async partnerFinance(id) { return rpc('partner_finance', { p_partner: id || null }); },
    async partnerPay(pid, ids, paidOn, invoice, note) { return rpc('partner_payment_create', { p_partner: pid, p_accruals: ids, p_paid_on: paidOn, p_invoice: invoice || null, p_note: note || null }); },
    async partnerPayRespond(id, ok, note) { return rpc('partner_payment_respond', { p_id: id, p_ok: ok, p_note: note || null }); },
    async partnerPayResend(id, note) { return rpc('partner_payment_resend', { p_id: id, p_note: note || null }); },
    async logExport(what, rows) { const ok = await rpc('export_check', { p_what: what, p_rows: rows || 0 }); if (!ok) throw new AL.ApiError('EXPORT_LIMIT'); },
    async securityEvents(days) { return rpc('security_events_list', { p_days: days || 30 }); },
    async securitySeen() { await rpc('security_events_seen'); },
    async securityUnseen() { return rpc('security_unseen'); },
    // ----- Koszty -----
    async costMe() { return rpc('cost_me'); },
    async costCategories() { return rpc('cost_categories_list'); },
    async costSummary(uid, from, to) { return rpc('cost_summary', { p_user: uid, p_from: from, p_to: to }); },
    async costList(uid, from, to, f) { f = f || {}; const r = await rpc('cost_list', { p_user: uid, p_from: from, p_to: to, p_kind: f.kind || null, p_category: f.category || null, p_status: f.status || null }); if (r && !Array.isArray(r) && r.error) throw new AL.ApiError(r.error); return r; },
    async costSaveExpense(o) { return rpc('cost_save_expense', { p_id: o.id || null, p_user: o.user_id || null, p_date: o.date, p_currency: o.currency, p_net: o.net === '' || o.net == null ? null : Number(o.net), p_vat: o.vat || null, p_gross: Number(o.gross), p_method: o.method, p_category: o.category_id, p_project: o.project_id || null, p_invoice: o.invoice_no || null, p_description: o.description || null }); },
    async costAddTopup(o) { return rpc('cost_add_topup', { p_user: o.user_id, p_date: o.date, p_currency: o.currency, p_amount: Number(o.amount), p_given_by: o.given_by, p_method: o.method || null, p_description: o.description || null }); },
    async costSetStatus(id, status, reason, version) { await rpc('cost_set_status2', { p_id: id, p_status: status, p_reason: reason || null, p_version: version }); },
    async costHistory(id) { return rpc('cost_entry_history', { p_id: id }); },
    async costOverview(from, to) { return rpc('cost_overview', { p_from: from, p_to: to }); },
    async costExport(uid, from, to) { const r = await rpc('cost_export', { p_user: uid || null, p_from: from, p_to: to }); if (r && !Array.isArray(r) && r.error) throw new AL.ApiError(r.error); return r; },
    async costAdminList() { return rpc('cost_admin_list'); },
    async costAdminSetAccount(uid, enabled, note) { await rpc('cost_admin_set_account', { p_user: uid, p_enabled: !!enabled, p_note: note || null }); },
    async costAdminSetSupervisor(uid, scope, manage, active, people) { await rpc('cost_admin_set_supervisor', { p_user: uid, p_scope: scope, p_can_manage: !!manage, p_active: !!active, p_people: people || [] }); },
    async costAdminSaveCategory(o) { return rpc('cost_admin_save_category', { p_id: o.id || null, p_pl: o.pl, p_uk: o.uk || null, p_en: o.en || null, p_active: o.active !== false }); },
    async costUpload(entryId, file) {
      const fd = new FormData(); fd.append('entry_id', entryId); fd.append('file', file, file.name);
      const r = await sb.functions.invoke('cost-files', { body: fd });
      if (r.error) { let c = 'ERROR'; try { c = (await r.error.context.json()).error || c; } catch (e) { /* */ } throw new AL.ApiError(c); }
      return r.data.id;
    },
    async costFile(fileId, action) {
      const r = await sb.functions.invoke('cost-files', { body: { action: action || 'open', file_id: fileId } });
      if (r.error) { let c = 'ERROR'; try { c = (await r.error.context.json()).error || c; } catch (e) { /* */ } throw new AL.ApiError(c); }
      return r.data;
    },
    async personsList(pid) { return rpc('persons_list', { p_project: pid }); },
    async personForProfile(uid) { return rpc('person_for_profile', { p_user: uid }); },
    async savePerson(o) { return rpc('save_person', { p_id: o.id || null, p_first: o.first_name, p_last: o.last_name || '', p_gender: o.gender || null, p_nationality: o.nationality || null, p_phone: o.phone || null, p_email: o.email || null, p_project: o.project_id, p_position: o.position || null, p_employee_no: o.employee_no || null, p_partner: o.partner_id || null, p_note: o.note || null }); },
    async setStay(o) { return rpc('set_stay2', { p_price: o.price === '' || o.price == null ? null : Number(o.price), p_price_unit: o.price_unit || null, p_person: o.person_id, p_hostel: o.hostel_id || null, p_room: o.room_id || null, p_address: o.address || null, p_lat: o.lat ?? null, p_lng: o.lng ?? null, p_from: o.date_from || null, p_to: o.date_to || null, p_note: o.note || null }); },
    async endStay(id, to, cancel) { await rpc('end_stay', { p_id: id, p_to: to || null, p_cancel: !!cancel }); },
    async setStayPrice(id, price, unit) { await rpc('set_stay_price', { p_stay: id, p_price: price === '' || price == null ? null : Number(price), p_price_unit: unit || 'month' }); },
    async addHousingNote(o) { return rpc('add_housing_note', { p_person: o.person_id || null, p_hostel: o.hostel_id || null, p_kind: o.kind, p_body: o.body }); },
    async housingNotes(o) { return rpc('housing_notes_list', { p_person: o.person_id || null, p_hostel: o.hostel_id || null }); },
    async setPersonStop(pid, sid) { await rpc('set_person_stop', { p_person: pid, p_stop: sid || null }); },
    async setUserStop(uid, sid) { await rpc('set_user_stop', { p_user: uid, p_stop: sid || null }); },
    async consentDocs() { return q(sb.from('consent_docs').select('*').order('kind').order('version', { ascending: false }).order('lang')); },
    async consentReport(pid) { return rpc('consent_report', { p_project: pid || null }); },
    async dismissEmployee(id, reason) { return rpc('dismiss_employee', { p_user: id, p_reason: reason }); },
    async rehire(id, o) { await rpc('rehire_user', { p_user: id, p_project: o.project_id, p_department: o.department_id || null, p_group: o.group_id || null, p_position: o.position || null }); },
  };
  AL.liveApi = api;
})();
