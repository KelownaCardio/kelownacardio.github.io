// 06c_patient_summary.js — Patient summary "baseball card"
// Shows patient demographics + all claims chronologically.
// Opens as a bottom sheet modal.
// v5.83 (2026-12-28, Kathryn): EDITING TIMES NOW UPDATES UNITS on 00081 and
//   01172, shown live before Save. Before this, a two-hour 00081 could go to MSP
//   as one half hour.
// v5.78 (2026-12-15, Kathryn): SUBMITTED CLAIMS CANNOT BE DELETED HERE.
//   The ✕ is hidden for a claim already sent to MSP, and deleteClaimBtn
//   refuses one if reached another way (the calendar gap-picker routes
//   through it). Deleting here never retracted the claim from MSP — it
//   only removed the row, so the warehouse lost a claim that had been
//   billed. Same rule the Today's-claims ✕ (v5.72) and the ICU
//   comprehensive replace already enforce.
// v5.71 (2026-12-05): ICU comprehensive 1413–1443 shown/coloured as CCU.
// ═══════════════════════════════════════════════════════

// ── Patient Notes — free-text clinical narrative per patient ────────────
// Opened by tapping patient name on the rounds list card.
// Stored: summary (text), summaryUpdatedAt (epoch ms), summaryUpdatedBy (alias).

function openPatientNotes(pid) {
  var p = getP(pid);
  if (!p || !p.id) return;

  var displayName = esc(String(p.first || '')) + ' ' +
                    esc(String(p.last || '').toUpperCase()) +
                    '<span style="font-weight:500;font-size:14px;color:var(--text2);margin-left:8px">' + esc(calcAgeGender(p)) + '</span>';
  var summary = p.summary || '';
  var footerText = '';
  if (p.summaryUpdatedBy) {
    var ts = parseFloat(p.summaryUpdatedAt);
    var when = '';
    if (!isNaN(ts) && ts > 0) {
      var d = new Date(ts);
      var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      var hr = d.getHours(); var mn = d.getMinutes();
      var ampm = hr >= 12 ? 'pm' : 'am';
      hr = hr % 12 || 12;
      when = months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() +
             ' ' + hr + ':' + (mn < 10 ? '0' : '') + mn + ampm;
    }
    footerText = 'Last edited by ' + esc(String(p.summaryUpdatedBy)) +
                 (when ? ' · ' + when : '');
  }

  var html = '';
  // Sticky close button — same pattern as claim summary modal
  html += '<div style="position:sticky;top:0;z-index:10;display:flex;justify-content:flex-end;margin-bottom:-28px;pointer-events:none">' +
          '<button onclick="hideModal(\'pt-notes-modal\')" ' +
          'style="pointer-events:auto;width:32px;height:32px;border-radius:50%;border:none;' +
          'background:rgba(0,0,0,.10);font-size:18px;cursor:pointer;color:var(--text2);' +
          'display:flex;align-items:center;justify-content:center;font-family:inherit;' +
          'box-shadow:0 1px 4px rgba(0,0,0,.12);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)"' +
          ' title="Close">✕</button></div>';

  html += '<div class="pn-header">' + displayName + '</div>';

  // v4.74: refresh-on-open — the LOCAL saved version is shown immediately;
  // this banner tells the doctor a background refresh is checking Sheets for
  // a newer version (see _pnRefreshOnOpen below).
  html += '<div id="pn-refresh" class="pn-refresh" style="display:none"></div>';

  html += '<textarea class="pn-textarea" id="pn-text" placeholder="Add clinical notes…">' +
          esc(summary) + '</textarea>';

  if (footerText) {
    html += '<div class="pn-footer">' + footerText + '</div>';
  }

  html += '<div class="pn-actions">' +
          '<button class="btn btn-p" onclick="savePatientNotes(\'' + esc(p.id) + '\')">Save</button>' +
          '<button class="btn btn-s" onclick="hideModal(\'pt-notes-modal\')">Close</button>' +
          '</div>';

  // v4.73: remember what the notes looked like when the modal opened, so
  // Save can detect an edit that landed from another device in the meantime.
  window._pnOpenSummaryTs = String(p.summaryUpdatedAt || '');
  window._pnOpenSummary   = String(p.summary || '');

  document.getElementById('pt-notes-content').innerHTML = html;
  showModal('pt-notes-modal');

  // Focus textarea after modal renders
  setTimeout(function() {
    var ta = document.getElementById('pn-text');
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }, 120);
  // v5.19: a refused save parked its text (see _pnApplyStaleRow) — offer it
  // under the current version so the doctor merges instead of retyping.
  var _lost = window._pnLostDraft && window._pnLostDraft[String(p.id)];
  if (_lost) {
    delete window._pnLostDraft[String(p.id)];
    setTimeout(function() {
      var ta3 = document.getElementById('pn-text');
      if (ta3) ta3.value = String(getP(p.id).summary || '') +
        '\n\n----- your unsaved draft (merge above, delete this line, then Save) -----\n' + _lost;
    }, 160);
  }

  // v4.74: background refresh so the doctor is almost always reading the
  // latest blurb — collision warning on Save becomes the rare last resort.
  if (SHEETS_URL) _pnRefreshOnOpen(pid);
}

// ── v4.74: notes refresh-on-open ─────────────────────────────────────
// Shows "Checking for newer notes…", runs a sync, then:
//   • nothing newer            → banner disappears
//   • newer + doctor NOT typing → swap in the new text + attribution,
//     re-baseline, brief "Updated — latest version by X" banner
//   • newer + doctor IS typing  → leave their draft alone, persistent
//     amber banner (Save's collision warning will handle the merge)
function _pnSetRefreshBanner(txt, tone) {
  var b = document.getElementById('pn-refresh');
  if (!b) return;
  if (!txt) { b.style.display = 'none'; return; }
  b.style.display = 'block';
  b.className = 'pn-refresh' + (tone ? ' pn-refresh-' + tone : '');
  b.textContent = txt;
}
function _pnRefreshOnOpen(pid) {
  var openTs = window._pnOpenSummaryTs || '';
  _pnSetRefreshBanner('\u27F3 Checking for newer notes\u2026');
  var applied = false;
  function check(final) {
    if (applied) return;
    var modal = document.getElementById('pt-notes-modal');
    var ta = document.getElementById('pn-text');
    if (!modal || !modal.classList.contains('on') || !ta) { applied = true; return; }
    var p = getP(pid);
    if (!p) { _pnSetRefreshBanner(''); applied = true; return; }
    var curTs = String(p.summaryUpdatedAt || '');
    if (curTs === openTs) {                     // nothing newer arrived
      if (final) { _pnSetRefreshBanner(''); applied = true; }
      return;
    }
    applied = true;
    var who = p.summaryUpdatedBy ? String(p.summaryUpdatedBy) : 'another doctor';
    var untouched = ta.value.trim() === String(window._pnOpenSummary || '').trim();
    if (untouched) {
      ta.value = String(p.summary || '');       // swap in the newer version
      window._pnOpenSummaryTs = curTs;          // re-baseline so Save doesn't false-warn
      window._pnOpenSummary   = String(p.summary || '');
      _pnSetRefreshBanner('Updated \u2014 latest version by ' + who, 'ok');
      setTimeout(function() { if (String(window._pnOpenSummaryTs) === curTs) _pnSetRefreshBanner(''); }, 4000);
    } else {
      // Doctor already typing — never clobber a draft. Save will warn.
      _pnSetRefreshBanner('\u26A0 ' + who + ' saved a newer version \u2014 you\u2019ll be asked to merge on Save', 'warn');
    }
  }
  syncFromSheets().catch(function(){}).then(function() {
    check(false);
    // A sync already in flight makes the call above a no-op skip — check
    // again after it has had time to land.
    setTimeout(function() { check(true); }, 3000);
  });
}

// v5.19: after the server refused a save as stale (Crud v3.23 summary
// guard — another doctor's newer notes landed after this editor opened and
// before our own delta could show them): put the server's version back on
// the local patient, then reopen the editor with their text + our draft
// appended, exactly like the Cancel branch of the local collision check.
// Step 1 — called by push() itself for ANY refused summary save (first try,
// a 20s-timeout retry, or a merge re-assert): put the server's summary
// group on the local row, park the refused text as a draft, toast.
window._pnLostDraft = window._pnLostDraft || {};
function _pnApplyStaleRow(pid, srvPat, draft) {
  var p = pid ? getP(pid) : null;
  if (!p) return;
  if (srvPat && typeof srvPat === 'object' && String(srvPat.id || pid) === String(pid)) {
    p.summary          = srvPat.summary == null ? '' : String(srvPat.summary);
    p.summaryUpdatedAt = srvPat.summaryUpdatedAt == null ? '' : String(srvPat.summaryUpdatedAt);
    p.summaryUpdatedBy = srvPat.summaryUpdatedBy == null ? '' : String(srvPat.summaryUpdatedBy);
    if (srvPat.fieldTs != null) p.fieldTs = typeof srvPat.fieldTs === 'string' ? srvPat.fieldTs : JSON.stringify(srvPat.fieldTs);
  }
  if (draft != null && String(draft).trim() && String(draft).trim() !== String(p.summary || '').trim()) {
    window._pnLostDraft[String(pid)] = String(draft);
  }
  sv('patients', st.patients);
  try { render(); } catch (e) {}
  var _who = (srvPat && srvPat.summaryUpdatedBy) ? String(srvPat.summaryUpdatedBy) : 'another doctor';
  var _nm  = [String(p.first || ''), String(p.last || '').toUpperCase()].filter(Boolean).join(' ');
  try { showToast('Notes for ' + _nm + ' NOT saved \u2014 ' + _who + ' updated them first. Open the notes to merge.', 'error'); } catch (e) {}
}
// Step 2 — the notes editor reopens on THEIR text with the parked draft
// appended (openPatientNotes does the append whenever a draft is parked).
function _pnApplyStaleAndMerge(pid, srvPat, draft) {
  _pnApplyStaleRow(pid, srvPat, draft);
  openPatientNotes(pid);
}

async function savePatientNotes(pid) {
  var p = getP(pid);
  if (!p) return;
  var ta = document.getElementById('pn-text');
  if (!ta) return;

  var newText = ta.value.trim();
  var alias   = (st.doc && st.doc.alias) || '';

  // v4.73: nothing changed — close without saving (a no-op save would still
  // restamp attribution and win future conflicts for no reason).
  if (newText === String(p.summary || '').trim()) {
    hideModal('pt-notes-modal');
    return;
  }

  // v5.19: the baseline this editor opened on (re-baselined by refresh-on-
  // open). Sent wire-only; the server refuses the save if the row has been
  // given a NEWER summary since — see _pnApplyStaleAndMerge above.
  var _base = String(window._pnOpenSummaryTs || '0');

  // v4.73: COLLISION CHECK — someone else's edit landed (via sync) while this
  // modal was open. Warn instead of silently overwriting their text.
  var _curTs = String(p.summaryUpdatedAt || '');
  if (_curTs !== (window._pnOpenSummaryTs || '') &&
      String(p.summary || '') !== (window._pnOpenSummary || '')) {
    var _who = p.summaryUpdatedBy || 'another doctor';
    var _overwrite = confirm('These notes were updated by ' + _who +
      ' while you were editing.\n\n' +
      'OK — save YOUR version (replaces theirs)\n' +
      'Cancel — view their latest version; your draft is kept below it so you can merge, then Save');
    // v5.19: "OK" means overwrite what the device has ALREADY seen — send
    // that version as the base so the server's guard lets it through.
    if (_overwrite) _base = _curTs;
    if (!_overwrite) {
      var _draft = newText;
      openPatientNotes(pid);   // re-opens with the latest text + fresh baseline
      setTimeout(function() {
        var ta2 = document.getElementById('pn-text');
        if (ta2) {
          ta2.value = String(getP(pid).summary || '') +
            '\n\n----- your unsaved draft (merge above, delete this line, then Save) -----\n' + _draft;
        }
      }, 160);
      return;
    }
  }

  var _hotSnap = snapHot(p);   // v4.73
  p.summary          = newText;
  p.summaryUpdatedAt = String(Date.now());
  p.summaryUpdatedBy = alias;
  stampChangedGroups(p, _hotSnap);   // v4.73: summary group tap timestamp

  sv('patients', st.patients);
  logChange(p, 'Summary updated', alias);

  hideModal('pt-notes-modal');
  showSaved('Notes saved');

  if (SHEETS_URL) {
    window._lastPushStale = null;
    var _ok = await push('savePatient', p, { summaryBase: _base });
    var _st = window._lastPushStale;
    if (!_ok && _st && _st.stale && _st.field === 'summary' &&
        (!_st.patient || !_st.patient.id || String(_st.patient.id) === String(pid))) {
      window._lastPushStale = null;
      openPatientNotes(pid);   // push() already applied the server row + parked the draft
    }
  }
}

// ── Claim history view (existing) ──────────────────────────────────────

