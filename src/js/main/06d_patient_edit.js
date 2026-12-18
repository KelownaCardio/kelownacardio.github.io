// 06d_patient_edit.js — Edit patient demographics/location
// Double-tap patient name opens an edit sheet
// ═══════════════════════════════════════════════════════
// v5.80 (2026-12-18, Kathryn): PRE-EXISTING JUNK EMAIL NO LONGER BLOCKS AN
//   EDIT. v5.79 taught _ppValidEmail to refuse the known-fake forms; because
//   this form pre-fills homeEmail, the two rows carrying 'noemail@gmail.com'
//   and 'unkown@unkown.com' became un-editable — ward, bed and summary edits
//   all refused — which is precisely what the v5.33 blank allowance was
//   written to prevent. An address that is unchanged from the one already on
//   file is now treated like a blank; a typed CHANGE to an invalid address is
//   still refused. Found independently by two reviews of v5.79.

// Edit opened via pencil icon on claim screen banner


// v5.10 (2026-09-01): optional focusDob -- set by the discharge DOB gate in
// 10_location.js so the doctor lands on the one field that is blocking them
// instead of hunting for it on a long form.
function openPatientEdit(pid, focusDob) {
  // v5.08: the full Edit Patient screen changes demographics, referring MD,
  // ICD, MRP/role and OOP/private-pay — none of which a resident login may
  // write (Crud v3.19 rebuilds the row and keeps only summary/ward/bed/list).
  // Blocked here so an edit can never appear to save and then revert.
  if (isResident()) { showToast('Not available for this login'); return; }
  var p = getP(pid);
  if (!p || !p.id) return;

  var html = '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:13px">' +
    '<div style="font-size:15px;font-weight:800;letter-spacing:-.3px">' + esc(p.last) + ', ' + esc(p.first) + '</div>' +
    '<span style="font-size:10px;color:var(--text3)">Edit patient</span>' +
    '</div>';

  // ── Demographics ─────────────────────────────────────

  html += '<div class="card card-patient">';
  html += '<div class="card-title">Demographics</div>';
  html += '<div class="fl">';
  html += '<div class="f1"><label>Last name</label><input id="pe-last" value="' + esc(p.last||'') + '" autocorrect="off" autocapitalize="words"></div>';
  html += '<div class="f1"><label>First name</label><input id="pe-first" value="' + esc(p.first||'') + '" autocorrect="off" autocapitalize="words"></div>';
  html += '</div>';
  html += '<div class="fl">';
  html += '<div class="f1"><label>PHN</label><input id="pe-phn" value="' + esc(p.phn||'') + '" inputmode="numeric" maxlength="10" autocorrect="off"></div>';
  html += '<div class="f1"><label>DOB</label><input id="pe-dob" value="' + esc(dispDate(p.dob)||'') + '" autocorrect="off" placeholder="DD Mon YYYY" oninput="dobAutoSlash(this)"></div>';
  html += '</div>';
  html += '<div class="fl">';
  html += '<div class="f1"><label>Sex</label>' +
          '<div class="fl" style="gap:6px">' +
            '<button class="ap-list-pill' + (p.sex==='M'?' on':'') + '" id="pe-sex-m" onclick="peSexPill(\'M\')">M</button>' +
            '<button class="ap-list-pill' + (p.sex==='F'?' on':'') + '" id="pe-sex-f" onclick="peSexPill(\'F\')">F</button>' +
          '</div>' +
          '<input id="pe-sex" type="hidden" value="' + esc(p.sex||'') + '">' +
          '</div>';
  html += '</div>';
  html += '</div>'; // end demographics card

  // ── Out of Province (editable — correct coverage post-discharge) ──
  var _peOopOn = (p.oop === true || String(p.oop).toLowerCase() === 'true');
  html += '<div class="card card-patient">'
    + '<div style="display:flex;align-items:center;gap:8px">'
    +   '<input type="checkbox" id="pe-oop"' + (_peOopOn?' checked':'') + ' onchange="peToggleOOP()" style="width:18px;height:18px;flex:0 0 auto;accent-color:var(--blue)">'
    +   '<label for="pe-oop" style="margin:0;font-weight:600;cursor:pointer">Out of Province patient</label>'
    + '</div>'
    + '<div id="pe-oop-fields" style="display:' + (_peOopOn?'block':'none') + ';margin-top:10px">'
    +   '<label>Home province / territory</label>'
    +   '<select id="pe-home-province" onchange="peProvinceChange()" style="width:100%;padding:8px;border:.5px solid var(--border2);border-radius:var(--rsm);font-size:14px;font-family:inherit;background:var(--surface)">'
    +     _peProvOptions(p.homeProvince)
    +   '</select>'
    +   '<div id="pe-qc-warn" style="display:' + ((String(p.homeProvince||'').toUpperCase()==='QC')?'block':'none') + ';margin-top:8px;padding:8px 10px;background:var(--amber-bg);border:1px solid var(--amber-t);border-radius:6px;font-size:12px;font-weight:600;color:var(--amber-t);line-height:1.4">Quebec resident — cannot be submitted to MSP. Invoice the patient directly (MSP-value invoice).</div>'
    +   '<label style="margin-top:8px">Home province health number</label>'
    +   '<input id="pe-home-hcn" value="' + esc(p.homeHCN||'') + '" autocorrect="off" autocomplete="off" placeholder="Health number from home province" style="font-size:16px">'
    +   '<label style="margin-top:8px">Home address</label>'
    +   '<textarea id="pe-home-address" rows="2" autocorrect="off" placeholder="Street, City, Province, Postal code" style="width:100%;padding:8px;border:.5px solid var(--border2);border-radius:var(--rsm);font-size:14px;font-family:inherit;resize:vertical">' + esc(p.homeAddress||'') + '</textarea>'
    + '</div>'
    + '</div>';

  // ── Private Pay (editable) ───────────────────────────────────────
  var _pePrivOn = (p.privatePay === true || String(p.privatePay).toLowerCase() === 'true');
  var _peRate = (String(p.rateMode||'').toUpperCase()==='MSP') ? 'MSP' : 'BCMA';
  html += '<div class="card card-patient">'
    + '<div style="display:flex;align-items:center;gap:8px">'
    +   '<input type="checkbox" id="pe-private"' + (_pePrivOn?' checked':'') + ' onchange="peTogglePrivate()" style="width:18px;height:18px;flex:0 0 auto;accent-color:var(--green-t)">'
    +   '<label for="pe-private" style="margin:0;font-weight:600;cursor:pointer">Private pay patient</label>'
    + '</div>'
    + '<div id="pe-private-fields" style="display:' + (_pePrivOn?'block':'none') + ';margin-top:10px">'
    +   '<label style="margin:0 0 6px">Billing rate</label>'
    +   '<div class="fl" style="gap:6px">'
    +     '<button type="button" class="ap-list-pill' + (_peRate==='BCMA'?' on':'') + '" id="pe-private-rate-bcma" onclick="pePrivateRate(\'BCMA\')">BCMA (private)</button>'
    +     '<button type="button" class="ap-list-pill' + (_peRate==='MSP'?' on':'') + '" id="pe-private-rate-msp" onclick="pePrivateRate(\'MSP\')">MSP rates</button>'
    +   '</div>'
    +   '<input id="pe-private-rate" type="hidden" value="' + _peRate + '">'
    // v5.33: patient email + insurance photos (same fields as Add Patient)
    +   '<label style="margin-top:10px">Patient email <span style="color:var(--red-t,#c42828)">*</span></label>'
    +   '<input id="pe-home-email" type="email" inputmode="email" autocorrect="off" autocapitalize="off" autocomplete="off" spellcheck="false" '
    +     'placeholder="Ask the patient" style="font-size:16px" value="' + esc(String(p.homeEmail||'').trim()) + '">'
    +   '<div id="pe-ppdoc-host" style="margin-top:10px"></div>'
    + '</div>'
    + '</div>';
  // v5.32: photos pending for THIS patient only. Any upload that failed
  // earlier on this device is re-sent by Save (ppDocUploadPending picks it
  // up from _ppDocRetry), so Cancel never loses it.
  window._ppDocEditPid = pid;
  _ppDocPending.pe = [];

  // ── Location & list (shared component) ───────────────
  html += buildLocationCard('pe', p);

  // ── Handover flag ────────────────────────────────────
  var _hoOn = !!p.handover && p.handover !== 'false' && p.handover !== false;
  html += '<div class="card" style="padding:10px 12px">' +
    '<div style="display:flex;align-items:center;justify-content:space-between">' +
      '<div style="font-size:13px;font-weight:700;color:var(--text)">Flag for handover — on call issue</div>' +
      '<button class="ap-list-pill' + (_hoOn ? ' on' : '') + '" id="pe-handover" ' +
        'onclick="this.classList.toggle(\'on\')" ' +
        'style="min-width:0;padding:4px 12px;font-size:11px;text-align:center">Flag</button>' +
    '</div>' +
    '</div>';

  // ── Audit footer (who added the patient) ─────────────
  if (p.createdBy || p.createdAt) {
    html += '<div style="font-size:10px;color:var(--text3);text-align:center;margin:8px 0 12px">' +
            'Added by ' + esc(p.createdBy || '—') +
            (p.createdAt ? ' &middot; ' + auditTs(p.createdAt) : '') +
            '</div>';
  }

  // ── Save / Cancel ────────────────────────────────────
  html += '<div class="fl" style="gap:8px">';
  html += '<button class="btn btn-p" style="margin:0;flex:1" ' +
          'data-pid="' + pid + '" onclick="savePatientEdit(this.getAttribute(\'data-pid\'))">Save</button>';
  html += '<button class="btn btn-s" style="margin:0;flex:1" onclick="hideModal(\'pt-edit-modal\')">Cancel</button>';
  html += '</div>';

  document.getElementById('pt-edit-content').innerHTML = html;
  showModal('pt-edit-modal');

  // Render the ward's room pills after the card is in the DOM. Ward,
  // role, MRP, list, care and bed are all baked into the card by
  // buildLocationCard, so nothing else needs restoring here.
  setTimeout(function() {
    renderRoomPills(p.ward, 'pe-bed', 'pe-room-pills');
    ppDocRender('pe', p);   // v5.33
    // v5.10: sent here by the discharge gate -- flag and focus the DOB.
    if (focusDob) {
      var _peDob = document.getElementById('pe-dob');
      if (_peDob) {
        _peDob.style.cssText = 'border:1.5px solid var(--amber-t);background:var(--amber-bg)';
        _peDob.focus();
        if (_peDob.scrollIntoView) _peDob.scrollIntoView({ block: 'center' });
      }
    }
  }, 50);
}

