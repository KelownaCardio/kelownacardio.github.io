// ═══════════════════════════════════════════════════════════════════
// v5.55 (2026-11-16, Kathryn): IDLE BACKOFF — after 15 min with no tap /
//   key / scroll the poll drops from 60 s to 10 min, delta only (no 10-min
//   full pull); the first input back syncs at once. For computers left on
//   with the app in front. Frozen-request fix is in 03_state.js.
// v5.12 (2026-09-02): PHYSICIAN REVIEW MODE — plumbing that lets
// 15_review.js run on top of the normal boot.
//   • window.REVIEW_TOKEN — from ?review=<token>. Truthy = review mode.
//   • window._kghReady    — a promise resolved AFTER the first
//     syncFromSheets (or its failure). init() returns no promise and
//     st.loaded is set BEFORE sync, so nothing else can be awaited.
//   • window._reviewEditing — the 30s/5-min sync guard honours it, so a
//     doctor retyping times on the review page is never clobbered.
//   • In review mode the doctor-picker (_forceSignIn) is NOT forced:
//     15_review.js sets st.doc IN MEMORY from the token's doctor and never
//     writes kgh5:doc, so a shared hospital PC's own sign-in is untouched.
// ═══════════════════════════════════════════════════════════════════
window.REVIEW_TOKEN = (function(){
  try { return new URLSearchParams(location.search).get('review') || ''; } catch (e) { return ''; }
})();
function isReviewMode() { return !!window.REVIEW_TOKEN; }
window._reviewEditing = false;
window._kghReady = new Promise(function(resolve){ window._kghReadyResolve = resolve; });

// 14_init.js — App init, navigation, fee codes, doctor modal,
//              and all utility/helper functions
// v5.31 (2026-09-24): mandatory-update reload gate also waits while the
//              new one-at-a-time write queue (03_state.js) is non-empty.
// ═══════════════════════════════════════════════════════

// ── Init ──────────────────────────────────────────────
// ── App-password gate ──────────
function _getStoredAppPw() {
  try { return localStorage.getItem(APP_PW_LS_KEY) || ''; } catch (e) { return ''; }
}
function ensureAppPassword() {
  if (_getStoredAppPw()) { SHARED_KEY = _getStoredAppPw(); return Promise.resolve(); }
  return promptAppPassword('This is a new device — you need to authorize it to access patient data.');
}
var _appPwResolve = null;
var _appPwOpen    = false;   // v4.70: re-entrancy guard (see below)
function promptAppPassword(msg) {
  // v4.70: if a prompt is already up, do NOT open a second one — the old code
  // overwrote _appPwResolve, orphaning the first promise so its caller (a queued
  // sync) never resumed.
  if (_appPwOpen) return new Promise(function() {});   // never resolves; the open prompt owns the flow
  return new Promise(function(resolve) {
    _appPwOpen = true;
    _appPwResolve = resolve;
    var sub = document.getElementById('apppw-sub');
    if (sub && msg) sub.textContent = msg;
    var err = document.getElementById('apppw-err');
    if (err) { err.style.display = 'none'; err.textContent = ''; }
    var inp = document.getElementById('apppw-input');
    if (inp) inp.value = '';
    var ov = document.getElementById('apppw-modal');
    if (ov) ov.classList.add('on');
    if (inp) setTimeout(function(){ try { inp.focus(); } catch(e){} }, 60);
  });
}

// v4.70: VERIFY BEFORE STORING. The old version wrote whatever was typed straight
// into localStorage and closed the modal — a typo'd password was persisted, every
// subsequent request came back unauthorized, and the app went back to pulsing with
// no error shown. Now the password is checked against the server (ping is behind
// the same key gate as every other action) and only stored if it is accepted.
async function submitAppPassword() {
  var inp = document.getElementById('apppw-input');
  var err = document.getElementById('apppw-err');
  var btn = document.getElementById('apppw-btn');
  var val = inp ? (inp.value || '').trim() : '';
  var showErr = function(m) { if (err) { err.textContent = m; err.style.display = 'block'; } };

  if (!val) { showErr('Enter the app password to continue.'); return; }

  if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
  var verdict = 'network';   // 'ok' | 'rejected' | 'network'
  // v5.04: clear it. A stale code from an earlier attempt would otherwise
  // caption THIS attempt — e.g. still saying "you're offline" on a retry
  // that actually got an HTTP 503. That is the same wrong-cause advice
  // this change exists to remove.
  window._signinFailCode = '';
  try {
    var r = await fetch(SHEETS_URL + '?action=ping&key=' + encodeURIComponent(val) + '&_t=' + Date.now(),
                        { cache: 'no-store', credentials: 'omit', redirect: 'follow' });
    if (r.ok) {
      var d = await r.json();
      verdict = (d && d.ok) ? 'ok' : (d && d.error === 'unauthorized' ? 'rejected' : 'network');
    } else {
      // Apps Script returning 5xx/429 does NOT throw, so this path produced
      // verdict='network' with nothing logged and no cause recorded.
      window._signinFailCode = 'http_' + r.status;
      netlogRecord('init', { action: 'ping', checkpoint: 'signin-probe',
        code: window._signinFailCode, errMsg: 'HTTP ' + r.status + ' ' + (r.statusText || ''),
        httpStatus: r.status, attempt: 1, recovered: false });
    }
  } catch (e) {
    verdict = 'network';
    // v5.04: a doctor who cannot get PAST sign-in never reaches a sync, so
    // nothing downstream would ever record this. Logged here; it flushes
    // as soon as they do get in.
    window._signinFailCode = netlogClassify(e, null);
    netlogRecord('init', { action: 'ping', checkpoint: 'signin-probe',
      code: window._signinFailCode, errName: String(e && e.name || ''),
      errMsg: String(e && e.message || e), attempt: 1, recovered: false });
  }
  if (btn) { btn.disabled = false; btn.textContent = 'Connect'; }

  if (verdict === 'rejected') {
    showErr('That password was not accepted. Check it and try again.');
    return;                                  // modal stays open; stored password untouched
  }
  if (verdict === 'network') {
    // v5.04: name the actual cause instead of the generic line.
    showErr("Couldn't reach the server — " + netlogExplain(window._signinFailCode || '') +
            ". If it keeps happening, sign in later and the app will report it automatically.");
    return;
  }

  // Verified.
  try { localStorage.setItem(APP_PW_LS_KEY, val); } catch (e) {}
  SHARED_KEY = val;
  resetUnauthCount();
  var ov = document.getElementById('apppw-modal');
  if (ov) ov.classList.remove('on');
  _appPwOpen = false;
  // v5.08: the ping response now says which role this password grants —
  // 'md' (default, unchanged) or 'resident'. Residents get a fixed generic
  // identity and skip the doctor picker entirely; there's no per-resident
  // password, so there's nothing to pick (Kathryn 2026-08-24: generic
  // shared login).
  st.role = (d && d.role) || 'md';
  sv('role', st.role);
  if (isResident()) {
    st.doc = { alias: 'Resident', num: '', name: 'Resident' };
    sv('doc', st.doc);
    applyResidentChrome();
  } else if (!st.doc && !isReviewMode()) {
    // v4.94: authorising the device is HALF the login. The password says "this
    // device may see patient data"; it does not say who is billing. Chain the
    // doctor picker straight onto it so "log in on a random PC" is one flow that
    // always ends with a name selected. (Kathryn 2026-08-11.)
    // v5.12: not in review mode — the token names the doctor, and the
    // picker would write kgh5:doc for whoever uses this PC next.
    _forceSignIn();
  }
  var res = _appPwResolve; _appPwResolve = null;
  if (res) res();
}