function openPatientSummary(pid) {
  // v5.08: this is the claims/billing "baseball card" screen — the D/C and
  // Claim-Hx footer buttons that lead here are already hidden for residents
  // (05_render.js cardFootHtml), but this redirect is defense-in-depth for
  // any other path in. Send a resident to the plain notes modal instead —
  // that's the actual summary-edit surface they're meant to use.
  if (isResident()) { openPatientNotes(pid); return; }
  var p = getP(pid);
  // v4.99: never fail silently. Before, a missing patient (the archive-recall
  // bug) made this function return with no UI change at all — the tap simply
  // did nothing and there was no way to tell why.
  if (!p || !p.id) {
    showToast('That patient is not loaded — search the archive and tap Recall.');
    return;
  }
  _cvActiveType = null;  // reset legend pill selection for fresh open
  _cvDocAlias   = null;  // reset calendar performing-doctor to signed-in default
  window._cvBQClaims = [];  // reset archived (BigQuery) claims for fresh open

  // All claims for this patient (Sheet + any already-loaded BQ archive),
  // sorted oldest → newest. _cvBQClaims is empty on first open and is filled
  // asynchronously by _augmentSummaryWithBQ() below, which then re-renders.
  var claims = _cvClaimsFor(p);

  // Default calendar month (v4.99). Both branches used to resolve to today's
  // month, which is right for a patient on service and useless for a recalled
  // one — a June admission opened on an empty August grid and read as "no
  // claims" until you happened to page back. Now: the month of the newest
  // claim on record, else the discharge month, else today.
  var nowD = new Date();
  var _cvSeedMs = 0;
  for (var _ci = claims.length - 1; _ci >= 0; _ci--) {
    var _cm = parseDMYsafe(claims[_ci].date);
    if (_cm && _cm > _cvSeedMs) _cvSeedMs = _cm;
  }
  // parseDMYsafe returns 0 (or NaN) on malformed input — truthiness guards
  // keep a bad dischargeDate from seeding the calendar to January 1970.
  if (!_cvSeedMs && p.dischargeDate) _cvSeedMs = parseDMYsafe(p.dischargeDate) || 0;
  if (!_cvSeedMs && p.admitDate)     _cvSeedMs = parseDMYsafe(p.admitDate) || 0;
  if (_cvSeedMs && !isNaN(_cvSeedMs)) {
    var _sD = new Date(_cvSeedMs);
    window._cvMonth = new Date(_sD.getFullYear(), _sD.getMonth(), 1);
  } else {
    window._cvMonth = new Date(nowD.getFullYear(), nowD.getMonth(), 1);
  }

  var html = '';

  // v4.25: Sticky close button — always visible in top-right while scrolling.
  // Fixes the issue where the bottom Close button fell under iPhone's dynamic
  // home bar. Uses position:sticky so it stays at the top of the scroll
  // container without blocking the demographics card content.
  html += '<div style="position:sticky;top:0;z-index:10;display:flex;justify-content:flex-end;margin-bottom:-28px;pointer-events:none">' +
          '<button onclick="hideModal(\'pt-summary-modal\')" ' +
          'style="pointer-events:auto;width:32px;height:32px;border-radius:50%;border:none;' +
          'background:rgba(0,0,0,.10);font-size:18px;cursor:pointer;color:var(--text2);' +
          'display:flex;align-items:center;justify-content:center;font-family:inherit;' +
          'box-shadow:0 1px 4px rgba(0,0,0,.12);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)"' +
          ' title="Close">✕</button></div>';

  // Discharge gap banner — shown at the TOP while resolving gaps. Wrapped so it
  // can be refreshed in place (preserving the active legend pill) as gaps fill.
  html += '<div id="cv-disch-banner-wrap">' + _cvDischBannerHTML(p, claims) + '</div>';

  // ── Demographics card ────────────────────────────────
  html += '<div style="background:var(--blue-bg);border-radius:var(--r);padding:13px 14px;margin-bottom:13px;border:.5px solid #a8c4e8">';
  html += '<div style="display:flex;align-items:flex-start;justify-content:space-between">';
  html +=   '<div>';
  html +=     '<div style="display:flex;align-items:center;gap:7px">' +
              '<div style="font-size:17px;font-weight:800;letter-spacing:-.4px;color:var(--blue-t)">' + esc(p.last) + ', ' + esc(p.first) + '</div>' +
              '<button class="summary-pencil-btn" data-pid3="' + p.id + '" onclick="ptSummaryEdit(this)" title="Edit patient">' +
                '<svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/>' +
                '<path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>' +
              '</button>' +
              '</div>';
  if (p.dob)  html += '<div style="font-size:12px;color:var(--blue-t);opacity:.8;margin-top:2px">DOB ' + esc(dispDate(p.dob)) + (p.sex ? ' &bull; ' + p.sex : '') + '</div>';
  if (p.phn)  html += '<div style="font-size:12px;color:var(--blue-t);opacity:.8;margin-top:1px">PHN ' + esc(p.phn) + '</div>';
  html +=   '</div>';
  // Discharge badge if applicable
  if (p.discharged) {
    var daysAgo = dischargeDaysAgo(p);   // calendar days, prefers dischargeDate
    var dcLabel = (daysAgo == null) ? '' : (daysAgo <= 0 ? 'today' : daysAgo + 'd ago');
    html += '<span class="chip chip-grey" style="margin-top:3px">Discharged' + (dcLabel ? ' ' + dcLabel : '') + '</span>';
  }
  html += '</div>';

  // Location / care row
  html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">';
  if (p.consultOnly) html += '<span class="chip chip-blue" style="background:var(--purple-bg,#eeeaf8);color:var(--purple-t,#3b2d6e)">Consult only</span>';
  if (p.ward) html += '<span class="chip chip-blue">' + wardLabel(p.ward) + (p.bed ? ' Rm ' + p.bed : '') + '</span>';
  var careLabel = { daily:'MRP daily', directive:'Directive', combined:'Combined daily', ccu:'CCU daily' };
  if (p.mrp) html += '<div style="font-size:11px;color:var(--blue-t);opacity:.8;margin-top:4px">MRP: ' + esc(p.mrp) + '</div>';
  if (p.care) html += '<span class="chip chip-grey">' + (careLabel[p.care] || p.care) + '</span>';
  if (p.list === 'off') html += '<span class="chip chip-amber">Off service</span>';
  html += '</div>';

  // Referring MD + diagnosis
  if (p.refbyName || p.refby) {
    html += '<div style="font-size:11px;color:var(--blue-t);opacity:.8;margin-top:7px">Referred by ' + esc(p.refbyName || p.refby) + (p.refby ? ' #' + p.refby : '') + '</div>';
  }
  if (p.icd) {
  }
  // Discharge summary line — "Discharged by (initials) on (date)".
  // dischargedBy is captured at discharge time going forward; discharges made
  // before this field existed show the date only.
  if (p.discharged) {
    var _dcDate = p.dischargeDate || '';
    if (!_dcDate && p.dischargedAt) {
      var _dcMs = parseDischargedAt(p.dischargedAt);
      if (_dcMs) _dcDate = fmtD(new Date(_dcMs));
    }
    var _dcBy = (p.dischargedBy != null) ? String(p.dischargedBy).trim() : '';
    if (_dcDate || _dcBy) {
      html += '<div style="font-size:11px;font-weight:700;color:var(--red-t);margin-top:7px">' +
              'Discharged ' + (_dcBy ? 'by ' + esc(_dcBy) + ' ' : '') +
              (_dcDate ? 'on ' + esc(_dcDate) : '') + '</div>';
    }
  }
  html += '</div>'; // end demographics card

  // ── Claims section — toggle (Calendar default) + List/Calendar views (v3.27) ─
  var addClaimFn2 = p.discharged ? 'openClaimFromDischarged' : 'openClaimScreen';
  html += '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:9px">';
  html +=   '<div id="cv-claim-count" style="font-size:10px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.5px">' +
            claims.length + ' claim' + (claims.length !== 1 ? 's' : '') + ' on record</div>';
  html +=   '<div style="display:flex;gap:6px">' +
              '<button class="pt-addclaim-btn" data-pid2="' + p.id + '" data-fn2="' + addClaimFn2 + '" onclick="ptSummaryAddClaim(this)">+ Add claim</button>' +
            '</div>';
  html += '</div>';

  // Calendar (90% width, centred) + list below — no toggle
  html += '<div id="cv-view-cal" style="width:90%;margin:0 auto 0">' + _ptSummaryCalendarHTML(p, claims) + '</div>';

  html += '<div id="cv-view-list" style="margin-top:14px">' + _ptSummaryListHTML(p, claims) + '</div>';

  document.getElementById('pt-summary-content').innerHTML = html;
  showModal('pt-summary-modal');

  // Stash the patient id for calendar interactions
  window._cvPid = p.id;
  // Pull the patient's older (submitted + archived) claims from BigQuery and
  // merge them into the view. Nightly maintenance purges submitted claims from
  // the Sheet after discharge, so without this an older/re-admitted patient's
  // history reads "0 claims on record" while the data lives only in BQ.
  _augmentSummaryWithBQ(p);
}

// ── Merge Sheet claims with cached BigQuery archive claims for a patient ──
// _cvBQClaims holds normalized, display-only claims pulled from the warehouse
// for the currently-open patient. Sheet claims win on id collision (they may be
// newer / still editable). Used by the calendar, list, and gap calc so archived
// history appears everywhere the live claims do.
function _cvClaimsFor(p) {
  if (!p) return [];
  var local = (st.claims || []).filter(function(c) { return c.phn && p.phn && samePhn(c.phn, p.phn); });
  var have = {};
  local.forEach(function(c) { if (c.id != null) have[String(c.id)] = true; });
  var merged = local.slice();
  (window._cvBQClaims || []).forEach(function(c) {
    if (c && c.phn && p.phn && samePhn(c.phn, p.phn) && !have[String(c.id)]) merged.push(c);
  });
  merged.sort(function(a, b) { return parseDMY(a.date) - parseDMY(b.date); });
  return merged;
}

// Normalize one BigQuery claim row (getClaimsByPhn shape) into the app's claim
// shape. BQ uses feeCode/serviceDate/billingDoc/claimId; the query omits phn so
// we stamp the one we searched. Flagged _archived → rendered read-only (these
// are already submitted; edits/resubmits go through iClinic, not the app).
function _bqClaimToLocal(b, phn) {
  if (!b) return null;
  var date = b.serviceDate || '';
  if (!date && b.serviceDateParsed) {
    var m = String(b.serviceDateParsed).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) date = ('0' + m[3]).slice(-2) + '/' + ('0' + m[2]).slice(-2) + '/' + m[1];
  }
  if (!b.claimId || !date) return null;
  return {
    id:        b.claimId,
    alias:     b.billingDoc || '',
    fee:       String(b.feeCode || '').replace(/\.0+$/, ''),
    icd:       String(b.icd || '').replace(/\.0+$/, ''),
    units:     parseFloat(b.units) || 1,
    date:      date,
    loc:       b.loc || '',
    fac:       b.fac || '',
    startTime: b.startTime || '',
    endTime:   b.endTime || '',
    notes:     b.notes || '',
    refby:     String(b.refby || '').replace(/\.0+$/, ''),
    refbyName: b.refbyName || '',
    last:      b.last || '',
    first:     b.first || '',
    phn:       phn,
    dob:       b.dob || '',
    sex:       b.sex || '',
    ward:      b.ward || '',
    room:      b.room || '',
    source:    b.source || 'BQ',
    submitted: String(b.submitted) === 'true',
    _archived: true            // display-only — lives in BigQuery, not the Sheet
  };
}

// Async: fetch this patient's archived claims from BigQuery (action=claimHistory
// → getClaimsByPhn) and re-render the summary in place. Best-effort: silent on
// failure, and guarded so a slow response for a closed/!switched modal is dropped.
function _augmentSummaryWithBQ(p) {
  if (!p || !p.phn || !SHEETS_URL || !SHARED_KEY) return;
  var phnQ = String(p.phn).replace(/\D/g, '');
  if (phnQ.length !== 10) return;   // BQ getClaimsByPhn requires a 10-digit PHN
  var openedPid = p.id;
  _cvSetClaimCountLoading(true);
  fetch(SHEETS_URL + '?action=claimHistory&key=' + encodeURIComponent(SHARED_KEY) +
        '&phn=' + encodeURIComponent(phnQ) + '&_t=' + Date.now())
    .then(function(r) { return r.json(); })
    .then(function(j) {
      if (window._cvPid !== openedPid) return;   // modal closed or switched patient
      if (!j || j.ok === false || !Array.isArray(j.claims)) { _cvSetClaimCountLoading(false); return; }
      window._cvBQClaims = j.claims.map(function(b) { return _bqClaimToLocal(b, phnQ); })
                                   .filter(function(c) { return !!c; });
      _cvRerenderAfterBQ(p);
    })
    .catch(function() { if (window._cvPid === openedPid) _cvSetClaimCountLoading(false); });
}

// Toggle a small "loading archive…" suffix on the claim-count line.
function _cvSetClaimCountLoading(on) {
  var cc = document.getElementById('cv-claim-count');
  if (!cc) return;
  var base = cc.getAttribute('data-base') || cc.textContent.replace(/\s*·.*$/, '');
  cc.setAttribute('data-base', base);
  cc.innerHTML = on ? esc(base) + ' · loading archive…' : esc(base);
}

// Re-render calendar + list + discharge banner + claim count after BQ merge.
function _cvRerenderAfterBQ(p) {
  var claims = _cvClaimsFor(p);
  var calEl  = document.getElementById('cv-view-cal');
  if (calEl) { calEl.innerHTML = _ptSummaryCalendarHTML(p, claims); _cvRestoreActivePill(); }
  var listEl = document.getElementById('cv-view-list');
  if (listEl) listEl.innerHTML = _ptSummaryListHTML(p, claims);
  var bnEl   = document.getElementById('cv-disch-banner-wrap');
  if (bnEl)   bnEl.innerHTML = _cvDischBannerHTML(p, claims);
  var arch = claims.filter(function(c) { return c._archived; }).length;
  var cc = document.getElementById('cv-claim-count');
  if (cc) {
    var txt = claims.length + ' claim' + (claims.length !== 1 ? 's' : '') + ' on record';
    cc.setAttribute('data-base', txt);
    cc.innerHTML = esc(txt) + (arch ? ' · ' + arch + ' from archive' : '');
  }
}

// ═════════════════════════════════════════════════════════════════════════
// v3.27 — Calendar view of patient claims
// ═════════════════════════════════════════════════════════════════════════

// Switch between list & calendar inside the patient summary modal
function togglePtSummaryView(view) {
  var listEl = document.getElementById('cv-view-list');
  var calEl  = document.getElementById('cv-view-cal');
  var tL = document.getElementById('cv-tog-list');
  var tC = document.getElementById('cv-tog-cal');
  if (!listEl || !calEl) return;
  if (view === 'list') {
    listEl.style.display = '';
    calEl.style.display  = 'none';
    if (tL) tL.classList.add('on');
    if (tC) tC.classList.remove('on');
  } else {
    listEl.style.display = 'none';
    calEl.style.display  = '';
    if (tL) tL.classList.remove('on');
    if (tC) tC.classList.add('on');
  }
}