// Clear a search field and its hidden value fields
function clearSearchField(searchId, hiddenId, hiddenNameId, ddId) {
  var s = document.getElementById(searchId);
  if (s) { s.value = ''; s.focus(); }
  var h = document.getElementById(hiddenId);
  if (h) h.value = '';
  if (hiddenNameId) {
    var hn = document.getElementById(hiddenNameId);
    if (hn) hn.value = '';
  }
  var dd = document.getElementById(ddId);
  if (dd) { dd.innerHTML = ''; dd.style.display = 'none'; }
}

// Dynamic role change in edit form — v4.39: only updates MRP binding.
// Care type is NOT auto-changed.
function _peProvOptions(sel) {
  sel = String(sel||'').toUpperCase();
  var provs = [['','Select province…'],['AB','Alberta'],['SK','Saskatchewan'],['MB','Manitoba'],['ON','Ontario'],['NB','New Brunswick'],['NS','Nova Scotia'],['PE','Prince Edward Island'],['NL','Newfoundland and Labrador'],['YT','Yukon'],['NT','Northwest Territories'],['NU','Nunavut'],['QC','Quebec — use Private Pay (MSP rates)']];
  return provs.map(function(o){ return '<option value="'+o[0]+'"'+(o[0]===sel?' selected':'')+'>'+o[1]+'</option>'; }).join('');
}
function peToggleOOP() {
  var on = !!((document.getElementById('pe-oop')||{}).checked);
  var box = document.getElementById('pe-oop-fields'); if (box) box.style.display = on ? 'block' : 'none';
  if (on) { var pr=document.getElementById('pe-private'); if(pr&&pr.checked){ pr.checked=false; if(typeof peTogglePrivate==='function') peTogglePrivate(); } peProvinceChange(); }
}
function peProvinceChange() {
  var v=(document.getElementById('pe-home-province')||{}).value||'';
  var qc=document.getElementById('pe-qc-warn'); if(qc) qc.style.display=(v==='QC')?'block':'none';
  // v5.33: Quebec → Private Pay at MSP rates (same as Add Patient).
  if (v === 'QC') {
    var op=document.getElementById('pe-oop'); if(op){ op.checked=false; peToggleOOP(); }
    var pr=document.getElementById('pe-private'); if(pr){ pr.checked=true; peTogglePrivate(); pr.setAttribute('data-qc','1'); }
    pePrivateRate('MSP');
    showToast('Quebec \u2014 switched to Private Pay (MSP rates). Ask for the patient\'s email.');
  }
}
function peTogglePrivate() {
  var on = !!((document.getElementById('pe-private')||{}).checked);
  var box = document.getElementById('pe-private-fields'); if (box) box.style.display = on ? 'block' : 'none';
  if (on) { var op=document.getElementById('pe-oop'); if(op&&op.checked){ op.checked=false; if(typeof peToggleOOP==='function') peToggleOOP(); } pePrivateRate((document.getElementById('pe-private-rate')||{}).value||'BCMA'); }
  if (!on) { var _pc=document.getElementById('pe-private'); if(_pc) _pc.removeAttribute('data-qc'); }
  var _pp = window._ppDocEditPid ? getP(window._ppDocEditPid) : null;
  ppDocRender('pe', (_pp && _pp.id) ? _pp : null);   // v5.33
}
function pePrivateRate(mode) {
  mode=(mode==='MSP')?'MSP':'BCMA';
  var hid=document.getElementById('pe-private-rate'); if(hid) hid.value=mode;
  var b=document.getElementById('pe-private-rate-bcma'), m=document.getElementById('pe-private-rate-msp');
  if(b) b.className='ap-list-pill'+(mode==='BCMA'?' on':'');
  if(m) m.className='ap-list-pill'+(mode==='MSP'?' on':'');
}
function peRoleChange() {
  var roleSel = document.getElementById('pe-role');
  var mrpSel  = document.getElementById('pe-mrp');
  if (!roleSel || !mrpSel) return;
  if (roleSel.value === 'mrp') {
    mrpSel.value = 'Cardiology';
  } else {
    if (mrpSel.value === 'Cardiology') mrpSel.value = 'Other';
  }
}