// ── Unauthorized handling ────────────────────────────────────────────
// v4.66 treated 2 consecutive 'unauthorized' responses as a real rejection and
// DELETED the stored password. v4.70 changes both halves of that:
//
//   • It never deletes. Deleting bought nothing — the prompt overwrites the
//     credential on success anyway — but it guaranteed a locked-out device if the
//     prompt was missed or dismissed, with the dot pulsing amber and no way back.
//     (This is what happened on 2026-07-13: an Apps Script version switch during
//     deploy returned unauthorized twice in a row, the valid password was wiped,
//     and the app sat on a prompt behind a pulsing amber dot.)
//   • 3 strikes, not 2, with a backoff between them — a redeploy blip is over in
//     a couple of seconds, so give it those seconds before bothering the doctor.
//
// The stored password is only ever REPLACED, by submitAppPassword, and only after
// the server has confirmed the new one.
var _unauthCount = 0;
var UNAUTH_STRIKES = 3;
function resetUnauthCount() { _unauthCount = 0; }
function handleUnauthorized() {
  _unauthCount++;
  if (_unauthCount < UNAUTH_STRIKES) {
    // Probably transient (flaky hospital wifi, or a backend deploy swapping
    // versions mid-request). Keep the credential, wait, let the caller retry.
    var backoffMs = _unauthCount * 1500;   // 1.5s, then 3s
    return new Promise(function(resolve) { setTimeout(resolve, backoffMs); });
  }
  _unauthCount = 0;
  // NOTE: deliberately does NOT clear localStorage or SHARED_KEY.
  return promptAppPassword('The server rejected the saved password. Re-enter it — '
    + 'or if the app was just updated, wait a moment and tap Connect again.');
}
async function init() {
  await ensureAppPassword();
  // Build the Add Patient "Location & list" card from the shared
  // component before anything references f-ward (custom-ward restore,
  // wardChange, prefill all need it present).
  var apLocHost = document.getElementById('ap-loc-host');
  if (apLocHost) {
    // v4.11: fresh Add Patient starts with NO ward / role / list pre-selected.
    // Users were skipping the location card and inheriting the prior CCU/MRP/
    // On-service defaults; apSubmit's new add-to-list guard requires an
    // explicit choice before a patient can be added to a rounds list.
    apLocHost.innerHTML = buildLocationCard('f', null, true);
  }
  // v4.25: attach DOB auto-slash + numeric keypad to f-dob.
  // pe-dob (edit modal) has it inline; f-dob is in the static template
  // so it must be wired programmatically here.
  // v4.48: placeholder changed to DD Mon YYYY; inputmode left as default
  // so users can type month names. dobAutoSlash still handles pure-digit
  // input (08051963 → 08/05/1963).
  var fDob = document.getElementById('f-dob');
  if (fDob) {
    fDob.placeholder = 'DD Mon YYYY';
    fDob.addEventListener('input', function() { dobAutoSlash(fDob); updateApDobAge(); });
  }
  updateDailyTotal();
  await loadLocal();
  try { applyResidentChrome(); } catch (e) {}   // v5.08: role restored from storage
  purgeOldPatients(); // remove patients discharged > 21 days ago
  try { _outboxRestore(); } catch (eOb) {}   // v5.68: re-send writes left unsent when the app last closed
  st.loaded = true;
  if (st.doc) {
    document.getElementById('doc-label').textContent = st.doc.alias;
    document.getElementById('doc-dot').classList.add('on');
  }
  // Seed doctor profiles on first launch
  if (!st.doctors.length) {
    st.doctors = DOCTORS_SEED.map(function(d) {
      return { id:'d'+d.alias, alias:d.alias, name:d.name };
    });
    sv('doctors', st.doctors);
  }

  // v4.94: no signed-in doctor on this device → force the picker now, before
  // anything can be entered. Nothing on Add Patient may be billed without it.
  // v5.12: not in review mode — the token names the doctor (15_review.js).
  if (!st.doc && !isReviewMode()) _forceSignIn();

  // (test patients removed for live deployment)
    // Restore any custom wards saved from previous sessions
  try {
    var savedWards = JSON.parse(localStorage.getItem('kgh5:customWards') || '[]');
    savedWards.forEach(function(w) {
      if (!WARDS[w.key]) {
        WARDS[w.key] = { label:w.name, list:'off', care:'directive', role:'consultant', rooms:[] };
        ['f-ward','pe-ward','le-ward'].forEach(function(selId) {
          var sel = document.getElementById(selId);
          if (!sel) return;
          var otherOpt = sel.querySelector('option[value="OTHER"]');
          var newOpt = document.createElement('option');
          newOpt.value = w.key; newOpt.text = w.name;
          if (otherOpt) sel.insertBefore(newOpt, otherOpt);
          else sel.appendChild(newOpt);
        });
      }
    });
  } catch(e) {}
  wardChange();
  renderRefs('');
  _injectLeaderboardUI(); // 🏆 retro arcade leaderboard button + modal
  try { applyResidentChrome(); } catch (e) {}   // v5.08: trophy is injected above, so hide it after
  // Show loading state immediately
  render();
  if (SHEETS_URL) {
    // Sync from Sheets is the primary data source — await it on startup
    setSyncState('syncing');
    document.getElementById('sync-dot').title = 'Loading from Sheets…';
    try {
      await syncFromSheets();
      render(); // re-render after claims load so green tints are correct
      // v5.12: syncFromSheets RETURNS (does not throw) on unauthorized /
      // transport failure, so "ok" must mean a sync actually landed.
      if (window._kghReadyResolve) window._kghReadyResolve({ ok: !!window._lastSyncOkAt,
        error: window._lastSyncOkAt ? '' : (window._lastSyncError || 'first sync did not complete') });
    } catch(e) {
      setSyncState('error');
      if (window._kghReadyResolve) window._kghReadyResolve({ ok:false, error:String(e && e.message || e) });  // v5.12
    }

    // v4.39: Auto-refresh so other doctors' changes (including handover
    // summaries from the email processor) appear without closing and
    // reopening the app.
    // v4.72: body extracted to _autoRefreshSync so the pollers can share the
    // editing-screen guards.
    async function _autoRefreshSync(tag) {
      var _idleOpts = (tag === 'poll-idle') ? { idle: true } : undefined;   // v5.55
      // Skip if any editing screen is open — don't clobber mid-edit state
      var claimOpen = document.getElementById('p-claim') &&
                      document.getElementById('p-claim').classList.contains('on');
      var addOpen   = document.getElementById('p1') &&
                      document.getElementById('p1').classList.contains('on');
      var dischOpen = document.getElementById('disch-modal') &&
                      document.getElementById('disch-modal').classList.contains('on');
      var ocrBusy   = typeof _ocrInFlight !== 'undefined' && _ocrInFlight;
      var reviewBusy = !!window._reviewEditing;                                 // v5.12
      if (claimOpen || addOpen || dischOpen || ocrBusy || reviewBusy) {
        console.log('[' + tag + '] skipped — editing in progress');
        return;
      }
      try {
        await syncFromSheets(_idleOpts);
        // v5.19: a "nothing changed" poll answer leaves state untouched —
        // don't redraw the list for it (delta/full syncs render themselves).
        var _nc = window._lastSyncResponse && window._lastSyncResponse.checkpoint === 'no-change';
        if (!_nc) render();
        console.log('[' + tag + '] ' + (_nc ? 'no change' : 'synced'));
      } catch(e) {
        console.log('[' + tag + '] failed:', e);
      }
    }
    // ─── v5.19: ONE POLL, VISIBLE ONLY ──────────────────────────────
    // Replaces (a) the v4.75 30s `ping` loop — whose "something changed"
    // answer made EVERY visible device do a FULL getAll pull — and (b) the
    // 5-min full refresh, which also ran in HIDDEN tabs (63 of the 119
    // user-facing failures on 09-09/09-10 came from hidden tabs).
    // Every 60s while visible, syncFromSheets() asks the server for a delta
    // since the version this device holds: unchanged → ~100-byte reply, no
    // render; changed → just the changed rows. A full pull happens on its
    // own at most every 10 min (SYNC_FULL_EVERY_MS, 03_state.js) and covers
    // the writers that bypass the journal (PhoneAdvice web app, email
    // processor, nightly archive). Nothing runs while the tab is hidden:
    // coming back to the foreground triggers syncWithGuardIfStale (below).
    // Same editing-screen guards as before (_autoRefreshSync).
    // v5.44: the poll is no longer a fixed 60 s. A 5 s ticker decides how
    // often to ask (each "nothing changed" answer is a ~100-byte cache read
    // on the server — no sheet read, no lock):
    //   • BURST 10 s for 3 min after a delta brought patient changes — so
    //     when one doctor applies the Meditech rounds list at handover, the
    //     other phones pick up each room/discharge as it lands instead of
    //     on the next 60 s tick;
    //   • HANDOVER 15 s, 06:55–07:10 Mon–Fri local, so the FIRST change is seen
    //     within ~15 s;
    //   • otherwise 60 s, as before.
    var _pollLastAt = Date.now();
    setInterval(function() {
      if (document.visibilityState !== 'visible') return;
      var now = Date.now();
      if (now - _pollLastAt < _pollEveryMs(now)) return;
      _pollLastAt = now;
      _autoRefreshSync(_pollIdle(now) ? 'poll-idle' : 'poll').then(function() {
        var r = window._lastSyncResponse;
        if (r && r.checkpoint === 'delta-applied' && (r.deltaPatients || 0) > 0) {
          window._syncBurstUntil = Date.now() + POLL_BURST_FOR_MS;
        }
      });
    }, 5 * 1000);
  }
}