// ── Existing list rendering — extracted into a helper so it can live in a div ──
function _ptSummaryListHTML(p, claims) {
  if (!claims.length) {
    return '<div class="empty" style="padding:16px 0">No claims recorded yet for this patient.</div>';
  }
  // Group by date for easier reading (oldest → newest, since claims arrive sorted that way)
  var byDate = {};
  var dateOrder = [];
  claims.forEach(function(c) {
    if (!byDate[c.date]) { byDate[c.date] = []; dateOrder.push(c.date); }
    byDate[c.date].push(c);
  });

  var html = '';
  dateOrder.forEach(function(date) {
    var dayClaims = byDate[date];
    html += '<div style="font-size:11px;font-weight:700;color:var(--text2);margin:10px 0 5px;padding-bottom:4px;border-bottom:.5px solid var(--border)">' + dispDate(date) + '</div>';
    dayClaims.forEach(function(c) {
      var feeLabel = getFeeLabel(c.fee);
      var dxLabel  = icdShortLabel(c.icd);
      if (dxLabel.length > 45) dxLabel = dxLabel.slice(0, 42) + '…';
      var isCCU = c.fee === 'CCU_DAILY' || c.fee === '1411' || c.fee === '1421' || c.fee === '1431' || isIcuCompFee(c.fee);
      var isPhone  = isPhoneAdviceClaim(c);   // PhoneAdvice web-form / phone consult
      var feeMeta  = FEES.find(function(f) { return f.code === c.fee; });
      // Phone consults get a dark-blue chip so they stand out from in-person
      // consults (yellow). CCU stays red; everything else keeps its catalogue clr.
      var feeChip  = isPhone ? 'chip-navy' : (isCCU ? 'chip-red' : (feeMeta && feeMeta.clr) || 'chip-grey');

      html += '<div style="display:flex;align-items:flex-start;gap:9px;padding:7px 0;border-bottom:.5px solid var(--border)">';
      html +=   '<div style="min-width:52px;flex-shrink:0">';
      html +=     '<span class="' + feeChip + '" style="font-size:11px;font-weight:700;font-family:monospace;padding:2px 6px;border-radius:4px;display:inline-block">' + esc(c.fee === 'CCU_DAILY' ? '1411/21/31' : c.fee) + '</span>';
      if (c.units && c.units > 1) html += '<div style="font-size:9px;color:var(--text3);margin-top:2px">×' + c.units + '</div>';
      html +=   '</div>';
      html +=   '<div style="flex:1;min-width:0">';
      html +=     '<div style="font-size:12px;font-weight:600">' + esc(feeLabel) + '</div>';
      html +=     '<div style="font-size:10px;color:var(--text2);margin-top:2px">' + esc(dxLabel) + '</div>';
      if (c.notes) html += '<div style="font-size:10px;color:var(--amber-t);margin-top:2px;font-style:italic">' + esc(c.notes) + '</div>';
      // v5.52: show the KB follow-up note on a flagged claim.
      if (c.followUp && c.followUpNote) html += '<div style="font-size:10px;color:var(--green-t);margin-top:2px">\u2691 KB follow-up: ' + esc(c.followUpNote) + '</div>';
      html +=   '</div>';
      html +=   '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px;flex-shrink:0">';
      html +=     '<div style="font-size:10px;color:var(--text3);text-align:right">' + esc(c.alias || '—');
      if (c.startTime) {
        var displayTime = fmtStartTime(c.startTime);
        if (displayTime && displayTime.length <= 5 && !/T|Z|\d{4}-/.test(displayTime)) {
          html += '<div style="margin-top:1px">' + esc(displayTime) + '</div>';
        }
      }
      html +=     '</div>';
      if (c._archived) {
        // Submitted + archived in BigQuery — read-only in the app. Edits/resubmits
        // go through iClinic, not here.
        html +=   '<span class="chip chip-grey" style="font-size:8px;padding:1px 5px;white-space:nowrap" ' +
                  'title="Submitted and archived in BigQuery. Edit or resubmit via iClinic, not the app.">submitted</span>';
      } else {
        // v5.52 (2026-11-02, Kathryn): KB billing follow-up flag, same button and
        // mandatory-note modal as Today's Claims, so any claim still on the Sheet
        // (any date, any doctor) can be flagged from Claim History. Archived (BQ)
        // rows above stay read-only — they are not in st.claims to save.
        html +=   '<div style="display:flex;gap:4px;align-items:center">';
        html +=     _cfFlagBtn(c, 'hx');
        html +=     '<button class="claim-action-btn claim-edit-btn" data-cid="' + c.id + '" data-pid="' + p.id + '" onclick="openClaimEdit(this)" title="Edit claim">✎</button>';
        // v5.78: no ✕ once a claim has gone to MSP — fix those in iClinic.
        if (String(c.submitted) !== 'true') {
          html +=   '<button class="claim-action-btn claim-del-btn"  data-cid="' + c.id + '" data-pid="' + p.id + '" onclick="deleteClaimBtn(this)" title="Delete claim">✕</button>';
        }
        html +=   '</div>';
      }
      html +=   '</div>';
      html += '</div>';
    });
  });
  return html;
}

// ── Calendar view ─────────────────────────────────────────────────────────
// Returns 'ccu' (CCU/ICU ward + MRP role) | 'daily' (MRP role, non-CCU ward) | null
function _cvGapRuleForPatient(p) {
  if (!p) return null;
  // gap-scope fix 2026-07-04: billing gaps are only a genuine missed-billing when
  // Cardiology is the MRP — the cardiologist rounds and bills every day, so an
  // unbilled day is a true gap. Consulting / directive-care patients bill only on
  // the days they are seen, so gaps in their run are EXPECTED and must NOT trigger
  // the discharge gap gate (the 2026-06-28 billing-pattern rule pulled them in and
  // forced JW to write "directive care" gap notes to clear them — unnecessary).
  // role==='mrp' is bidirectionally locked to mrp==='Cardiology' in the edit form;
  // accept either flag so a half-set record on a real MRP patient is still gated.
  var isMrpCardiology = (p.role === 'mrp') || (p.mrp === 'Cardiology');
  if (!isMrpCardiology) return null;
  // CCU vs daily: a CCU care flag, a CCU/ICU ward, or any CCU-band claim → 'ccu'.
  var hasCcu = false;
  (st.claims || []).forEach(function(c) {
    if (!c.phn || !p.phn || !samePhn(c.phn, p.phn)) return;
    var fee = String(c.fee || '').trim();
    if (fee === '1411' || fee === '1421' || fee === '1431' || fee === 'CCU_DAILY' || isIcuCompFee(fee)) hasCcu = true;
  });
  var ccuWards = ['CCU','CSICU','ICUA','ICUB','ICUD'];
  if (p.care === 'ccu' || hasCcu || ccuWards.indexOf(p.ward) !== -1) return 'ccu';
  return 'daily';
}

// Returns { startMs, endMs } — admission span as epoch ms, end = dischargeDate or today
function _cvAdmitSpan(p) {
  if (!p || !p.phn) return null;
  // gap-span fix 2026-06-27: span START = the first consult (33010/33012) or
  // CCU admission (1411) claim — the true start of the MRP's daily-billing
  // obligation. Falls back to p.admitDate, then the earliest claim of any type.
  // Previously this required p.admitDate and returned null when it was blank,
  // silently SKIPPING the gap check for any patient with no admit date
  // (phone stubs, quick manual adds).
  var SPAN_ANCHOR = { '33010':1, '33012':1, '1411':1 };
  var anchorMs = 0, earliestAnyMs = 0;
  st.claims.forEach(function(c) {
    if (!samePhn(c.phn, p.phn)) return;
    var cms = parseDMYsafe(c.date);
    if (!cms) return;
    if (!earliestAnyMs || cms < earliestAnyMs) earliestAnyMs = cms;
    if (SPAN_ANCHOR[String(c.fee || '').trim()] && (!anchorMs || cms < anchorMs)) anchorMs = cms;
  });
  var admitMs = p.admitDate ? parseDMYsafe(p.admitDate) : 0;
  var startMs = anchorMs || admitMs || earliestAnyMs;
  if (!startMs) return null;
  var endMs;
  if (p.discharged && p.dischargeDate) {
    endMs = parseDMYsafe(p.dischargeDate);
  }
  // v4.26: Fall back to dischargedAt timestamp when dischargeDate is blank.
  // disch78717/dischSimple set dischargedAt but not dischargeDate — without
  // this fallback the span extends to today and shows false gaps.
  if (!endMs && p.discharged && p.dischargedAt) {
    var ts = typeof p.dischargedAt === 'number' ? p.dischargedAt : parseFloat(p.dischargedAt);
    if (ts > 0) {
      var dt = new Date(ts);
      endMs = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
    }
  }
  if (!endMs) {
    // Fall back to today
    var now = new Date();
    endMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  }
  return { startMs: startMs, endMs: endMs };
}

// Cell-colour background per claim type — MUST match the .cv-day.cv-<type>
// CSS rules exactly, so a 2-claim diagonal split aligns with the solid cells.
var CV_TYPE_BG = {
  phone:'#5f75b0',                                            // softened dark blue (≈ rgba(27,58,143,.7) over white)
  consult:'#ffcf73', ccu:'#f08585', daily:'#3fa658',
  directive:'#8eb5fa', combined:'#b8e6c4'
};

// All distinct claim-colour types present on a day, in priority order
// (consult > ccu > daily > directive > combined). Single classification
// used for both the dominant cell colour and the 2-claim diagonal split.
function _cvDayTypes(dayClaims) {
  if (!dayClaims || !dayClaims.length) return [];
  var has = { phone:false, consult:false, ccu:false, daily:false, directive:false, combined:false, procedure:false };
  var hasAny = false;
  dayClaims.forEach(function(c) {
    hasAny = true;
    // Phone-advice (PhoneAdvice web-form / 10001) — checked first so it owns the
    // day colour (dark blue) rather than falling into the consult bucket.
    if (isPhoneAdviceClaim(c)) has.phone = true;
    // Consults (full / limited / emergency / prolonged counselling)
    else if (c.fee === '33010' || c.fee === '33012' || c.fee === '33005' || c.fee === '33014') has.consult = true;
    // CCU bands (raw tap + days 1 / 2-7 / 8-30 / 31+)
    else if (c.fee === 'CCU_DAILY' || c.fee === '1411' || c.fee === '1421' || c.fee === '1431' || c.fee === '1441' || isIcuCompFee(c.fee)) has.ccu = true;
    // Directive visit
    else if (c.fee === '33006') has.directive = true;
    // 33008 is both daily AND combined daily — differentiate by note presence
    // (combined daily care from the calendar always adds an "<icd> — <reason>" note)
    else if (c.fee === '33008') {
      if (c.notes && String(c.notes).trim()) has.combined = true;
      else has.daily = true;
    }
    // Bedside procedures (cardioversion, pericardiocentesis, temp pacemaker, central line)
    else if (c.fee === '33025' || c.fee === '33030' || c.fee === '00751' || c.fee === '00017') has.procedure = true;
    // 78717 (complex discharge) / 78720 (MOST) are extras that piggyback on a
    // regular visit — they fall through to the hasAny fallback below.
  });
  var out = ['phone','consult','ccu','daily','directive','combined','procedure'].filter(function(t) { return has[t]; });
  // Fallback — any claim on the day deserves *some* colour so the doctor sees it
  if (!out.length && hasAny) out.push('consult');
  return out;
}

// Single dominant cell-colour key, or null. Priority order per _cvDayTypes.
function _cvDominantType(dayClaims) {
  return _cvDayTypes(dayClaims)[0] || null;
}

// Build the list of gap days (DD/MM/YYYY strings) for a patient
function _cvGapDays(p, claims) {
  var span = _cvAdmitSpan(p);
  var rule = _cvGapRuleForPatient(p);
  if (!span || !rule) return [];
  var todayMs = parseDMYsafe(TODAY);
  // Build a set of claimed days (any visit fee counts as occupying the day)
  var claimedSet = {};
  claims.forEach(function(c) {
    var ms = parseDMYsafe(c.date);
    if (ms) claimedSet[ms] = true;
  });
  // A day the MD explained at discharge ("Note for Billing to understand gap")
  // is resolved — treat it as occupied so it's not a gap and the discharge
  // hard-gate can proceed once every day is filled OR explained.
  (st.gapNotes || []).forEach(function(g) {
    if (!samePhn(g.phn, p.phn)) return;
    var gms = parseDMYsafe(g.date);
    if (gms) claimedSet[gms] = true;
  });
  var gaps = [];
  // Don't flag today as a gap — doctor may still be rounding
  // v5.53 (2026-11-03): step by CALENDAR day (dayAddMs, 04_billing.js), not
  //   += 24 h. On a device still using the old fall-back rule, 01/11/2026 was
  //   25 h long, so every step after it landed on 23:00 the day before, never
  //   matched a claimed midnight, and the discharge gate showed a "billing gap"
  //   on an already-billed day (ASodhi, 03/11/2026). "Yesterday" is also a
  //   calendar step now (todayMs - 24 h skips a day after a 23-hour day).
  var endMs = Math.min(span.endMs, dayAddMs(todayMs, -1));
  for (var d = span.startMs; d <= endMs; d = dayAddMs(d, 1)) {
    if (!claimedSet[d]) {
      var dt = new Date(d);
      gaps.push(pad(dt.getDate()) + '/' + pad(dt.getMonth()+1) + '/' + dt.getFullYear());
    }
  }
  return gaps;
}

// CCU fee for a specific date based on consecutive prior CCU days.
// v5.51 (2026-11-02): now delegates to ccuFeeForDate (04_billing.js) — this
// was a second copy of the same fixed-24-hour date maths that broke across the
// 01/11/2026 clock change (see ccuFeeForDate). One implementation, so the
// calendar and the quick buttons can never disagree on the band again.
function _cvCcuFeeForDate(p, dateStr) {
  return ccuFeeForDate(p, dateStr);
}