function savePatientEdit(pid) {
  if (isResident()) { showToast('Not available for this login'); return; }
  var p = getP(pid);
  if (!p || !p.id) return;

  // v4.09: capture pre-edit values so we can propagate to existing claim rows.
  // v4.31: expanded from name-only to PHN + DOB + sex. Without this,
  // fixing a typo'd PHN on the patient tab left claim rows stuck with the
  // old (wrong) PHN, and the next sync overwrote the correction.
  var _oldLast  = p.last  || '';
  var _oldFirst = p.first || '';
  var _oldPhn   = p.phn   || '';
  var _oldDob   = p.dob   || '';
  var _oldSex   = p.sex   || '';

  var _hotSnap = snapHot(p);   // v4.73: stamp changed hot groups on save

  var role = (document.getElementById('pe-role') || {}).value || 'consultant';
  var ward = (document.getElementById('pe-ward') || {}).value || p.ward;

  // ── v5.10a: DOB validity, checked BEFORE anything is written to p ──
  // Crud.gs refuses a DOB that is not a padded DD/MM/YYYY and drops the
  // WHOLE row update silently (nothing reads patientBlocked), so ward and
  // list edits made in the same save would be lost with it. This is also
  // the screen the discharge gate sends people to, so letting "5/3/1948"
  // through here would defeat that gate.
  //
  // The early return MUST come before the p.last/p.first/p.phn writes
  // below: those mutate the live record even on a failed save, and the
  // pre-edit snapshot above would then re-read the already-changed values
  // on the doctor's second attempt -- _phnChanged would read false and the
  // v4.31 claim-retag would never run, orphaning every prior claim.
  //
  // Only a DOB the doctor actually TYPED is judged. A patient whose stored
  // DOB is malformed (a legacy row, or one hand-fixed on the sheet) must
  // still be editable for ward, list, MRP and everything else -- one bad
  // cell cannot be allowed to make a patient unmanageable.
  var _peDobEl   = document.getElementById('pe-dob');
  var _peDobRaw  = String((_peDobEl || {}).value || '').trim();
  var _peDobWas  = String(dispDate(p.dob) || '').trim();
  var _peDobNorm = (typeof dobNormDMY === 'function') ? dobNormDMY(_peDobRaw) : '';
  if (_peDobRaw && _peDobRaw !== _peDobWas && !_peDobNorm) {
    if (_peDobEl) {
      _peDobEl.style.cssText = 'border:1.5px solid var(--red-t);background:var(--red-bg)';
      _peDobEl.focus();
      _peDobEl.select && _peDobEl.select();
    }
    showToast('Date of birth "' + _peDobRaw + '" is not a real date \u2014 use DD Mon YYYY.', 'error');
    return;
  }

  // ── v5.33: private-pay patient email ─────────────────────────────
  // Mandatory when private pay is being switched ON here (the same intake
  // rule as Add Patient). For a patient ALREADY private pay with no email
  // on file (legacy / phone-consult rows) a blank is allowed, so ward and
  // list edits are never held hostage — the discharge gate still requires
  // it. A typed-but-invalid address is always refused.
  var _pePrivNow = !!((document.getElementById('pe-private')||{}).checked);
  var _pePrivWas = (p.privatePay === true || String(p.privatePay).toLowerCase() === 'true');
  var _peEmailEl = document.getElementById('pe-home-email');
  var _peEmail   = String((_peEmailEl || {}).value || '').trim();
  // v5.80: v5.79 taught _ppValidEmail to refuse the known-fake forms, which
  // turned the two rows carrying 'noemail@gmail.com' / 'unkown@unkown.com'
  // into un-editable ones: this form PRE-FILLS the junk, so _peEmail is
  // non-empty, fails validation, and every ward / bed / summary edit is
  // refused — the exact hostage-taking the blank allowance above exists to
  // prevent. Pre-existing junk is not a NEW mistake, so it is treated like
  // the blank: the save goes through and the discharge gate plus
  // _invUsableAddr_ still refuse it, which is where it actually matters.
  // Changing it to a different invalid address IS still refused, so this
  // cannot be used to type a fresh fake one.
  var _peEmailWas = String(p.homeEmail || '').trim();
  var _peEmailPreexisting = !!(_pePrivWas && _peEmail && _peEmail === _peEmailWas);
  if (_pePrivNow && !_peEmailPreexisting &&
      ((_peEmail && !_ppValidEmail(_peEmail)) || (!_peEmail && !_pePrivWas))) {
    if (_peEmailEl) { _peEmailEl.style.cssText = 'font-size:16px;border:1.5px solid var(--amber-t);background:var(--amber-bg)'; _peEmailEl.focus(); }
    showToast(_peEmail ? 'Patient email "' + _peEmail + '" is not a valid address.'
                       : 'Required: patient email (private pay \u2014 ask the patient)', 'error');
    return;
  }

  p.last      = fmtName((document.getElementById('pe-last')  || {}).value || p.last);
  p.first     = fmtName((document.getElementById('pe-first') || {}).value || p.first);
  p.phn       = (document.getElementById('pe-phn')   || {}).value || p.phn;
  p.dob       = _peDobNorm || p.dob;
  p.sex       = (document.getElementById('pe-sex')   || {}).value || p.sex;
  p.ward      = ward;
  var _peBed = document.getElementById('pe-bed');
  if (_peBed) p.bed = _peBed.value;
  p.role      = role;
  p.mrp       = (document.getElementById('pe-mrp')  || {}).value || '';
  p.list      = (document.getElementById('pe-list') || {}).value || p.list;
  p.care      = (document.getElementById('pe-care') || {}).value || p.care;

  // OOP + Private Pay — editable here to correct coverage post-discharge.
  // Mutually exclusive; setting one clears the other.
  if (!!((document.getElementById('pe-oop')||{}).checked)) {
    p.oop = true;
    p.homeProvince = (document.getElementById('pe-home-province')||{}).value || '';
    p.homeHCN      = (document.getElementById('pe-home-hcn')||{}).value || '';
    p.homeAddress  = (document.getElementById('pe-home-address')||{}).value || '';
    p.privatePay = false; p.rateMode = '';
  } else if (!!((document.getElementById('pe-private')||{}).checked)) {
    p.privatePay = true;
    p.rateMode = (document.getElementById('pe-private-rate')||{}).value || 'BCMA';
    // v5.33 BUG FIX: homeAddress is KEPT. It used to be blanked here, so any
    // Edit-Patient save on a private-pay patient silently erased the mailing
    // address the invoice goes to (and re-tripped the discharge gate).
    // Quebec (picked in the OOP list, or already on file) stays recorded as
    // homeProvince 'QC' so the OOP tab and invoice still say Quebec.
    var _peQc = ((document.getElementById('pe-private')||{}).getAttribute && document.getElementById('pe-private').getAttribute('data-qc') === '1')
             || /^(qc|pq|quebec)/i.test(String(p.homeProvince||'').trim());
    p.oop = false; p.homeHCN='';
    p.homeProvince = _peQc ? 'QC' : '';
    p.homeAddress  = (document.getElementById('pe-home-address')||{}).value || p.homeAddress || '';
    if (_peEmail) p.homeEmail = _peEmail;
  } else {
    p.oop = false; p.homeProvince=''; p.homeHCN=''; p.homeAddress='';
    p.privatePay = false; p.rateMode = '';
  }

  // v4.37: handover flag — 'oncall' when toggled on from edit, preserve 'new' if untouched
  var _hoPill = document.getElementById('pe-handover');
  if (_hoPill) {
    var _wasOn = !!p.handover && p.handover !== 'false' && p.handover !== false;
    var _nowOn = _hoPill.classList.contains('on');
    if (_nowOn && !_wasOn)      p.handover = 'oncall';   // newly flagged
    else if (!_nowOn && _wasOn) p.handover = false;       // cleared
    // else: unchanged — keep existing value ('new' or 'oncall')
  }

  stampChangedGroups(p, _hotSnap);   // v4.73: handover/location changes get tap timestamps
  saveCustomRoom(p.ward, p.bed);
  sv('patients', st.patients);
  if (SHEETS_URL) push('savePatient', p);

  // v4.31: propagate ALL demographic changes to claim rows.
  // Claims are found by the OLD PHN (in case PHN itself changed), then
  // each changed field is updated. Each touched claim is re-pushed.
  var _nameChanged = (p.last !== _oldLast || p.first !== _oldFirst);
  var _phnChanged  = (p.phn !== _oldPhn);
  var _dobChanged  = (p.dob !== _oldDob);
  var _sexChanged  = (p.sex !== _oldSex);
  var _anyDemoChanged = _nameChanged || _phnChanged || _dobChanged || _sexChanged;

  var _claimsTouched = 0;
  if (_anyDemoChanged && (_oldPhn || p.phn)) {
    // Use old PHN to find claims (it's what the claim rows currently hold)
    var searchPhn = _oldPhn || p.phn;
    st.claims.forEach(function(c) {
      if (!samePhn(c.phn, searchPhn)) return;
      var touched = false;
      if (_nameChanged && (c.last !== p.last || c.first !== p.first)) {
        c.last  = p.last;
        c.first = p.first;
        touched = true;
      }
      if (_phnChanged && c.phn !== p.phn) {
        c.phn = p.phn;
        touched = true;
      }
      if (_dobChanged && c.dob !== p.dob) {
        c.dob = p.dob;
        touched = true;
      }
      if (_sexChanged && c.sex !== p.sex) {
        c.sex = p.sex;
        touched = true;
      }
      if (touched) {
        if (SHEETS_URL) push('saveClaim', c);
        _claimsTouched++;
      }
    });
    if (_claimsTouched > 0) {
      sv('claims', st.claims);
      try { console.log('[v4.31] Propagated demographic edit to ' + _claimsTouched + ' claim row(s) for PHN ' + searchPhn + (_phnChanged ? ' → ' + p.phn : '')); } catch (e) {}
    }
  }

  var _detailParts = [];
  if (_nameChanged) {
    var _oldDisplay = _oldLast + (_oldFirst ? ', ' + _oldFirst : '');
    _detailParts.push('Renamed from "' + _oldDisplay + '"');
  }
  if (_phnChanged) _detailParts.push('PHN ' + _oldPhn + ' → ' + p.phn);
  if (_dobChanged) _detailParts.push('DOB ' + (dispDate(_oldDob) || '(blank)') + ' → ' + dispDate(p.dob));
  if (_sexChanged) _detailParts.push('Sex ' + (_oldSex || '(blank)') + ' → ' + p.sex);
  if (_claimsTouched > 0) _detailParts.push(_claimsTouched + ' claim row(s) updated');
  logChange(p, 'Demographics edited', _detailParts.join(' \u2014 '));
  hideModal('pt-edit-modal');
  render();
  showSaved(p.last + ' updated' + (_claimsTouched > 0 ? ' (\u2713 ' + _claimsTouched + ' claim row(s) updated)' : ''));
  ppDocUploadPending('pe', p);   // v5.33: insurance photos → invoice folder (toasts only on failure)
  window._ppDocEditPid = null;
}