// v5.44: poll cadence (see the ticker in the init block above).
var POLL_BASE_MS      = 60 * 1000;
var POLL_HANDOVER_MS  = 15 * 1000;
var POLL_BURST_MS     = 10 * 1000;
var POLL_BURST_FOR_MS = 3 * 60 * 1000;
var POLL_HANDOVER_FROM = 6 * 60 + 55;   // 06:55 local, minutes after midnight (Kathryn 2026-10-27)
var POLL_HANDOVER_TO   = 7 * 60 + 10;   // 07:10 local
var POLL_HANDOVER_DAYS = { 1:1, 2:1, 3:1, 4:1, 5:1 };   // Mon–Fri only
// v5.55: IDLE BACKOFF. A computer left on with the app in front stays
// "visible" all day and night and would poll every 60 s (plus a full pull
// every 10 min). After 15 min with no tap, click, key or scroll, poll every
// 10 min, delta only. The first input back syncs at once.
var POLL_IDLE_AFTER_MS = 15 * 60 * 1000;
var POLL_IDLE_MS       = 10 * 60 * 1000;
window._lastInputAt = Date.now();
function _pollIdle(now) { return (now - (window._lastInputAt || 0)) > POLL_IDLE_AFTER_MS; }
(function() {
  var _onInput = function() {
    var now = Date.now(), wasIdle = _pollIdle(now);
    window._lastInputAt = now;
    if (wasIdle && document.visibilityState === 'visible' && st.loaded && SHEETS_URL) {
      try { syncWithGuardIfStale(); } catch (e) {}
    }
  };
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function(ev) {
    document.addEventListener(ev, _onInput, { capture: true, passive: true });
  });
})();
function _pollEveryMs(now) {
  if (_pollIdle(now)) return POLL_IDLE_MS;   // v5.55
  if ((window._syncBurstUntil || 0) > now) return POLL_BURST_MS;
  var d = new Date(now), m = d.getHours() * 60 + d.getMinutes();
  if (POLL_HANDOVER_DAYS[d.getDay()] && m >= POLL_HANDOVER_FROM && m < POLL_HANDOVER_TO) return POLL_HANDOVER_MS;
  return POLL_BASE_MS;
}

async function resetLocalData() {
  if (!confirm('This will clear all local data on this device and re-sync from Google Sheets. Any unsynced changes will be lost. Continue?')) return;
  // Clear all local storage keys for this app
  var keys = ['patients','claims','refs','doctors','doc','changelog','recentIcds','recentRefs'];
  for (var i = 0; i < keys.length; i++) {
    try { await LS.delete(STORAGE_PREFIX + keys[i]); } catch(e) {}
  }
  // Reset in-memory state
  st.patients  = [];
  st.claims    = [];
  st.refs      = [];
  st.doctors   = [];
  st.changelog = [];
  st.doc       = null;
  // v5.08: 'role' is deliberately NOT in the wipe list above — a resident who
  // resets local data must come back as a resident, not fall through to the
  // mandatory doctor picker. Restore the fixed identity right here.
  if (isResident()) {
    st.doc = { alias: 'Resident', num: '', name: 'Resident' };
    sv('doc', st.doc);
  }
  document.getElementById('doc-label').textContent = isResident() ? 'Resident' : 'Sign in';
  document.getElementById('doc-dot').classList.remove('on');
  hideModal('doc-modal');
  showToast('Local data cleared — syncing from Sheets…');
  // Re-sync from Sheets fresh
  if (SHEETS_URL) {
    setSyncState('syncing');
    try {
      var r = await fetch(SHEETS_URL + '?action=getAll&key=' + SHARED_KEY);
      var d = await r.json();
      if (!d.error) {
        if (d.patients)  { st.patients  = d.patients;  sv('patients',  st.patients);  }
        if (d.claims)    { st.claims    = d.claims;    sv('claims',    st.claims);    }
        if (d.doctors)   { st.doctors   = d.doctors;   sv('doctors',   st.doctors);   }
        if (d.changelog) { st.changelog = d.changelog; sv('changelog', st.changelog); }
        setSyncState('synced');
        showToast('Sync complete — ' + st.patients.filter(function(p){return !p.discharged;}).length + ' active patients loaded');
      } else {
        // v5.04: log it. This reset path had its own hand-rolled fetch and
        // was invisible to every diagnostic in the app.
        netlogRecord('init', { action: 'getAll', checkpoint: 'reset-resync',
          code: 'rejected', errName: 'AppsScript', errMsg: String(d.error) });
        setSyncState('error', { code: 'rejected' });
        showToast('Sync error — ' + netlogExplain('rejected'), 'error');
      }
    } catch(e) {
      var _rc = netlogClassify(e, null);
      netlogRecord('init', { action: 'getAll', checkpoint: 'reset-resync',
        code: _rc, errName: String(e && e.name || ''), errMsg: String(e && e.message || e) });
      setSyncState('error', { code: _rc });
      showToast('Sync failed — ' + netlogExplain(_rc), 'error');
    }
  }
  render();
}

// ── Navigation ─────────────────────────────────────────
var ALL_PANES = ['p0','p1','p-discharged','p-claim','p-loc','p-rounds'];   // v5.46: + p-rounds

function showPane(id) {
  ALL_PANES.forEach(function(pid) { document.getElementById(pid).classList.remove('on'); });
  document.getElementById(id).classList.add('on');
  // v5.12: a stale-claim refusal that arrived under an open editor deferred
  // its resync (03_state.js). Leaving the editor is the moment to run it.
  if (id === 'p0' && window._staleResyncPending) {
    window._staleResyncPending = false;
    try { syncFromSheets().then(function(){ try { render(); } catch (e) {} }); } catch (e) {}
  }
  // Sweep any visible toasts so they don't hang over the new pane
  clearTimeout(_toastTimer);
  var stragglers = document.querySelectorAll('.kgh-toast');
  for (var i = 0; i < stragglers.length; i++) { stragglers[i].remove(); }
}