// Build calendar HTML
function _ptSummaryCalendarHTML(p, claims) {
  // Index claims by DD/MM/YYYY — normalize each claim's date first since
  // claims that round-trip through Sheets may come back as a Date object or
  // ISO string instead of DD/MM/YYYY (see fmtClaimDate defensive logic).
  var byDate = {};
  claims.forEach(function(c) {
    var dateKey = fmtClaimDate(c.date);  // always DD/MM/YYYY after this
    if (!dateKey) return;
    if (!byDate[dateKey]) byDate[dateKey] = [];
    byDate[dateKey].push(c);
  });

  var span = _cvAdmitSpan(p);
  var rule = _cvGapRuleForPatient(p);
  var gaps = _cvGapDays(p, claims);

  // v4.26: Derive discharge date string for the red ring display. Falls back
  // to dischargedAt timestamp when dischargeDate is blank (same as _cvAdmitSpan).
  var _dischDateStr = p.dischargeDate || '';
  if (!_dischDateStr && p.discharged && p.dischargedAt) {
    var _dts = typeof p.dischargedAt === 'number' ? p.dischargedAt : parseFloat(p.dischargedAt);
    if (_dts > 0) {
      var _ddt = new Date(_dts);
      _dischDateStr = pad(_ddt.getDate()) + '/' + pad(_ddt.getMonth()+1) + '/' + _ddt.getFullYear();
    }
  }

  var month = window._cvMonth || (function() {
    var n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  })();

  var monthName = ['January','February','March','April','May','June','July','August','September','October','November','December'][month.getMonth()];
  var year = month.getFullYear();

  var html = '';

  // Legend — Gap is view-only; Consult opens the consult card; CCU/Daily/
  // Directive/Combined daily are sticky type-selector pills.
  html += '<div class="cv-legend">' +
            '<button class="cv-lg-pill cv-lgp-consult"  id="cv-lgp-consult"  onclick="_cvOpenConsultCard()"><div class="cv-sw" style="background:#ffcf73"></div>Consult</button>' +
            '<button class="cv-lg-pill cv-lgp-ccu"       id="cv-lgp-ccu"       onclick="_cvSelectLegend(\'ccu\',this)"><div class="cv-sw" style="background:#f08585"></div>CCU</button>' +
            '<button class="cv-lg-pill cv-lgp-daily"     id="cv-lgp-daily"     onclick="_cvSelectLegend(\'daily\',this)"><div class="cv-sw" style="background:#3fa658"></div>Daily</button>' +
            '<button class="cv-lg-pill cv-lgp-directive" id="cv-lgp-directive" onclick="_cvSelectLegend(\'directive\',this)"><div class="cv-sw" style="background:#8eb5fa"></div>Directive</button>' +
            '<button class="cv-lg-pill cv-lgp-combined"  id="cv-lgp-combined"  onclick="_cvSelectLegend(\'combined\',this)"><div class="cv-sw" style="background:#b8e6c4"></div>Combined daily</button>' +
            '<div class="cv-lg"><div class="cv-sw" style="background:rgba(27,58,143,.7)"></div>Phone</div>' +
            (rule ? '<div class="cv-lg"><div class="cv-sw" style="background:#d4d4d8;border:1px dashed #8a8a92"></div>Gap</div>' : '') +
          '</div>' +
          '<div class="cv-tap-hint" id="cv-tap-hint"></div>';

  // Restore active pill highlight if a type was already selected
  if (window._cvActiveType) {
    var _restoreHint = html; // keep ref; actual DOM restore happens after render via _cvRestoreActivePill()
  }

  // Month nav
  html += '<div style="max-width:420px;margin:0 auto">';  // desktop width cap

  // Performing-doctor selector — applies to claims added by tapping a day
  // (legend-pill quick-add or the gap-fill picker). Defaults to the
  // signed-in doctor; change it when back-populating another doctor's days.
  var _cvCurDoc  = _cvDocAlias || (st.doc ? st.doc.alias : '');
  var _cvDocOpts = doctorsSorted().map(function(d) {
    return '<option value="' + esc(d.alias) + '"' + (d.alias === _cvCurDoc ? ' selected' : '') + '>' +
           esc(d.name || d.alias) + '</option>';
  }).join('');
  if (_cvDocOpts) {
    html += '<div style="display:flex;align-items:center;gap:8px;margin:2px 0 10px">' +
              '<span style="font-size:11px;font-weight:600;color:var(--text2);white-space:nowrap">Performing doctor</span>' +
              '<select id="cv-legend-doc" onchange="_cvSetDoc(this.value)" ' +
                'style="flex:1;padding:6px 9px;border:.5px solid var(--border2);border-radius:8px;' +
                'font-size:12px;font-family:inherit;background:var(--surface2);color:var(--text)">' +
                _cvDocOpts +
              '</select>' +
            '</div>';
  }

  html += '<div class="cv-nav">' +
            '<button onclick="_cvChangeMonth(-1)">‹</button>' +
            '<div class="cv-month">' + monthName + ' ' + year + '</div>' +
            '<button onclick="_cvChangeMonth(1)">›</button>' +
          '</div>';

  // Grid
  html += '<div class="cv-grid">';
  html +=   '<div class="cv-dow">Su</div><div class="cv-dow">Mo</div><div class="cv-dow">Tu</div>' +
            '<div class="cv-dow">We</div><div class="cv-dow">Th</div><div class="cv-dow">Fr</div>' +
            '<div class="cv-dow">Sa</div>';

  var firstDow = new Date(year, month.getMonth(), 1).getDay();
  var daysIn   = new Date(year, month.getMonth() + 1, 0).getDate();
  for (var i = 0; i < firstDow; i++) html += '<div class="cv-day cv-outside"></div>';

  var todayKey = TODAY;
  for (var d = 1; d <= daysIn; d++) {
    var dateStr = pad(d) + '/' + pad(month.getMonth()+1) + '/' + year;
    var dayClaims = byDate[dateStr] || [];
    var dayTypes = _cvDayTypes(dayClaims);
    var dominant = dayTypes[0] || null;
    var dayMs = new Date(year, month.getMonth(), d).getTime();
    var inSpan = span && dayMs >= span.startMs && dayMs <= span.endMs;
    var isGap = inSpan && rule && !dayClaims.length && dateStr !== todayKey;

    var cls = 'cv-day';
    var styleAttr = '';
    // v5.51 (2026-11-02): only COLOURED types may take a half of the split.
    // 'procedure' (00751 / 00017 / 33025 / 33030) has no entry in CV_TYPE_BG,
    // so CCU + cardioversion (Pt21 01/11) built "linear-gradient(…undefined…)",
    // the browser threw the whole background away and the day showed its
    // 1411 tag on a WHITE cell. Uncoloured types are now skipped.
    var _cvColTypes = dayTypes.filter(function(t) { return !!CV_TYPE_BG[t]; });
    if (!_cvColTypes.length && dayTypes.length) _cvColTypes = ['consult'];   // same fallback as _cvDayTypes
    if (_cvColTypes.length >= 2) {
      // Two (or more) claim types on this day — split the cell diagonally so
      // both colours show. Top-left triangle = highest-priority type; only
      // the top two are shown (a diagonal has two halves). A thin white seam
      // keeps the split clear even between the two similar greens.
      var cA = CV_TYPE_BG[_cvColTypes[0]], cB = CV_TYPE_BG[_cvColTypes[1]];
      styleAttr = ' style="background:linear-gradient(135deg,' +
                  cA + ' 0%,' + cA + ' 49.4%,#ffffff 49.4%,#ffffff 50.6%,' +
                  cB + ' 50.6%,' + cB + ' 100%);color:#1a1128"';
    } else if (_cvColTypes.length) {
      cls += ' cv-' + _cvColTypes[0];
    } else if (isGap) {
      cls += ' cv-gap';
    }
    if (dateStr === todayKey) cls += ' cv-today';
    if (p.discharged && _dischDateStr === dateStr) cls += ' cv-discharged';

    var tag = '';
    if (dominant === 'ccu') {
      // Show the band (1411 / 1421 / 1431)
      var ccuClaim = dayClaims.find(function(c) {
        return c.fee === '1411' || c.fee === '1421' || c.fee === '1431';
      });
      if (ccuClaim) tag = ccuClaim.fee;
    }

    var tappable = true;  // all in-month days tappable — active pill mode needs this
    var onclick = ' onclick="tapCalDay(\'' + dateStr + '\',event)"';
    html += '<div class="' + cls + '"' + styleAttr + onclick + '>' +
              '<div class="cv-num">' + d + '</div>' +
              (tag ? '<div class="cv-tag">' + tag + '</div>' : '') +
            '</div>';
  }

  html += '</div>'; // close cv-grid

  // Gap warning banner
  if (rule) {
    if (gaps.length === 0) {
      html += '<div class="cv-warn cv-warn-ok">' +
                '<div class="cv-warn-icon">✓</div>' +
                '<div class="cv-warn-body"><b>No billing gaps</b>' +
                '<span>Every ' + (rule === 'ccu' ? 'CCU' : 'MRP') + ' day in this admission has a claim.</span></div>' +
              '</div>';
    } else {
      var gapStr = gaps.slice(0, 4).map(function(g) {
        var parts = g.split('/');
        return parseInt(parts[0]) + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][parseInt(parts[1])-1];
      }).join(', ') + (gaps.length > 4 ? '…' : '');
      html += '<div class="cv-warn">' +
                '<div class="cv-warn-icon">⚠</div>' +
                '<div class="cv-warn-body"><b>' + gaps.length + ' billing gap' + (gaps.length>1?'s':'') + ' in this admission</b>' +
                '<span>' + gapStr + '. Tap a grey day to fill.</span></div>' +
              '</div>';
    }
  }

  html += '</div>'; // close max-width wrapper

  return html;
}

// Change month and re-render calendar in-place
function _cvChangeMonth(delta) {
  var m = window._cvMonth || new Date();
  window._cvMonth = new Date(m.getFullYear(), m.getMonth() + delta, 1);
  var pid = window._cvPid;
  if (!pid) return;
  var p = getP(pid);
  if (!p) return;
  var claims = _cvClaimsFor(p);
  var calEl = document.getElementById('cv-view-cal');
  if (calEl) { calEl.innerHTML = _ptSummaryCalendarHTML(p, claims); _cvRestoreActivePill(); }
}

// Legend pill selection — sticky type mode
var _cvActiveType = null;

// Calendar performing-doctor — sticky across month navigation within a
// single summary open. Null means "use the signed-in doctor". Reset on
// every openPatientSummary() so it always starts at the logged-in user.
var _cvDocAlias = null;

// Record the calendar performing-doctor dropdown choice.
function _cvSetDoc(alias) { _cvDocAlias = alias || null; }

// Resolve the performing doctor for a calendar quick-add: live dropdown
// value first, then the remembered choice, then the signed-in doctor.
function _cvCurrentDocAlias() {
  var sel = document.getElementById('cv-legend-doc');
  if (sel && sel.value) return sel.value;
  return _cvDocAlias || (st.doc ? st.doc.alias : '');
}

function _cvSelectLegend(type, btn) {
  var wasActive = _cvActiveType === type;
  _cvActiveType = wasActive ? null : type;
  window._cvRangeAnchor = null;   // reset Shift+tap range anchor on any pill change
  document.querySelectorAll('.cv-lg-pill').forEach(function(b) { b.classList.remove('active'); });
  if (!wasActive && btn) btn.classList.add('active');
  var hint = document.getElementById('cv-tap-hint');
  if (hint) {
    var labelMap = { ccu:'CCU', daily:'Daily', directive:'Directive', combined:'Combined daily' };
    hint.style.display = _cvActiveType ? '' : 'none';
    hint.style.color = _cvActiveType ? 'var(--blue-t)' : '';
    hint.textContent = _cvActiveType ? '↑ Tap any day to add ' + (labelMap[_cvActiveType] || _cvActiveType) + ' — tap pill again to cancel' : '';
  }
}

function _cvRestoreActivePill() {
  if (!_cvActiveType) return;
  var pill = document.getElementById('cv-lgp-' + _cvActiveType);
  if (pill) pill.classList.add('active');
  var hint = document.getElementById('cv-tap-hint');
  if (hint) {
    var labelMap = { ccu:'CCU', daily:'Daily', directive:'Directive', combined:'Combined daily' };
    hint.style.display = '';
    hint.style.color = 'var(--blue-t)';
    hint.textContent = '↑ Tap any day to add ' + (labelMap[_cvActiveType] || _cvActiveType) + ' — Shift+tap to fill a range — tap pill again to cancel';
  }
}

// Refresh the calendar + list + (discharge) gap banner IN PLACE, preserving the
// active legend pill so a selected type persists across day-taps / ranges.
// Used instead of a full openPatientSummary() re-render during quick-add.
function _cvRefreshSummary(pid) {
  var p = getP(pid); if (!p) return;
  var claims = _cvClaimsFor(p);
  var calEl = document.getElementById('cv-view-cal');
  if (calEl) { calEl.innerHTML = _ptSummaryCalendarHTML(p, claims); _cvRestoreActivePill(); }
  var listEl = document.getElementById('cv-view-list');
  if (listEl) listEl.innerHTML = _ptSummaryListHTML(p, claims);
  var bnEl = document.getElementById('cv-disch-banner-wrap');
  if (bnEl) bnEl.innerHTML = _cvDischBannerHTML(p, claims);
}

// Consult legend pill — opens the full consult card for the current patient.
// A consult is not a one-tap day add (it needs start/end times, MOST, CCFPP),
// so unlike the CCU/Daily/Directive pills it opens the consult form directly
// rather than arming a sticky day-tap mode.
function _cvOpenConsultCard() {
  var pid = window._cvPid;
  if (!pid) return;
  var p = getP(pid);
  if (!p) return;
  hideModal('pt-summary-modal');
  if (p.discharged) openClaimFromDischarged(pid);
  else              openClaimScreen(pid);
  selCT('consult');
}

// Tap a day — open details or the gap-fill picker
function tapCalDay(dateStr, ev) {
  var pid = window._cvPid;
  if (!pid) return;
  var p = getP(pid);
  if (!p) return;

  // Active legend pill mode — add that type directly without opening picker
  if (_cvActiveType) {
    var alias = _cvCurrentDocAlias();
    // Shift+tap fills a RANGE of the active type from the last-tapped day to
    // this one (ccu/daily/directive only — combined needs a per-day reason).
    if (ev && ev.shiftKey && window._cvRangeAnchor && _cvActiveType !== 'combined') {
      _cvApplyTypeRange(pid, window._cvRangeAnchor, dateStr, _cvActiveType, alias);
      window._cvRangeAnchor = dateStr;
      return;
    }
    window._cvRangeAnchor = dateStr;   // anchor for a subsequent Shift+tap range
    if (_cvActiveType === 'combined') {
      // Combined daily: reuse this patient's reason if one is already on file;
      // only prompt the first time (see _cvPriorCombinedReason).
      var prc = _cvPriorCombinedReason(p);
      if (prc) _cvFillClaim(pid, dateStr, 'combined', prc.note, prc.icd, alias);
      else     _cvShowCombinedForm(pid, dateStr, alias);
    } else {
      _cvFillClaim(pid, dateStr, _cvActiveType, '', null, alias);
    }
    return;
  }

  var dayClaims = st.claims.filter(function(c) {
    return samePhn(c.phn, p.phn) && c.date === dateStr;
  });
  if (dayClaims.length) {
    _cvShowDayDetails(pid, dateStr, dayClaims);
  } else {
    _cvShowPicker(pid, dateStr, _cvCurrentDocAlias());
  }
}