// ═══════════════════════════════════════════════════════
// Location edit — quick ward/bed/on-off-service change
// Opened by tapping the ward/bed circle on any patient row.
// v4.39: No forced role/care snaps. User controls all fields independently.
// Stranded-card safety net handles visibility for patients on unexpected wards.
// ═══════════════════════════════════════════════════════
function openLocationEditEl(el) {
  var pid = el.getAttribute('data-pid') || (el.closest('[data-pid]') && el.closest('[data-pid]').getAttribute('data-pid'));
  if (pid) openLocationEdit(pid);
}

var _leEditP = null;

function openLocationEdit(pid) {
  var p = getP(pid);
  if (!p || !p.id) return;
  _leEditP = p;

  var html = '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:13px">' +
    '<div style="font-size:15px;font-weight:800;letter-spacing:-.3px">' + esc(p.last) + ', ' + esc(p.first) + '</div>' +
    '<span style="font-size:10px;color:var(--text3)">Location</span>' +
    '</div>';

  // Shared "Location & list" card — same component as Add Patient.
  html += buildLocationCard('le', p);
  html += '<div id="le-rule-hint" style="font-size:11px;color:var(--text3);line-height:1.4;margin:8px 0 12px;padding:0 4px"></div>';

  html += '<div class="fl" style="gap:8px">';
  html += '<button class="btn btn-p" style="margin:0;flex:1" data-pid="' + pid + '" onclick="saveLocationEdit(this.getAttribute(\'data-pid\'))">Save</button>';
  html += '<button class="btn btn-s" style="margin:0;flex:1" onclick="hideModal(\'loc-edit-modal\')">Cancel</button>';
  html += '</div>';

  document.getElementById('loc-edit-content').innerHTML = html;
  showModal('loc-edit-modal');

  setTimeout(function() {
    renderRoomPills(p.ward, 'le-bed', 'le-room-pills');
    leUpdateRuleHint();
  }, 50);
}