// v5.08: hide the static chrome that lives in index.template.html (so it
// can't be gated inside a render function) whenever this device is signed in
// as a resident. Every one of these leads somewhere a resident is blocked
// from, so leaving them visible is just a dead tap. Safe to call repeatedly
// and safe when an element is absent. Called after sign-in, on init, and
// from the 30s ping self-heal.
function applyResidentChrome() {
  var res = (typeof isResident === 'function') && isResident();
  var sels = [
    '.doc-chip',            // doctor picker — a resident must stay 'Resident'
    '.mit-btn',             // "Import from Meditech" + "Export list for QuickChart"
    '.lb-trophy-btn',       // revenue leaderboard trophy (injected at runtime)
    '#wifi-banner-report'   // "Report to KB" (posts logClientErrors — not allowed)
  ];
  function _hide(sel) {
    try {
      document.querySelectorAll(sel).forEach(function(el) {
        if (res) {
          // Remember whatever inline display the shell had (often '', but
          // #wifi-banner-report ships with display:none) so un-hiding restores
          // it exactly instead of clearing a style the app relies on.
          if (el.getAttribute('data-res-prev-display') === null) {
            el.setAttribute('data-res-prev-display', el.style.display || '');
          }
          el.style.display = 'none';
        } else if (el.getAttribute('data-res-prev-display') !== null) {
          el.style.display = el.getAttribute('data-res-prev-display');
          el.removeAttribute('data-res-prev-display');
        }
      });
    } catch (e) {}
  }
  sels.forEach(_hide);
  // Add Patient nav button — matched by its handler, since the nav buttons
  // carry no distinguishing id or class in the shell.
  _hide('[onclick^="nav(1"]');
  _hide('[onclick^="nav(3"]');   // v5.46: Rounds (conference billing) tab — MD-only
  // Phone Advice launcher in the footer — no id/class, matched by its handler.
  _hide('[onclick*="openPhoneAdvice"]');
  // "Search all discharged (incl. >7-day archive)" — needs getAllForDataCheck.
  _hide('[onclick*="archiveSearch"]');
}

function nav(n, el) {
  // v5.08: Add Patient tab is MD-only (Kathryn 2026-08-24: only an MD adds
  // patients). Blocked here too as a belt-and-suspenders on top of
  // apSubmit()'s own guard — this way a resident never even sees the form.
  if (n === 1 && isResident()) {
    showToast('Ask the attending to add new patients');
    return;
  }
  // v5.46: Rounds (conference billing) is MD-only too — the backend refuses residents.
  if (n === 3 && isResident()) return;
  // Leaving the Rounds tab: push any unsaved taps now (no-op when clean).
  if (n !== 3 && typeof rdFlushNow === 'function') { try { rdFlushNow(); } catch (eR) {} }
  document.querySelectorAll('.nb').forEach(function(b, i) { b.classList.toggle('on', i === n); });
  var paneMap = { 0:'p0', 1:'p1', 2:'p-discharged', 3:'p-rounds' };
  showPane(paneMap[n] || 'p0');
  var listSel = document.getElementById('list-sel-bar');
  if (listSel) listSel.classList.toggle('hidden', n !== 0);
  if (n === 0) render();
  if (n === 1) initAddPatientConsult();
  if (n === 2) initDischarged();
  if (n === 3 && typeof initRoundsConf === 'function') initRoundsConf();
  if (typeof rdFixSticky === 'function') rdFixSticky();
}

function setList(v) {
  _listView = v;
  document.getElementById('ls-on').classList.toggle('on', v === 'on');
  document.getElementById('ls-off').classList.toggle('on', v === 'off');
  // When search is active, search-view is shown; otherwise show on/off views per list
  var searching = !!_roundsQuery;
  document.getElementById('search-view').style.display = searching ? 'block' : 'none';
  document.getElementById('on-view').style.display  = (!searching && v === 'on')  ? 'block' : 'none';
  document.getElementById('off-view').style.display = (!searching && v === 'off') ? 'block' : 'none';
  // v5.54: Geographic/Alphabetical bar shown on BOTH lists (not while searching)
  var vtBar = document.getElementById('view-tog-bar');
  if (vtBar) vtBar.style.display = !searching ? 'flex' : 'none';
  render();
}

function setView(v) {
  _geoView = v;
  document.getElementById('vt-geo').classList.toggle('on',   v === 'geo');
  document.getElementById('vt-alpha').classList.toggle('on', v === 'alpha');
  document.getElementById('geo-view').style.display   = v === 'geo'   ? 'block' : 'none';
  document.getElementById('alpha-view').style.display = v === 'alpha' ? 'block' : 'none';
  render();
}

// ── Doctor Modal ───────────────────────────────────────
function openCombinedReasonModal(pid, onConfirm) {
  var p   = getP(pid);
  var dx  = p.icd ? icdShortLabel(p.icd) : '(no diagnosis on file)';
  var h   = '<div style="margin-bottom:10px;font-size:13px;color:var(--text2)">' +
              '<strong>Diagnosis on file:</strong> ' + esc(dx) +
            '</div>' +
            '<label style="font-size:11px;font-weight:700;color:var(--text2);display:block;margin-bottom:4px">Reason for combined daily care</label>' +
            '<textarea id="comb-reason-input" placeholder="e.g. Co-management with cardiac surgery post-CABG…" ' +
              'style="width:100%;padding:8px;border:.5px solid var(--border2);border-radius:var(--rsm);font-size:14px;min-height:72px;font-family:inherit;resize:vertical"></textarea>' +
            '<div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">' +
              '<button class="btn btn-p" style="margin:0" onclick="confirmCombinedReason(\'' + pid + '\')">Confirm &amp; continue</button>' +
              '<button class="btn btn-s" style="margin:0" onclick="hideModal(\'comb-reason-modal\')">Cancel</button>' +
            '</div>';
  document.getElementById('comb-reason-body').innerHTML = h;
  window._combReasonCallback = onConfirm;
  showModal('comb-reason-modal');
  setTimeout(function() {
    var el = document.getElementById('comb-reason-input');
    if (el) el.focus();
  }, 100);
}

function confirmCombinedReason(pid) {
  var reason = (document.getElementById('comb-reason-input').value || '').trim();
  if (!reason) { showToast('Please enter a reason for combined daily care'); return; }
  var p = getP(pid);
  p.combinedDailyReason = reason;
  push('savePatient', p);
  hideModal('comb-reason-modal');
  if (window._combReasonCallback) {
    window._combReasonCallback();
    window._combReasonCallback = null;
  }
}

function showModal(id) {
  document.getElementById(id).classList.add('on');
  if (id === 'doc-modal') renderDocOpts();
}

function hideModal(id) {
  // v4.94: the doctor picker is non-dismissible while sign-in is mandatory.
  if (id === 'doc-modal' && _signInMandatory && !st.doc) {
    showToast('Tap your name first — claims cannot be billed without it.');
    return;
  }
  document.getElementById(id).classList.remove('on');
}

// ── v4.94: MANDATORY SIGN-IN ───────────────────────────────────────────────
// st.doc lives in localStorage, so a brand-new device (or a shared hospital
// PC that has never been signed in) starts with st.doc = null. Until v4.94
// nothing forced the doctor to pick a name, and the Add-Patient claim block
// was silently skipped in that state — patient on the list, no claim, no
// error (FHalperin 2026-08-09 onward; ChangeLog `claims=0` / user `unknown`).
// The picker is now non-dismissible until a name is chosen.
var _signInMandatory = false;

function _forceSignIn() {
  if (st.doc) return;
  // v5.08: residents never sign in as a doctor — restore the fixed identity
  // instead of opening the mandatory picker (which has no Cancel button).
  if (isResident()) {
    st.doc = { alias: 'Resident', num: '', name: 'Resident' };
    sv('doc', st.doc);
    var dl = document.getElementById('doc-label'); if (dl) dl.textContent = 'Resident';
    return;
  }
  _signInMandatory = true;
  showModal('doc-modal');
  var t = document.querySelector('#doc-modal .modal-title');
  if (t) t.textContent = 'Who are you?';
  var sub = document.querySelector('#doc-modal .modal-title + div');
  if (sub) sub.textContent = 'Required — claims cannot be billed until you sign in.';
  var cancel = document.querySelector('#doc-modal .btn-s');   // the Cancel button
  if (cancel) cancel.style.display = 'none';
}

function _releaseSignIn() {
  _signInMandatory = false;
  var cancel = document.querySelector('#doc-modal .btn-s');
  if (cancel) cancel.style.display = '';
  var sub = document.querySelector('#doc-modal .modal-title + div');
  if (sub) sub.textContent = 'Tap your name to sign in';
}