// Shift+tap range fill — apply the active legend type to every day from
// fromDate..toDate (inclusive). Skips days that already carry that type. CCU
// writes the CCU_DAILY placeholder (export consolidates to 1411/1421/1431).
function _cvApplyTypeRange(pid, fromDate, toDate, type, alias) {
  var p = getP(pid); if (!p) return;
  var a = parseDMY(fromDate), b = parseDMY(toDate);
  if (!a || !b) return;
  var lo = Math.min(a.getTime(), b.getTime()), hi = Math.max(a.getTime(), b.getTime());
  var feeMap = { ccu:'CCU_DAILY', daily:'33008', directive:'33006' };
  var fee = feeMap[type]; if (!fee) return;
  var CCU = { 'CCU_DAILY':1, '1411':1, '1421':1, '1431':1 };
  var added = 0;
  // v5.53 (2026-11-03): calendar-day step (dayAddMs) — += 24 h skipped the
  //   last day of a range that crossed the 01/11 fall-back on old-rule devices.
  for (var t = lo; t <= hi; t = dayAddMs(t, 1)) {
    var dt = new Date(t);
    var ds = pad(dt.getDate()) + '/' + pad(dt.getMonth() + 1) + '/' + dt.getFullYear();
    var dup = st.claims.some(function(c) {
      if (!samePhn(c.phn, p.phn) || c.date !== ds) return false;
      return (type === 'ccu') ? CCU[String(c.fee)] : (String(c.fee) === fee);
    });
    if (dup) continue;
    addClaim(p, fee, fee, 1, ds, 'I', null, null, null, alias);
    added++;
  }
  sv('patients', st.patients);
  sv('claims', st.claims);
  // v5.32: only the "nothing added" case is worth a toast.
  if (added) showSaved(added + ' ' + (type === 'ccu' ? 'CCU' : type) + ' day' + (added > 1 ? 's' : '') + ' added — ' + p.last);
  else showToast('Those days already billed — nothing added');
  _cvRefreshSummary(pid);
  render();
}

// Sheet showing all claims on a single day with edit/delete
function _cvShowDayDetails(pid, dateStr, dayClaims) {
  var rows = dayClaims.map(function(c) {
    var feeLabel = getFeeLabel(c.fee);
    var dxLabel  = icdShortLabel(c.icd);
    if (dxLabel.length > 45) dxLabel = dxLabel.slice(0, 42) + '…';
    var typeColor = 'var(--text)';
    // Match calendar legend: Consult=yellow, Daily=green, Combined=teal, Directive=skyblue, CCU=red, Modifier=blue, Procedure=purple, Discharge plan=green
    if (c.fee === '33010' || c.fee === '33012' || c.fee === '33014') typeColor = '#5a2700';            // consult yellow
    else if (c.fee === '33005')                                       typeColor = 'var(--red-t)';       // emergency consult
    else if (c.fee === 'CCU_DAILY' || c.fee === '1411' || c.fee === '1421' || c.fee === '1431' || c.fee === '1441' || isIcuCompFee(c.fee)) typeColor = 'var(--red-t)'; // CCU
    else if (c.fee === '33006')                                       typeColor = '#002461';            // directive sky-blue
    else if (c.fee === '33008' && c.notes)                            typeColor = 'var(--teal-t)';      // combined daily
    else if (c.fee === '33008')                                       typeColor = 'var(--green-t)';     // daily
    else if (c.fee === '33025' || c.fee === '33030' || c.fee === '00751' || c.fee === '00017') typeColor = 'var(--purple-t)'; // procedure
    else if (c.fee === '78717' || c.fee === '78720')                  typeColor = 'var(--green-t)';     // MOST / discharge plan
    else if (['1200','1201','1202','1205','1206','1207'].indexOf(c.fee) !== -1) typeColor = 'var(--blue-t)'; // modifiers
    return (
      '<div style="background:var(--surface2);border-radius:8px;padding:10px 12px;margin-bottom:8px">' +
        '<div style="display:flex;justify-content:space-between;font-weight:700;font-size:13px;color:' + typeColor + '">' +
          '<span>' + esc(feeLabel) + ' &bull; ' + esc(c.fee) + '</span>' +
          '<span>' + esc(c.alias || '—') + '</span>' +
        '</div>' +
        '<div style="font-size:11px;color:var(--text2);margin-top:4px">' + esc(dxLabel) + '</div>' +
        (c.startTime || c.endTime ? '<div style="font-size:11px;color:var(--text);margin-top:4px;font-weight:600">&#9201; ' + esc(c.startTime || '?') + ' &ndash; ' + esc(c.endTime || '?') + '</div>' : '') +
        (c.notes ? '<div style="font-size:11px;color:var(--amber-t);margin-top:4px;font-style:italic">' + esc(c.notes) + '</div>' : '') +
        (c.createdBy ? '<div style="font-size:10px;color:var(--text3);margin-top:4px">Submitted by ' + esc(c.createdBy) + (c.createdAt ? ' &middot; ' + auditTs(c.createdAt) : '') + '</div>' : '') +
        (c._archived
          ? '<div style="font-size:10px;color:var(--text3);margin-top:8px;font-style:italic">Submitted &amp; archived (BigQuery) — edit or resubmit via iClinic, not the app.</div>'
          : '<div style="display:flex;gap:6px;margin-top:8px">' +
              '<button class="claim-action-btn claim-edit-btn" data-cid="' + c.id + '" data-pid="' + pid + '" onclick="_cvEditFromSheet(this)" title="Edit">✎ Edit</button>' +
              '<button class="claim-action-btn claim-del-btn"  data-cid="' + c.id + '" data-pid="' + pid + '" onclick="_cvDeleteFromSheet(this)" title="Delete">✕ Delete</button>' +
            '</div>') +
      '</div>'
    );
  }).join('');

  var html =
    '<div style="font-size:14px;font-weight:700;margin-bottom:2px">' + dispDate(dateStr) + '</div>' +
    '<div style="font-size:11px;color:var(--text2);margin-bottom:12px">' + dayClaims.length + ' claim' + (dayClaims.length>1?'s':'') + ' on this day</div>' +
    rows +
    '<button class="btn btn-s" style="margin-top:6px;margin-bottom:0" onclick="hideModal(\'cv-picker-modal\')">Close</button>';
  document.getElementById('cv-picker-content').innerHTML = html;
  showModal('cv-picker-modal');
}

function _cvEditFromSheet(btn) {
  var cid = btn.getAttribute('data-cid');
  var pid = btn.getAttribute('data-pid');
  hideModal('cv-picker-modal');
  hideModal('pt-summary-modal');
  // Reuse existing edit flow
  var fakeBtn = { getAttribute: function(k) { return k === 'data-cid' ? cid : (k === 'data-pid' ? pid : null); } };
  openClaimEdit(fakeBtn);
}

function _cvDeleteFromSheet(btn) {
  var cid = btn.getAttribute('data-cid');
  var pid = btn.getAttribute('data-pid');
  hideModal('cv-picker-modal');
  var fakeBtn = { getAttribute: function(k) { return k === 'data-cid' ? cid : (k === 'data-pid' ? pid : null); } };
  deleteClaimBtn(fakeBtn);
  // Re-render the calendar after the delete is processed
  setTimeout(function() {
    if (window._cvPid) {
      var p = getP(window._cvPid);
      if (p) openPatientSummary(p.id);
    }
  }, 100);
}

// Gap-fill picker — 4 options, rule-recommended type highlighted
function _cvShowPicker(pid, dateStr, preselectedAlias) {
  var p = getP(pid);
  if (!p) return;
  var rec = _cvGapRuleForPatient(p);   // 'ccu' | 'daily' | null

  var ccuFee  = _cvCcuFeeForDate(p, dateStr);
  var ccuBand = ccuFee === '1411' ? 'day 1' : (ccuFee === '1421' ? 'day 2–7' : 'day 8+');
  var typeOpts = [
    { id:'ccu',       label:'CCU',            sub:ccuBand + ' • ' + ccuFee, cls:'cv-pk-ccu' },
    { id:'daily',     label:'Daily',          sub:'33008',                  cls:'cv-pk-daily' },
    { id:'directive', label:'Directive',      sub:'33006',                  cls:'cv-pk-directive' },
    { id:'combined',  label:'Combined daily', sub:'needs reason',           cls:'cv-pk-combined' }
  ];
  var btns = typeOpts.map(function(o) {
    var recCls = (o.id === rec) ? ' cv-pk-rec' : '';
    return '<button class="cv-pick-btn ' + o.cls + recCls + '" data-pid="' + pid + '" data-date="' + dateStr + '" data-type="' + o.id + '" onclick="_cvPickType(this)">' +
             '<div class="cv-pk-l">' + o.label + '</div>' +
             '<div class="cv-pk-s">' + o.sub + '</div>' +
             (o.id === rec ? '<div class="cv-pk-flag">Recommended</div>' : '') +
           '</button>';
  }).join('');

  var headerColor = rec ? 'var(--amber-t)' : 'var(--text)';
  var headerIcon  = rec ? '⚠ ' : '+ ';
  var hint = rec
    ? p.last + ' was ' + (rec === 'ccu' ? 'in CCU' : 'MRP') + ' this day — pick a type to backfill.'
    : 'No claim on file. Pick a visit type to add for this date.';

  // Build performing doctor dropdown (unique id cv-performing-doc to avoid conflict with claim builder)
  var curAlias = preselectedAlias || (st.doc ? st.doc.alias : '');
  var docOpts = doctorsSorted().map(function(d) {
    return '<option value="' + esc(d.alias) + '"' + (d.alias === curAlias ? ' selected' : '') + '>' +
           esc(d.name || d.alias) + ' (' + esc(d.alias) + ')</option>';
  }).join('');
  var docRow = docOpts
    ? '<div style="margin-bottom:10px">' +
        '<label style="display:block;font-size:11px;font-weight:600;color:var(--text2);margin-bottom:4px">Performing doctor</label>' +
        '<select id="cv-performing-doc" style="width:100%;padding:8px 10px;border:.5px solid var(--border2);border-radius:8px;font-size:13px;font-family:inherit;background:var(--surface2)">' +
        docOpts + '</select></div>'
    : '';

  var html =
    '<div style="font-size:14px;font-weight:700;color:' + headerColor + ';margin-bottom:2px">' + headerIcon + dispDate(dateStr) + '</div>' +
    '<div style="font-size:11px;color:var(--text2);margin-bottom:10px">' + hint + '</div>' +
    docRow +
    '<div class="cv-pick-grid">' + btns + '</div>' +
    '<button class="btn btn-s" style="width:100%;margin:8px 0 0;background:var(--surface2)" ' +
      'data-pid="' + pid + '" data-date="' + dateStr + '" onclick="_cvExplainGap(this.getAttribute(\'data-pid\'),this.getAttribute(\'data-date\'))">' +
      '✎ Explain gap — note for billing</button>' +
    '<div style="display:flex;gap:8px;margin-top:6px">' +
      '<button class="btn btn-s" style="flex:1;margin-bottom:0" onclick="hideModal(\'cv-picker-modal\')">Cancel</button>' +
    '</div>';
  document.getElementById('cv-picker-content').innerHTML = html;
  showModal('cv-picker-modal');
}

// ── Explain a billing gap (discharge hard-gate alternative to filling) ──
// Records a "Note for Billing to understand gap" for an unbilled day. The day
// then counts as resolved (so discharge can proceed) and DataCheck reports it
// as GAP_EXPLAINED with the note instead of flagging a missed day.
function _cvGapNoteFor(phn, dateStr) {
  var hit = (st.gapNotes || []).find(function(g) {
    return samePhn(g.phn, phn) && String(g.date) === String(dateStr);
  });
  return hit ? String(hit.note || '') : null;
}

function _cvExplainGap(pid, dateStr) {
  var p = getP(pid);
  if (!p) return;
  var existing = _cvGapNoteFor(p.phn, dateStr) || '';
  var html =
    '<div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:2px">Explain gap — ' + dispDate(dateStr) + '</div>' +
    '<div style="font-size:11px;color:var(--text2);margin-bottom:12px">No claim this day. Write why — this goes to billing and stops the day being flagged as missed.</div>' +
    '<textarea id="cv-gap-note" rows="3" autocomplete="off" placeholder="e.g. Seen by surgery / off-ward for dialysis / patient on pass" ' +
    'style="width:100%;padding:11px;border:.5px solid var(--border2);border-radius:8px;font-size:14px;font-family:inherit;background:var(--surface2);resize:vertical">' + esc(existing) + '</textarea>' +
    '<div style="display:flex;gap:8px;margin-top:14px">' +
      '<button class="btn btn-s" style="flex:1;margin-bottom:0" data-pid="' + pid + '" data-date="' + dateStr + '" ' +
        'onclick="_cvShowPicker(this.getAttribute(\'data-pid\'),this.getAttribute(\'data-date\'),_cvCurrentDocAlias())">‹ Back</button>' +
      '<button class="btn btn-p" style="flex:1;margin-bottom:0" data-pid="' + pid + '" data-date="' + dateStr + '" ' +
        'onclick="_cvConfirmGapNote(this)">Save note</button>' +
    '</div>';
  document.getElementById('cv-picker-content').innerHTML = html;
  showModal('cv-picker-modal');
  setTimeout(function() { var el = document.getElementById('cv-gap-note'); if (el) el.focus(); }, 200);
}

function _cvConfirmGapNote(btn) {
  var pid     = btn.getAttribute('data-pid');
  var dateStr = btn.getAttribute('data-date');
  var p = getP(pid);
  if (!p) return;
  var el = document.getElementById('cv-gap-note');
  var note = (el && el.value || '').trim();
  if (!note) { showToast('Enter a note to explain the gap', 'error'); return; }
  var alias = _cvCurrentDocAlias();
  var rec = {
    phn:     String(p.phn || '').replace(/\D/g, ''),
    date:    dateStr,
    patName: (p.last || '') + ', ' + (p.first || ''),
    alias:   alias,
    note:    note,
    by:      (st.doc ? st.doc.alias : '') || alias,
    // v4.89: local creation stamp — the sync merge (03_state) keeps an
    // unconfirmed local note alive for 24h on this. Not a sheet column;
    // the backend ignores it (objToRow maps by header) and stamps its own ts.
    createdAt: Date.now()
  };
  if (!st.gapNotes) st.gapNotes = [];
  var idx = -1;
  for (var i = 0; i < st.gapNotes.length; i++) {
    if (samePhn(st.gapNotes[i].phn, rec.phn) && String(st.gapNotes[i].date) === String(dateStr)) { idx = i; break; }
  }
  if (idx >= 0) st.gapNotes[idx] = rec; else st.gapNotes.push(rec);
  sv('gapNotes', st.gapNotes);
  if (typeof SHEETS_URL !== 'undefined' && SHEETS_URL) push('saveGapNote', rec);
  showSaved('Gap explained — noted for billing');
  if (window._dischResolvePid === pid) { hideModal('cv-picker-modal'); _cvRefreshSummary(pid); return; }   // back to calendar (banner + active pill preserved)
  hideModal('cv-picker-modal');
  if (typeof openPatientSummary === 'function') openPatientSummary(pid);
}

function _cvPickType(btn) {
  var pid     = btn.getAttribute('data-pid');
  var dateStr = btn.getAttribute('data-date');
  var type    = btn.getAttribute('data-type');
  var sel = document.getElementById('cv-performing-doc');
  var alias = (sel && sel.value) ? sel.value : (st.doc ? st.doc.alias : '');
  if (type === 'combined') {
    // Combined daily: reuse this patient's reason if already on file; only
    // prompt the first time.
    var prc = _cvPriorCombinedReason(getP(pid));
    if (prc) return _cvFillClaim(pid, dateStr, 'combined', prc.note, prc.icd, alias);
    return _cvShowCombinedForm(pid, dateStr, alias);
  }
  _cvFillClaim(pid, dateStr, type, '', null, alias);
}