// Whether a ward is a Cardiology MRP ward where this group is primary.
// Used by saveLocationEdit and leUpdateRuleHint.
function _isCardiologyMRPWard(ward) {
  return ward === 'CCU' || ward === '2S' || ward === '2W';
}

function leUpdateRuleHint() {
  var hint = document.getElementById('le-rule-hint');
  if (hint) hint.textContent = '';
}

function saveLocationEdit(pid) {
  var p = getP(pid);
  if (!p || !p.id) return;

  var newWard = (document.getElementById('le-ward') || {}).value || p.ward;
  var newBed  = (document.getElementById('le-bed')  || {}).value || '';
  var newList = (document.getElementById('le-list') || {}).value || p.list;
  var newMrp  = (document.getElementById('le-mrp')  || {}).value || '';
  var newRole = (document.getElementById('le-role') || {}).value || '';
  var newCare = (document.getElementById('le-care') || {}).value || '';

  var oldWard = p.ward;
  var oldBed  = p.bed || '';
  var oldList = p.list;
  var _hotSnap = snapHot(p);   // v4.73

  // v4.39: No forced role/care snaps. Save user's choices directly.
  p.ward = newWard;
  p.bed  = newBed;
  p.list = newList;
  if (newMrp)  p.mrp  = newMrp;
  if (newRole) p.role = newRole;
  if (newCare) p.care = newCare;

  stampChangedGroups(p, _hotSnap);   // v4.73: location move gets a tap timestamp
  saveCustomRoom(p.ward, p.bed);
  sv('patients', st.patients);
  if (SHEETS_URL) push('savePatient', p);

  // Concise change-log entry
  var bits = [];
  if (oldWard !== newWard) bits.push(((WARDS[oldWard]||{}).label || oldWard || '—') + ' → ' + ((WARDS[newWard]||{}).label || newWard));
  if (oldBed  !== newBed)  bits.push('bed ' + (oldBed || '—') + ' → ' + (newBed || '—'));
  if (oldList !== newList) bits.push((oldList === 'on' ? 'On' : 'Off') + ' → ' + (newList === 'on' ? 'On' : 'Off') + ' service');
  logChange(p, 'Moved', bits.join('; ') || 'no change');

  hideModal('loc-edit-modal');
  render();
  var toastBits = [];
  if (oldWard !== newWard || oldBed !== newBed) toastBits.push((WARDS[newWard]||{}).label || newWard);
  if (newBed) toastBits.push(newBed);
  showSaved(p.last + ' moved' + (toastBits.length ? ' → ' + toastBits.join(' ') : ''));
}