function renderDocOpts() {
  document.getElementById('doc-opts').innerHTML = st.doctors.length
    ? doctorsSorted().map(function(d) {
        var ini = d.name.replace('Dr. ','').split(' ').map(function(w){return w[0]||''}).join('').slice(0,2).toUpperCase();
        var numLine = d.alias;
        return '<div class="doc-opt" data-alias="' + d.alias + '" data-num="' + d.num + '" data-name="' + esc(d.name) + '" onclick="selectDocEl(this)">' +
          '<div class="doc-av">' + ini + '</div>' +
          '<div style="flex:1"><div style="font-size:14px;font-weight:700">' + esc(d.name) + '</div>' +
          '<div style="font-size:11px;color:var(--text2);margin-top:1px">' + numLine + '</div></div>' +
          '</div>';
      }).join('')
    : '<div class="empty" style="padding:10px 0">No profiles found.</div>';
}

function selectDocEl(el) {
  selectDoc(
    el.getAttribute('data-alias'),
    el.getAttribute('data-num'),
    el.getAttribute('data-name')
  );
}

function selectDoc(alias, num, name) {
  // v5.08: a resident stays 'Resident'. Without this a resident could pick
  // an attending from the picker and every edit they make would be logged
  // under that attending's name. (The backend now stamps 'Resident' on the
  // Patients row and the ChangeLog regardless — this keeps the UI honest too.)
  if (isResident()) { showToast('Signed in as Resident'); hideModal('doc-modal'); return; }
  st.doc = { alias:alias, num:num, name:name };
  sv('doc', st.doc);
  _releaseSignIn();                                   // v4.94
  document.getElementById('doc-label').textContent = alias;
  document.getElementById('doc-dot').classList.add('on');
  hideModal('doc-modal');
  showToast('Signed in as ' + name);
}

// ── Utility functions ──────────────────────────────────
function getP(pid) {
  return st.patients.find(function(p) { return p.id === pid; }) || {};
}

function checkDoc() {
  if (!st.doc) { showToast('Sign in first'); showModal('doc-modal'); return false; }
  return true;
}

// ── Doctor list ordering ───────────────────────────────
// Surname used for sorting — the last whitespace-delimited token of the
// doctor's name, with any leading "Dr." stripped; falls back to the alias
// if no name is on file (e.g. a profile added with alias only).
function doctorSurname(d) {
  var n = String((d && d.name) || (d && d.alias) || '').replace(/^\s*Dr\.?\s+/i, '').trim();
  var parts = n.split(/\s+/).filter(Boolean);
  return (parts.length ? parts[parts.length - 1] : n).toLowerCase();
}

// st.doctors sorted alphabetically by surname (then full name as tie-break).
// Used by the sign-in list and every performing-physician selector so all
// doctor lists in the app share one consistent order. Returns a shallow
// copy — never mutates st.doctors.
function doctorsSorted() {
  return (st.doctors || []).slice().sort(function(a, b) {
    var sa = doctorSurname(a), sb = doctorSurname(b);
    if (sa !== sb) return sa < sb ? -1 : 1;
    var na = String((a && a.name) || '').toLowerCase();
    var nb = String((b && b.name) || '').toLowerCase();
    return na < nb ? -1 : (na > nb ? 1 : 0);
  });
}

function gv(id) {
  var el = document.getElementById(id);
  return el ? el.value.trim() : '';
}

function esc(s) {
  return String(s || '')
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;');
}

function todayStr() {
  var d = new Date();
  return pad(d.getDate()) + '/' + pad(d.getMonth()+1) + '/' + d.getFullYear();
}

// Returns today as YYYY-MM-DD in LOCAL time (not UTC).
// Replaces new Date().toISOString().slice(0,10) which uses UTC
// and gives the wrong date after 17:00 PDT (= midnight UTC+1 day).
function localISODate(d) {
  var dt = d || new Date();
  return dt.getFullYear() + '-' + pad(dt.getMonth()+1) + '-' + pad(dt.getDate());
}

// Parse a YYYY-MM-DD string to a local-midnight Date — avoids UTC-shift bug
// where new Date("2025-05-04") returns May 3 in UTC-7 timezones.
function parseISODate(s) {
  if (!s) return null;
  var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(parseInt(m[1]), parseInt(m[2]) - 1, parseInt(m[3]));
}

function fmtD(d) {
  if (!d || isNaN(d)) return '';
  return pad(d.getDate()) + '/' + pad(d.getMonth()+1) + '/' + d.getFullYear();
}

// Display-only formatter: DD/MM/YYYY → "06 May 2026"
// Storage and CSV export always use DD/MM/YYYY — this is UI display only.
var _MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function dispDate(d) {
  if (!d) return '';
  var s = fmtClaimDate(d); // normalise to DD/MM/YYYY first
  var p = s.split('/');
  if (p.length !== 3) return s;
  var mon = _MONTHS[parseInt(p[1], 10) - 1];
  if (!mon) return s;
  return p[0] + ' ' + mon + ' ' + p[2];
}

function parseDMY(s) {
  var p = s.split('/');
  return new Date(parseInt(p[2]), parseInt(p[1])-1, parseInt(p[0]));
}

// Format an epoch-ms timestamp as a compact audit display: "14 May 2026 14:32"
// For "today", show just "today HH:MM" for brevity.
function auditTs(ms) {
  if (!ms) return '';
  var n = Number(ms);
  if (!isFinite(n) || n <= 0) return '';
  var d = new Date(n);
  var todayKey = localISODate();
  var thisKey  = d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate());
  var hhmm = pad(d.getHours()) + ':' + pad(d.getMinutes());
  if (thisKey === todayKey) return 'today ' + hhmm;
  var mon = _MONTHS[d.getMonth()];
  return d.getDate() + ' ' + mon + ' ' + d.getFullYear() + ' ' + hhmm;
}

function pad(n) { return String(n).padStart(2, '0'); }

function wardLabel(w) { return String((WARDS[w] && WARDS[w].label) || w || ''); }

// time string "HH:MM" → total minutes
// Accept any reasonable time format → HH:MM (24-hour).
// Handles: 14:30, 7:40, 740, 1430, 7:40am, 2:30PM, 7am, 7 am
function parseTime24(s) {
  if (!s) return '';
  s = String(s).trim();
  if (!s) return '';
  var ampm = s.match(/\s*([ap])\.?m?\.?$/i);
  s = s.replace(/\s*[ap]\.?m?\.?$/i, '').trim();
  var h, m;
  var c = s.match(/^(\d{1,2})[:\s](\d{2})$/);
  if (c) { h = parseInt(c[1]); m = parseInt(c[2]); }
  else if (/^\d{3,4}$/.test(s)) {
    if (s.length === 3) { h = parseInt(s[0]);      m = parseInt(s.slice(1)); }
    else                { h = parseInt(s.slice(0,2)); m = parseInt(s.slice(2)); }
  }
  else if (/^\d{1,2}$/.test(s)) { h = parseInt(s); m = 0; }
  else return '';
  if (isNaN(h) || isNaN(m) || m > 59) return '';
  if (ampm) {
    var ap = ampm[1].toLowerCase();
    if (ap === 'p' && h < 12) h += 12;
    if (ap === 'a' && h === 12) h = 0;
  }
  if (h > 23) return '';
  return pad(h) + ':' + pad(m);
}

function t2m(t) {
  if (!t) return 0;
  var n = parseTime24(String(t));
  var s = n || String(t);
  var p = s.split(':');
  return parseInt(p[0]) * 60 + parseInt(p[1] || 0);
}