// Combined daily — the reason is entered ONCE per patient, then reused.
// Returns { note, icd } from the most recent combined-daily claim (a 33008
// row carrying a note) on file for this patient, or null if there is none
// yet. Derived from claim history, so it needs no extra storage and works no
// matter which screen the first combined daily was entered on. To change the
// reason later, edit the note on any combined-daily claim — the most recent
// one wins.
function _cvPriorCombinedReason(p) {
  if (!p || !p.phn) return null;
  var best = null;
  st.claims.forEach(function(c) {
    if (c.fee !== '33008') return;
    if (!c.notes || !String(c.notes).trim()) return;   // note-less 33008 = plain daily
    if (!c.phn || !samePhn(c.phn, p.phn)) return;
    if (!best || parseDMY(c.date) >= parseDMY(best.date)) best = c;
  });
  return best
    ? { note: String(best.notes).trim(), icd: String(best.icd || p.icd || '').trim() }
    : null;
}

// Combined daily sub-form — ICD + reason. Shown only the FIRST time a combined
// daily is added for a patient; after that _cvPriorCombinedReason reuses it.
function _cvShowCombinedForm(pid, dateStr, alias) {
  var p = getP(pid);
  if (!p) return;
  var defaultIcd = String(p.icd || '').trim();
  var safeAlias = alias || (st.doc ? st.doc.alias : '');
  var html =
    '<div style="font-size:14px;font-weight:700;color:var(--teal-t);margin-bottom:2px">Combined daily — ' + dispDate(dateStr) + '</div>' +
    '<div style="font-size:11px;color:var(--text2);margin-bottom:12px">Entered once — this reason is reused for every future combined daily on this patient.</div>' +

    '<label style="display:block;font-size:11px;font-weight:600;color:var(--text2);margin:0 0 4px">ICD-9 diagnostic code</label>' +
    '<input id="cv-cb-icd" type="text" value="' + esc(defaultIcd) + '" placeholder="e.g. 428.0" autocomplete="off" ' +
    'style="width:100%;padding:11px;border:.5px solid var(--border2);border-radius:8px;font-size:14px;font-family:inherit;background:var(--surface2)">' +

    '<label style="display:block;font-size:11px;font-weight:600;color:var(--text2);margin:12px 0 4px">Reason for combined daily care</label>' +
    '<textarea id="cv-cb-reason" rows="3" autocomplete="off" placeholder="e.g. CHF — co-managed with hospitalist for renal optimization" ' +
    'style="width:100%;padding:11px;border:.5px solid var(--border2);border-radius:8px;font-size:14px;font-family:inherit;background:var(--surface2);resize:vertical"></textarea>' +

    '<div style="display:flex;gap:8px;margin-top:14px">' +
      '<button class="btn btn-s" style="flex:1;margin-bottom:0" data-pid="' + pid + '" data-date="' + dateStr + '" data-alias="' + esc(safeAlias) + '" onclick="_cvBackFromCombined(this)">‹ Back</button>' +
      '<button class="btn btn-p" style="flex:1;margin-bottom:0" data-pid="' + pid + '" data-date="' + dateStr + '" data-alias="' + esc(safeAlias) + '" onclick="_cvConfirmCombined(this)">Add combined daily</button>' +
    '</div>';
  document.getElementById('cv-picker-content').innerHTML = html;
  showModal('cv-picker-modal');
  setTimeout(function() {
    var el = document.getElementById('cv-cb-reason');
    if (el) el.focus();
  }, 200);
}

function _cvBackFromCombined(btn) {
  var alias = btn.getAttribute('data-alias') || (st.doc ? st.doc.alias : '');
  _cvShowPicker(btn.getAttribute('data-pid'), btn.getAttribute('data-date'), alias);
}

function _cvConfirmCombined(btn) {
  var pid     = btn.getAttribute('data-pid');
  var dateStr = btn.getAttribute('data-date');
  var alias   = btn.getAttribute('data-alias') || (st.doc ? st.doc.alias : '');
  var icdEl    = document.getElementById('cv-cb-icd');
  var reasonEl = document.getElementById('cv-cb-reason');
  var icd    = (icdEl    ? icdEl.value    : '').trim();
  var reason = (reasonEl ? reasonEl.value : '').trim();
  if (!icd)    { if (icdEl)    icdEl.style.borderColor    = 'var(--red)'; return; }
  // v5.70: must be a diagnostic code, not words (iClinic rejects text — Pt30 02/12)
  var icdBase = icd.replace(/\.\d+$/, '');
  if (!/^[0-9A-Z]{3,5}$/i.test(icdBase) || (icdBase.match(/\d/g) || []).length < 2) {
    if (icdEl) icdEl.style.borderColor = 'var(--red)';
    showToast('ICD-9 must be a diagnostic code (e.g. 428 or 4271), not words.', 'error');
    return;
  }
  if (!reason) { if (reasonEl) reasonEl.style.borderColor = 'var(--red)'; return; }
  var note = icd + ' — ' + reason;
  _cvFillClaim(pid, dateStr, 'combined', note, icd, alias);
}

// Create the gap-fill claim and refresh the calendar
function _cvFillClaim(pid, dateStr, type, note, icdOverride, alias) {
  var p = getP(pid);
  if (!p) return;
  if (!checkDoc()) return;
  // Temporarily override patient ICD for the addClaim call if provided
  var origIcd = p.icd;
  if (icdOverride) p.icd = icdOverride;

  var performingAlias = alias || st.doc.alias;
  if (type === 'ccu') {
    // v3.60: write CCU_DAILY placeholder; export consolidates to 1411/1421/1431.
    addClaim(p, 'CCU_DAILY', 'CCU_DAILY', 1, dateStr, 'I', null, note || null, null, performingAlias);
  } else if (type === 'daily') {
    addClaim(p, '33008', '33008', 1, dateStr, 'I', null, note || null, null, performingAlias);
  } else if (type === 'directive') {
    addClaim(p, '33006', '33006', 1, dateStr, 'I', null, note || null, null, performingAlias);
  } else if (type === 'combined') {
    addClaim(p, '33008', '33008', 1, dateStr, 'I', null, note, null, performingAlias);
  }
  // Restore original ICD (the claim copy already captured it)
  if (icdOverride) p.icd = origIcd;

  sv('patients', st.patients);
  sv('claims',   st.claims);
  showSaved(type === 'combined' ? 'Combined daily added — ' + p.last : 'Claim added — ' + p.last);
  hideModal('cv-picker-modal');
  // Refresh in place — preserves the active legend pill (so a type stays armed
  // for the next day-tap / range) AND updates the discharge gap banner.
  _cvRefreshSummary(pid);
  render();
}

// Get short ICD-9 label: "Description (code)"
// Format a startTime value from any source (HH:MM string, Date object, ISO string)
// to display HH:MM only. Sheets stores time-only as 1899-12-30T<HH>:<MM>:00.000Z
// Normalise claim date — Sheets may serialise DD/MM/YYYY back as
// ISO timestamps, JS Date strings, or pandas Timestamps. Always
// produce DD/MM/YYYY for storage and display.
// Force Title Case on names — capitalize the first letter after each space,
// hyphen, or apostrophe. Mirrors fmtClaimDate's normalization role but for
// patient/claim last/first fields. Used at every layer where names enter the
// app (sync, OCR, form input, claim creation) so we never store mixed-casing.
// Caveat: Mc/Mac/O' prefixes are partially handled (O'Brien works, McMillan
// becomes "Mcmillan" — manual override still possible for those).
function fmtName(s) {
  if (!s) return '';
  return String(s).trim().toLowerCase().replace(
    /(^|[\s'\-])([a-z])/g,
    function(_, sep, c) { return sep + c.toUpperCase(); }
  );
}

function fmtClaimDate(d) {
  if (!d) return '';
  // Already clean DD/MM/YYYY — return immediately, no further parsing
  if (typeof d === 'string' && /^\d{2}\/\d{2}\/\d{4}$/.test(d)) return d;
  // ISO date string or timestamp (from Sheets) — YYYY-MM-DD[T...] — flip to DD/MM/YYYY
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) {
    var m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      var yr = parseInt(m[1]), mo = parseInt(m[2]), dy = parseInt(m[3]);
      // Sanity check: if the ISO date is in the future (month hasn't arrived yet)
      // and swapping day/month would give a past/present date, it's the UTC-offset
      // bug where toISOString() crossed midnight and swapped DD and MM.
      // e.g. 2026-06-05 with today in May 2026 → swap to 2026-05-06 → 06/05/2026
      var now = new Date();
      var isFuture = (yr > now.getFullYear()) ||
                     (yr === now.getFullYear() && mo > now.getMonth() + 1);
      if (isFuture && dy <= 12) {
        // Try swapping day and month
        var swappedMo = dy, swappedDy = mo;
        var swapFuture = (yr > now.getFullYear()) ||
                         (yr === now.getFullYear() && swappedMo > now.getMonth() + 1);
        if (!swapFuture) {
          // Swapped version is not in the future — use it
          return pad(swappedDy) + '/' + pad(swappedMo) + '/' + yr;
        }
      }
      return pad(dy) + '/' + pad(mo) + '/' + yr;
    }
  }
  // Date object (already local) — extract local day/month/year
  if (d instanceof Date && !isNaN(d)) {
    return pad(d.getDate()) + '/' + pad(d.getMonth()+1) + '/' + d.getFullYear();
  }
  // v3.92: named-month dates — "18 Jan 1944", "18/Jan/1944", "18-January-1944".
  // The month is spelled out, so this is unambiguous (no day/month inference) —
  // safe to normalise to DD/MM/YYYY. Both OCR display formatting and manual
  // entry following the "DD/MMM/YYYY" field hint produce this shape.
  if (typeof d === 'string') {
    var _tm = d.trim().match(/^(\d{1,2})[\s\/.\-]+([A-Za-z]{3,9})[\s\/.\-]+(\d{4})$/);
    if (_tm) {
      var _mon = _tm[2].charAt(0).toUpperCase() + _tm[2].slice(1,3).toLowerCase();
      var _mi  = _MONTHS.indexOf(_mon);
      if (_mi !== -1) return pad(parseInt(_tm[1],10)) + '/' + pad(_mi+1) + '/' + _tm[3];
    }
  }
  // Unknown format — return as-is rather than risk MM/DD mis-parse via new Date(string)
  return String(d);
}

function fmtStartTime(t) {
  if (!t && t !== 0) return '';
  // Decimal day-fraction from Sheets time cell (e.g. 0.029861 = 00:43, 0.919444 = 22:04)
  if (typeof t === 'number') {
    if (t > 0 && t < 1) {
      var totalMins = Math.round(t * 24 * 60);
      return pad(Math.floor(totalMins / 60)) + ':' + pad(totalMins % 60);
    }
    return ''; // other numbers not meaningful as time
  }
  // Already a clean HH:MM string?
  if (typeof t === 'string' && /^\d{1,2}:\d{2}$/.test(t)) return t;
  // ISO date string with the Sheets 1899 epoch placeholder
  if (typeof t === 'string' && t.indexOf('1899-12-30') !== -1) {
    var m = t.match(/T(\d{2}):(\d{2})/);
    if (m) return m[1] + ':' + m[2];
  }
  // Generic ISO string — extract HH:MM from time part
  if (typeof t === 'string' && t.indexOf('T') !== -1) {
    var m2 = t.match(/T(\d{2}):(\d{2})/);
    if (m2) return m2[1] + ':' + m2[2];
  }
  // Date object
  if (t instanceof Date && !isNaN(t)) {
    return pad(t.getHours()) + ':' + pad(t.getMinutes());
  }
  // Fallback
  return String(t);
}

function icdShortLabel(code) {
  if (!code) return '—';
  var c = String(code).trim();
  var dx = DIAGNOSES.find(function(d) { return String(d.code).trim() === c; });
  if (dx) return dx.label; // already "Description (code)" format
  return 'ICD-9 ' + c;    // fallback for custom/unknown codes
}

// Returns only the text description, no code suffix — e.g. "Heart Failure"
function icdDescOnly(code) {
  var full = icdShortLabel(code);
  return full.replace(/\s*\([^)]+\)\s*$/, '').trim() || full;
}

// Phone-advice (PhoneAdvice web-form) fee labels — these codes are written by
// the PhoneAdvice intake (web form / QuickChart email), not the in-app picker,
// so they have no FEES catalogue entry. Listed here so claim history shows a
// meaningful label instead of a bare code.
var PHONE_ADVICE_LABELS = {
  '10001': 'Telephone advice < 24hrs 📞',
  '10002': 'Telephone advice < 7 days 📞',        // v5.01
  '78711': 'Specialist conference call 📞'        // v5.01
};
// NOTE: 10004 is deliberately NOT listed. It is Multidisciplinary Conferencing
// (the Wednesday 07:00 rounds), billed by a separate route — it is not phone
// advice, and listing it here would make isPhoneAdviceClaim() misclassify it.

// True when a claim originated from the PhoneAdvice phone-consult intake rather
// than an in-app entry. Keyed off (a) the phone-advice fee code(s), (b) the
// claim source the web form / email pipeline stamps (WebForm / PhoneAdvice /
// QuickChart), or (c) an explicit phone claimType. Robust to new phone fee
// codes added on the web form, since source alone is enough.
function isPhoneAdviceClaim(c) {
  if (!c) return false;
  var fee = String(c.fee || '');
  if (PHONE_ADVICE_LABELS[fee]) return true;
  var src = String(c.source || '').toLowerCase();
  if (src === 'webform' || src === 'phoneadvice' || src === 'quickchart') return true;
  if (String(c.claimType || '').toLowerCase() === 'phone') return true;
  return false;
}

// Get short human label for a fee code
function getFeeLabel(fee) {
  // CCU pre-rollup tap (not a real MSC code)
  if (fee === 'CCU_DAILY') return 'CCU Daily Visit (App will assign 1411/21/31)';
  // Look up canonical FEES first
  var f = FEES.find(function(x) { return x.code === fee; });
  if (f) return f.desc;
  // Phone-advice intake codes (not in the in-app picker catalogue)
  if (PHONE_ADVICE_LABELS[fee]) return PHONE_ADVICE_LABELS[fee];
  // Fall back to legacy labels for historical claims that used invalid codes
  if (LEGACY_FEE_LABELS[fee]) return LEGACY_FEE_LABELS[fee];
  // Unknown — return the raw code so doctor can investigate
  return fee;
}

// Returns the $ amount for a fee code (e.g. '$186.14'), or empty string
function getFeeAmount(fee) {
  if (fee === 'CCU_DAILY') return '';  // band not yet assigned
  return mspRateLabel(fee);
}

function ptSummaryAddClaim(btn) {
  var pid = btn.getAttribute('data-pid2');
  var fn  = btn.getAttribute('data-fn2');
  hideModal('pt-summary-modal');
  if (fn === 'openClaimFromDischarged') openClaimFromDischarged(pid);
  else openClaimScreen(pid);
  // Set AFTER the open call (which clears the flag) so a successful submit
  // returns to this patient's calendar instead of the rounds list.
  _claimReturnSummaryPid = pid;
}

function ptSummaryEdit(btn) {
  var pid = btn.getAttribute('data-pid3');
  hideModal('pt-summary-modal');
  openPatientEdit(pid);
}

// ── Claim edit / delete ────────────────────────────────

// Find most recent referring MD and ICD from patient's prior claims.
// Used to pre-populate new claim entry (e.g. CCU daily inherits from earlier consult).
function inheritRefAndDxFromHistory(p) {
  var inherited = { refby: p.refby || '', refbyName: p.refbyName || '', icd: p.icd || '' };
  if (!p.phn) return inherited;
  // Walk claims in reverse chronological order
  var claims = st.claims.filter(function(c) { return samePhn(c.phn, p.phn); })
    .sort(function(a, b) {
      var da = parseDMYsafe(a.date), db = parseDMYsafe(b.date);
      return db - da;
    });
  for (var i = 0; i < claims.length; i++) {
    var c = claims[i];
    if (!inherited.refby && c.refby && !looksLikeMRPService(c.refbyName)) {
      inherited.refby = c.refby;
      inherited.refbyName = c.refbyName || '';
    }
    if (!inherited.icd && c.icd) {
      inherited.icd = String(c.icd).trim();
    }
    if (inherited.refby && inherited.icd) break;
  }
  return inherited;
}

function parseDMYsafe(s) {
  if (!s) return 0;
  var p = String(s).split('/');
  if (p.length !== 3) return 0;
  return new Date(parseInt(p[2]), parseInt(p[1])-1, parseInt(p[0])).getTime();
}

// ── Edit-claim fee-code picker ──────────────────────────
// A full search-as-you-type picker over the entire FEES catalogue, plus the
// CCU_DAILY placeholder. Unlike the Other-claim card it imposes NO category
// restrictions — consult, CCU and modifier codes are all selectable, because
// editing a claim must be able to reach any code the claim could legitimately
// carry. Replaces the old hard-coded 10-option <select>, which had no entry
// for unlisted fees (e.g. 00751) and so let the browser default the <select>
// to its first option (33010) — silently overwriting the real fee on save.
//
// Elements built into the Edit-claim modal by openClaimEdit():
//   ce-fee          hidden input — selected fee code (read by saveClaimEdit)
//   ce-fee-search   visible search input
//   ce-fee-dd       results dropdown
//   ce-fee-display  small confirmation line
var CE_FEE_EXTRA = [
  { code:'CCU_DAILY',
    desc:'CCU day (placeholder — export bands to 1411/1421/1431)',
    amount:'', cat:'CCU' }
];

// Whole searchable pool: every catalogued fee plus the CCU_DAILY placeholder.
function ceFeePool() { return FEES.concat(CE_FEE_EXTRA); }

// Resolve a stored fee code to display info. Falls back to LEGACY_FEE_LABELS,
// then to the bare code — so a claim's current code is ALWAYS shown and can
// never be dropped just because it is not in the active catalogue.
function ceFeeInfo(code) {
  var c = String(code || '').trim();
  if (!c) return null;
  var hit = ceFeePool().find(function(f) { return f.code === c; });
  if (hit) return { code:c, desc:hit.desc || '', amount:mspRateLabel(c), cat:hit.cat || '' };
  var legacy = (typeof LEGACY_FEE_LABELS !== 'undefined' && LEGACY_FEE_LABELS) ? LEGACY_FEE_LABELS[c] : '';
  return { code:c, desc:legacy || ('Fee code ' + c), amount:'', cat:'' };
}

// Build the picker markup, pre-filled with the claim's current fee.
function ceFeePickerHTML(currentCode) {
  var info = ceFeeInfo(currentCode);
  var searchVal = info ? (info.desc + ' (' + info.code + ')') : '';
  return '<input id="ce-fee" type="hidden" value="' + esc(currentCode || '') + '">' +
         '<input id="ce-fee-search" autocorrect="off" autocomplete="off" ' +
           'placeholder="Search fee code or description…" value="' + esc(searchVal) + '" ' +
           'oninput="ceFeeSearch(this.value)" onfocus="this.select();ceFeeSearch(\'\')">' +
         '<div class="ref-dd" id="ce-fee-dd"></div>' +
         '<div id="ce-fee-display" style="font-size:11px;color:var(--text2);margin-top:-4px;margin-bottom:6px"></div>';
}

var CE_FEE_CAT_COLORS = {
  'Consult':'var(--blue-t)',   'Daily':'var(--blue-t)',     'Directive':'var(--amber-t)',
  'Procedure':'var(--red-t)',  'Discharge':'var(--green-t)','CCU':'var(--red-t)',
  'Modifier':'var(--text3)',   'Other':'var(--teal-t)'
};

// Populate the dropdown. Empty query => the full list, no truncation.
function ceFeeSearch(query) {
  var dd = document.getElementById('ce-fee-dd');
  if (!dd) return;
  var q = (query || '').toLowerCase().trim();
  var pool = ceFeePool();
  var matches = q.length === 0
    ? pool.slice()
    : pool.filter(function(f) {
        return f.code.toLowerCase().indexOf(q) !== -1 ||
               (f.desc || '').toLowerCase().indexOf(q) !== -1;
      });
  if (!matches.length) {
    dd.innerHTML = '<div style="padding:8px 10px;font-size:12px;color:var(--text2)">No matching fee codes</div>';
    dd.style.display = 'block';
    return;
  }
  dd.innerHTML = matches.map(function(f) {
    var col = CE_FEE_CAT_COLORS[f.cat] || 'var(--text2)';
    var amt = mspRateLabel(f.code) ? '<span style="font-size:11px;font-weight:700;color:var(--text2);margin-left:auto;padding-left:8px">' + esc(mspRateLabel(f.code)) + '</span>' : '';
    return '<div class="ref-dd-row" data-code="' + esc(f.code) + '" data-desc="' + esc(f.desc || '') + '" ' +
      'onclick="ceFeeSelect(this.getAttribute(\'data-code\'),this.getAttribute(\'data-desc\'))" ' +
      'style="display:flex;align-items:center;gap:4px">' +
      '<span style="font-weight:700;color:' + col + ';margin-right:6px;min-width:62px">' + esc(f.code) + '</span>' +
      '<span style="flex:1;min-width:0">' + esc(f.desc || '') + '</span>' +
      (f.cat ? '<span style="font-size:10px;color:var(--text3);margin-left:6px">' + esc(f.cat) + '</span>' : '') +
      amt +
      '</div>';
  }).join('');
  dd.style.display = 'block';
}

// Commit a selection into the hidden input + search box.
function ceFeeSelect(code, desc) {
  var inp = document.getElementById('ce-fee');
  if (inp) inp.value = code;
  var search = document.getElementById('ce-fee-search');
  if (search) search.value = (desc ? desc + ' ' : '') + '(' + code + ')';
  var dd = document.getElementById('ce-fee-dd');
  if (dd) { dd.innerHTML = ''; dd.style.display = 'none'; }
}

// ── Claim-edit time-field + AM/PM pill helpers ───────────────────
// Mirrors the consult (_cb) and Other Claim (_oc) time-pill pattern
// so all three entry points show a consistent numeric input + AM/PM
// pill pair. Elements use ce- prefix to avoid collisions.

function _ceTo12(t24) {
  var p = String(t24 || '').split(':');
  var h = parseInt(p[0], 10);
  var m = p[1] || '00';
  if (isNaN(h)) return { disp: '', ap: '' };
  var ap = h >= 12 ? 'pm' : 'am';
  var ch = h % 12; if (ch === 0) ch = 12;
  return { disp: ch + ':' + m, ap: ap };
}

function _ceTimeRow(which, v) {
  function pill(ap, label) {
    var on = (v && v.ap === ap) ? ' ct-on-consult' : '';
    return '<button type="button" id="ce-' + which + '-' + ap + '" class="ct-btn' + on + '" ' +
           'style="flex:0 0 42px;padding:10px 0;font-size:12px" ' +
           'onclick="ceSetMeridiem(\'' + which + '\',\'' + ap + '\')">' + label + '</button>';
  }
  return '<div style="display:flex;gap:5px;align-items:stretch">' +
         '<input type="text" id="ce-' + which + '" inputmode="numeric" autocorrect="off" ' +
         'value="' + ((v && v.disp) || '') + '" placeholder="2:30" ' +
         'style="flex:1;min-width:0;font-size:16px" ' +
         'onblur="ceTimeBlur(\'' + which + '\')">' +
         pill('am', 'AM') + pill('pm', 'PM') +
         '</div>';
}

function ceSetMeridiem(which, ap) {
  var am = document.getElementById('ce-' + which + '-am');
  var pm = document.getElementById('ce-' + which + '-pm');
  if (am) am.className = 'ct-btn' + (ap === 'am' ? ' ct-on-consult' : '');
  if (pm) pm.className = 'ct-btn' + (ap === 'pm' ? ' ct-on-consult' : '');
}

function ceMeridiem(which) {
  var pm = document.getElementById('ce-' + which + '-pm');
  if (pm && pm.classList.contains('ct-on-consult')) return 'pm';
  var am = document.getElementById('ce-' + which + '-am');
  if (am && am.classList.contains('ct-on-consult')) return 'am';
  return '';
}

function ceTimeBlur(which) {
  var el = document.getElementById('ce-' + which);
  if (!el) return;
  var t = parseTime24(el.value);
  if (!t) return;
  var h = parseInt(t.split(':')[0], 10);
  if (h >= 13 || h === 0) {
    var info = _ceTo12(t);
    el.value = info.disp;
    if (info.ap) ceSetMeridiem(which, info.ap);
  } else {
    el.value = h + ':' + t.split(':')[1];
    if (!ceMeridiem(which)) {
      ceSetMeridiem(which, (new Date()).getHours() >= 12 ? 'pm' : 'am');
    }
  }
}

function ceTime24(which) {
  var el = document.getElementById('ce-' + which);
  var t = parseTime24(el ? el.value : '');
  if (!t) return '';
  var p = t.split(':');
  var h = parseInt(p[0], 10);
  var m = p[1];
  if (h >= 13) return t;
  if (h === 0) return '00:' + m;
  var ap = ceMeridiem(which) || ((new Date()).getHours() >= 12 ? 'pm' : 'am');
  var H  = h % 12;
  if (ap === 'pm') H += 12;
  return pad(H) + ':' + m;
}

function openClaimEdit(btn) {
  var cid = btn.getAttribute('data-cid');
  var pid = btn.getAttribute('data-pid');
  var c   = st.claims.find(function(x) { return x.id != null && x.id !== '' && String(x.id) === String(cid); });
  var p   = getP(pid);
  if (!c) return;

  var feePicker = ceFeePickerHTML(c.fee);

  var curDx = DIAGNOSES.find(function(d) { return d.code === c.icd; });

  // Build doctor options for performing physician selector
  var docOptions = doctorsSorted().map(function(d) {
    return '<option value="' + esc(d.alias) + '"' + (c.alias === d.alias ? ' selected' : '') + '>' +
           esc(d.name || d.alias) + ' (' + esc(d.alias) + ')</option>';
  }).join('');

  // Convert DD/MM/YYYY to YYYY-MM-DD for the date input
  var cleanDate = fmtClaimDate(c.date || '');
  var dateISO = '';
  if (cleanDate && /^\d{2}\/\d{2}\/\d{4}$/.test(cleanDate)) {
    var dp = cleanDate.split('/');
    dateISO = dp[2] + '-' + dp[1] + '-' + dp[0];
  }
  var startTimeClean = fmtStartTime(c.startTime || '');
  var endTimeClean   = fmtStartTime(c.endTime || '');
  var ceStartV = startTimeClean ? _ceTo12(startTimeClean) : null;
  var ceEndV   = endTimeClean   ? _ceTo12(endTimeClean)   : null;

  var refLabel = c.refbyName ? c.refbyName + (c.refby ? ' #' + c.refby : '') : '';

  var html =
    '<div style="font-size:14px;font-weight:800;margin-bottom:12px">Edit claim — ' + esc(p.last) + ', ' + esc(p.first) + '</div>' +
    '<div class="card" style="padding:12px">' +
      '<div class="fl">' +
        '<div class="f1"><label>Date</label>' +
          '<input id="ce-date" type="date" value="' + esc(dateISO) + '"></div>' +
        '<div class="f1"><label>Start time</label>' +
          _ceTimeRow('start', ceStartV) + '</div>' +
      '</div>' +
      '<div class="fl" style="margin-bottom:9px">' +
        '<div class="f1"><label>End time</label>' +
          _ceTimeRow('end', ceEndV) + '</div>' +
      '</div>' +
      '<div id="ce-units" style="font-size:12px;margin:0 0 9px"></div>' +
      '<label style="margin-top:7px">Performing physician</label>' +
      '<select id="ce-alias" style="margin-bottom:7px">' + docOptions + '</select>' +
      '<label>Fee code</label>' + feePicker +
      '<label style="margin-top:10px">Referring MD</label>' +
      '<div style="position:relative">' +
      '<input id="ce-ref-search" value="' + esc(refLabel) + '" style="padding-right:32px" ' +
      'placeholder="Type name or doctor #..." autocorrect="off" autocomplete="off" ' +
      'data-dd="ce-ref-dd" data-hidden="ce-refby" data-name="ce-refby-name" ' +
      'oninput="refSearchEl(this)" onfocus="refSearchEl(this)">' +
      '<button type="button" tabindex="-1" onclick="clearSearchField(\'ce-ref-search\',\'ce-refby\',\'ce-refby-name\',\'ce-ref-dd\')" onpointerdown="event.preventDefault();clearSearchField(\'ce-ref-search\',\'ce-refby\',\'ce-refby-name\',\'ce-ref-dd\')" ' +
      'style="position:absolute;right:8px;top:9px;background:none;border:none;font-size:18px;line-height:1;color:var(--text3);cursor:pointer;padding:2px 4px;z-index:5">&times;</button>' +
      '</div>' +
      '<input id="ce-refby"      type="hidden" value="' + esc(c.refby || '') + '">' +
      '<input id="ce-refby-name" type="hidden" value="' + esc(c.refbyName || '') + '">' +
      '<div class="ref-dd" id="ce-ref-dd"></div>' +
      '<label style="margin-top:10px">Diagnosis</label>' +
      '<div style="position:relative">' +
      '<input id="ce-icd-search" value="' + esc(curDx ? curDx.label : (c.icd || '')) + '" style="padding-right:32px" ' +
      'placeholder="Type diagnosis or code..." autocorrect="off" autocomplete="off" ' +
      'data-dd="ce-icd-dd" data-hidden="ce-icd" oninput="icdSearchEl(this)" onfocus="icdSearchEl(this)">' +
      '<button type="button" tabindex="-1" onclick="clearSearchField(\'ce-icd-search\',\'ce-icd\',null,\'ce-icd-dd\')" onpointerdown="event.preventDefault();clearSearchField(\'ce-icd-search\',\'ce-icd\',null,\'ce-icd-dd\')" ' +
      'style="position:absolute;right:8px;top:9px;background:none;border:none;font-size:18px;line-height:1;color:var(--text3);cursor:pointer;padding:2px 4px;z-index:5">&times;</button>' +
      '</div>' +
      '<input id="ce-icd" type="hidden" value="' + esc(c.icd || '') + '">' +
      '<div class="ref-dd" id="ce-icd-dd"></div>' +
      '<label style="margin-top:10px">Notes</label>' +
      '<input id="ce-notes" value="' + esc(c.notes || '') + '" placeholder="Optional notes…" autocorrect="off">' +
    '</div>' +
    // v4.93: standing entry to the day timeline — the doctor's whole day of
    // timed claims for this claim's date, with tap-to-adjust + dynamic
    // modifier/CCFPP rebuild. Was previously reachable only from the
    // overlap warning on the consult form.
    '<button class="btn btn-s" style="margin:10px 0 0;width:100%" ' +
      'onclick="hideClaimEditModal();openDayTimeline(\'' + esc(c.alias) + '\',\'' + esc(fmtClaimDate(c.date || '')) + '\')">' +
      '⏱ Day timeline — all of ' + esc(c.alias) + '\'s timed claims on this date</button>' +
    '<div style="display:flex;gap:8px;margin-top:12px">' +
      '<button class="btn btn-p" style="margin:0;flex:1" data-cid="' + cid + '" data-pid="' + pid + '" onclick="saveClaimEdit(this)">Save</button>' +
      '<button class="btn btn-s" style="margin:0;flex:1" onclick="hideClaimEditModal()">Cancel</button>' +
    '</div>';

  var box = document.getElementById('claim-edit-content');
  box.innerHTML = html;
  // v5.83: keep the units line current while times, date, doctor or fee change.
  var _upd = function() { setTimeout(function() { ceUnitsPreview(c); }, 0); };
  box.oninput = box.onchange = box.onclick = box.onfocusout = _upd;
  ceUnitsPreview(c);
  showModal('claim-edit-modal');
}