// ── DOB auto-slash ────────────────────────────────────────────────
// Typing 01021990 auto-inserts slashes → 01/02/1990.
// Only fires on pure-digit input; mixed alpha (e.g. "26 Oct 1958")
// is left untouched so text-month entry still works.
function dobAutoSlash(el) {
  var v = el.value;
  var digits = v.replace(/\//g, '');
  if (/[^0-9]/.test(digits)) return;        // non-digit chars → leave alone
  if (digits.length > 8) digits = digits.slice(0, 8);
  var out = '';
  for (var i = 0; i < digits.length; i++) {
    if (i === 2 || i === 4) out += '/';
    out += digits[i];
  }
  if (out !== v) {
    el.value = out;
    el.setSelectionRange(out.length, out.length);
  }
}

// v4.59: Live age readout beside the Add-Patient DOB field. Recomputes on
// every keystroke and after an OCR sticker scan fills the DOB, so a mis-read
// date of birth shows an obviously wrong age (e.g. "Age 3" on a cardiology
// inpatient) BEFORE the claim is submitted. Same age maths as calcAgeGender.
// Grey = plausible adult; amber = implausibly young/old (shown + flagged);
// red = unparseable; blank while empty or mid-entry (year not yet 4 digits).
function updateApDobAge() {
  var out = document.getElementById('f-dob-age');
  if (!out) return;
  out.style.fontWeight = '800';
  var raw = (document.getElementById('f-dob') || {}).value || '';
  // Empty or still mid-entry (year not yet 4 digits) — neutral dash.
  var parts = raw.trim() ? fmtClaimDate(raw).split('/') : [];
  if (parts.length !== 3 || !parts[2] || parts[2].length < 4) {
    out.textContent = '—'; out.style.color = 'var(--text3)';
    return;
  }
  var dob = new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
  var now = new Date();
  var yr  = now.getFullYear() - dob.getFullYear();
  var mo  = now.getMonth() - dob.getMonth();
  if (mo < 0 || (mo === 0 && now.getDate() < dob.getDate())) yr--;
  if (isNaN(yr) || yr < 0 || yr > 130) {
    out.textContent = '⚠ check DOB';    // unparseable / absurd date
    out.style.color = 'var(--red-t)';
    return;
  }
  // Plausible cardiology-patient window: 17–105. We don't see 16 or younger,
  // so anything under 17 (or over 105) is flagged as a likely OCR mis-read.
  var plausible = (yr >= 17 && yr <= 105);
  out.textContent = yr + ' yrs' + (plausible ? '' : '  ⚠');
  out.style.color = plausible ? 'var(--text)' : 'var(--amber-t)';
}

// total minutes → time string "HH:MM"  (wraps at midnight)
function minsToTime(m) {
  m = ((m % 1440) + 1440) % 1440;
  return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
}

function chkIco() {
  return '<span style="display:inline-flex;width:13px;height:13px;border-radius:50%;background:var(--green);' +
         'margin-left:3px;vertical-align:middle;align-items:center;justify-content:center">' +
         '<svg style="width:7px;height:7px;stroke:#fff;fill:none;stroke-width:3" viewBox="0 0 24 24">' +
         '<polyline points="20 6 9 17 4 12"/></svg></span>';
}

function chkIco10() {
  return '<svg style="width:10px;height:10px;stroke:currentColor;fill:none;stroke-width:3" viewBox="0 0 24 24">' +
         '<polyline points="20 6 9 17 4 12"/></svg>';
}

// Toast notification
var _toastTimer;
// v5.32 (2026-09-25, Kathryn): NO toast when a save succeeds or is queued —
// the doctor sees the result on screen (pill turns billed, card moves).
// Every former "added / updated / saved / discharged" toast now calls this
// instead. It only logs, so the wording is still there for debugging and
// any one of them can be switched back to showToast by name. Validation
// messages and real failures still use showToast.
function showSaved(msg) {
  try { console.log('[saved] ' + msg); } catch (e) {}
}

function showToast(msg, kind) {
  // v4.29: If addClaim just blocked a duplicate (within last 2s), don't
  // let a success toast overwrite the error toast. The caller doesn't
  // know the claim was blocked and fires its success toast immediately.
  var isError = (kind === 'error');
  if (!isError && window._claimBlockedAt && (Date.now() - window._claimBlockedAt) < 2000) {
    return;  // suppress — let the error toast stay visible
  }
  // Remove any previous toast div BEFORE adding the new one — v3.31 only
  // cleared the removal timer, so rapid taps left orphan divs visible
  // until each one's individual timer fired. Tag with a class so showPane
  // can sweep any stragglers on navigation.
  // v4.11: optional `kind` parameter. 'error' = red background + longer
  // 3.5s dwell so OCR-misread warnings (e.g. PHN wrong length) have time
  // to be read. Default call sites with no kind argument are unchanged
  // (dark monochrome, 1.6s).
  clearTimeout(_toastTimer);
  var prev = document.querySelectorAll('.kgh-toast');
  for (var i = 0; i < prev.length; i++) { prev[i].remove(); }

  var bg = isError ? '#c42828' : '#1a1a18';
  var d = document.createElement('div');
  d.className = 'kgh-toast' + (isError ? ' kgh-toast-error' : '');
  d.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);' +
                    'background:' + bg + ';color:#fff;padding:8px 16px;border-radius:20px;' +
                    'font-size:12px;font-weight:600;z-index:10000;white-space:nowrap;' +
                    'pointer-events:none;box-shadow:0 4px 12px rgba(0,0,0,.3)';
  d.textContent = msg;
  document.body.appendChild(d);
  _toastTimer = setTimeout(function() { d.remove(); }, isError ? 3500 : 1600);
}

// Re-sync whenever the user switches back to this tab/app
document.addEventListener('visibilitychange', function() {
  if (document.visibilityState === 'visible' && st.loaded && SHEETS_URL) {
    // v4.73: dim + block taps until the resume-sync lands if data is >2 min old
    syncWithGuardIfStale();
  }
  // v4.15: when the app returns to the foreground, check whether a newer
  // build has been deployed. Off the critical path (never runs on first
  // load), fetches a ~40-byte version.json, fails silently on any error so
  // a missing file or offline state never shows a false prompt.
  if (document.visibilityState === 'visible' && st.loaded) {
    checkForNewVersion();
    // v5.11: coming back to the app is the safest moment there is -- nothing
    // is typed and no modal is up -- so take it if an update is armed.
    _tryMandatoryReload();
  }
});

// v5.11: visibilitychange is the ONLY thing that used to trigger a version
// check, and a doctor on rounds keeps the app in the foreground for hours --
// so it never fired, and the device sat on old code all day. (AKhosla ran
// v5.08 for two days straight; on 2026-09-02 three doctors were on three
// different versions at once.) Poll as well, cheaply: version.json is ~40
// bytes and this is once every 5 minutes.
setInterval(function() {
  if (st.loaded) checkForNewVersion();
}, 5 * 60 * 1000);

// Retry the reload on a short timer, since "safe" is a moment that arrives
// on its own between patients rather than something the doctor triggers.
setInterval(function() {
  if (_updateRequiredVersion) _tryMandatoryReload();
}, 15 * 1000);

// v4.15: version check + update banner. Fetches version.json (written by
// build.js on every deploy) with a cache-buster so the device never reads a
// stale cached copy of the version file itself. If the deployed version
// differs from the running APP_VERSION, shows a dismissible banner that
// reloads the page on tap. Reloading re-fetches index.html, whose new
// BUILD_ID then triggers the existing localStorage purge — so one tap fully
// updates the device. Fails silently: a 404 (version.json not yet deployed),
// network error, or malformed payload never shows a prompt.
// FIX (2026-06-27): only prompt when the deployed version is strictly NEWER
// than the running APP_VERSION. Previously ANY difference triggered the banner,
// so a lagging/stale version.json (the hand-built workspace rig runs AHEAD of
// the shared version.json, which tracks index.html) nagged an endless "update"
// to an OLDER version. Numeric component compare; malformed → 0 (no prompt).
function _verCmp(a, b) {
  var pa = String(a).replace(/[^0-9.]/g, '').split('.').map(Number);
  var pb = String(b).replace(/[^0-9.]/g, '').split('.').map(Number);
  for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
    var x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}
var _versionCheckInFlight = false;
function checkForNewVersion() {
  if (_versionCheckInFlight) return;
  _versionCheckInFlight = true;
  fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
    .then(function(r) { return r.ok ? r.json() : null; })
    .then(function(data) {
      _versionCheckInFlight = false;
      if (!data || !data.version) return;            // missing/malformed → silent
      // Never arm on an OLDER deployed version. This is the 2026-06-27
      // downgrade-nag guard and it stays in front of BOTH paths below: a
      // device running ahead of the deployed build (a hand-built rig) must
      // not reload itself backwards, and with a hash compare it would
      // otherwise mismatch forever and loop.
      if (_verCmp(data.version, APP_VERSION) < 0) return;
      // v5.11: prefer the CONTENT HASH (build.js, 2026-09-02). Comparing
      // version strings meant a deploy nobody remembered to hand-bump was
      // invisible to every device — the fix shipped and no one ran it. The
      // hash changes whenever any src file changes, so the update no longer
      // depends on anyone remembering anything.
      if (data.hash && typeof BUILD_HASH !== 'undefined' && BUILD_HASH) {
        if (data.hash === BUILD_HASH) return;        // byte-identical build
        _armMandatoryUpdate(data.version, data.hash);
        return;
      }
      // Fallback for a version.json or an index.html that predates the hash
      // (either side of the rollout): strictly-newer only, as before.
      if (_verCmp(data.version, APP_VERSION) <= 0) return;
      _armMandatoryUpdate(data.version, null);
    })
    .catch(function() { _versionCheckInFlight = false; }); // offline/error → silent
}

// ═══════════════════════════════════════════════════════════════════
// v5.11 (2026-09-02): THE UPDATE IS MANDATORY, NOT ELECTIVE
// ───────────────────────────────────────────────────────────────────
// The old banner had a ✕ and only appeared on visibilitychange. A doctor
// with the app open on rounds never triggered it, and one tap on the ✕
// deferred it indefinitely — so a deploy did not mean the doctors were
// running it. On 2026-09-02 the DOB-mandatory fix went live at 07:50 and
// an hour later three doctors were on three different builds (v5.08,
// v5.09, v5.10). A safety fix nobody is running is not a fix.
//
// So: no dismiss, and the device reloads itself. The ONLY thing that is
// negotiable is WHEN — never mid-entry. Reloading at the wrong moment is
// worse than running old code for another two minutes, because
// window._pendingPush is IN MEMORY ONLY (03_state.js) — a reload with a
// queued claim in it loses that claim silently, which is the exact class
// of bug the forced-sign-in work spent weeks chasing. Hence _safeToReload.
var _updateRequiredVersion = null;
var _updateArmedAt         = 0;

// The resting state between patients: on a read-only list, nothing open,
// nothing unsent. It arrives on its own within a minute or two of normal use.
//
// Written as a WHITELIST of panes rather than a hunt for typed content. The
// first draft of this checked individual field ids and was wrong twice over:
// `cb-start`/`cb-end` are PREFILLED by buildConsultForm (now, now+50), so the
// test was true forever and nothing would ever have reloaded; and every cb-*
// id exists in both the Add Patient pane and the claim screen, so
// getElementById returns whichever comes first in the document — the exact
// mistake 07_consult.js warns about in its header ("use cEl/cVal for EVERY
// cb-* element, never document.getElementById"). Panes are hidden with
// display:none and never destroyed, so their contents linger all session.
//
// p1 (Add Patient), p-claim and p-loc all hold unsaved working state; p0 and
// p-discharged hold none. This mirrors _autoRefreshSync's own editing-screen
// guard above — and a reload is far more destructive than the sync that
// guard protects, so it must be at least as careful.
function _safeToReload() {
  if (!st.loaded) return false;
  var pane = document.querySelector('.pane.on');
  var pid  = pane ? pane.id : '';
  // v5.12: the Physician Review pane counts as resting only when no app
  // screen is open from it and no Notes-to-KB text is sitting unsent —
  // both live in memory and would vanish with the reload.
  if (pid === 'p-review') {
    if (window._reviewEditing) return false;
    if (typeof RV !== 'undefined' && RV && RV.notes &&
        Object.keys(RV.notes).some(function(k){ return String(RV.notes[k] || '').trim(); })) return false;
  } else if (pid !== 'p0' && pid !== 'p-discharged') return false;
  // Any modal up = a decision in progress (discharge, merge, DOB, call-out).
  // crop-overlay is NOT .overlay and holds a captured photo that exists
  // nowhere else yet, so it is named explicitly.
  if (document.querySelector('.overlay.on, .crop-overlay.on')) return false;
  // Unsent or in-flight writes. _pendingPush does not survive a reload.
  if (window._pendingPush  && Object.keys(window._pendingPush).length)  return false;
  if (window._pushInFlight && Object.keys(window._pushInFlight).length) return false;
  // v5.31: writes waiting in the one-at-a-time queue (03_state.js) —
  // deleteClaim is not in _pushInFlight, so check the queue itself.
  if (window._writeQ && window._writeQ.depth) return false;
  // push() only tracks saveClaim/savePatient/saveGapNote in those two maps;
  // deleteClaim and friends are fire-and-forget, and aborting one silently
  // re-bills a claim the doctor just un-billed. _lastPushAt (03_state.js)
  // covers EVERY action — 45s clears the 20s timeout plus its retry.
  if (window._lastPushAt && (Date.now() - window._lastPushAt) < 45000) return false;
  if (typeof _submitGuard !== 'undefined' && _submitGuard) return false;
  if (typeof _ocrInFlight !== 'undefined' && _ocrInFlight) return false;
  if (typeof _cropPending !== 'undefined' && _cropPending) return false;
  var ae = document.activeElement;
  if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return false;
  return true;
}

// Every device arms within the same 5-minute poll window, so without jitter
// a deploy sends the whole service reloading at once into an Apps Script
// backend that serializes on a script lock. Spread the first reload over two
// minutes. (Only the FIRST — later retries are already spread by whenever
// each doctor happens to become idle.)
var _updateJitterMs = 0;

// _updateKey is what the one-attempt guard keys on: the hash when we have
// one, so two same-labelled deploys in a single session are each attempted,
// and the version string otherwise.
var _updateKey = '';
function _armMandatoryUpdate(newVersion, newHash) {
  var key = newHash || newVersion;
  if (_updateKey === key) return;                      // already armed
  _updateKey = key;
  _updateRequiredVersion = newVersion;
  _updateArmedAt  = Date.now();
  _updateJitterMs = Math.floor(Math.random() * 120000);
  _renderUpdateBanner();
  _tryMandatoryReload();
}

// If a reload does not actually change the running version — CDN edge skew
// between version.json (cache-busted) and index.html, or a half-online device
// served the cached shell — re-arming would reload forever. One attempt per
// version per tab; after that the banner stays up and the doctor is told to
// close and reopen. sessionStorage, so a genuinely new tab starts clean.
function _updateAlreadyTried(v) {
  try { return sessionStorage.getItem('kgh:updTried') === v; } catch (e) { return false; }
}
function _markUpdateTried(v) {
  try { sessionStorage.setItem('kgh:updTried', v); } catch (e) {}
}