// v5.83: the claim as the open Edit form would save it (times, date, fee).
function ceDraft_(c) {
  var v = function(id) { return (document.getElementById(id) || {}).value || ''; };
  var iso = v('ce-date'), d = iso.split('-');
  return { id: c.id, phn: c.phn,
           fee:   v('ce-fee').trim() || c.fee,
           alias: v('ce-alias') || c.alias,
           date:  /^\d{4}-\d{2}-\d{2}$/.test(iso) ? d[2] + '/' + d[1] + '/' + d[0] : c.date,
           startTime: ceTime24('start') || fmtStartTime(c.startTime || ''),
           endTime:   ceTime24('end')   || fmtStartTime(c.endTime   || '') };
}

function ceTimedUnits_(c, n) {
  if (String(c.submitted) === 'true' && n.fee === c.fee &&
      fmtClaimDate(n.date) === fmtClaimDate(c.date) &&
      t2m(n.startTime) === t2m(fmtStartTime(c.startTime || '')) &&
      t2m(n.endTime) === t2m(fmtStartTime(c.endTime || ''))) return null;
  return timedUnitsFor_(n);
}

function ceUnitsPreview(c) {
  var el = document.getElementById('ce-units');
  if (!el) return;
  var n = ceDraft_(c), t = ceTimedUnits_(c, n);
  if (!t) { el.innerHTML = ''; return; }
  var was = parseFloat(c.units) || 1;
  el.innerHTML = t.units
    ? t.mins + ' min' + (t.less ? ' less ' + t.less + ' covered by the consult' : '') +
      ' &rarr; <b>' + t.units + ' unit' + (t.units === 1 ? '' : 's') + '</b> = <b>$' +
      (t.units * mspRate(n.fee, n.date)).toFixed(2) + '</b>' +
      (t.units !== was ? ' <span style="color:var(--amber-t)">(was ' + was + ')</span>' : '')
    : '<span style="color:var(--red-t)">' + (t.mins ? 'Too short to bill' : 'Enter start and end time') + '</span>';
}

function saveClaimEdit(btn) {
  var cid = btn.getAttribute('data-cid');
  var pid = btn.getAttribute('data-pid');
  var c   = st.claims.find(function(x) { return x.id != null && x.id !== '' && String(x.id) === String(cid); });
  var p   = getP(pid);
  if (!c) return;

  // Non-coercive: if the picker value is somehow blank, keep the claim's
  // existing fee rather than overwriting it (never silently drop a fee).
  var newFee   = ((document.getElementById('ce-fee') || {}).value || '').trim() || c.fee;
  var newIcd   = document.getElementById('ce-icd').value || c.icd;
  var newAlias = document.getElementById('ce-alias').value;
  var newDateISO = (document.getElementById('ce-date') || {}).value || '';
  var newTime    = ceTime24('start');
  var newEndTime = ceTime24('end');
  var newNotes = (document.getElementById('ce-notes') || {}).value || '';
  var newRefby     = (document.getElementById('ce-refby')      || {}).value || '';
  var newRefName   = (document.getElementById('ce-refby-name') || {}).value || '';

  // Convert YYYY-MM-DD back to DD/MM/YYYY for storage
  var newDate = c.date;
  if (newDateISO && /^\d{4}-\d{2}-\d{2}$/.test(newDateISO)) {
    var dp = newDateISO.split('-');
    newDate = dp[2] + '/' + dp[1] + '/' + dp[0];
  }

  // v5.83: 00081 and 01172 bill by time, so their units follow the times.
  // Checked before anything is written, so a refusal leaves the claim as it was.
  // ceTimedUnits_ is null for other codes and for a sent claim whose times,
  // date and fee are not being changed (a note edit must not alter it).
  var _tuDraft = ceDraft_(c), _tu = ceTimedUnits_(c, _tuDraft);
  var _wasTimed = (c.fee === EBC_CODE || c.fee === SEDATION_CODE);
  if (_tu) {
    if (!_tu.units) {
      showToast(_tuDraft.fee + ': ' + (_tu.mins ? 'too short to bill once the consult is taken out — check the times'
                                               : 'enter a start and end time'), 'error');
      return;
    }
    if (_tu.mins > 240 && !confirm(_tuDraft.fee + ' will bill ' + _tu.units + ' units for ' +
        _tuDraft.startTime + '–' + _tuDraft.endTime + ' (' + _tu.mins + ' minutes). Is that right?')) return;
  }

  var _ccfppOldDate = c.date, _ccfppOldAlias = c.alias;
  var _oldFee = c.fee;

  // ── v4.93: editing a call-out block directly is almost always wrong ──
  // 12xx rows are DERIVED from their consult's times; a direct time edit
  // would be overwritten by the next rebuild. Warn (but allow — orphan
  // blocks with no surviving consult still need hand-fixing).
  if (CCFPP_MODIFIER_FEES.indexOf(c.fee) !== -1 &&
      (newTime !== c.startTime || newEndTime !== c.endTime || newDate !== c.date)) {
    var _hasConsult = st.claims.some(function(x){
      return x.alias === c.alias && x.date === _ccfppOldDate &&
             _ccfppPhnEq(x.phn, c.phn) &&
             (x.fee === '33010' || x.fee === '33012');
    });
    if (_hasConsult && !confirm('This is a call-out block — its times are built from ' +
        'the consult\'s times and will be overwritten the next time the consult is ' +
        'edited.\n\nEdit the CONSULT instead to move the blocks correctly. Save this ' +
        'direct edit anyway?')) return;
  }

  c.fee     = newFee;
  if (_tu) c.units = _tu.units;                       // v5.83
  else if (_wasTimed && newFee !== _oldFee) c.units = 1;  // no longer a timed code

  c.icd     = newIcd;
  c.date    = newDate;
  // v4.26: Never blank out an existing time on edit. If the edit form
  // returns empty but the claim had a stored time, keep the original.
  // This prevents the claim-edit modal from silently clearing modifier
  // times (e.g. base modifier 1200 start time).
  c.startTime = newTime || c.startTime || '';
  c.endTime   = newEndTime || c.endTime || '';
  c.notes   = newNotes;
  // Block writing service strings as referring MD
  if (newRefby && newRefName && !looksLikeMRPService(newRefName)) {
    c.refby     = newRefby;
    c.refbyName = normalizeRefName(newRefName);
  }
  if (newAlias) {
    var doc = st.doctors.find(function(d) { return d.alias === newAlias; });
    c.alias  = newAlias;
  }

  // ── v4.93: MODIFIER CASCADE — modifiers are derived data and must never
  // survive an edit stale (Kathryn, 2026-08-10; the Pt18 stranded-1202
  // mechanism). Any date / time / alias / fee change on a CONSULT re-derives
  // its 12xx blocks dynamically: tier from the new start+date, increment
  // count, the 07:45 weekday cap, majority-portion — and CCFPP after.
  var _isConsultNow = (c.fee === '33010' || c.fee === '33012');
  var _wasConsult   = (_oldFee === '33010' || _oldFee === '33012');
  var _movedKey     = (_ccfppOldDate !== c.date || _ccfppOldAlias !== c.alias);
  var _cascadeChanged = [];
  var _g = beginClaimGate();   // v5.12: consult save gates the cascade — see 03_state.js
  try {                        // ← closed in the finally below; nothing between may leave the gate open
  if (_wasConsult || _isConsultNow) {
    // Bring the consult's 12xx rows along on a date/alias move FIRST, so the
    // rebuild finds them under the new key instead of leaving strays behind.
    if (_movedKey) {
      st.claims.forEach(function(mc){
        if (mc.alias !== _ccfppOldAlias || mc.date !== _ccfppOldDate) return;
        if (!_ccfppPhnEq(mc.phn, c.phn)) return;
        if (CCFPP_MODIFIER_FEES.indexOf(mc.fee) === -1) return;
        mc.date = c.date; mc.alias = c.alias;
        _cascadeChanged.push(mc);
      });
    }
    if (_isConsultNow) {
      // Re-derive blocks from the consult's CURRENT date+times.
      rebuildConsultModifiers_(c).forEach(function(mc){
        if (_cascadeChanged.indexOf(mc) === -1) _cascadeChanged.push(mc);
      });
    } else {
      // Fee changed AWAY from a consult — its blocks no longer have a
      // reason to exist; delete them.
      st.claims.filter(function(mc){
        return mc.alias === c.alias && mc.date === c.date &&
               _ccfppPhnEq(mc.phn, c.phn) &&
               CCFPP_MODIFIER_FEES.indexOf(mc.fee) !== -1;
      }).forEach(function(mc){
        st.claims = st.claims.filter(function(x){ return String(x.id) !== String(mc.id); });
        if (SHEETS_URL) push('deleteClaim', { id: mc.id });
      });
    }
    // Same-doctor overlap check on the edited consult (same rule as entry:
    // consult bodies never overlap). Warn-only here — the doctor may be
    // mid-way through fixing several claims; DataCheck backstops it.
    if (_isConsultNow && c.startTime && c.endTime &&
        typeof consultOverlapPeer_ === 'function') {
      var _edPeer = consultOverlapPeer_(c.alias, c.date, c.startTime, c.endTime, c.phn);
      if (_edPeer) showToast('Note: overlaps your ' + _edPeer.last + ' consult (' +
        _edPeer.startTime + '–' + _edPeer.endTime + ') — fix in the day timeline', 'error');
    }
  }

  sv('claims', st.claims);
  // v4.49: refresh CCFPP for the edited claim's window (and old date/alias if moved).
  // v5.12: still inside the gate, so its pushes are captured too.
  ccfppRecomputeAround_(c.alias, c.date);
  if (_ccfppOldDate && (_ccfppOldDate !== c.date || _ccfppOldAlias !== c.alias))
    ccfppRecomputeAround_(_ccfppOldAlias, _ccfppOldDate);
  } finally { endClaimGate(); }
  if (SHEETS_URL) {
    // The cascade rows (and everything the recompute touched) were captured
    // by the gate; commitClaimGate sends `c` first and flushes them only if
    // it is accepted. _cascadeChanged is pushed through the gate so nothing
    // in it is missed if it was not otherwise touched.
    _cascadeChanged.forEach(function(mc){ _g.ops.push({ action:'saveClaim', body: mc }); });
    commitClaimGate(_g, c);
  }
  hideClaimEditModal();

  // Reopen summary to show updated claim
  openPatientSummary(pid);
  showSaved('Claim updated');
}

function deleteClaimBtn(btn) {
  var cid = btn.getAttribute('data-cid');
  var pid = btn.getAttribute('data-pid');
  var c   = st.claims.find(function(x) { return x.id != null && x.id !== '' && String(x.id) === String(cid); });
  if (!c) return;

  // v5.78: a submitted claim is already in an iClinic CSV. Deleting it here
  // does NOT retract it from MSP — it only drops the row, so the claim stays
  // billed but vanishes from BigQuery. Change it in iClinic instead.
  if (String(c.submitted) === 'true') {
    showToast(c.fee + ' on ' + dispDate(c.date) + ' was already sent to MSP — change it in iClinic, not here', 'error');
    return;
  }

  if (!confirm('Delete ' + getFeeLabel(c.fee) + ' on ' + dispDate(c.date) + '?')) return;

  st.claims = st.claims.filter(function(x) { return String(x.id) !== String(cid); });
  sv('claims', st.claims);
  if (SHEETS_URL) push('deleteClaim', { id: cid });
  // v4.49: refresh CCFPP for peers after a delete.
  if (c) ccfppRecomputeAround_(c.alias, c.date);

  openPatientSummary(pid);
  showSaved('Claim deleted');
}

function hideClaimEditModal() { hideModal('claim-edit-modal'); }