// ═══════════════════════════════════════════════════════════════════
// v5.25 (2026-09-13): STALE-CLIENT LOCKOUT
// ───────────────────────────────────────────────────────────────────
// Router v3.23 refuses every request from a build below its floor. That
// floor is v5.11 — the first build that can force its own update — so a
// device that hits this is one that has been open, untouched and unable
// to update itself for weeks. The live example: a shared Windows tab on
// v5.08 that logged 413 errors over 15 days from 2 sessions, and which
// predates DOB-mandatory (v5.10) and so could still write a patient with
// no DOB for Crud to silently drop.
//
// Why a full block and not a quiet toast: the doctor must be TOLD, and
// told what to do. A red sync banner reads as "wifi" — they keep billing,
// and the writes go nowhere. This takes the screen, cannot be dismissed,
// and spells out the fix. It is deliberately plain HTML with inline
// styles and no dependency on the app's CSS, because the build showing it
// is by definition an old one whose stylesheet we cannot rely on.
//
// Idempotent: repeated 403-equivalents from sync AND push both land here.
var _staleLockoutShown = false;
function _staleClientLockout(data) {
  if (_staleLockoutShown) return;
  _staleLockoutShown = true;
  var msg = (data && data.error) ? String(data.error) : 'This app is out of date. Close it completely and reopen it.';
  var ver = (data && data.clientVersion) ? String(data.clientVersion) : (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '?');

  // Stop talking to the backend. Nothing this build sends will be accepted,
  // and a blocked poll every 60s is pure noise in the Client Errors tab.
  // The polls are anonymous setIntervals with no stored handles, so this is
  // a flag that syncFromSheets() and push() check on entry (03_state.js)
  // rather than a clearInterval. netlogFlush is deliberately NOT stopped —
  // logClientErrors is exempt from the server gate precisely so a blocked
  // device still reports itself into the Client Errors tab.
  window._staleLocked = true;

  var wrap = document.createElement('div');
  wrap.id = 'stale-lockout';
  wrap.setAttribute('style',
    'position:fixed;inset:0;z-index:2147483647;background:#7f1d1d;color:#fff;' +
    'font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
    'padding:24px;overflow:auto;-webkit-overflow-scrolling:touch;');
  var body = document.createElement('div');
  body.setAttribute('style', 'max-width:520px;margin:0 auto;');
  var h = document.createElement('div');
  h.setAttribute('style', 'font-size:20px;font-weight:800;margin-bottom:12px;');
  h.textContent = 'Update required — billing is blocked on this device';
  body.appendChild(h);
  // textContent + white-space:pre-line keeps the server's numbered steps as
  // written and cannot inject markup.
  var pEl = document.createElement('div');
  pEl.setAttribute('style', 'white-space:pre-line;margin-bottom:20px;');
  pEl.textContent = msg;
  body.appendChild(pEl);
  var btn = document.createElement('button');
  btn.setAttribute('style',
    'width:100%;padding:16px;font-size:17px;font-weight:700;border:0;border-radius:10px;' +
    'background:#fff;color:#7f1d1d;cursor:pointer;');
  btn.textContent = 'Try to update now';
  btn.onclick = function () {
    btn.disabled = true;
    btn.textContent = 'Updating…';
    // Best effort: clear the service-worker caches first, so the reload
    // cannot be served the same stale shell that got us here. sw.js is
    // network-first for HTML, but ocr_offline.js and friends are cache-first
    // and a wedged CACHE_VERSION is one way a device gets stuck this far back.
    var done = function () { try { location.reload(true); } catch (e) { location.href = location.pathname; } };
    try {
      if (window.caches && caches.keys) {
        caches.keys().then(function (ks) {
          return Promise.all(ks.map(function (k) { return caches.delete(k); }));
        }).then(done, done);
        setTimeout(done, 4000);   // never hang on a wedged cache API
      } else { done(); }
    } catch (e) { done(); }
  };
  body.appendChild(btn);
  var foot = document.createElement('div');
  foot.setAttribute('style', 'margin-top:16px;font-size:12px;opacity:.8;');
  foot.textContent = 'This device is running ' + ver +
    '. If the button does not help, close every tab or window of the app and open it again from your home-screen icon.';
  body.appendChild(foot);
  wrap.appendChild(body);
  try { document.body.appendChild(wrap); } catch (e) { alert(msg); }
}

function _tryMandatoryReload() {
  if (!_updateRequiredVersion) return;
  _renderUpdateBanner();                 // refresh the wording as time passes
  if (_updateAlreadyTried(_updateKey)) return;
  if ((Date.now() - _updateArmedAt) < _updateJitterMs) return;
  if (!_safeToReload()) return;
  _markUpdateTried(_updateKey);
  location.reload(true);                 // fresh index.html → BUILD_ID purge fires
}

var _updateBannerState = '';
function _renderUpdateBanner() {
  if (!_updateRequiredVersion) return;
  // Waiting a while means the doctor is genuinely mid-something. Say so
  // rather than reloading over their work.
  var waiting = (Date.now() - _updateArmedAt) > 10 * 60 * 1000;
  var stuck   = _updateAlreadyTried(_updateKey);
  var state   = _updateRequiredVersion + '|' + waiting + '|' + stuck;
  var b = document.getElementById('kgh-update-banner');
  if (b && state === _updateBannerState) return;   // no repaint, no VoiceOver re-announce
  _updateBannerState = state;
  if (!b) {
    b = document.createElement('div');
    b.id = 'kgh-update-banner';
    b.setAttribute('role', 'button');
    document.body.appendChild(b);
    // NO dismiss control, by design. Tapping updates now, if it is safe.
    b.onclick = function() {
      if (_safeToReload()) { _markUpdateTried(_updateKey); location.reload(true); return; }
      showToast('Go back to the rounds list and close anything open — then it will update', 'error');
    };
  }
  // BOTTOM of the screen, not the top: the header carries the sync dot, the
  // doctor chip (sign in / switch doctor) and "Sync & refresh", and a fixed
  // top banner sat on all three AND swallowed their taps — the viewport meta
  // has no viewport-fit=cover, so env(safe-area-inset-top) is 0 on iOS. The
  // nav bar is also at the top (sticky under the header), so the bottom is
  // clear. z-index 90 keeps it UNDER modals (100) and the crop overlay (200).
  b.style.cssText =
    'position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom, 0px) + 14px);' +
    'transform:translateX(-50%);' +
    'background:' + ((waiting || stuck) ? 'var(--red-t,#b32020)' : 'var(--blue-t,#1a5fa8)') + ';color:#fff;' +
    'padding:11px 18px;border-radius:22px;font-size:13px;font-weight:700;z-index:90;cursor:pointer;' +
    'max-width:calc(100vw - 24px);text-align:center;line-height:1.35;' +
    'box-shadow:0 6px 18px rgba(0,0,0,.32);font-family:inherit';
  b.textContent = stuck
    ? 'Update ' + _updateRequiredVersion + ' did not take \u2014 close the app fully and reopen it'
    : (waiting
        ? 'Update ' + _updateRequiredVersion + ' waiting \u2014 go back to the rounds list to let it finish'
        : 'Updating to ' + _updateRequiredVersion + ' \u2014 saves first, then reloads');
}

// iOS Safari BFCache: when the page is restored from cache (back/forward, sometimes refresh),
// in-flight fetch promises are NOT resumed but the JS heap IS preserved — leading to stale
// st.* variables and a hung await fetch. Force a fresh sync on EVERY pageshow to recover.
window.addEventListener('pageshow', function(e) {
  if (st.loaded && SHEETS_URL) {
    if (e.persisted) {
      console.log('[kgh] pageshow restored from BFCache — re-syncing');
    }
    // Always trigger a fresh sync on pageshow — defensive against iOS Safari restoring
    // a hung fetch promise from cache
    // v4.73: dim + block taps until it lands if data is >2 min old
    syncWithGuardIfStale();
  }
});

// Disable BFCache: an empty unload listener is enough to prevent Safari/Firefox from
// freezing the page state. This avoids the "in-flight fetch never resumes" pathology
// where iOS Safari restores st.* variables but the await fetch hangs forever.
window.addEventListener('unload', function() {});

// Boot the app
init();

function openAddOff() { openAdd("ED"); }

function setOffViewAlpha() { setView("alpha"); }   // v5.54
function setOffViewLoc()   { setView("geo"); }     // v5.54

function openAddBed(b)   { openAdd("CCU", b); }
function reorderBtn(btn) {
  reorder(btn.getAttribute("data-ward"), btn.getAttribute("data-pid"), parseInt(btn.getAttribute("data-dir")));
}

function ctxEditBtn(btn) { openPatientEdit(btn.getAttribute("data-pid")); }

function openSummaryEl(el) { openPatientNotes(el.getAttribute("data-pid") || el.closest("[data-pid]").getAttribute("data-pid")); }

