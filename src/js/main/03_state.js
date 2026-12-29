// 03_state.js — App state, local storage, Google Sheets sync
// ═══════════════════════════════════════════════════════
// v5.84 (2026-12-28, Kathryn): PRIVACY. This repository is PUBLIC. Patient names,
//        health numbers and an address in old notes and sample text are replaced
//        with labels (Pt01...) and made-up samples. No change to how the app works.
//        Never write a patient's name, PHN or date of birth in this code.
// v5.83 (2026-12-28, Kathryn): 1. MSP RATES +3% for services dated 1 Jan 2027
//        onward (02_constants, 06, 06c, 10, 11). 2. EDITING A CLAIM'S TIMES
//        UPDATES ITS UNITS on 00081 and 01172 (06, 06c). Version bump only here.
// v5.82 (2026-12-28): STAT DAY IN LIEU. Mon 28 Dec 2026 (Boxing Day in lieu)
//        now bills stat call-outs. Change is in 04_billing.js; version bump
//        only in this file.
// v5.81 (2026-12-18): PRIVATE-PAY FLOW, STEPS 3–7 + THE TEE REGRESSION.
//        1. TEE IS BILLABLE AGAIN. TEECARD/TEEINT shipped in v4.80 and were
//           deleted on 2026-08-13 by commit a6517e5, whose own header reads
//           "version bump only in this file. New fee code 00081" — collateral
//           from a stale base, not a decision. TEE has been unbillable for
//           four months. Restored with Kathryn's own 2026-07-17 figures; the
//           backend never stopped supporting the component codes.
//        2. THE CODE LABELS WERE CROSSED. Per MSC May 31 2026 (Cardiology
//           12-9/12-10) 33057 is the TEE procedure fee ($169.20) and 08638 is
//           echocardiography (real time) ($104.16). 08638 was labelled 'TEE'
//           and 33057 'Contrast echo' in PP_INTERP_CODES. Contrast echo is
//           33094 — a technical fee per vial, deliberately NOT added.
//        3. MSP IS NOW THE DEFAULT RATE BASIS for private pay (BCMA only for
//           corporate coverage or an insured tourist). BCMA was pre-selected,
//           pricing ordinary self-pay patients at roughly double.
//        4. DOCUMENT CAPTURE IS NAMED, NOT A PILE (step 3) — health card /
//           insurance card front and back, policy pages, each labelled into
//           the Drive filename. Extended to OUT-OF-PROVINCE (non-Quebec)
//           patients, whose home card carries the province + health number
//           the discharge gate already demands.
//        5. COVERAGE ON THE LIST CARD (step 5) — Private MSP/BCMA or OOP,
//           plus a red chip naming exactly what is still missing.
//        6. "WHAT WILL BE SENT" (step 7) — services, total, destination and
//           rate basis, shown before the discharge is committed.
// v4.99 (2026-08-15): ARCHIVE RECALL FIX. "Pull claims" on a >7-day
//        discharged patient loaded the claims but never the patient:
//        pullArchivedPatient guarded the push with `if (!getP(p.id))`, and
//        getP() returns `|| {}` — always truthy — so the push never ran.
//        Tapping the patient then hit openPatientSummary's own `!p.id`
//        early-return (nothing happened) or _openClaimScreen, which rendered
//        an empty context bar (the "blank patient card"). Fixed in
//        06b_discharged.js, plus: raw sheet rows are now normalised on pull
//        (ISO dates / numeric PHNs), both dead-ends now toast instead of
//        failing silently, the summary calendar opens on the month of the
//        newest claim rather than today, and a recalled patient carries an
//        amber "Recalled from archive" chip. No change in this file beyond
//        the version bump.
// v4.96 (2026-08-13): version bump only in this file. New fee code 00081
//        Emergency Bedside Care ($119.97 per 30-min unit or majority
//        portion ≥16 min; start/end + resuscitation note mandatory; Yes/No
//        "consult covers the first 30 min" sheet at submit). Changes live in
//        02_constants.js (FEES entry) + 06_claim_screen.js (form/units/
//        sheet). Backend Config.gs adds 00081 to VALID_FEE_CODES.
// v4.95 (2026-08-12): version bump only in this file. The fix lives in
//        09_patient.js (+13_meditech.js) — every new add now sends explicit
//        discharged:false so a server PHN-merge into a discharged
//        phone-consult stub can't resurrect discharged=TRUE and hide the
//        patient from the on-service list (Pt40, 2026-08-11). Pairs
//        with Crud.gs v3.18 server-side backstop.
// v4.91 (2026-08-09): PULLED-ARCHIVE PIN (Pt34 "Pull claims does nothing"
//        bug). Archived/old-discharged patients are excluded from the
//        filtered getAll, so the remote-authoritative sync merge dropped a
//        just-pulled patient (and their pulled claims) within one 30s cycle —
//        openPatientSummary then silently returned. Fix: pullArchivedPatient
//        pins pulled ids/PHNs (window._pulledPin, session-lifetime) and both
//        merge keep-loops retain pinned rows WITHOUT re-pushing them. Plus a
//        "+ Claim" button on archive search results (06b_discharged.js:
//        pullArchivedAndClaim) so claims can be added to archived patients
//        without restoring them to a list.
// v4.90 (2026-08-09): ATOMIC ADD-PATIENT SAVE (dropped-consult fix, Pt05
//        2026-08-05). Add-Patient now builds ALL claims first, then commits
//        patient + claims in ONE awaited savePatientWithClaims request
//        (04_billing.js collector + 09_patient.js apSubmit/_addPatientCore).
//        No change in this file beyond the version bump — push() already
//        passes savePatientWithClaims through its guards (body.id present;
//        the empty-patient/claim guards are action-scoped) and fails
//        correctly on {ok:false} responses.
// v4.89 (2026-08-03): GAP-NOTE SYNC-STORM FIX. (1) Gap-note merge is now
//   SERVER-AUTHORITATIVE: a local-only note survives only while its push is
//   pending or it was created <24h ago (createdAt, stamped by 06c). The old
//   rule kept + re-pushed every orphan on EVERY sync; combined with the
//   backend's active-PHN filter on gap notes this re-saved the same aged-out
//   notes thousands of times/day (Aug 1: 2,716 saveGapNote vs 27 real notes),
//   keeping lastWriteAt permanently hot → every device's 30s ping triggered a
//   cold getAll → the 100s+ hangs/timeouts. (2) push() in-flight + pending
//   guards now cover saveGapNote (key 'g|phn|date' — notes have no id);
//   unguarded parallel note bursts were the 5-simultaneous-doPost pattern in
//   the execution log. Ships with Crud v3.16 (getAll returns ALL retained
//   notes) + Bigquery v3.25 (notes >30d archived nightly to BQ gap_notes).

var st = {
  doc:        null,  // { alias, num, name }
  role:       null,  // v5.08: 'md' | 'resident' — captured from the ping response at sign-in
  patients:   [],    // array of patient objects
  claims:     [],    // array of claim objects (including raw CCU_DAILY taps)
  refs:       [],    // referrer directory
  doctors:    [],    // doctor profiles
  changelog:  [],    // change log entries
  recentIcds: [],    // recently used ICD-9 codes
  recentRefs: [],    // recently used referrers
  loaded:     false
};

// v5.08: true only for the resident (read-only) login. Devices that signed
// in before this build have st.role === null/undefined, which this treats
// as 'md' — unchanged behaviour for every existing device.
function isResident() { return st.role === 'resident'; }

// UI state
var _listView = 'on';   // 'on' | 'off'
var _geoView  = 'geo';  // 'geo' | 'alpha'
var _roundsQuery = '';  // active search filter on rounds pane
var _claimPid = null;   // patient id open in claim screen
var _locPid   = null;   // patient id open in location screen
var _locWard  = null;   // selected ward in location screen
var _mitPats  = [];     // meditech import staging
var _mitDisch = [];     // meditech: on-service patients flagged for discharge
var _incUnits = 1;      // modifier increment units on consult form
var _mostOn   = true;   // MOST toggle state

var TODAY = todayStr();
var STORAGE_PREFIX = 'kgh5:';

// ── Local storage (falls back to artifact storage or localStorage) ──
var LS = window.storage || {
  get: async function(k) {
    try { var v = localStorage.getItem(k); return v ? { value: v } : null; } catch(e) { return null; }
  },
  set: async function(k, v) {
    try { localStorage.setItem(k, v); return { ok: true }; } catch(e) { return null; }
  },
  delete: async function(k) {
    try { localStorage.removeItem(k); return { ok: true }; } catch(e) { return null; }
  }
};

// Bump this any time you need to force-wipe every device's localStorage cache.
// On load, if the stored buildId doesn't match, ALL kgh5:* keys are wiped before
// loadLocal runs. This is the central kill-switch for stuck stale data.
var BUILD_ID    = 'v4.51-2026-06-28-dedup-export';

// Human-readable version strings used by the visible footer and startup log.
// Bump these together with BUILD_ID on every meaningful change.
// v4.50 (2026-06-25): CCFPP-persist fix — note now baked in before the first
// saveClaim push so it persists on new consults. BUILD_ID intentionally NOT
// bumped (would wipe kgh5:* localStorage incl. the app password → re-login).
// v4.51 (2026-06-28): src re-modularized from the v4.50 production build;
// de-duplicated 11_export.js (kept the newer copy). BUILD_ID bumped to force a
// clean cache wipe (devices will re-enter the app password on next load).
// v4.52 (2026-06-28): room-detection learning log — every chart-header scan
// with a KGH location code logs raw code + decoded vs final ward/room to the
// "Room Detection" sheet (needs backend Crud v3.08 + Router v3.03). No cache
// format change, so BUILD_ID NOT bumped (no re-login).
// v4.53 (2026-06-29): decoder update from the 29/06 baseline — new ward
// KELKGHI1 -> IHSC1 (bed Other), plus room formats for HAH/ED-Main/3MU/4A-
// hallway/REHAB. parseLocCode + LOC_MAP + WARDS. No cache-format change.
// v4.54 (2026-06-29): Leaderboard — added 5th trophy "The Cleaner" (most
// MRP-cardiology discharges in one calendar day). Frontend compute from
// patient records; BigQuery all-time via last MRP-daily claim date. No
// cache-format change.
// v4.56 (2026-06-30): Claim history — (1) phone-advice consults (10001 /
// PhoneAdvice web-form) render dark-blue in the list + calendar (vs yellow
// in-person consults); (2) "Discharged by (initials) on (date)" line, with
// dischargedBy captured at discharge going forward; (3) claim history now
// auto-pulls a patient's older submitted claims from BigQuery (action=
// claimHistory) and shows them read-only. Additive field (dischargedBy);
// no cache-format change, BUILD_ID not bumped.
// v4.57 (2026-07-04): gap-scope fix. Discharge billing-gap gate
// (_cvGapRuleForPatient) now fires ONLY for MRP Cardiology patients; consulting
// & directive-care patients no longer prompt for gap explanations. Pairs with
// backend DataCheck v2.34. Includes the pending v4.56 claim-history changes
// (they share 06c_patient_summary.js). No cache-format change, BUILD_ID not bumped.
// v4.58 (2026-07-05): call-out modifier hardening (07_consult.js). (1) FIX —
// the increment modifier (1205/1206/1207) now inherits the base call-out tier
// instead of being re-clocked at start+30; re-clocking silently dropped the
// increment when its start fell outside the after-hours window (e.g. 07:39
// night consult, increment 08:09 = daytime → 1206 lost). (2) Three pre-save
// confirm() gates on submitConsultClaims: abnormal/midnight end time, consult
// < 30 min, and increment period crossing the after-hours boundary. All are
// user-confirmations, not auto-fixes. No cache-format change, BUILD_ID not bumped.
// v4.59 (2026-07-06): Add-Patient DOB safety check — a live age readout now
// sits under the DOB field and recomputes on every keystroke and after an OCR
// sticker scan fills the DOB. A mis-read date of birth shows an obviously wrong
// age (grey = plausible 17–105, amber = <17 or >105, red = unparseable)
// before the claim is submitted. UI-only, additive; no cache-format change,
// BUILD_ID not bumped. (index.template.html + 14_init.js + 09_patient.js)
//
// v4.60 (2026-07-06): Duplicate-patient "Existing patient found" modal —
// (1) added the missing CSS for its comparison rows (.dup-row/.dup-label/
// .dup-pills/.dup-pill/.dup-pill-tag/.dup-confirm). The old→new
// choice pills were previously unstyled and jammed together; they now render
// as clearly separated, tappable buttons with a highlighted selection.
// (2) The primary button now names WHY the record already exists: a record
// ever on the on/off service list → "Readmit to service"; a phone-consult
// stub → "Move to active service (phone consult)"; anything else (procedure/
// consult-only) → "Move to active service (procedure)". Toast/log verbs follow.
// (3) When demographics disagree, a header line now reads "Inconsistent
// <fields> — please confirm the correct demographics below."; the confirmed
// (new-admission) values are written back over the prior record on merge.
// (4) Removed the top "Currently on list" / "Phone Consult" status badges
// (confusing next to the button wording). Phone-consult button now reads
// "Move to active service (prior phone consult)". UI-only, additive;
// BUILD_ID not bumped. (index.template.html + 09_patient.js)
// v4.62 (2026-07-06): Patient-card redesign — readability + consistent type.
// (1) FIXED name size (17px) on every card; removed the v4.61 fitCardNames()
// JS auto-shrink that produced heterogeneous name sizes. Long names ellipse;
// tap the name for the full summary. (2) Pencil follows the name on a
// no-wrap row so it can never drop onto its own line. (3) Handover /
// Claim Hx / D/C moved from the right-side column into a bordered card
// footer (fixed order, ≥40px tall). (4) Room number now sits under the
// ward circle in the left column (alpha + off-service views; geographic
// view circle already shows the bed). Last-seen chip joined the meta row.
// (5) Labels: "Directive" / "Combined daily" (no +), "+ Other Claim" →
// "+ Claim". (05_render.js + index.template.html; discharged-list rows
// keep the old horizontal .alpha-row layout via the .pt-card modifier.)
// v4.63 (2026-07-06): card-redesign tweaks after live review — ICU wards no
// longer compressed in the ward circle (ICUB not ICB); "Last seen by" chip
// down to 12px/600 to match the meta row (colour still = recency: grey ≤2d,
// amber 3-4d, red >5d); card border strengthened to 1px so card + footer
// read as one unit against the page.
// v4.64 (2026-07-07): SAME-ID PATIENT DEDUP — fix for the Pt39 duplicate
// (two Patients rows, identical id p1781025811483, handover=false vs
// oncall). Root cause: the bulk savePatients rewrite (fired by reorder)
// persisted a duplicated local array verbatim — no id-dedup, no logging —
// and sync then returned both rows, making the duplicate self-sustaining.
// Fix: new dedupById() (keeps the LAST occurrence = freshest write, at its
// position) applied (a) to remote patients on every sync merge and (b) to
// st.patients before the reorder bulk push. Backend mirror: Crud.gs v3.09
// dedups + ChangeLog-logs inside saveAll itself.
// v4.65 (2026-07-07): Room-detection decoder fixes from the first week of the
// Room Detection log (25 rows, only 4 fully correct). (1) LOC_MAP: KELKGHSCCJ
// → CCU (logged 07-05, corrected to CCU bed 7). (2) ED main-department
// "KGH-Main-<N>" roomBed now parses to "Main N" (3/3 ED rows needed this).
// (3) "ACIN" — on every inpatient ADM line, carries NO location info (Kathryn
// 2026-07-07) — is stripped in parseLocCode, excluded from the learning log
// when captured alone, and the OCR prompt now tells the engine it is not the
// locationCode. Decoder block also mirrored into import.html (hand-uploaded).
// (13_meditech.js + 09_patient.js + import.html.) No cache-format change.
// v4.66 (2026-07-10): app-password persistence. (1) purgeIfBuildChanged now
// preserves APP_PW_LS_KEY so a build bump no longer re-prompts every device.
// (2) handleUnauthorized ignores a single transient 'unauthorized' (flaky wifi);
// only two consecutive hits wipe the stored password + prompt. resetUnauthCount
// clears the counter on any authorized sync and on new-password entry.
// (03_state.js + 14_init.js.) No cache-format change; BUILD_ID unchanged.
// v4.67 (2026-07-10): Add-referring-physician — MSP # now optional. A doctor
// may save a new physician with EITHER the MSP # (preferred) OR both specialty
// AND city; no-number entries save with a blank num + needsLookup and the
// backend emails Kathryn to look the number up. New City field maps to the
// existing Physicians.city column; button relabelled "Save to database". Pairs
// with backend addPhysician email patch. (12_referrers.js.) No cache-format
// change; BUILD_ID unchanged.
// v4.68 (2026-07-10): Add-new-physician form moved into its own bottom-sheet
// modal (#add-phys-modal) so it's not cramped/scrollable inside the Add-Patient
// card on iPhone. (12_referrers.js + index.template.html.) No cache-format
// change; BUILD_ID unchanged.
// v4.69 (2026-07-13): DUP-MODAL REWORK — restoring a patient who only ever had
// a phone consult was clunky and left bad data behind. (1) Banner is now the
// plain question "Patient already exists in database — add to list?" (or "— add
// claim?" on the consult-only path); the Readmit / Move-to-active-service
// (prior phone consult) / (procedure) button labels are gone. (2) The primary
// button reads "Update patient info" whenever the demographics disagree, so the
// tap says what it does. (3) THE DATA FIX: claim rows carry a denormalized copy
// of last/first/phn/dob/sex and link to the patient by PHN ONLY, so correcting a
// PHN used to orphan every prior claim under the old number. The merge now posts
// the confirmed patient + the OLD phn to the new backend route
// mergePatientDemographics (Crud v3.12 / Router v3.04), which in ONE locked pass
// dedups the patient row (absorbing any other row on the old/new PHN) and retags
// every prior claim. The original PHN is stashed on the record (_mergeOldPhn,
// not a sheet header) until the server confirms, so a failed save can be retried
// without losing the retag key. (09_patient.js.) Requires backend v3.12 —
// deploy backend FIRST. No cache-format change; BUILD_ID unchanged.
// v4.70 (2026-07-13): "STUCK PULSING YELLOW" FIX. After the v4.69 deploy the app
// sat on a pulsing amber dot and would not sync. It was not a broken build and not
// the network: the backend was answering 'unauthorized', and THAT path was the one
// exit in syncFromSheets that returned without calling setSyncState — so the dot
// kept the 'syncing' class it was given at the top of the attempt. A rejected
// password was pixel-identical to a sync in progress. Three fixes:
//   1. New 'auth' sync state (red + pulsing) with its own banner text ("App
//      password needed" + an Enter-password button) — the unauthorized branch now
//      sets it, so this can never again masquerade as a busy sync. (03_state.js,
//      index.template.html.)
//   2. handleUnauthorized no longer DELETES the stored password. v4.66 wiped it
//      after 2 consecutive rejections — which is what locked the device out when an
//      Apps Script version switch mid-deploy answered unauthorized twice. It now
//      takes 3 strikes with a 1.5s/3s backoff (a redeploy blip passes in seconds)
//      and only ever REPLACES the credential, never removes it. (14_init.js.)
//   3. submitAppPassword VERIFIES the password against the server (ping is behind
//      the same key gate) before storing it. Previously a typo was written to
//      localStorage and the modal closed — straight back to a silent pulse.
//      Wrong password now says so, in the modal, and keeps the old one. Also a
//      re-entrancy guard so a second prompt can't orphan the first one's promise.
// No cache-format change; BUILD_ID unchanged.
// v4.71 (2026-07-14): "DISCHARGED TODAY" DATE FIX. Both discharge chips (the
// grey chip on discharged-list cards and the badge on the patient-summary card)
// computed days-since-discharge as Math.floor((Date.now() - dischargedAt)/86400000)
// — that is elapsed 24h PERIODS, not calendar days. dischargedAt is a UTC epoch and
// discharges are entered afternoon/evening Pacific (~22:00-00:00 UTC), so when viewed
// the next morning <24h had elapsed and yesterday's discharges read "today"; every
// older count was skewed a day too recent. New shared helper dischargeDaysAgo(p)
// counts CALENDAR days, preferring the authoritative dischargeDate (DD/MM/YYYY, local)
// and falling back to dischargedAt reduced to its local date. (06b_discharged.js,
// 06c_patient_summary.js.) No cache-format change.
// v4.72 (2026-07-15): HANDOVER FLAG MULTI-DEVICE FIX (hot-field last-write-
// wins). During handover two doctors have the app open; every push rebuilds
// the WHOLE patient row, so a device holding a stale copy (5-min poll) pushed
// its old handover value back over a flag the other doctor had just cleared —
// cleared flags "repopulated". Fix, four parts (backend: Crud v3.13 + Config
// v2.35 add a Patients 'fieldTs' JSON column enforcing the same rule server-
// side):
//   1. Every flag/clear (tap, edit sheet, auto-flag) stamps
//      fieldTs.handover = Date.now() via stampFieldTs().
//   2. Sync merge: for HOT_FIELDS the NEWER tap wins regardless of which
//      side (local/remote) is otherwise authoritative; if the local tap is
//      newer AND the value differs, the winner is re-pushed to Sheets.
//   3. Pending-push confirmation now also compares handover — it previously
//      checked only the discharged fields, so a clear was "confirmed" by a
//      sync snapshot taken BEFORE the clear landed, and remote-wins brought
//      the flag straight back on the clearing device itself.
//   4. 14_init: 60s fast poll Mon–Fri 06:50–09:00 + 14:00–15:00 (the real
//      handover/peak windows) so the other open device sees taps within a
//      minute instead of five.
// No cache-format change.
// v4.73 (2026-07-15): HOT-FIELD PROTECTION EXTENDED (same-day rev of v4.72
// before deploy) + RESUME SYNC-GUARD + NOTES COLLISION CHECK.
//   1. Timestamp protection now covers the four things doctors change during
//      handover, as GROUPS under one tap-timestamp each (see HOT_GROUPS):
//      handover flag; summary note (+updatedAt/By); location (ward/bed/list);
//      discharge status (discharged/dischargedAt/dischargeDate/dischargedBy).
//      A group is stamped ONLY when its values actually change (snapHot /
//      stampChangedGroups) so an untouched field never wins a conflict by
//      accident. Backend counterpart: Crud v3.14 HOT_GROUPS_.
//   2. Resume sync-guard (14_init + index.template): reopening the app after
//      >2 min away dims the screen with a "Refreshing…" banner and blocks
//      taps until the first sync lands (8s failsafe) — no more acting on a
//      stale list in the seconds after resume.
//   3. Patient-notes collision check (06c): if the summary was edited on
//      another device while the notes modal was open, Save warns and offers
//      to show the latest text instead of silently overwriting it.
// v4.74 (2026-07-15): NOTES REFRESH-ON-OPEN. Opening the patient notes
// shows the saved LOCAL version immediately with a "Checking for newer
// notes…" banner while a background sync runs. If a newer version exists:
// untouched textarea → swapped in + re-baselined ("Updated — latest version
// by X"); doctor already typing → draft left alone, amber banner, and the
// v4.73 collision warning handles the merge on Save. (06c + banner CSS in
// index.template.html.) No cache-format change.
// v4.75 (2026-07-15): PING SYNC — all-day sub-minute updates at lower server
// cost. Backend (Router v3.05 / Crud v3.15) stamps lastWriteAt on every data
// write and returns it from the cheap `ping` action (no sheet reads, ~0.3s).
// 14_init now pings every 30s whenever the app is visible and triggers a
// full sync ONLY when the marker changed; the Mon–Fri handover-window fast
// poll is retired (superseded — this is faster and runs all day). The 5-min
// full sync stays as the safety net for writers that don't stamp the marker
// (PhoneAdvice project, email processor). getAll responses are additionally
// served from a 10s server-side cache, so a burst of devices pulling after
// one save costs one sheet read. Graceful on an un-upgraded backend: ping
// returns no lastWriteAt → loop no-ops, 5-min sync carries on. Also: every
// request is counted server-side; nightly job archives per-day totals to
// the new Stats sheet (the daily execution ledger the dashboard lacks).
// v4.76 (2026-07-16): (1) push() now treats ANY response carrying `error` as
// a failure — closes the hole where a thrown backend exception (bare {error},
// no ok:false) masqueraded as success and silently ate the Pt13 readmit.
// Pairs with Router v3.06 (ok:false in catch) and v3.07 (transient flag →
// lock timeouts stay in the pending queue and auto-retry; validation rejects
// are dropped as before). (2) New WARDS: Race Admit + Post Cath — holding
// areas where patients wait for a bed (neutral defaults, MD picks list/care).
// v4.77 (2026-07-17): geo-view dedup — a patient flagged for handover AND on
// an off-site location no longer shows twice at the top (yellow handover block
// + red Off Regular Wards block). While flagged: yellow only. Once the ⚑ flag
// is acknowledged: red (or normal list position). Frontend-only, no BUILD_ID
// bump (no cache-format change, no re-login).
// v4.78 (2026-07-17): OOP/Private-Pay survives the "patient already exists"
// path. apSubmit only read f-oop/f-home-* in its NEW-patient branch, so when
// the duplicate modal fired, _mergeAndReadmit dropped every OOP field the
// doctor had typed (Pt26, QC — Dr Massie's address/billing data discarded
// silently). _mergeAndReadmit now carries those form fields, additively
// (an untouched checkbox never clears existing data; clearing stays in the
// Edit Patient modal). Frontend-only, no BUILD_ID bump.
// v4.79 (2026-07-17): Echo bundles for OOP / Private-Pay billing. New
// Diagnostics picker entries "Echo with Doppler" (33091 + 08679) and
// "Stress Echo" (08662 + 08679) — one tap creates both component claims,
// each stamped with its MSP professional-only feeAmount (bundle totals
// $90.00 / $122.57 per Kathryn 2026-07-17). Restricted to OOP/private
// patients. Backend pair: Invoice.gs v1.1 adds the 3 codes to BCMA_RATES,
// INV_MSP_FALLBACK and FEE_DESC. addClaim gains overrides.feeAmount.
// v4.80 (2026-07-19): Phone Advice tab (BETA, hidden). Tiny 📞 in the footer
// build stamp opens a phone-advice form: MBMD screenshot → OCR auto-fill
// (caller, facility, call-back #, patient, PHN) via the existing ocrSticker
// action with a new prompt; tap-to-dial tel: link; dictation-friendly advice
// field. Submits to the PhoneAdvice(Personal) web app's NEW doPost JSON
// endpoint (PhoneAdviceApi.gs v1.0) which reuses processWebFormSubmission —
// identical downstream pipeline to the standalone webform (claim + patient
// stub + PdfQueue → letter PDF → email + EMR SFTP + iClinic CSV billing).
// Endpoint URL is pasted once per device (localStorage kgh5:paUrl). The
// standalone webform is untouched and stays live. Frontend-only in THIS
// repo (new node 13b_phoneadvice.js); no BUILD_ID bump (no cache change).
// v4.81 (2026-07-19): Phone Advice tab polish (Kathryn, same day):
// (1) Calling physician now uses the consult card's 3-tier directory
// search (refSearchEl incl. "+ Add new physician"); a selected match
// sends its MSP # as manualRefNum so the claim is matched without
// server-side name guessing, and OCR drops the caller into the search
// box with the match list open. (2) ICD-9 free-text replaced by the
// webform's 12 quick-tap pills (first tap = primary) + two optional
// icdSearchEl fields; ≥1 diagnosis required. (3) Background + Advice
// merged into one "Summary of Phone Advice" box (sent as adviceGiven,
// background blank). Frontend-only: 13b_phoneadvice.js, 12_referrers
// (dropdown outside-click whitelist), no BUILD_ID bump.
// v4.82 (2026-07-19): DISCHARGE FLOW REORDER (Kathryn). The doctor now
// confirms the DISCHARGE DATE first; complex-discharge (78717) screening
// runs after, with LOS measured to the confirmed date (retroactive
// discharges now screen correctly). Checklist header shows the ACTUAL
// stay-day count inclusive of admission day ("LOS 5 days · admission day
// = day 1"); eligibility = stay >= 5 days, numerically identical to the
// old losdays() >= 4 when discharging today. The 78717 claim is dated to
// the confirmed discharge date (was: today). Short stays (<5 days)
// discharge in one tap from the date screen; checklist gains a "Back —
// change discharge date" button. Frontend-only: 10_location.js.
// v4.83 (2026-07-19): RACE ADMIT workflow (Kathryn). Patients admitted from
// the RACE clinic had their consult billed there, but still need the full
// admit workflow (referring MD, dx, location, list) plus a MOST. New third
// consult-card mode "RACE admit — consult billed in clinic": no 33010/33012,
// no times/modifiers/CCFPP; MOST (78720) togglable as usual and carries the
// referrer/dx override + doctor's note. Auto-selected when ward = Race Admit
// (Add-Patient locWardChange + +Claim selCT hooks); switching to another ward
// reverts to 33010 so a real consult fee is never silently skipped. Stamps
// admitVia='RACE' on the patient row (Config v2.37 column) so DataCheck
// v2.36 MISSING_CONSULT skips these patients.
// v4.88 (2026-08-01): RACE-admit stamp-persist fix. The v4.83 admitVia='RACE'
// stamp was set on the in-memory patient AFTER the caller's push('savePatient')
// had already written the row, and the following sv('patients') never pushes
// (clinical keys early-return) — so the tag never reached the sheet and every
// button-entered RACE admit was wrongly flagged MISSING_CONSULT (Pt08).
// Fix in 07_consult.js: explicit push('savePatient', p) right after the stamp.
// NOTE: based on live v4.86; does NOT include the staged-but-undeployed v4.87
// last-seen-visit change (05_render.js). Version jumps 4.86 -> 4.88.
// v4.92 (2026-08-10): TIMED-CLAIMS OVERHAUL — from the 2026-08-09 export audit.
// 1. DAY TIMELINE ("Your claims" sheet, injected modal): one box per patient
//    on a shared clock, consult body left + its 12xx call-out blocks banded
//    inside the right edge, per-patient colours. Tap a box → adjust start/
//    finish; EVERYTHING re-derives dynamically on every change (tier from the
//    new start, increment count, 07:45 weekday cap, majority-portion
//    keep/drop, CCFPP notes) — nothing cached. openDayTimeline() in
//    07_consult.js; rebuildConsultModifiers_/applyConsultTimes_ in 04_billing.
// 2. OVERLAP GUARD: live warning + toast the moment an entered start time
//    lands on another of the doctor's timed consults that day (the batch-
//    entry pattern found in the audit: forms keep the now/+50 prefill), and
//    a submit gate. Consult BODIES never overlap — the earlier consult's end
//    trims to the later one's start; call-out windows MAY overlap and carry
//    the CCFPP note automatically (ccfppPredecessorFor_ now tests against
//    the peer's call-out WINDOW, which can outlast a trimmed body).
// 3. 33008 ENTRY-TIME STAMP: today-dated dailies get the entry time as
//    startTime (retroactive fills + multi-day claims stay blank), so a
//    deliberate second daily on a complex patient is distinguishable.
// 4. COMBINED-VISIT FIX: the "2 visits (unstable)" second 33008 was silently
//    blocked by addClaim's v4.21 dedup guard — allowSecondDaily override
//    lets exactly this path through; its note always carries the literal
//    "Second visit" marker for DataCheck v2.38.
// v4.93 (2026-08-10): CLAIM-EDIT MODIFIER CASCADE. Kathryn's invariant:
// modifiers are DERIVED data — any edit to a consult's date, time, alias or
// fee via the claim-edit modal now re-derives its 12xx blocks dynamically
// (tier, increments, 07:45 cap, majority-portion, CCFPP), exactly like the
// v4.92 timeline does for time edits. Date/alias moves carry the blocks to
// the new key first so no strays are left behind; a fee change away from a
// consult deletes its blocks; a direct edit of a 12xx row's own times warns
// (derived — edit the consult instead). Also: standing "Day timeline" button
// in the claim-edit modal (was reachable only from the overlap warning).
// The stranded-Pt18 mechanism (consult corrected, 1202 left behind) is
// closed. 06c_patient_summary.js only + this bump.
// v4.94 (2026-08-11): MANDATORY SIGN-IN + NEVER-SILENT CLAIMS. st.doc lives in
// localStorage, so a new/shared device starts null. v4.93 and earlier wrapped
// the whole Add-Patient claim block in `if (st.doc)` — with no sign-in the
// block was skipped SILENTLY (the in-card performing-doctor pick was never
// even read) and the patient saved with claims:[] behind an "added to list"
// toast. Live evidence: ChangeLog `edit_patient_batch ... claims=0` by user
// `unknown` — Pt03/Pt35/Pt41 2026-08-09, Pt44 2026-08-11 07:16 PT
// (FHalperin then re-keyed all 4 Pt44 claims by hand at 07:41 once signed
// in; his logChange rows are blank in the `by` column before 07:41 and read
// FHalperin after — st.doc was null for that window).
// Fix: (1) the doctor picker is forced and non-dismissible when st.doc is null
// (14_init.js _forceSignIn/_releaseSignIn + hideModal guard); (2) the billing
// alias now resolves as in-card pick -> signed-in doctor, so a card pick
// stands on its own if the login is ever lost (09_patient.js
// _billingAliasForAdd); (3) "no billing doctor" is a blocked submit with a
// named missing field, never a dropped claim, on BOTH the new-patient and
// merge/readmit paths. Frontend-only; no cache-format change.
// v4.94 (cont.): DUPLICATE CLAIM = TOAST + TIME + MANDATORY NOTE (Kathryn).
// An exact duplicate (same doctor, same patient, same day, same fee) used to
// be a dead-end toast in addClaim's dedup guard — the second service simply
// could not be billed. It now toasts, then opens an injected bottom sheet
// demanding (a) the TIME of the second service, prefilled with the clock but
// editable, and (b) a MANDATORY note >=8 chars, which is written to the
// claim's `notes` and therefore travels to MSP as the justification. The
// accepted claim carries allowDuplicate + dupOfId + dupNoteAt; Crud v3.17
// honours the marker and logs `dup_claim_allowed` with the time, note and
// repeated-claim id. CCU family (CCU_DAILY/1411/1421/1431) can NEVER be
// overridden — it is cross-physician and a second CCU day is not a service.
// v5.03 (2026-08-17): FRICTIONLESS EXISTING-PATIENT FLOW + ACTIONABLE
// MODIFIER NOTE (Kathryn).
// (1) The post-OCR "Patient already exists in Database → ↩ Restore to list"
// banner is GONE (09_patient.js showExistingPatientBanner). It saved no time
// and derailed claim + location entry. The doctor now just finishes the form;
// at submit, when the dup check matches and every filled demographic field
// AGREES, the merge runs silently (_dupPrep + direct _mergeAndReadmit — no
// modal) and the normal "added to list / added" toast reports it. The
// side-by-side reconcile modal appears ONLY when a filled field genuinely
// disagrees. The "Patient already on the list → Go to patient" banner for
// currently-active patients is KEPT (Kathryn's call, 2026-08-17).
// (2) The "Increment starts after 08:00 — not billable" dead-end note
// (07_consult.js) is now actionable: "Note — second modifier will not apply:
// < 45 min from end of modifier interval (08:00). Should start time be
// adjusted?" with an inline time picker that rewrites the start field
// (_incAdjustStart) and recomputes the banner. End time deliberately stays.
// Frontend-only; no cache-format change.
// v5.06 (2026-08-22): version bump only in this file — makes every open
// phone show the update banner so it picks up the 22/08 Call-out Decision
// deployment (proximity/overlap decision card, sequential-claims CCFPP
// billing, Day Timeline decision card, Add-Patient submit gating). That
// deployment shipped in 02_constants/04_billing/07_consult/09_patient/
// index.template without touching this file, so cached sessions saw
// v5.05 == v5.05 and were never prompted — Dr Hoskin's phone ran the old
// build all of 22/08 as a result (the Pt33 stray-CCFPP incident; the
// new build's recompute self-healed the data at first use that evening).
// No cache-format change; BUILD_ID deliberately NOT bumped (no re-login).
// v5.08 (2026-08-24): RESIDENT (READ-ONLY) ROLE. New generic shared login
// (separate password, no per-person picker) that can view the patient list,
// edit the clinical summary (tap name → same notes modal as MDs use), and
// edit ward/bed/on-off-service + Cardiology role (tap the ward chip →
// trimmed location screen, MRP-service dropdown hidden) — nothing else. No claims, no billing $,
// no add-patient tab, no discharge, no exports/leaderboard. Enforcement is
// backend (Router v3.14 + Crud v3.19 residentSavePatient_ + Config v2.48) —
// this build only hides the surfaces a resident login isn't meant to use;
// the server rejects everything outside the allowlist regardless of what
// the client sends. New `st.role` ('md'|'resident'), captured from the
// ping response at sign-in and persisted like st.doc. See
// 14_init.js/05_render.js/06_claim_screen.js/06c_patient_summary.js/
// 05_render.js (card footer, + Claim, quick-daily/CCU/Directive buttons,
// row pencil, Round-all), 06_claim_screen.js, 06b_discharged.js (restore +
// archive pull), 06c_patient_summary.js, 06d_patient_edit.js (Edit Patient),
// 09_patient.js (buildLocationCard omits role/MRP for residents; Add
// Patient), 10_location.js, 11_export.js and 14_init.js for the per-screen
// gating. 14_init.js also re-stamps st.role from every 30s ping, so a device
// that loses its stored role self-heals instead of falling back to MD chrome.
// No cache-format change to EXISTING keys; BUILD_ID not bumped (no
// re-login) — st.role is simply null/undefined on devices that predate it,
// which the isResident() helper treats as role='md' (unchanged behaviour).
// v5.13 (2026-09-04): HTTP 404 retry. 387 unrecovered 404s in the Client
// Errors sheet (Aug 18 → Sep 4) were front-door/redirect-leg drops that never
// reached the script (exec log clean, Perf Log unmatched) but were classed as
// permanent 4xx. netlogWorthRetry now retries http_404 once after a longer,
// jittered pause (netlogRetryDelay). No cache-format change; BUILD_ID not
// bumped. Files: 03b_netlog.js, 03_state.js (this file).
//
// v5.14 (2026-09-08) — PHOTO INTAKE DOWNSCALE. Android user's app reloaded
// to a blank rounds list the moment the camera shutter fired; Chrome's own
// "Unable to complete previous operation due to low memory" banner was
// underneath it. The renderer was being OOM-killed by a full-resolution
// camera file held in several full-size copies at once (base64 string +
// crop <img> bitmap + crop canvas + a second decode), because the 1200px
// downscale ran last. Every photo entry point now downscales to 3000px at
// intake via createImageBitmap before anything else touches the image.
// Peak ~500 MB -> ~90 MB. OCR payload and accuracy unchanged. No cache
// format change; BUILD_ID not bumped. Files: 09_patient.js (helper +
// sticker camera/gallery/paste), 10_location.js, 13_meditech.js,
// 13b_phoneadvice.js, 03_state.js (this file).
// v5.17 (2026-09-10) — DOB OCR reads the new KGH sticker format "DD MMM YYYY"
//   (e.g. "12 MAR 1948") as well as Meditech "DD/MM/YYYY". Date is now parsed in
//   code from the printed text on every scan (09_patient.js ocrParseDobRaw).
// v5.18 (2026-09-10) — red toast "DOB not read - please enter manually" when a
//   scan returns no usable DOB (previously a silent blank).
// v5.19 (2026-09-10) — DELTA SYNC + SUMMARY CONFLICT GUARD. Kathryn's #1
//   priority is speed. 09-09/09-10 Client Errors: ~110 user-facing "network
//   unavailable" prompts in two days, nearly all 20s client timeouts on FULL
//   getAll pulls (~420KB) the server timed at <12s; 63 of them from HIDDEN
//   tabs. The 30s ping made every visible device re-pull EVERYTHING whenever
//   anyone saved anything (getAll volume doubled on 09-09: 1,614).
//   Now (needs Router v3.21 + Crud v3.23; falls back to getAll on an older
//   backend):
//   • syncFromSheets() asks action=sync&since=<ver> — "nothing changed" is a
//     ~100-byte reply; a change is a few-KB DELTA of just the rows that
//     changed (served from the server's journal, zero sheet reads) merged
//     with the same pending-push / hot-group rules as before.
//   • Full getAll only on app open, on the first sync after 10 min, or when
//     the server says the journal can't cover the gap.
//   • Timers (14_init.js): ONE 60s poll while VISIBLE, editing-screen
//     guarded; nothing at all while hidden. The separate ping loop and the
//     5-min hidden-tab refresh are gone. A doctor's own add/remove shows on
//     their own device instantly as before; other devices see it within
//     ~60s (Kathryn: a couple of minutes is fine).
//   • Notes editor (06c) sends summaryBase; a save that would overwrite a
//     NEWER summary is refused by the server and the merge dialog opens
//     with the other doctor's text + your draft — nothing is lost silently.
//     Handover flag stays on tap-timestamp last-write-wins.
//   Files: 03_state.js, 14_init.js, 06c_patient_summary.js. No cache-format
//   change; BUILD_ID not bumped.
// v5.20 (2026-09-10 evening) — RELAY DOOR. Requests go to a Cloudflare Worker
//   (RELAY_URL, 01_config.js) that reaches the same Apps Script through the
//   Apps Script API instead of the web-app /exec front door, which the
//   2026-09-10 probes showed holding/dropping ~6% of requests for 20–45s.
//   Automatic failover to /exec for 10 min when the relay fails a whole
//   retry chain; per-device override localStorage 'kgh5:door'. Client Errors
//   checkpoints are suffixed @relay / @exec. Requires Router v3.22
//   (relayEntry) on an API-executable deployment + the kgh-relay Worker.
//   Files: 01_config.js, 03_state.js, 03b_netlog.js.
// v5.21 (2026-09-11) — relay pilot widened to AKhosla (Android, on-service
//   this week) alongside KBrown. 01_config.js RELAY_PILOT only. No other change.
// v5.22 (2026-09-11) — a non-OK reply's body (first 200 chars) is kept in the
//   Client Errors errMsg. The relay answers 502 with {"error":"relay: <why>"}
//   (Google API error / timeout / script error); AKhosla's 07:12 + 07:28
//   double-502s showed only "HTTP 502". Diagnostic only.
// v5.23 (2026-09-11) — relay pilot += DPatton for the weekend (with AKhosla,
//   the only two doctors working). 01_config.js RELAY_PILOT only.
// v5.24 (2026-09-13) — RELAY_ALL = true: every signed-in device uses the
//   Cloudflare relay after a 2-day pilot (KBrown, AKhosla, DPatton; 0 relay
//   final failures). /exec remains the automatic 10-min fallback.
//   01_config.js RELAY_ALL only.
// v5.25 (2026-09-13) — STALE-CLIENT STAMP + LEGACY-ALIAS SELF-HEAL.
//   (a) Every request to the backend now carries `av=<APP_VERSION>` so the
//       server can refuse a build too old to update itself (Router v3.23).
//       The stamp is applied by ONE scoped fetch wrapper below rather than by
//       editing all 13 call sites across 9 files — this codebase's scars are
//       almost all whole-file-paste regressions, so one file beats nine.
//   (b) A `staleClient` answer raises a full-screen, non-dismissible block
//       with recovery instructions (14_init.js _staleClientLockout).
//   (c) A login stored under a RETIRED short alias ('AK' rather than
//       'AKhosla') is migrated through ALIAS_MAP at load. st.doc lives in
//       localStorage and has never been re-validated since the 2026-07-27
//       standardization, so a device that signed in before then has been
//       writing under the old name ever since — splitting that doctor's
//       tally and tripping DataCheck's UNKNOWN_ALIAS. ALIAS_MAP has sat in
//       01_config.js unreferenced since v4.85 waiting for exactly this.
// v5.26 (2026-09-21) — added MSP fee code 01172 (Sedation — anesthesia
//   intensity/complexity Level 2, per 15 min or part thereof, $51.66) to the
//   FEES picker (02_constants.js, Procedure category). Rate re-verified against
//   msc_payment_schedule_may_31_2026.pdf. No cache-format change, BUILD_ID not
//   bumped.
// v5.27 (2026-09-21) — CLAIMS FOLLOW-UP WATCHLIST. Added a silent flag
//   toggle (amber icon, _cfFlagBtn) to each row of the Today's Claims list
//   — same interaction pattern as the existing handover flag (no toast/
//   confirm). toggleClaimFollowUp (05_render.js) sets Claims.followUp and
//   pushes the claim. Backend: Config v2.50 adds the followUp/followUpNote
//   columns; DataCheck v2.54 copies any flagged claim (set from the app OR
//   by hand on the Claims sheet) onto the new "Claims to Follow" tab on
//   every run, with a manual Resolved tick carried across rebuilds. Not an
//   error queue — a watchlist for new fee-code combinations or claims
//   Kathryn wants to confirm MSP pays. No cache-format change, BUILD_ID
//   not bumped.
// v5.28 (2026-09-21) — OPTIONAL NOTE WHEN FLAGGING A CLAIM. Turning a
//   follow-up flag ON (Today's Claims list) now opens a small modal
//   (cf-note-modal) to type an optional reason before it saves — "Flag
//   without note" or "Save note & flag". Turning a flag OFF is still a
//   silent, instant toggle, unchanged. The note is stored in
//   Claims.followUpNote (already existed since v5.27/Config v2.50, just had
//   no in-app entry point until now) and shows on the "Claims to Follow"
//   tab and as the flag icon's tooltip. No backend change needed. No
//   cache-format change, BUILD_ID not bumped.
// v5.29 (2026-09-21) — PACEMAKER DISCHARGE quick-entry preset. Added to the
//   unified consult form (07_consult.js), shared by +Claim and Add Patient.
//   A new "Pacemaker Discharge" button sits directly under the RACE admit
//   button: selects 33012 (Limited consult), sets a 30-min consult length,
//   turns MOST (78720) off, sets diagnosis to 427 (Cardiac Dysrhythmias —
//   arrhythmia), reveals tap-pills for the 5 vascular surgeons who refer
//   these (Fung/Harris/Pasenau/Mostowy/Yang — MSP #s from the physician
//   directory, NOT independently verified against MSP records), and on the
//   Add Patient screen auto-selects KGH Outpatient billing location and
//   flips the emphasis from "Submit claim and add patient to list" to
//   "Submit claim only — not following" (btn-g green, matching the app's
//   existing claim-only convention — no new submission logic, reuses
//   apSubmit(false) exactly as today). Toggling the button off restores all
//   of the above to the form's normal defaults, and clearAddForm() (09_patient.js)
//   resets it again for the next patient. No backend change. No
//   cache-format change, BUILD_ID not bumped.
// v5.30 (2026-09-22) — PACEMAKER DISCHARGE tweaks, per Kathryn: (1) the
//   "Submit claim only — not following" button now takes the purple/primary
//   fill (btn-p) when Pacemaker Discharge is active, instead of green — same
//   attention-grabbing weight the default "add to list" button normally has,
//   just handed to the other button. (2) the claim note (cb-notes) auto-fills
//   with "Asked to review patient for safety for discharge post PPM
//   insertion" when the preset turns on — rides on the claim exactly like a
//   hand-typed note, no new submit logic. Both in 07_consult.js only. No
//   backend change. No cache-format change, BUILD_ID not bumped.
// v5.31 (2026-09-24) — ONE-AT-A-TIME WRITE QUEUE. A rounding doctor who
//   sees several patients and then taps their daily-visit pills in a row
//   (EMMassie 24/09 10:09 PT: 7 pills in 14 s) fired 7+ saveClaims at once.
//   Every one queued server-side behind the Claims script lock, waits grew
//   to 15–34 s, the client's 20 s ceiling aborted them, and the retries of
//   saves that HAD landed (logged as edit_claim) piled on more load — 61
//   timeouts from one phone that morning, 3 lock refusals, zero data lost.
//   push() now sends sheet writes (saveClaim / savePatient / savePatients /
//   savePatientWithClaims / deleteClaim / deletePatient / saveGapNote /
//   mergePatientDemographics) ONE AT A TIME per device, in tap order. The
//   20 s timeout clock starts when a write is actually sent, not while it
//   waits its turn. Everything synchronous (claim gate capture, in-flight
//   guard, _pendingPush marking) still happens at tap time, unchanged.
//   Log/lookup calls (logChange, log*, addPhysician, saveRef…) are not
//   queued. Safety valve: a write holding the queue >60 s releases it.
//   14_init.js: the mandatory-update reload also waits for the queue to
//   drain. No backend change. No cache-format change, BUILD_ID not bumped.
// v5.32 (2026-09-25) — QUIET SAVES: NO FAILURE BANNER UNLESS A SAVE IS
//   REALLY STUCK, NO "PLEASE RESAVE" PROMPTS, NO SUCCESS TOASTS. KBrown
//   25/09 07:33 PT (Pt43): Add Patient's savePatientWithClaims took 16 s
//   server-side at the 7am rush, the phone's 20 s clock ran out, the app
//   rolled the patient + claims back, toasted "Not saved" and raised the
//   red "unable to connect / Retry" banner — but the server HAD written
//   all 3 claims. The doctor re-submitted; the server's duplicate guard
//   blocked all 3 (no harm this time). A timeout means "no answer yet",
//   not "failed". Kathryn's rule: no toast when a save succeeds or is
//   queued; no failure banner unless it is actually failing.
//   push():
//   • A transient failure (timeout / transport / 5xx / lock) of a keyed
//     write now leaves it QUEUED (it already stayed in _pendingPush for the
//     background retry) and turns the dot AMBER — no red banner. The first
//     failure time is kept on the entry (failAt) across retries.
//   • RED banner only when it is actually failing: a queued write still
//     unsent after 3 min, OR no successful sync for 3 min (checked every
//     15 s by _evalNetHealth). It clears itself when things recover.
//     Server faults (rejected / stale client / app password) stay red at
//     once, as before — those ARE failures.
//   • savePatientWithClaims joins the retry-safe list (NETLOG_IDEMPOTENT,
//     03b_netlog.js). Proven safe in the 25/09 log: two writes of the same
//     batch left exactly 3 claim rows — claims upsert by id and the server
//     blocks same-day duplicates. On a transient failure the patient and
//     every claim in the batch are registered as ordinary pending
//     savePatient / saveClaim entries, so the sync keeps them on screen and
//     the background retry re-sends them (same ids → upsert, no duplicates).
//   • mergePatientDemographics and deleteClaim / deletePatient are now
//     queued the same way (keys 'mpd|id' / 'del|id'); a queued delete
//     stops the sync from re-showing the row until the delete lands.
//   • savePatientWithClaims / mergePatientDemographics get 30 s instead of
//     20 s (16 s server time is normal at 7am). Write-queue valve 60→75 s.
//   • log* calls (logChange etc.) never raise the banner — they are audit
//     trail, not the doctor's data.
//   • wasQueued(body) tells a caller "not confirmed yet, but queued and
//     retrying" — callers treat that as done: no rollback, no toast.
//   • Banner "Retry" now re-sends queued writes immediately, then syncs
//     (it used to only re-read the sheet).
//   commitClaimGate (consult edits): a transient failure now re-sends the
//   consult once more before giving up (the server answers an identical
//   re-send of a write that landed with ok/unchanged), instead of going
//   straight to "Not saved — please redo".
//   Success/"added"/"updated" toasts removed app-wide via showSaved()
//   (14_init.js) — a no-op that only logs to the console. Validation and
//   real-failure toasts are unchanged.
//   No backend change. No cache-format change, BUILD_ID not bumped.
// v5.33 (2026-09-27) — REVIEW PAGE: 'Submitting…' while Resubmit waits.
//   Kathryn tapped Resubmit several times on the first live attestation
//   because nothing changed on screen for several seconds (the page waits
//   for the 'no MOST' note to land on the sheet before closing the row).
//   15_review.js rvWorking(): buttons disable and relabel at tap time.
//   No backend change. No cache-format change, BUILD_ID not bumped.
// v5.34 (2026-09-27) — CALL-OUT INCREMENTS TAKE THEIR OWN TIER. Pt36
//   Sun 20/09 22:30–00:30 billed 1207 ×3 for half-hours that start at/after
//   23:00 (night, 1206) — $80.13 under-billed; DataCheck CALLOUT_BAND caught
//   it. Each increment period is now tiered from its own start; a consult
//   crossing 23:00 gets two increment rows (04_billing.js). Banner in
//   07_consult.js shows the split. No backend change. No cache-format
//   change, BUILD_ID not bumped.
// v5.35 (2026-10-07) — CLIENT ERRORS NAME THE RECORD AND THE REAL DOOR.
//   push() rows carry `ref` (patient/claim ids + fee code + service date —
//   never a PHN or name) and the door captured when the request was SENT,
//   not when the failure was recorded (03b_netlog.js v5.35 header). Needs
//   ClientErrors.gs v1.5 (adds the `ref` column). No behaviour change for
//   doctors; telemetry only.
// v5.36 (2026-10-12) — PATIENT SAVES CARRY A PUSH NUMBER (telemetry only).
//   Every savePatient / mergePatientDemographics / savePatientWithClaims
//   push gets n = 1, 2, 3 … for this app load, sent as
//   {_ps:{s:NETLOG_SESSION, n}} on the wire only (never on st.patients) and
//   logged in the error ref as p:<id>/s<n>. Crud v3.27 remembers the highest
//   n it wrote per patient, so ClientErrors.gs v1.7 can prove a patient edit
//   landed even when the phone lost the reply — no false "unsaved" alerts.
//   Needs Crud v3.27 + ClientErrors v1.7 live FIRST. No behaviour change for
//   doctors. No cache-format change, BUILD_ID not bumped.
// v5.37 (2026-10-22) — MEDITECH ROUNDS LIST PDF. New node 13c_rounds_pdf.js +
//   index.template.html (button on the Rounds pane replaces the import.html
//   link; new rl-modal; .rl-drop styles). Drop the Meditech "SB Rounds List"
//   PDF: the app reads the PDF text itself (no AI), updates rooms of patients
//   already in the app, flags app patients missing from the list
//   (Discharge / Off-service / Keep), and offers CCU / 2S / 2W "Copy for
//   QuickChart" lists (CardiologyMRP or CardiologyConsult). Never creates a
//   patient. Frontend only — no backend change. No cache-format change,
//   BUILD_ID not bumped.
// v5.38 (2026-10-22) — VIEW PHONE-CONSULT PDFs. New node 13d_consult_pdf.js
//   (full-screen in-app PDF viewer, PDF.js from cdnjs on first use) + hooks in
//   09_patient.js (Add Patient banner "Phone consult on file — View Phone
//   Consult" after a valid PHN) and 06b_discharged.js ("📄 Consult" button on
//   Discharged and Archive search rows). Needs Router v3.26 + ConsultPdf.gs
//   v1.0 live FIRST. Residents excluded. No cache-format change, BUILD_ID not
//   bumped.
// v5.39 (2026-10-22) — consult button icon 📄 → 📞 (13d_consult_pdf.js).
//   Icon only. No cache-format change, BUILD_ID not bumped.
// v5.40 (2026-10-22) — ONE QuickChart list. 13c_rounds_pdf.js now builds a
//   single "KGH Cardiology" paste list (ward written into the bed field:
//   "2S 217", "CICU 1") with one Copy button instead of three. Proven by
//   Kathryn's QuickChart paste test 2026-10-22 17:12 (QuickChart groups it
//   CICU, 2S, 2W). Built on the staged v5.39 (consult-pdf-icon). Frontend only.
//   No cache-format change, BUILD_ID not bumped.
// v5.41 (2026-10-25) — consult-PDF banner no longer flashes and disappears on
//   Add Patient (09_patient.js: only cleared when the PHN changes or the form
//   is cleared). No cache-format change, BUILD_ID not bumped.
// v5.42 (2026-10-25) — RESTORE RELEASE. Three uploads had been built from
//   stale copies and silently removed earlier, deployed features:
//   (1) 09_patient.js — private-pay intake (25/09) removed by v5.38 (22/10):
//       Edit Patient pencil dead for every patient + no insurance photos.
//   (2) 05_render.js / 06_claim_screen.js / index.template.html — v5.29
//       (21/09) green follow-up flag with MANDATORY note, and 01172 Sedation
//       start/end + 15-min units, removed by the 25/09 uploads.
//   (3) 07_consult.js — v4.88 RACE admitVia persist (01/08) removed 09/08;
//       re-added for the +Claim path.
//   Each restored by re-applying the original change on top of the current
//   repo file. No cache-format change, BUILD_ID not bumped.
// v5.43 (2026-10-26) — Leaderboard: 6th trophy 🎪 RINGMASTER: IT IS MY
//   CIRCUS — most patients seen in one day by one doctor, any service
//   (CCU 1411/1421/1431/1441/CCU_DAILY, 33008 any MRP, 33006 directive,
//   33010/33012 consults, 33005). Distinct PHN per doctor-day, best day per
//   doctor per Mon–Sun week (Shepherd rule). 11_export.js only + this
//   header; pairs with BigQuery.gs v3.29 (q6 'ringmaster'). Built on repo
//   v5.42. No cache-format change, BUILD_ID not bumped.
// v5.44 (2026-10-27) — Meditech rounds list at handover:
//   (1) 13c_rounds_pdf.js + index.template.html — drop the PDF straight on
//       the "Meditech rounds list" button under the patient list.
//   (2) 14_init.js — other phones see the changes sooner: the 60 s poll is
//       now 15 s from 06:55 to 07:10 Mon–Fri and 10 s for 3 min after any sync that
//       brought patient changes (60 s otherwise). "No change" answers are a
//       server cache read. Frontend only. No cache-format change, BUILD_ID
//       not bumped.
//   (3) index.template.html — "Export list for QuickChart" button removed
//       from under the patient list (Copy for QuickChart in the rounds-list
//       box replaces it).
//   (4) 13c_rounds_pdf.js — Apply writes ward + bed ONLY (Kathryn 27/10:
//       "nothing except the patient location"). No off-service move, no
//       discharge from the import; patients missing from the PDF are listed
//       to check. 27/10 the old pre-ticked off-service box moved two
//       Cardiology-MRP ED patients off service (lost the red).
//       Missing patients default to Keep; a Discharge button runs the card's
//       D/C flow (openDischModal: DOB, gap gate, date, 78717 check).
//       QuickChart list also takes app patients whose Meditech MRP is an
//       individual doctor's name (clerk registration error).
// v5.45 (2026-10-27) — Bigger drop target: the "Meditech rounds list" button
//   under the patient list is taller (110 px), icon above the label
//   (index.template.html CSS only). No cache-format change, BUILD_ID not bumped.
// v5.46 (2026-10-28) — ROUNDS tab: conference billing (G10004) for Wed
//   Combined Heart, IHA Sarcoid and Amyloid EDRD rounds (new
//   13e_rounds_conf.js; needs Router v3.28 + Rounds.gs v1.0). Nav renamed
//   Patient Lists | Recently D/C | Rounds; Add patient = full-width light-green
//   pill on a second nav row (still the 2nd .nb, so nav indexes are unchanged).
//   Red dot on Rounds Wed 06:30–07:50 except BC stat holidays. Sticky bars
//   follow the taller nav (--stick-top). selectRef no longer touches the Add
//   Patient referrer when the pick came from the Rounds card (12_referrers.js).
//   Files: 13e_rounds_conf.js (new), 14_init.js, 12_referrers.js,
//   index.template.html, 03_state.js. No cache-format change, BUILD_ID not bumped.
// v5.47 (2026-10-28) — Rounds card: fine-print footer under "Submit for
//   review" removed (13e_rounds_conf.js only). BUILD_ID not bumped.
// v5.48 (2026-10-28) — Rounds card DOB fields auto-insert "/" as digits are
//   typed (iPhone number pad has no slash). 13e_rounds_conf.js only. BUILD_ID not bumped.
// v5.49 (2026-10-28) — Rounds card PHN check: auto-spacing, BC MOD-11 check digit
//   (isValidPHN), red message, Add/Done blocked on a bad PHN, PHN editable on the
//   card. 13e_rounds_conf.js only. BUILD_ID not bumped.
// v5.50 (2026-10-29) — Rounds card shows the chosen referring MD under the
//   presenter when they differ (NP presenting for a physician). 13e only.
// v5.51 (2026-11-02, Kathryn) — CCU band is per PATIENT across the doctor
//   handover. ccuFeeForDate (04_billing.js) now counts calendar days, not
//   24-hour blocks, so the 01/11/2026 clock change (BC stayed on daylight
//   time; devices that "fell back" had a 25-hour day) can no longer restart a
//   CCU episode at 1411. _cvCcuFeeForDate (06c) now uses the same function.
//   Also: calendar day with CCU + a procedure (00751 etc.) rendered WHITE —
//   uncoloured types are skipped in the diagonal split (06c). BUILD_ID not bumped.
// v5.52 (2026-11-02, Kathryn) — KB billing follow-up flag added to every
//   editable row of the patient's Claim History list (06c), with the flag note
//   shown under the claim. Flag/unflag from there refreshes Claim History in
//   place (05_render _cfRefreshAfterFlag) instead of opening Today's Claims.
//   cf-note-modal raised above pt-summary-modal (index.template.html z-index).
//   BUILD_ID not bumped.
// v5.53 (2026-11-03, Kathryn) — CLOCK-CHANGE FIX. BC went to permanent
//   UTC-7, but some devices still applied the old 01/11 fall-back (25-hour day).
//   Code that stepped days by adding 24 h drifted to 23:00 the previous day:
//   (1) discharge gap gate flagged an already-billed day as a "billing gap"
//   (06c _cvGapDays — ASodhi 03/11); (2) calendar range-fill skipped the last
//   day (06c _cvApplyTypeRange); (3) CCFPP prev/next-day lookups read the wrong
//   day at a clock change (04_billing). All now step by calendar date via
//   dayAddMs / dmyAddDays (04_billing). Same class of bug as v5.51. BUILD_ID
//   not bumped.
// v5.54 (2026-11-16, Kathryn) — OFF-SERVICE LIST. (1) The Geographic /
//   Alphabetical bar now shows on Off Service too (it was hidden; the old
//   in-list toggle sat below the handover + red blocks). (2) Geographic order
//   = Kathryn's rounding order: red Cardiology-MRP block (ED first), then
//   Post Cath, Race Admit, ED, C1C, ICU A-D, CSICU, Centennial PAR, IHSC1, 3E,
//   3W, 3MU, 4E, 4W, 4A, 4B, 5A, 5B, 6W, Rehab, HAH (05_render OFF_WARD_ORDER).
//   (3) New "Today" footer button on off-service cards: pulls the patient into
//   a "To See Today" block for the doctor who set it only; synced across that
//   doctor's devices (new hot group 'seeToday'; needs Config v2.51 + Crud
//   v3.28). Expires with no write: billed today, 17:00, or next day.
//   BUILD_ID not bumped.
// v5.55 (2026-11-16, Kathryn) — ASLEEP IS NOT "SERVER TOO SLOW". A phone that
//   locks or backgrounds the app freezes any request in flight; on wake the
//   frozen request failed as a 9–32 min "timeout", flipped the app to the
//   backup door, and — because the 3-min red-banner clock counted the time
//   asleep — raised "Server took too long" at once (KBrown 16/11: 10 such
//   errors, server normal). Now: (1) on wake, requests started before the
//   app went to the background are cancelled and re-sent at once, silently
//   (no error row, no door switch, no attempt used); (2) a request that
//   outlived its own timer by >10 s is treated the same way; (3) the 3-min
//   clock restarts on wake. (4) Idle backoff (14_init): a visible window with
//   no taps/keys for 15 min polls every 10 min, delta only; first tap syncs
//   at once. (5) DEVICE USAGE: every backend request is counted on the device
//   by action × state (a = in use, i = idle, h = background) and posted hourly
//   as one row to a "Device Usage" tab (needs Router v3.29 + DeviceUsage.gs
//   v1.0). Shows which devices cost the server what, incl. the "nothing
//   changed" polls the server never counts. BUILD_ID not bumped.
// v5.56 (2026-11-16): version bump only in this file. Phone-advice-only
//   days no longer turn the card green (04_billing.js claimedToday).
// v5.57 (2026-11-16): version bump only in this file. "Last seen by" skips
//   10001 / 10002 phone advice (05_render.js lastSeenByGroup).
// v5.58 (2026-11-17, Kathryn): OFF-SERVICE "REMOVE" — one tap. An off-service
//   patient where Cardiology is not MRP and no MRP-type claim (33008 / CCU
//   1411-1441 / CCU_DAILY) exists this stay: card button reads "Remove" and
//   removes the patient at once (D/C date = today) — no date step, no
//   complex-discharge (78717) checklist. DOB gate and private-pay/OOP
//   interpretation check still run. 78717 if ever needed: + Claim first.
//   10_location.js _dischQuickRemove + 05_render.js label. BUILD_ID not bumped.
// v5.59 (2026-11-18, Kathryn): ROUNDS notes box (comorbidities) + re-submit
//   old-vs-new pop-up when the Review tab differs (13e_rounds_conf.js; needs
//   Rounds.gs v1.4). BUILD_ID not bumped.
// v5.60 (2026-11-19, Kathryn): DELETES CARRY THE DOCTOR. push() adds
//   body.user = signed-in alias to every deleteClaim / deletePatient, so
//   the ChangeLog row names who deleted (was "unknown"). Needs Router v3.30
//   (older Router ignores the field — harmless). BUILD_ID not bumped.
// v5.61 (2026-11-19, Kathryn): EXPORT "TO SEE TODAY" FOR QUICKCHART. New
//   button under the Meditech rounds-list button copies the signed-in
//   doctor's off-service See-today patients (location + demographics) in
//   the rounds-PDF QuickChart line format. Read-only. 13c_rounds_pdf.js +
//   index.template.html. Includes v5.60. BUILD_ID not bumped.
// v5.62 (2026-11-19, Kathryn): the export button now opens a CONFIRM LIST —
//   To See Today + red Cardiology-MRP-off-ward (ED etc.) pre-ticked, other
//   off-service patients unticked; Copy = ticked only, for the separate
//   QuickChart off-service list. Built on v5.61 (pushed 2026-11-19 07:52). BUILD_ID not bumped.
// v5.63 (2026-11-19, Kathryn): export confirm list ticks were invisible
//   (global input -webkit-appearance:none) — own drawn checkbox .st-chk.
//   13c_rounds_pdf.js + index.template.html. BUILD_ID not bumped.
// v5.64 (2026-11-25, Kathryn): ROUNDS EDITS ALWAYS PERSIST. Pt02 25/11:
//   a second device saved its older copy and wiped the first doctor's DOB +
//   Discussed tap. Every field a doctor changes is now stamped and the
//   server merges field by field (newer edit of the same field wins; an
//   untouched field never overwrites). The List is a one-and-done import —
//   it only adds missing cards. 13e_rounds_conf.js; needs Rounds.gs v1.8.
//   BUILD_ID not bumped.
// v5.65 (2026-11-25, Kathryn): ROUNDS per-patient "Submitted — tap to edit
//   and resubmit" pills, Save & resubmit / Not discussed on a submitted card,
//   main button Submit changes (n) / ✓ All submitted. 13e_rounds_conf.js +
//   index.template.html; needs Rounds.gs v1.9. BUILD_ID not bumped.
// v5.66 (2026-11-25, Kathryn): REFERRER SEARCH + NO MORE DUPLICATES.
//   12_referrers.js: any-order / one-letter-off search, "Is it one of
//   these?" before adding, tidy names, MSP # format check; no-# doctors go
//   to Kathryn's Referrer Requests list. Needs Lookup.gs v2.32. BUILD_ID not bumped.
// v5.67 (2026-11-28, Kathryn): footer 📞 now opens the phone-consult web
//   form (kelownacardio.com/md) in a new tab instead of the built-in
//   Phone Advice beta form (voice dictation didn't handle medical terms).
//   index.template.html only. BUILD_ID not bumped.
// v5.68 (2026-12-04, Kathryn): NO WAITING ON SAVES — AND SAVES SURVIVE AN
//   APP CLOSE. "if there's a way to take their data and then clear their
//   banner so they don't see the 'wait' while we safely write to the server
//   that's fine, as long as the data is safe."
//   1. DURABLE OUTBOX (this file). Every unsent / unconfirmed write
//      (_pendingPush) and every in-flight Add-Patient batch is copied to
//      localStorage 'kgh5:outbox' the moment it is queued, every second
//      while anything is pending, and on hide/pagehide. On the next launch
//      it is restored and re-sent (same ids → upsert, never a duplicate).
//      Before this, a write still in flight when the phone killed the app
//      was kept only by the 2-minute grace window. Kept across a BUILD_ID
//      wipe; entries older than 7 days are dropped.
//   2. "Submitting claim securely…" overlay (07_consult.js claimSubmitOnce)
//      now closes after 0.6 s instead of waiting up to 8 s for the server —
//      the claim is already saved on the phone and in the outbox.
//   3. Add Patient (09_patient.js) no longer waits for the server: the
//      form clears and the list opens at once; the save carries on in the
//      background. A real server REJECTION (rare — the app checks the same
//      rules first) still undoes it and says "NOT SAVED" by name.
//   4. Readmit / merge path: the consult claims batch no longer blocks the
//      screen (the demographics merge itself is still awaited — it must
//      land before its claims).
//   Pairs with Crud v3.31 (faster server writes). No cache-format change,
//   BUILD_ID not bumped.
// v5.70 (2026-12-04, Kathryn): COMBINED-DAILY ICD MUST BE A CODE — the
//   combined-daily sub-form's free-text ICD box (06c_patient_summary.js) now
//   refuses words ("bradycardia" reached iClinic via the web form 02/12).
// v5.69 (2026-12-04, Kathryn): CONFIRM "NO MOST" AT ENTRY — 07_consult.js.
//   MRP-Cardiology 33010 or RACE admit with MOST switched off → pop-up
//   "Confirm you do not want a MOST to apply?"; OK records the decision
//   (consult note "no MOST (ALIAS DD/MM/YYYY)" / patient noMost), Cancel
//   turns MOST back on. Pairs with Config v2.52 + DataCheck v2.60. No
//   cache-format change, BUILD_ID not bumped.
// v5.71 (2026-12-05, Kathryn): ICU COMPREHENSIVE CARE 1413/1423/1433/1443 —
//   +Claim / Add Patient Other code, CCU Admit "Add vent care" tick box,
//   22:00 Day-1 pop-up, same-day consult + Day 1 status change note.
//   02_constants, 04_billing, 06_claim_screen, 07_consult, 09_patient,
//   06b_discharged, 06c_patient_summary, 10_location. No cache-format change,
//   BUILD_ID not bumped.
// v5.72 (2026-12-07, Kathryn): "ROUND ALL" SKIPS DISCHARGED PATIENTS —
//   05_render.js batchRound(). PROBLEM: 07/12 09:39 KBrown tapped
//   "Round all CICU (6 pending)" and got 13 claims — the 6 on the list plus
//   7 patients discharged 01–06/12 (Pt29, Pt48, Pt15, Pt38,
//   Pt16, Pt14, Pt20). The button's count and the ward list
//   filter on !p.discharged; batchRound() re-filtered st.patients WITHOUT it,
//   and discharged patients keep ward 'CCU' + list 'on' until the nightly
//   archive. FIX: batchRound() uses the same filter as wardHtml(), so it bills
//   exactly the patients counted on the button. ALSO 02_constants.js: ✕ delete
//   on each unsubmitted row of the Today's-claims list — a discharged
//   patient's claim had no other delete path in the app. No cache-format
//   change, BUILD_ID not bumped.
// v5.73 (2026-12-07, Kathryn): OCR RETRIES MATCH THE KIND OF FAILURE —
//   09_patient.js + 13_meditech.js. A label scan sat ~45 s on "retrying"
//   although every attempt reached Claude (reply not usable JSON). Scans now
//   request a strict JSON format (needs Crud v3.32; harmless before it);
//   unusable replies are re-asked at once (max 3), unfixable 4xx errors stop
//   at once, network faults keep the old backoff. No cache-format change,
//   BUILD_ID not bumped.
// v5.75 (2026-12-11, Kathryn): RINGMASTER COUNTS ALL HISTORY — 11_export.js
//   LB_RING_FEES gains ICU comprehensive 1413/1423/1433/1443. The trophy
//   was built (v5.43) to merge with a BigQuery 'ringmaster' query that was
//   never deployed, so it only ever scored claims still on the Claims sheet
//   (purged a few days after discharge). Pairs with BigQuery.gs v3.30 (q6
//   'ringmaster'). No cache-format change, BUILD_ID not bumped.
// v5.76 (2026-12-13, Kathryn): MEDITECH ROUNDS BOX STAYS OPEN — 13c_rounds_pdf.js.
//   Discharge on a "Not on the Meditech list" patient closed the box and the
//   PDF had to be dropped again. Box now stays open under the discharge
//   steps and refreshes when they close. No cache-format change, BUILD_ID
//   not bumped.
// v5.77 (2026-12-14, Kathryn): OUT-OF-PROVINCE ADDRESS REQUIRED — 10_location.js.
//   Reciprocal out-of-province (not Quebec) patients now need the home mailing
//   address before discharge, as well as province + home health number. Email
//   box shows only for private pay / Quebec. No cache-format change, BUILD_ID
//   not bumped.
// v5.78 (2026-12-15, Kathryn): SUBMITTED CLAIMS CANNOT BE DELETED IN THE
//   PATIENT SUMMARY — 06c_patient_summary.js. The ✕ is hidden once a claim
//   has gone to MSP and deleteClaimBtn refuses it. Cause: 13/12 the Sunday
//   export wrote Pt24 33008 to the CSV at 17:05; the patient then went to
//   CCU, the 33008 was deleted here at 18:39 and a 1411 added. The CSV had
//   already been sent, so MSP kept the 33008 while the nightly sync found no
//   row — 450 claims in the CSV, 449 in BigQuery. No cache-format change,
//   BUILD_ID not bumped.
// ─── v5.80 (2026-12-18, Kathryn): the v5.79 validator made the two rows with
//   junk emails un-editable, because 06d pre-fills the junk and every edit was
//   then refused. An unchanged pre-existing address now counts as blank there;
//   a typed change to an invalid one is still refused.
// ─── v5.79 (2026-12-18, Kathryn): PRIVATE-PAY EMAIL CAPTURE + READ-BACK ───
//   #f-home-email was missing from the Add Patient card while apSubmit has
//   hard-blocked a private-pay add without it since v5.33 — so "Private pay
//   patient" (and Quebec, which auto-ticks it) could not be submitted at all.
//   The field is restored and the address is now read back to the patient
//   before it is accepted, because the invoice sent to it carries PHI:
//   homeEmailConfirmedAt ('ALIAS DD/MM/YYYY') is what satisfies the gate, and
//   a patient who cannot confirm goes through the reason + Meditech Contact
//   photo path into homeEmailNote. _ppValidEmail now also refuses the
//   known-fake forms the backend already refuses. Needs Config.gs v2.56.
//   No cache-format change, BUILD_ID not bumped.
var APP_VERSION = 'v5.84';
var APP_BUILT   = '2026-12-28';

// ─── v5.55: DEVICE USAGE ────────────────────────────────────────────
// Counts kept on the device (localStorage, survives reloads), keyed
// "<action>|<state>": a = visible + in use, i = visible but idle (no input
// for 15 min, see 14_init _pollIdle), h = hidden/background. Posted at most
// once an hour as ONE row (logUsage → DeviceUsage.gs). Fire-and-forget: a
// failed post keeps the counts for next time; it never touches the sync dot
// or the banner, and is never itself counted.
var USAGE_KEY_      = 'kgh5:usage';
var USAGE_DEV_KEY_  = 'kgh5:devid';
var USAGE_FLUSH_MS_ = 60 * 60 * 1000;
var _usageFlushing  = false;
function _usageState() {
  try {
    if (document.visibilityState !== 'visible') return 'h';
    return (typeof _pollIdle === 'function' && _pollIdle(Date.now())) ? 'i' : 'a';
  } catch (e) { return 'a'; }
}
function _usageRead() {
  try { var u = JSON.parse(localStorage.getItem(USAGE_KEY_) || 'null'); if (u && u.c) return u; } catch (e) {}
  return { from: Date.now(), c: {} };
}
function _usageWrite(u) { try { localStorage.setItem(USAGE_KEY_, JSON.stringify(u)); } catch (e) {} }
function _usageCount(action) {
  if (action === 'logUsage') return;
  var u = _usageRead(), k = action + '|' + _usageState();
  u.c[k] = (u.c[k] || 0) + 1;
  _usageWrite(u);
}
function _usageDeviceId() {
  try {
    var id = localStorage.getItem(USAGE_DEV_KEY_);
    if (!id) { id = 'D' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); localStorage.setItem(USAGE_DEV_KEY_, id); }
    return id;
  } catch (e) { return ''; }
}
function _usageDevType() {
  var ua = String(navigator.userAgent || '');
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Macintosh/.test(ua)) return 'Mac';
  return 'other';
}
function usageFlush(force) {
  try {
    if (_usageFlushing || typeof SHEETS_URL === 'undefined' || !SHEETS_URL) return;
    if (typeof isResident === 'function' && isResident()) return;   // residents can't post this action
    var u = _usageRead(), now = Date.now();
    if (!Object.keys(u.c).length) { if (now - u.from > USAGE_FLUSH_MS_) _usageWrite({ from: now, c: {} }); return; }
    if (!force && now - u.from < USAGE_FLUSH_MS_) return;
    var sent = JSON.parse(JSON.stringify(u.c));
    var body = {
      doctor: (typeof _netlogDoctor === 'function' ? _netlogDoctor() : '') || '',
      device: _usageDeviceId(), devType: _usageDevType(),
      ua: String(navigator.userAgent || '').slice(0, 160),
      appVersion: APP_VERSION, session: (typeof NETLOG_SESSION !== 'undefined') ? NETLOG_SESSION : '',
      from: new Date(u.from).toISOString(), to: new Date(now).toISOString(), counts: sent
    };
    _usageFlushing = true;
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var tid  = setTimeout(function () { if (ctrl) ctrl.abort(); }, 20000);
    var done = function () { clearTimeout(tid); _usageFlushing = false; };
    // Remove exactly what was sent; anything counted while in flight stays.
    var drop = function () {
      var cur = _usageRead();
      Object.keys(sent).forEach(function (k) {
        cur.c[k] = (cur.c[k] || 0) - sent[k];
        if (cur.c[k] <= 0) delete cur.c[k];
      });
      cur.from = now;
      _usageWrite(cur);
    };
    var opts = { method: 'POST', body: JSON.stringify(body) };
    if (ctrl) opts.signal = ctrl.signal;
    fetch(SHEETS_URL + '?action=logUsage&key=' + SHARED_KEY, opts)
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        if (d && d.ok) return drop();
        if (d && d.transient) return;   // keep, try later
        drop();                         // old backend / refused: same answer forever — don't resend
      })
      .catch(function () {})
      .then(done, done);
  } catch (e) { _usageFlushing = false; }
}
setInterval(function () { usageFlush(false); }, 5 * 60 * 1000);

// ─── v5.20: door failover ───────────────────────────────────────────
// Called when a whole retry chain failed on transport (not on a server
// answer). On the relay → switch to /exec for DOOR_FAILBACK_MS. On /exec
// (already the fallback, or the doctor's override) → nothing to do.
// Returns true when it switched doors — the caller then retries the same
// request on /exec at once instead of showing the doctor an error.
function _doorFailover(where) {
  try {
    if (typeof RELAY_URL === 'undefined' || !RELAY_URL) return false;
    if (SHEETS_URL !== RELAY_URL) return false;
    if (_doorPref === 'relay') return false;      // pinned by override
    SHEETS_URL = EXEC_URL;
    window._doorFailbackAt = Date.now() + DOOR_FAILBACK_MS;
    console.warn('[door] relay failed (' + where + ') — using /exec for 10 min');
    return true;
  } catch (e) { return false; }
}
// Called at the top of every sync: after the fallback window, try the relay again.
// Also the place where a PILOT device (RELAY_PILOT / RELAY_ALL, 01_config.js)
// gets moved onto the relay once the signed-in doctor is known.
function _doorMaybeRestore() {
  try {
    if (typeof RELAY_URL === 'undefined' || !RELAY_URL) return;
    if (!relayEnabledForThisDevice()) { SHEETS_URL = EXEC_URL; return; }
    if (SHEETS_URL === EXEC_URL) {
      if (window._doorFailbackAt && Date.now() < window._doorFailbackAt) return;   // still in the fallback window
      SHEETS_URL = RELAY_URL; window._doorFailbackAt = 0;
      console.log('[door] relay');
    }
  } catch (e) {}
}

// ─── v5.25: `av` STAMP ─────────────────────────────────────────────
// Router v3.23 blocks any client below its floor, so the stamp has to be on
// EVERY backend request — a missed call site would get the device blocked
// for no reason. Wrapping fetch once, scoped strictly to our own backend
// hosts, is the only way to guarantee that AND to cover call sites added
// later. Never touches GitHub Pages requests (version.json), other origins,
// or a URL that already carries an `av`.
function _avIsBackendUrl(u) {
  try {
    var hosts = [];
    if (typeof SHEETS_URL !== 'undefined' && SHEETS_URL) hosts.push(SHEETS_URL);
    if (typeof EXEC_URL   !== 'undefined' && EXEC_URL)   hosts.push(EXEC_URL);
    if (typeof RELAY_URL  !== 'undefined' && RELAY_URL)  hosts.push(RELAY_URL);
    for (var i = 0; i < hosts.length; i++) {
      if (hosts[i] && u.indexOf(hosts[i]) === 0) return true;
    }
  } catch (e) {}
  return false;
}
(function _avStampInstall() {
  try {
    if (typeof window === 'undefined' || !window.fetch || window._avStamped) return;
    window._avStamped = true;
    var _origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      try {
        var u = (typeof input === 'string') ? input : (input && input.url) || '';
        if (u && u.indexOf('av=') < 0 && _avIsBackendUrl(u)) {
          var stamped = u + (u.indexOf('?') >= 0 ? '&' : '?') + 'av=' + encodeURIComponent(APP_VERSION);
          // Every one of our call sites passes a STRING url + init, so this is
          // the live path. The Request branch is defensive only.
          if (typeof input === 'string') input = stamped;
          else input = new Request(stamped, input);
        }
        if (u && _avIsBackendUrl(u)) {   // v5.55: device usage counter
          var _ua = /[?&]action=([A-Za-z_]+)/.exec(u);
          _usageCount(_ua ? _ua[1] : '?');
        }
      } catch (e) {}          // a stamping failure must never break a request
      return _origFetch(input, init);
    };
  } catch (e) {}
})();

console.log('%c[KGH Billing] ' + APP_VERSION + ' · built ' + APP_BUILT,
            'color:#1a5fa8;font-weight:600');

// ── Same-id dedup (v4.64) ──────────────────────────────────────────────────
// Collapses duplicate ids in a patient array, keeping the LAST
// occurrence (freshest write) at its position. Guards the sync merge
// and the bulk savePatients push (reorder) against the self-sustaining
// duplicate-row loop (Pt39, 2026-07-07). Backend mirror: Crud.gs v3.09.
function dedupById(list) {
  if (!Array.isArray(list) || list.length < 2) return list;
  var lastIdx = {};
  list.forEach(function(o, i) {
    var id = (o && o.id != null) ? String(o.id) : '';
    if (id) lastIdx[id] = i;
  });
  var out = list.filter(function(o, i) {
    var id = (o && o.id != null) ? String(o.id) : '';
    return !id || lastIdx[id] === i;
  });
  if (out.length !== list.length) {
    console.warn('[dedupById] removed ' + (list.length - out.length) +
                 ' same-id duplicate patient row(s)');
  }
  return out;
}

(function purgeIfBuildChanged() {
  try {
    var stored = localStorage.getItem('kgh5:buildId');
    if (stored !== BUILD_ID) {
      // Wipe every kgh5:* key EXCEPT user-preference keys that should survive a build bump.
      // v4.66: keep the app password (APP_PW_LS_KEY = 'kgh5:appPw') too — otherwise every
      // deploy re-prompts every device for the KCA password (2026-07-10).
      var preserve = ['kgh5:doc', 'kgh5:role', 'kgh5:recentIcds', 'kgh5:recentRefs', 'kgh5:customWards', APP_PW_LS_KEY,
                      'kgh5:outbox'];   // v5.68: unsent writes must survive a build bump
      var toWipe = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('kgh5:') === 0 && preserve.indexOf(k) === -1) toWipe.push(k);
      }
      toWipe.forEach(function(k) { localStorage.removeItem(k); });
      localStorage.setItem('kgh5:buildId', BUILD_ID);
      console.log('[kgh] Build changed → wiped', toWipe.length, 'localStorage keys (preserved:', preserve.length, ')');
    }
  } catch(e) {}
})();

async function loadLocal() {
  // v5.08: 'role' added — plain string, not JSON, so it's read/written
  // directly (see below) rather than through the JSON.parse branch used by
  // the object/array keys.
  var localOnlyKeys = ['doc','recentIcds','recentRefs'];
  for (var i = 0; i < localOnlyKeys.length; i++) {
    var k = localOnlyKeys[i];
    try {
      var r = await LS.get(STORAGE_PREFIX + k);
      if (r) {
        if (k === 'doc') st.doc = JSON.parse(r.value);
        else st[k] = JSON.parse(r.value);
      }
    } catch(e) {}
  }
  // v5.25: heal a login stored under a RETIRED short alias. st.doc is written
  // once at sign-in and never re-checked, so a device that signed in before
  // the 2026-07-27 standardization has been writing as 'AK' ever since. The
  // map is 01_config.js ALIAS_MAP, which has existed for exactly this since
  // v4.85 and was never wired up. Silent on purpose — the doctor's identity
  // is unchanged, only its spelling.
  try {
    if (st.doc && st.doc.alias && typeof ALIAS_MAP !== 'undefined' && ALIAS_MAP[st.doc.alias]) {
      console.warn('[alias] migrating stored login ' + st.doc.alias + ' -> ' + ALIAS_MAP[st.doc.alias]);
      st.doc.alias = ALIAS_MAP[st.doc.alias];
      sv('doc', st.doc);
    }
  } catch (e) {}
  try {
    // v5.08: written via the normal sv('role', st.role) — same JSON-string
    // convention as every other sv() key — so it must be parsed the same way.
    var rRole = await LS.get(STORAGE_PREFIX + 'role');
    if (rRole && rRole.value) st.role = JSON.parse(rRole.value);
  } catch (e) {}
  // Clear any stale clinical data from localStorage to avoid confusion.
  // Use direct localStorage.removeItem since it's synchronous and always available.
  ['patients','claims','doctors','changelog','refs'].forEach(function(k) {
    try { localStorage.removeItem(STORAGE_PREFIX + k); } catch(e) {}
  });
  // Legacy confirmed-tracking keys (replaced by window._pendingPush in v2.83) — purge.
  try {
    localStorage.removeItem(STORAGE_PREFIX + 'confirmedClaims');
    localStorage.removeItem(STORAGE_PREFIX + 'confirmedPatients');
  } catch(e) {}
  // Normalise and patch locally-saved claims
  if (Array.isArray(st.claims)) {
    var _localByPhn = {};
    if (Array.isArray(st.patients)) {
      st.patients.forEach(function(p) { if (p.phn) _localByPhn[String(p.phn)] = p; });
    }
    st.claims.forEach(function(c) {
      if (c.startTime) c.startTime = fmtStartTime(c.startTime);
      if (c.date)      c.date      = fmtClaimDate(c.date);
      if (c.dob)       c.dob       = fmtClaimDate(c.dob);
      if (c.fee)       c.fee       = String(c.fee).trim();
      if (c.feeCode)   c.feeCode   = String(c.feeCode).trim();
      if (c.icd)       c.icd       = String(c.icd).trim();
      sanitizeReferrer(c);
      // Back-fill missing fields from patient record
      var pat = _localByPhn[String(c.phn || '')];
      if (pat) {
        if (!c.refby     && pat.refby)     c.refby     = pat.refby;
        if (!c.refbyName && pat.refbyName && !looksLikeMRPService(pat.refbyName)) c.refbyName = pat.refbyName;
        if (!c.icd       && pat.icd)       c.icd       = pat.icd;
      }
      if (!c.icd)       c.icd       = '3062';
      if (c.endTime) c.endTime = fmtStartTime(c.endTime);
    });
  }
  if (Array.isArray(st.patients)) {
    st.patients.forEach(function(p) {
      // Normalise DOB — Sheets may store as ISO timestamp (1943-05-05T07:00:00.000Z)
      if (p.dob) p.dob = fmtClaimDate(p.dob);
      if (p.roundedToday) p.roundedToday = fmtClaimDate(p.roundedToday);
      if (p.dischargedAt) p.dischargedAt = parseDischargedAt(p.dischargedAt);
      p.discharged   = parseBool(p.discharged);
      // Coerce string-y fields — see sync block for rationale
      if (p.phn   != null) p.phn   = String(p.phn);
      if (p.bed   != null) p.bed   = String(p.bed);
      if (p.last  != null) p.last  = fmtName(p.last);
      if (p.first != null) p.first = fmtName(p.first);
      var hadBadRef = looksLikeMRPService(p.refbyName);
      sanitizeReferrer(p);
      // v5.08: the backend drops refbyName from a resident's save (not on the
      // whitelist), so this would re-push the same no-op fix on EVERY sync —
      // each one stamping lastWriteAt and evicting the shared getAll cache,
      // making every MD device do a cold full pull. MD devices still heal it.
      if (hadBadRef && SHEETS_URL && !isResident()) push('savePatient', p);  // push the clean version back to Sheets
    });
  }
}

async function sv(key, val) {
  // v4.84: keep the header daily-total chip in sync on EVERY claims mutation,
  // no matter which screen added the claim. Previously updateDailyTotal() ran
  // only inside render(), and several submit paths (CCU daily, daily rounds,
  // claims added from the patient-summary view, bulk "Round all") save via
  // sv('claims',…) without a full re-render — so the header stayed stale and
  // under-reported while the "Today's claims" modal (which recomputes on open)
  // showed the true, higher total. Refreshing here fixes that mismatch.
  if (key === 'claims') { try { updateDailyTotal(); } catch (e) {} }
  // Never persist clinical data locally — Sheets is the source of truth.
  // Only persist non-clinical preferences.
  if (key === 'patients' || key === 'claims' || key === 'doctors' || key === 'changelog') return;
  try { await LS.set(STORAGE_PREFIX + key, JSON.stringify(val)); } catch(e) {}
}

// ── Refby sanitiser ────────────────────────────────────
// Strip MRP service strings that have been wrongly written into refbyName.
// A real referring MD is a person's name like "Dr. Smith, John #62289" — never
// a service like "Hospitalist", "Cardiology", or "Hospitalist,KGH Kelowna".
// This runs on every load + sync to clean stale bad data.
var KNOWN_SERVICE_TOKENS = [
  'cardiology','hospitalist','ctu','csicu','icu','cardiac surgery','cardiac surg',
  'general surgery','general surg','orthopedics','orthop','neurology','neurol',
  'nephrology','nephr','internal medicine','respirology','respir','gim',
  'gastroenterology','gastro','oncology','oncol','palliative','palliat',
  'critical care'
];
function looksLikeMRPService(value) {
  if (!value) return false;
  var v = String(value).toLowerCase().trim();
  // Strip everything from first comma onward (handles "Hospitalist,KGH Kelowna")
  var head = v.split(',')[0].trim();
  for (var i = 0; i < KNOWN_SERVICE_TOKENS.length; i++) {
    if (head === KNOWN_SERVICE_TOKENS[i] || head.indexOf(KNOWN_SERVICE_TOKENS[i]) === 0) {
      return true;
    }
  }
  // Also catch combined-form tokens like "CardiologyMRP"
  for (var j = 0; j < KNOWN_SERVICE_TOKENS.length; j++) {
    if (head.indexOf(KNOWN_SERVICE_TOKENS[j] + 'mrp') !== -1) return true;
  }
  return false;
}
function sanitizeReferrer(obj) {
  if (!obj) return;
  if (obj.refbyName && looksLikeMRPService(obj.refbyName)) {
    obj.refbyName = '';
    obj.refby     = '';
  }
}

// ── Google Sheets sync ──
// v4.70: THREE visible states, not two. Before, an 'unauthorized' response left
// the dot on whatever it was last set to — 'syncing' — so a rejected password
// looked identical to a sync in progress: a dot pulsing amber forever, with no
// banner and no clue that the app was sitting on a password prompt. New 'auth'
// state: red pulsing dot + its own banner, so "the app needs the password" can
// never again be mistaken for "the app is busy".
// v5.04: optional 2nd arg `detail` — {code:'transport'|'timeout'|'http_502'|...}
// so the banner can name the actual cause instead of the old one-size
// "switch to cellular data" (which was actively wrong advice for anyone
// already ON cellular — Kathryn, 2026-08-18). Callers that pass nothing
// fall back to the last recorded netlog event, so every existing call
// site keeps working and still gets a better message than before.
function setSyncState(s, detail) {
  // v5.32: 'synced' while a failed write is still queued stays AMBER —
  // green must mean "nothing of yours is waiting".
  if (s === 'synced' && _oldestUnsentAge() >= 0) s = 'syncing';
  // v5.32: remember whether a red banner came from the soft 3-min rule
  // (_evalNetHealth may clear it) or from a hard fault (it may not).
  window._netRedSoft = (s === 'error') ? !!(detail && detail.soft) : false;
  window._netState = s;
  var dot = document.getElementById('sync-dot');
  if (dot) dot.className = 'sync-dot ' + s;

  var banner = document.getElementById('wifi-banner');
  if (!banner) return;
  var txt = document.getElementById('wifi-banner-text');
  var btn = document.getElementById('wifi-banner-btn');
  var rbtn = document.getElementById('wifi-banner-report');
  if (rbtn) rbtn.style.display = 'none';   // only shown on 'error'

  if (s === 'auth') {
    if (txt) txt.textContent = 'App password needed';
    if (btn) {
      btn.textContent = 'Enter password';
      btn.onclick = function() {
        promptAppPassword('Re-enter the app password to reconnect.')
          .then(function() { syncFromSheets().catch(function() {}); });
      };
    }
    banner.style.display = 'flex';
  } else if (s === 'error') {
    // v5.04: name the cause. `netlogExplain` is the single source of this
    // wording — the same string goes into the report email, so what the
    // doctor saw and what lands in the inbox can never disagree.
    var _code = (detail && detail.code) ||
                (window._netlogLast && window._netlogLast.code) || '';
    if (txt) txt.textContent = netlogExplain(_code);
    if (btn) {
      btn.textContent = (_code === 'offline') ? 'Try anyway' : 'Retry';
      // v5.32: re-send queued writes NOW, then re-read the sheet. Before,
      // this only re-read — nothing was re-sent, so the doctor re-did the
      // save by hand and it landed twice.
      btn.onclick = function() {
        setSyncState('syncing');
        try { _retryPendingPushes(true); } catch (eR) {}
        syncFromSheets();
      };
    }
    // One tap, sends itself, nothing for them to describe or remember.
    // Also re-labelled on every error so a previous "Reported ✓" does not
    // stick around and imply THIS failure was already sent.
    if (rbtn) {
      rbtn.style.display = 'inline-block';
      rbtn.disabled = false;
      rbtn.textContent = 'Report to KB';
    }
    banner.style.display = 'flex';
  } else {
    banner.style.display = 'none';
  }
}

// ─── v4.72/v4.73: HOT-FIELD LAST-WRITE-WINS (grouped) ────────────────
// Field groups protected by per-tap timestamps — fields that travel
// together move as a group under one timestamp. Keep in sync with
// HOT_GROUPS_ in the backend Crud.gs (v3.14).
var HOT_GROUPS = {
  handover:  ['handover'],
  summary:   ['summary', 'summaryUpdatedAt', 'summaryUpdatedBy'],
  location:  ['ward', 'bed', 'list'],
  discharge: ['discharged', 'dischargedAt', 'dischargeDate', 'dischargedBy'],
  seeToday:  ['seeToday']   // v5.54 — off-service "See today" flag (Crud v3.28)
};

function _parseFieldTs(v) {
  if (v && typeof v === 'object') return v;
  try {
    var o = JSON.parse(String(v || '') || '{}');
    return (o && typeof o === 'object') ? o : {};
  } catch (e) { return {}; }
}

// Stamp a hot-GROUP change with the tap time. fieldTs is kept as a JSON
// STRING on the patient object so it round-trips Sheets unchanged.
function stampFieldTs(p, group) {
  var fts = _parseFieldTs(p.fieldTs);
  fts[group] = Date.now();
  p.fieldTs = JSON.stringify(fts);
}

// v4.73: snapshot every hot field BEFORE a mutation block, then stamp only
// the groups whose values actually changed — an untouched field must never
// win a future conflict just because the patient was saved.
function snapHot(p) {
  var snap = {};
  Object.keys(HOT_GROUPS).forEach(function(g) {
    HOT_GROUPS[g].forEach(function(f) { snap[f] = p[f]; });
  });
  return snap;
}
function stampChangedGroups(p, snap) {
  Object.keys(HOT_GROUPS).forEach(function(g) {
    var changed = HOT_GROUPS[g].some(function(f) {
      return String(p[f] == null ? '' : p[f]) !== String(snap[f] == null ? '' : snap[f]);
    });
    if (changed) stampFieldTs(p, g);
  });
}

// Overlay `other`'s hot groups onto `base` wherever other's tap is newer.
// Returns true if a hot-field VALUE actually changed on base (i.e. base's
// copy was stale) — the caller uses that to decide whether to re-push.
function mergeHotFieldsFrom(base, other) {
  var bts = _parseFieldTs(base.fieldTs);
  var ots = _parseFieldTs(other.fieldTs);
  var valueChanged = false;
  Object.keys(HOT_GROUPS).forEach(function(g) {
    if ((Number(ots[g]) || 0) > (Number(bts[g]) || 0)) {
      HOT_GROUPS[g].forEach(function(f) {
        if (String(base[f] == null ? '' : base[f]) !== String(other[f] == null ? '' : other[f])) valueChanged = true;
        base[f] = other[f];
      });
      bts[g] = Number(ots[g]);
    }
  });
  base.fieldTs = JSON.stringify(bts);
  return valueChanged;
}

// ─── v4.73: RESUME SYNC-GUARD ────────────────────────────────────────
// Reopening the app shows the pre-suspend screen for the seconds until the
// resume-sync lands; a doctor tapping a flag/discharge in that window acts
// on stale data. When the last good sync is >2 min old, dim the app and
// block taps until the sync completes (8s failsafe so an offline device is
// never bricked — the wifi banner takes over from there).
function showSyncGuard() {
  var g = document.getElementById('sync-guard');
  if (!g) return;
  g.style.display = 'flex';
  clearTimeout(window._syncGuardTimer);
  window._syncGuardTimer = setTimeout(hideSyncGuard, 8000);
}
function hideSyncGuard() {
  clearTimeout(window._syncGuardTimer);
  var g = document.getElementById('sync-guard');
  if (g) g.style.display = 'none';
}
function syncWithGuardIfStale() {
  var stale = !window._lastSyncOkAt ||
              (Date.now() - window._lastSyncOkAt) > 2 * 60 * 1000;
  if (stale) showSyncGuard();
  return syncFromSheets()
    .catch(function() {})
    .then(function() { hideSyncGuard(); });
}

var _syncInFlight = false;
// v5.19: delta-sync state. _syncVer = the server journal counter this device
// is caught up to (0/undefined = never full-synced this session → full pull).
var SYNC_FULL_EVERY_MS = 10 * 60 * 1000;   // full re-pull at most this often (also covers writes that bypass the journal: PhoneAdvice web app, email processor, nightly archive)
window._syncVer        = window._syncVer || 0;
window._lastFullSyncAt = window._lastFullSyncAt || 0;
window._syncNoDelta    = window._syncNoDelta || false;   // backend answered "unknown action" → stay on getAll this session

// v5.19: normalisers shared by the full merge and the delta merge — one
// place, so a delta row can never be shaped differently from a full row.
function _normRemotePatient(p) {
  if (p.dob) p.dob = fmtClaimDate(p.dob);
  if (p.roundedToday) p.roundedToday = fmtClaimDate(p.roundedToday);
  if (p.dischargedAt) p.dischargedAt = parseDischargedAt(p.dischargedAt);
  p.discharged = parseBool(p.discharged);
  if (p.phn   != null) p.phn   = String(p.phn);
  if (p.bed   != null) p.bed   = String(p.bed);
  if (p.last  != null) p.last  = fmtName(p.last);
  if (p.first != null) p.first = fmtName(p.first);
  return p;
}
function _normRemoteClaim(c) {
  if (c.date)      c.date      = fmtClaimDate(c.date);
  if (c.startTime) c.startTime = fmtStartTime(c.startTime);
  if (c.endTime)   c.endTime   = fmtStartTime(c.endTime);
  if (c.fee)       c.fee       = String(c.fee).trim();
  if (c.feeCode)   c.feeCode   = String(c.feeCode).trim();
  if (c.icd)       c.icd       = String(c.icd).trim();
  if (c.phn != null) c.phn = String(c.phn);
  return c;
}
// One remote patient row against the local copy — the v4.72 rules:
// pending local push → keep local, overlay newer remote hot groups;
// otherwise remote wins except hot groups where the local tap is newer
// (those are re-asserted with a push). Returns the object to keep.
function _mergeRemotePatient(rp, lp) {
  if (!lp) return rp;
  var isPending = window._pendingPush && window._pendingPush[lp.id];
  if (isPending) {
    var keep = Object.assign({}, lp);
    mergeHotFieldsFrom(keep, rp);
    // v5.19: a later retry must send THIS object (local + newer remote hot
    // groups), not the detached pre-merge copy.
    if (isPending.body && !isPending.queued) isPending.body = keep;
    return keep;
  }
  var out = Object.assign({}, rp);
  if (mergeHotFieldsFrom(out, lp) && SHEETS_URL) push('savePatient', out);
  return out;
}
// Clear a patient's pending entry once the remote row reflects it (or 60s).
function _confirmPendingPatient(rp) {
  if (!window._pendingPush || !window._pendingPush[rp.id]) return;
  var pending = window._pendingPush[rp.id].body;
  var dischMatch = parseBool(rp.discharged) === parseBool(pending.discharged);
  var dischAtMatch = !pending.dischargedAt ||
    (parseDischargedAt(rp.dischargedAt) === parseDischargedAt(pending.dischargedAt));
  var _hoNorm = function(v) { return (!!v && v !== 'false') ? String(v) : ''; };
  var hoMatch = _hoNorm(rp.handover) === _hoNorm(pending.handover);
  var stale = (Date.now() - (window._pendingPush[rp.id].ts || 0)) > 60000;
  if ((dischMatch && dischAtMatch && hoMatch) || stale) delete window._pendingPush[rp.id];
}
// v5.08 role self-heal, shared by every sync shape (was in the ping loop).
function _applyServerRole(d) {
  if (!d || !d.role || d.role === st.role) return;
  st.role = d.role;
  sv('role', st.role);
  if (isResident() && (!st.doc || st.doc.alias !== 'Resident')) {
    st.doc = { alias: 'Resident', num: '', name: 'Resident' };
    sv('doc', st.doc);
  }
  try { applyResidentChrome(); } catch (eC) {}
  try { render(); } catch (eR) {}
}

// v5.19: apply a DELTA response — upsert the changed rows, drop the deleted
// ones. No healers / back-fill pushes here (those run on full pulls).
function _applySyncDelta(d) {
  var gapKey = function(g) { return 'g|' + String(g.phn||'').replace(/\D/g,'') + '|' + String(g.date||''); };
  var delP = {}, delC = {};
  ((d.deleted && d.deleted.patients) || []).forEach(function(id) { delP[String(id)] = 1; });
  ((d.deleted && d.deleted.claims)   || []).forEach(function(id) { delC[String(id)] = 1; });

  (d.patients || []).forEach(function(rp) {
    if (_pendingDel(rp.id)) return;   // v5.32: our delete is still on its way
    _normRemotePatient(rp);
    sanitizeReferrer(rp);
    var idx = -1;
    for (var i = 0; i < st.patients.length; i++) { if (st.patients[i].id === rp.id) { idx = i; break; } }
    var keep = _mergeRemotePatient(rp, idx >= 0 ? st.patients[idx] : null);
    if (idx >= 0) st.patients[idx] = keep; else st.patients.push(keep);
    _confirmPendingPatient(rp);
  });
  if (Object.keys(delP).length) {
    st.patients = st.patients.filter(function(p) {
      // a delete from another device removes it here too — unless this
      // device has an unsent save for it (its push will re-create / be refused)
      return !delP[String(p.id)] || (window._pendingPush && window._pendingPush[p.id]);
    });
  }

  (d.claims || []).forEach(function(rc) {
    if (_pendingDel(rc.id)) return;   // v5.32: our delete is still on its way
    _normRemoteClaim(rc);
    sanitizeReferrer(rc);
    var idx = -1;
    for (var j = 0; j < st.claims.length; j++) { if (st.claims[j].id === rc.id) { idx = j; break; } }
    var pe = window._pendingPush && window._pendingPush[rc.id];
    if (pe && pe.queued && pe.action) {
      // newer local edit parked behind an in-flight save: send it, keep it
      delete window._pendingPush[rc.id];
      if (idx >= 0 && pe.action === 'saveClaim' && pe.body) st.claims[idx] = pe.body;
      if (SHEETS_URL) push(pe.action, pe.body, pe.wire || undefined);
      return;
    }
    if (window._pushInFlight && window._pushInFlight[rc.id]) return;   // our save is mid-flight — its reply settles it
    if (pe) delete window._pendingPush[rc.id];   // the sheet shows the row → confirmed (same as the full path)
    if (idx >= 0) st.claims[idx] = rc; else st.claims.push(rc);
  });
  if (Object.keys(delC).length) {
    st.claims = st.claims.filter(function(c) {
      return !delC[String(c.id)] || (window._pendingPush && window._pendingPush[c.id]);
    });
  }

  (d.gapNotes || []).forEach(function(g) {
    var k = gapKey(g);
    if (window._pendingPush) delete window._pendingPush[k];
    var found = false;
    st.gapNotes = st.gapNotes || [];
    for (var m = 0; m < st.gapNotes.length; m++) {
      if (gapKey(st.gapNotes[m]) === k) { st.gapNotes[m] = g; found = true; break; }
    }
    if (!found) st.gapNotes.push(g);
  });
}

// ═══════════════════════════════════════════════════════════════════
// v5.32 — QUIET SAVES (see version note). Amber = "queued, retrying";
// red only when actually failing (unsent >3 min, or no sync for 3 min).
// ═══════════════════════════════════════════════════════════════════
var NET_STUCK_MS_ = 180000;

// ─── v5.55: FROZEN-REQUEST HANDLING ─────────────────────────────────
// iOS (and desktop browsers, for minimised windows) suspend the page. A
// fetch in flight at that moment never completes; its abort timer is
// suspended too and fires after wake. That is the device sleeping, not
// the server being slow — so it must not be logged, must not switch
// doors, and must not use up the request's one retry.
window._netCtrls   = window._netCtrls || [];
window._hiddenAt   = window._hiddenAt || 0;
window._resumeAt   = window._resumeAt || 0;
function _netTrack(ctrl, t0) {
  if (!ctrl) return;
  ctrl._t0 = t0;
  window._netCtrls.push(ctrl);
}
function _netUntrack(ctrl) {
  if (!ctrl) return;
  var i = window._netCtrls.indexOf(ctrl);
  if (i >= 0) window._netCtrls.splice(i, 1);
}
// true = the request was cut off by the device sleeping, not by the network.
function _netWasFrozen(ctrl, t0, limitMs) {
  if (ctrl && ctrl._resumeAbort) return true;
  return (Date.now() - t0) > (limitMs + 10000);
}
// Cancel every tracked request that was sent before the app went to the
// background; each sender sees _resumeAbort and re-sends at once. Only
// re-sendable requests are tracked (syncs + upsert-keyed saves). Registered
// before 14_init.js's resume handlers, so the resume sync is not stuck
// behind a frozen request for up to 20 s.
function _netOnResume() {
  window._resumeAt = Date.now();
  var cut = window._hiddenAt || 0;
  window._netCtrls.slice().forEach(function(c) {
    if (c && c._t0 <= cut) { c._resumeAbort = true; try { c.abort(); } catch (e) {} }
  });
}
document.addEventListener('visibilitychange', function() {
  if (document.visibilityState === 'hidden') { window._hiddenAt = Date.now(); return; }
  if (document.visibilityState === 'visible') _netOnResume();
});
window.addEventListener('pagehide', function() { window._hiddenAt = Date.now(); });
window.addEventListener('pageshow', function(e) { if (e && e.persisted) _netOnResume(); });
if (!window._appStartAt) window._appStartAt = Date.now();
if (!window._pushQ) { try { window._pushQ = new WeakMap(); } catch (eWm) { window._pushQ = null; } }
// Caller-side: "push() returned false, but the write is queued and the app
// will keep re-sending it" — treat as done (no rollback, no toast).
function wasQueued(body) {
  try { return !!(body && typeof body === 'object' && window._pushQ && window._pushQ.get(body)); }
  catch (e) { return false; }
}
// A delete this device has sent but not had confirmed — the sync must not
// put the row back on screen meanwhile.
function _pendingDel(id) {
  var pp = window._pendingPush;
  return !!(pp && id != null && pp['del|' + String(id)]);
}
// Age (ms) of the oldest write that FAILED and is still waiting to be
// re-sent; -1 when none. Writes merely awaiting sync confirmation do not
// count — only ones that actually failed (failAt stamped by _pushSoftFail).
function _oldestUnsentAge() {
  var pp = window._pendingPush || {}, now = Date.now(), max = -1;
  Object.keys(pp).forEach(function(k) {
    var e = pp[k];
    if (e && e.failAt) { var a = now - Math.max(e.failAt, window._resumeAt || 0); if (a > max) max = a; }   // v5.55: time asleep doesn't count
  });
  return max;
}
function _evalNetHealth() {
  if (window._staleLocked) return;
  var cur = window._netState;
  if (cur === 'auth') return;
  if (cur === 'error' && !window._netRedSoft) return;   // hard fault: only a real success clears it
  var unsent = _oldestUnsentAge();
  var base = Math.max(window._lastSyncOkAt || 0, window._appStartAt || 0, window._resumeAt || 0);   // v5.55
  var syncDown = !!window._syncFailing && (Date.now() - base) > NET_STUCK_MS_;
  if (unsent > NET_STUCK_MS_ || syncDown) {
    if (cur !== 'error') setSyncState('error', { code: window._netSoftCode || '', soft: true });
  } else if (unsent >= 0 || window._syncFailing) {
    if (cur !== 'syncing') setSyncState('syncing');
  } else if (cur === 'error') {
    setSyncState('synced');   // recovered on its own — take the red banner down
  }
}
setInterval(function() { try { _evalNetHealth(); } catch (e) {} }, 15000);
function _syncSoftFail(code) {
  window._syncFailing = true;
  window._netSoftCode = code;
  if (!(window._netState === 'error' && !window._netRedSoft)) setSyncState('syncing');
  _evalNetHealth();
}
// A write got no usable answer (timeout / transport / 5xx / lock). If it is
// queued for re-send, go amber and say nothing; if nothing will ever re-send
// it, that is a real failure → red, as before.
function _pushSoftFail(action, body, key, code) {
  var pp = window._pendingPush || (window._pendingPush = {});
  var now = Date.now(), queued = false;
  window._netSoftCode = code;
  if (/^log/.test(String(action || ''))) {   // audit trail, never the banner
    if (_oldestUnsentAge() < 0 && !window._syncFailing && window._netState === 'syncing') setSyncState('synced');
    return false;
  }
  if (action === 'savePatientWithClaims' && body && body.patient && body.patient.id) {
    // Re-send as ordinary keyed saves: same ids → upsert, never a duplicate.
    // The sync keeps pending rows on screen and _retryPendingPushes re-sends.
    var reg = function(k, act, b) {
      var pe = pp[k];
      if (pe && pe.queued) return;   // a newer edit is already parked there
      pp[k] = { action: act, body: b, ts: now, failAt: (pe && pe.failAt) || now };
    };
    reg(String(body.patient.id), 'savePatient', body.patient);
    (body.claims || []).forEach(function(c) { if (c && c.id) reg(String(c.id), 'saveClaim', c); });
    queued = true;
  } else if (key && pp[key]) {
    if (!pp[key].failAt) pp[key].failAt = now;
    queued = true;
  }
  if (queued) {
    try { if (body && typeof body === 'object' && window._pushQ) window._pushQ.set(body, true); } catch (e) {}
    if (!(window._netState === 'error' && !window._netRedSoft)) setSyncState('syncing');
    _evalNetHealth();
  } else {
    setSyncState('error', { code: code });   // nothing will re-send it — a real failure
  }
  return false;
}

// v5.19: a failed write used to wait for the next FULL sync to be re-sent
// (the full merge re-pushes pending rows). Deltas don't walk the whole list,
// so re-send stragglers here — anything pending >30s and not in flight.
// Every action that reaches _pendingPush is upsert-keyed, so a re-send of a
// write that actually landed is a no-op server-side.
function _retryPendingPushes(force) {
  if (!SHEETS_URL) return;
  var pp = window._pendingPush || {};
  var now = Date.now();
  Object.keys(pp).forEach(function(k) {
    var e = pp[k];
    if (!e || !e.action || !e.body) return;
    if (window._pushInFlight && window._pushInFlight[k]) return;
    if (!force && now - (e.ts || 0) < 30000) return;   // v5.32: banner Retry forces
    // A `queued` entry (parked behind an in-flight save) whose in-flight
    // save has long finished has no other sender for patients — send it.
    var _fa = e.failAt || 0;   // v5.32: the first-failure clock must survive the re-registration below
    if (e.queued) delete pp[k];
    // Only rows that still exist locally: a save whose row was since
    // deleted/un-billed on this device must not be resurrected (review
    // finding, 2026-09-10).
    if (e.action === 'saveClaim'   && !(st.claims   || []).some(function(c) { return String(c.id) === String(k); })) { delete pp[k]; return; }
    if (e.action === 'savePatient' && !(st.patients || []).some(function(p) { return String(p.id) === String(k); })) { delete pp[k]; return; }
    push(e.action, e.body, e.wire || undefined);
    if (_fa && pp[k] && !pp[k].failAt) pp[k].failAt = _fa;   // push() registers synchronously before its first await
  });
}

async function syncFromSheets(opts) {

  if (!SHEETS_URL) return;
  // v5.25: blocked by Router v3.23 as too old — every further call would be
  // refused and logged. Stop. Only a reload clears this.
  if (window._staleLocked) return;
  // v4.46: Dedup guard — visibilitychange + pageshow both fire on iOS resume,
  // causing two simultaneous getAll calls (8s instead of 4s). Drop the second.
  if (_syncInFlight) { console.log('[sync] already in flight — skipping'); return; }
  _syncInFlight = true;
  _doorMaybeRestore();   // v5.20
  setSyncState('syncing');
  window._syncAttempts = (window._syncAttempts || 0) + 1;
  window._lastSyncError = null;
  // Initialize/update with checkpoint tracking — overwrites prior to show latest attempt's progress
  window._lastSyncResponse = window._lastSyncResponse || {};
  window._lastSyncResponse.attemptN = window._syncAttempts;
  window._lastSyncResponse.checkpoint = 'fetch-start';
  window._lastSyncResponse.startedAt = new Date().toISOString();
  try {
    // ─── v5.04: AUTO-RETRY + TELEMETRY ────────────────────────────────
    // Was: one attempt, 45s timeout, straight to the red banner on any
    // failure. That surfaced a transient dropped leg to the doctor as a
    // hard error AND left no record anywhere (Apps Script logs nothing
    // for a request it never received, or whose reply was lost on the
    // googleusercontent redirect).
    //
    // Now: two attempts, ~1.2s apart, 20s each. 20s not 45s deliberately
    // — two attempts at 20s is still under the old single 45s wait, so
    // nobody waits longer than before, and observed getAll runs top out
    // around 12s. Every attempt is recorded either way, so the "Client
    // Errors" sheet shows exactly how many of these attempt 2 rescues.
    var r = null, _parsed = null;
    var _lastCode = '', _lastErr = null, _attempts = 0;
    var NETLOG_SYNC_TIMEOUT_MS = 20000;
    // v5.19: delta unless a full pull is due / forced / unsupported.
    // v5.55: an idle poll (nobody at the device) never takes the periodic
    // full pull — the first tap back triggers a normal sync, which will.
    var _wantFull = !!(opts && opts.full) || !window._syncVer || window._syncNoDelta ||
                    (!(opts && opts.idle) && (Date.now() - (window._lastFullSyncAt || 0)) > SYNC_FULL_EVERY_MS);
    var _syncAction = _wantFull ? 'getAll' : 'sync';
    window._lastSyncResponse.mode = _syncAction;
    var _frozenRedo = 0;   // v5.55
    for (var _try = 1; _try <= 2; _try++) {
      _attempts = _try;
      var _t0 = Date.now();
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      _netTrack(ctrl, _t0);   // v5.55
      var timeoutId = setTimeout(function() {
        if (ctrl) ctrl.abort();
      }, NETLOG_SYNC_TIMEOUT_MS);
      var fetchOpts = ctrl ? {
        signal: ctrl.signal,
        redirect: 'follow',
        cache: 'no-store',
        credentials: 'omit'
      } : { redirect: 'follow', cache: 'no-store', credentials: 'omit' };
      var _resp = null, _err = null;
      var _sDoor = (typeof currentDoor === 'function') ? currentDoor() : '';   // v5.35: door at SEND time
      try {
        // Cache-bust URL with timestamp to defeat any iOS BFCache fetch interception
        var url = SHEETS_URL + '?action=' + _syncAction + '&key=' + SHARED_KEY +
                  (_syncAction === 'sync' ? '&since=' + (window._syncVer || 0) : '') +
                  '&_t=' + Date.now();
        _resp = await fetch(url, fetchOpts);
        // Parse INSIDE the loop, not after it. A response that arrives
        // truncated — the exact failure this whole change is chasing —
        // throws here, and in the first draft that landed in the outer
        // catch with no retry attempt at all. Now a half-delivered body
        // gets the second attempt it deserves.
        if (_resp && _resp.ok) {
          window._lastSyncResponse.checkpoint = 'parsing-json';
          _parsed = await _resp.json();
        } else if (_resp) {
          // v5.22: the relay answers 5xx with a JSON reason ("relay: …") —
          // keep it so the Client Errors row says WHY, not just "HTTP 502".
          try { _resp._bodyNote = String(await _resp.text() || '').slice(0, 200); } catch (eB) {}
        }
      } catch (fetchErr) {
        _err  = fetchErr;
        _resp = null;   // a body that died mid-parse is not a usable response
      }
      clearTimeout(timeoutId);
      _netUntrack(ctrl);   // v5.55

      // v5.55: cut off by the device sleeping — re-send now, silently, without
      // using the retry. Capped at 2 so a page that keeps sleeping can't loop.
      if (!(_resp && _resp.ok) && _err && _frozenRedo < 2 && _netWasFrozen(ctrl, _t0, NETLOG_SYNC_TIMEOUT_MS)) {
        _frozenRedo++;
        _try--;
        continue;
      }

      if (_resp && _resp.ok) {
        // Success. If this was attempt 2, record the rescue — that row is
        // the whole point of the exercise: it proves the failure was a
        // transient transport drop and not a backend fault.
        if (_try > 1) {
          netlogRecord('sync', {
            action: _syncAction, checkpoint: 'fetch-returned', code: _lastCode,
            errName: _lastErr ? String(_lastErr.name || '') : '',
            errMsg:  _lastErr ? String(_lastErr.message || _lastErr) : '',
            attempt: _try, recovered: true, durationMs: Date.now() - _t0, door: _sDoor
          });
        }
        r = _resp;
        break;
      }

      _lastErr  = _err;
      _lastCode = netlogClassify(_err, _resp);
      netlogRecord('sync', {
        action: _syncAction, checkpoint: _err ? 'fetch-failed' : 'http-error',
        code: _lastCode,
        errName: _err ? String(_err.name || '') : '',
        errMsg:  _err ? String(_err.message || _err)
                      : ('HTTP ' + _resp.status + ' ' + (_resp.statusText || '') + (_resp._bodyNote ? ' ' + _resp._bodyNote : '')),
        httpStatus: _resp ? _resp.status : '',
        attempt: _try, recovered: false, durationMs: Date.now() - _t0, door: _sDoor
      });

      // Give up early when a second attempt provably cannot help (4xx,
      // offline) — no point making the doctor wait another 20s for the
      // same answer. v5.13: http_404 is the exception — it is a front-door
      // /redirect-leg drop, not a script answer (see 03b_netlog.js header).
      if (_try >= 2 || !netlogWorthRetry(_lastCode)) {
        window._lastSyncError = _err
          ? (_err.name === 'AbortError'
              ? 'Fetch aborted after ' + (NETLOG_SYNC_TIMEOUT_MS / 1000) + 's timeout — Apps Script may be slow or unreachable'
              : 'Fetch failed: ' + (_err.message || _err))
          : ('HTTP ' + _resp.status + ' ' + _resp.statusText);
        window._lastSyncResponse.checkpoint = _err ? 'fetch-failed' : 'http-error';
        window._lastSyncResponse.fetchError = window._lastSyncError;
        window._lastSyncResponse.attempts   = _attempts;
        // v5.20: a relay 5xx or transport failure on both attempts → try the
        // other door for a while. Server answers (4xx from the script) are
        // not door problems and do not trigger this.
        if (_lastCode !== 'offline' && (_err || (_resp && _resp.status >= 500)) && _doorFailover('sync')) {
          _syncInFlight = false;
          return await syncFromSheets(opts);       // same request, other door, right now
        }
        _syncSoftFail(_lastCode);   // v5.32: amber; red only if still down after 3 min
        return;
      }
      await _netlogSleep(netlogRetryDelay(_lastCode));   // v5.13: longer pause after a 404
    }

    window._lastSyncResponse.checkpoint = 'fetch-returned';
    window._lastSyncResponse.httpStatus = r.status;
    window._lastSyncResponse.httpOk = r.ok;
    window._lastSyncResponse.attempts = _attempts;
    var d = _parsed;   // parsed inside the retry loop above
    window._lastSyncResponse.checkpoint = 'json-parsed';
    window._lastSyncResponse.hasError = !!d.error;
    window._lastSyncResponse.error = d.error || null;
    window._lastSyncResponse.patientsType = Array.isArray(d.patients) ? 'array' : (d.patients === null ? 'null' : typeof d.patients);
    window._lastSyncResponse.patientsLength = Array.isArray(d.patients) ? d.patients.length : 'n/a';
    window._lastSyncResponse.claimsType = Array.isArray(d.claims) ? 'array' : (d.claims === null ? 'null' : typeof d.claims);
    window._lastSyncResponse.claimsLength = Array.isArray(d.claims) ? d.claims.length : 'n/a';
    window._lastSyncResponse.keys = Object.keys(d || {});
    window._lastSyncResponse.ts = new Date().toISOString();
    console.log('[sync] response shape:', window._lastSyncResponse);
    // v4.70: show the 'auth' state BEFORE handing off. This is the one exit path
    // that used to return without touching the dot, leaving it stuck on 'syncing'
    // (pulsing amber forever). handleUnauthorized() decides whether this is a
    // transient blip (retry, quietly) or a real rejection (prompt) — either way
    // the user can now see that the app is waiting on credentials, not on wifi.
    if (d.error === 'unauthorized') {
      setSyncState('auth');
      handleUnauthorized().then(function () { syncFromSheets().catch(function(){}); });
      return;
    }
    // v5.25: Router v3.23 refused us for being too old to self-update. This
    // is terminal for the session — there is no retry that can help — so
    // block the UI outright rather than leaving a red banner the doctor
    // reads as "wifi", keeps billing through, and loses work behind.
    if (d && d.staleClient) {
      window._lastSyncError = d.error || 'App out of date';
      window._lastSyncResponse.checkpoint = 'stale-client';
      setSyncState('error', { code: 'stale_client' });
      try { _staleClientLockout(d); } catch (eSc) {}
      return;
    }
    if (typeof resetUnauthCount === 'function') resetUnauthCount();  // v4.66: authorized → clear transient-unauth counter
    // v5.19: backend without delta support (Router < v3.21, or Crud < v3.23
    // → "sync unavailable") — stay on getAll for this session, re-run now.
    if (_syncAction === 'sync' && d && d.ok === false && d.error &&
        /unknown action|sync unavailable/i.test(String(d.error))) {
      window._syncNoDelta = true;
      _syncInFlight = false;
      return await syncFromSheets({ full: true });
    }
    if (_syncAction === 'sync' && d && d.ok && d.noChange) {
      _applyServerRole(d);
      if (d.ver) window._syncVer = Number(d.ver) || window._syncVer;
      if (d.lastWriteAt) window._lastSeenWriteAt = String(d.lastWriteAt);
      window._lastSyncResponse.checkpoint = 'no-change';
      window._lastSyncOkAt = Date.now(); window._syncFailing = false;
      setSyncState('synced');
      try { if (!isResident()) netlogFlush(); } catch (eNl0) {}
      _retryPendingPushes();
      return;
    }
    if (_syncAction === 'sync' && d && d.ok && d.delta) {
      _applyServerRole(d);
      _applySyncDelta(d);
      if (d.ver) window._syncVer = Number(d.ver) || window._syncVer;
      if (d.lastWriteAt) window._lastSeenWriteAt = String(d.lastWriteAt);
      ['patients','claims','gapNotes'].forEach(function(k) { sv(k, st[k]); });
      _retryPendingPushes();
      window._lastSyncResponse.checkpoint = 'delta-applied';
      window._lastSyncResponse.deltaPatients = (d.patients || []).length;
      window._lastSyncResponse.deltaClaims   = (d.claims || []).length;
      window._lastSyncOkAt = Date.now(); window._syncFailing = false;
      setSyncState('synced');
      try { if (!isResident()) netlogFlush(); } catch (eNl1) {}
      render();
      var dischPane0 = document.getElementById('p-discharged');
      if (dischPane0 && dischPane0.classList.contains('on')) {
        var searchEl0 = document.getElementById('discharged-search');
        renderDischarged(searchEl0 ? searchEl0.value : '');
      }
      return;
    }
    if (d.error) {
      window._lastSyncError = 'Apps Script: ' + d.error;
      // v5.04: a clean 200 carrying {error} is a BACKEND fault, not a
      // network one. Tagged 'rejected' so the banner says so and the
      // sheet separates these from transport drops — they need opposite
      // fixes and used to look identical to the user.
      netlogRecord('sync', {
        action: 'getAll', checkpoint: 'server-error', code: 'rejected',
        errName: 'AppsScript', errMsg: String(d.error),
        httpStatus: 200, attempt: 1, recovered: false
      });
      setSyncState('error', { code: 'rejected' });
      return;
    }

    var NOW_MS      = Date.now();
    var GRACE_MS    = 2 * 60 * 1000; // 2 min — anything older than this is not "in flight"

    // ── Merge patients ────────────────────────────────────
    // Remote is authoritative. Local-only patients are kept only
    // if they were created within the last 2 min (push still in flight).
    // Anything older that isn't on Sheets was deliberately removed — drop it.
    if (d.patients && Array.isArray(d.patients)) {
      window._lastSyncResponse.patientsMergeRan = true;
      d.patients = dedupById(d.patients);   // v4.64: collapse same-id sheet rows (keep last)
      d.patients.forEach(function(p) {
        _normRemotePatient(p);   // v5.19: shared with the delta path
        var hadBadRef = looksLikeMRPService(p.refbyName);
        sanitizeReferrer(p);
        // v5.08: the backend drops refbyName from a resident's save (not on the
        // whitelist), so this would re-push the same no-op fix on EVERY sync —
        // each one stamping lastWriteAt and evicting the shared getAll cache,
        // making every MD device do a cold full pull. MD devices still heal it.
        if (hadBadRef && SHEETS_URL && !isResident()) push('savePatient', p);  // overwrite stale bad data on Sheets
      });

      // Back-fill blank refby/refbyName on patient from their claim history
      d.patients.forEach(function(p) {
        if (!p.refby || !p.refbyName) {
          var patClaims = (d.claims || []).filter(function(c) {
            return samePhn(c.phn, p.phn) && c.refby && c.refbyName && !looksLikeMRPService(c.refbyName);
          });
          patClaims.sort(function(a, b) { return (b.id || '').localeCompare(a.id || ''); });
          if (patClaims.length) {
            var best = patClaims[0];
            if (!p.refby)     p.refby     = best.refby;
            if (!p.refbyName) p.refbyName = best.refbyName;
            if (SHEETS_URL) push('savePatient', p);
          }
        }
      });
      var remoteById = {};
      d.patients.forEach(function(p) { remoteById[p.id] = true; });

      // v5.19: per-row merge + pending confirmation now live in
      // _mergeRemotePatient / _confirmPendingPatient (shared with the delta
      // path) — same v4.72 rules, unchanged.
      var merged = d.patients.filter(function(rp) { return !_pendingDel(rp.id); }).map(function(rp) {   // v5.32
        var lp = st.patients.find(function(p) { return p.id === rp.id; });
        return _mergeRemotePatient(rp, lp);
      });
      d.patients.forEach(_confirmPendingPatient);

      // Keep local patients that are either in-flight OR pending unconfirmed push.
      st.patients.forEach(function(lp) {
        if (!remoteById[lp.id]) {
          var age = NOW_MS - (parseInt(String(lp.id).replace('p','').slice(0,13)) || 0);
          var isPending = window._pendingPush && window._pendingPush[lp.id];
          // v4.91: pulled-archive pin — archived patients are excluded from the
          // filtered getAll, so without this the merge dropped a just-pulled
          // patient within one sync cycle (Pull claims → summary silently
          // failed). Pinned patients are KEPT but never re-pushed: they still
          // exist on the Patients sheet; they're only absent from the
          // filtered response.
          var isPinned = window._pulledPin && window._pulledPin.pids &&
                         window._pulledPin.pids[String(lp.id)];
          if (age < GRACE_MS || isPending) {
            merged.push(lp);
            if (SHEETS_URL) push('savePatient', lp); // retry
          } else if (isPinned) {
            merged.push(lp);                         // keep, no re-push
          }
        }
      });

      st.patients = merged;
      window._lastSyncResponse.patientsAfterMerge = st.patients.length;
    } else {
      window._lastSyncResponse = window._lastSyncResponse || {};
      window._lastSyncResponse.patientsMergeRan = false;
      window._lastSyncResponse.patientsMergeSkipReason =
        !d.patients ? 'd.patients is falsy' : 'd.patients is not an array';
    }

    // ── Merge claims ──────────────────────────────────────
    // Remote is authoritative. Local-only claims kept only within
    // the grace window (push in flight). Orphaned old local claims dropped.
    if (d.claims && Array.isArray(d.claims)) {
      d.claims.forEach(function(c) {
        var hadBadRef = looksLikeMRPService(c.refbyName);
        sanitizeReferrer(c);
        _normRemoteClaim(c);   // v5.19: shared with the delta path
        if (hadBadRef && SHEETS_URL && !isResident()) push('saveClaim', c);   // v5.08: saveClaim is blocked for residents anyway
      });
      var remoteClaimIds = {};
      d.claims.forEach(function(c) { remoteClaimIds[c.id] = true; });

      var mergedClaims = d.claims.filter(function(c) { return !_pendingDel(c.id); });   // v5.32: was .slice()

      // Clear pending entries that now appear in Sheets (push succeeded) —
      // v5.12: unless the entry was queued AFTER this sync began, in which
      // case it is a newer edit still waiting its turn: re-send it instead.
      d.claims.forEach(function(c) {
        var pe = window._pendingPush && window._pendingPush[c.id];
        if (!pe) return;
        // `queued` = a newer body parked behind an in-flight save (push's
        // in-flight guard). It has never been sent. Send it now; the
        // entry it replaces is what the sheet is showing.
        if (pe.queued && pe.action) {
          delete window._pendingPush[c.id];
          // The remote row is the OLDER edit; show the queued one while it
          // goes, or the UI reverts for a sync cycle and a further local
          // edit could carry old values under a fresh stamp.
          // Do NOT copy the remote savedAt onto the queued body: if the
          // in-flight save was refused as stale, the queued one must be
          // refused too, not smuggled past arbitration with a fresh stamp.
          var _mi = mergedClaims.indexOf(c);
          if (_mi >= 0 && pe.action === 'saveClaim' && pe.body) mergedClaims[_mi] = pe.body;
          if (SHEETS_URL) push(pe.action, pe.body, pe.wire || undefined);
          return;
        }
        delete window._pendingPush[c.id];
      });

      // Keep local claims that are either in-flight (< 2 min) OR pending unconfirmed push.
      // Never drop a claim that hasn't been confirmed on Sheets yet — retry instead.
      st.claims.forEach(function(lc) {
        if (!remoteClaimIds[lc.id]) {
          var age = NOW_MS - (parseInt(String(lc.id).replace('c','').slice(0,13)) || 0);
          var isPending = window._pendingPush && window._pendingPush[lc.id];
          // v4.91: keep pulled-archive claims (their patient is pinned by PHN).
          // Archived claims are absent from the filtered getAll response, not
          // deleted — keep them visible in the summary calendar, never re-push.
          var isPinnedClaim = window._pulledPin && window._pulledPin.phns &&
                              window._pulledPin.phns[String(lc.phn || '').replace(/\D/g, '')];
          if (age < GRACE_MS || isPending) {
            mergedClaims.push(lc);
            if (SHEETS_URL) push('saveClaim', lc); // retry
          } else if (isPinnedClaim) {
            mergedClaims.push(lc);                 // keep, no re-push
          }
          // else: not on Sheets, not in flight, not pending — safe to drop (was deleted remotely)
        }
      });

      // Patch claim rows that are missing refby/refbyName/icd/startTime.
      // IMPORTANT: Only push back claims that came from Sheets (not local-only new claims).
      // This prevents re-pushing claims that the Apps Script would append as duplicates.
      var _patByPhn = {};
      st.patients.forEach(function(p) { if (p.phn) _patByPhn[String(p.phn)] = p; });
      // Build set of claim IDs that exist in Sheets data (d.claims)
      var _sheetsClaimIds = {};
      (d.claims || []).forEach(function(c) { if (c.id) _sheetsClaimIds[c.id] = true; });
      mergedClaims.forEach(function(c) {
        var needsPatch = !c.refby || !c.refbyName || !c.icd || !c.startTime;
        if (!needsPatch) return;
        // Only push back if this claim already exists in Sheets — otherwise
        // saveClaim will be called naturally when it's first created.
        if (!_sheetsClaimIds[c.id]) return;
        var pat = _patByPhn[String(c.phn || '')];
        var changed = false;
        if (pat) {
          if (!c.refby     && pat.refby)     { c.refby     = pat.refby;     changed = true; }
          if (!c.refbyName && pat.refbyName && !looksLikeMRPService(pat.refbyName))
                                             { c.refbyName = pat.refbyName; changed = true; }
          if (!c.icd       && pat.icd)       { c.icd       = pat.icd;       changed = true; }
        }
        if (!c.icd)       { c.icd = '3062'; changed = true; }
        if (c.endTime) c.endTime = fmtStartTime(c.endTime);
        if (c.dob) {
          var cleanDob = fmtClaimDate(c.dob);
          if (cleanDob !== c.dob) { c.dob = cleanDob; changed = true; }
        }
        if (changed && SHEETS_URL) push('saveClaim', c);
      });
      st.claims = mergedClaims;
    }

    // v3.36: Orphan-claim self-healer. If main-app claims (c-prefix IDs) exist
    // for a PHN that has NO patient row, reconstruct a minimal patient stub
    // from the claim data and push savePatient. This recovers from the race
    // bug fixed above for any pre-existing orphans, and provides defence in
    // depth for future races. Upload-tool claims (8-char IDs) are skipped —
    // historical billing is allowed to lack a patient row by design.
    //
    // v4.36: Skip when getAll() returns pre-filtered data (d.filtered===true).
    // Filtered responses intentionally exclude old discharged patients — the
    // healer would misread those absent patients as orphans and create
    // duplicate stubs. The healer still runs on any unfiltered sync.
    if (!d.filtered && Array.isArray(st.patients) && Array.isArray(st.claims)) {
      var phnHasPatient = {};
      st.patients.forEach(function(p) { if (p.phn) phnHasPatient[String(p.phn)] = true; });
      var orphansByPhn = {};
      st.claims.forEach(function(c) {
        var phn = String(c.phn || '');
        if (!phn || phnHasPatient[phn]) return;
        if (!String(c.id || '').startsWith('c')) return; // skip upload-tool claims
        if (!orphansByPhn[phn]) orphansByPhn[phn] = c;
      });
      Object.keys(orphansByPhn).forEach(function(phn) {
        var src = orphansByPhn[phn];
        // v3.57: don't create a nameless stub — bad data into Sheets
        if (!String(src.last || '').trim()) {
          console.warn('Orphan-claim healer: SKIPPED stub for PHN ' + phn + ' — source claim has no last name');
          return;
        }
        var stub = {
          id:           'p' + Date.now() + Math.floor(Math.random() * 9999),
          last:         fmtName(src.last || ''),
          first:        fmtName(src.first || ''),
          phn:          phn,
          // v5.10: the orphan healer used to hardcode a blank DOB even when
          // the claim it is rebuilding from carried one, manufacturing the
          // exact defect the rest of this release closes. Take what the
          // source claim has; needsReview + the data check still catch the
          // genuinely empty ones.
          // Normalised, not raw: claim rows are not DOB-normalised on the
          // sync path, and Crud.gs PERMANENTLY rejects a malformed DOB --
          // which push() then drops from the retry queue, so the orphan is
          // re-detected and re-rejected on every sync and never heals. A
          // blank is filed instead and the data check picks it up.
          dob:          (typeof dobNormDMY === 'function' ? dobNormDMY(src.dob) : ''),
          sex:          src.sex || '',
          ward:         '',
          bed:          '',
          fac:          'OA040',
          refby:        src.refby || '',
          refbyName:    src.refbyName || '',
          role:         'consultant',
          mrp:          'Other',
          list:         'off',
          care:         'directive',
          icd:          src.icd || '3062',
          admitDate:    src.date || '',
          roundedToday: null,
          // v3.91: tag healer-built stubs so their blank demographics surface
          // for review instead of masquerading as a complete patient record.
          addedVia:     'app-orphan-healer',
          needsReview:  true,
          createdBy:    '',
          createdAt:    Date.now()
        };
        st.patients.push(stub);
        if (SHEETS_URL) push('savePatient', stub);
        console.warn('Orphan-claim healer: recreated missing patient row for PHN ' + phn + ' (' + stub.last + ', ' + stub.first + ')');
      });
    }

    if (d.doctors)   st.doctors   = d.doctors;
    // Gap notes — v4.89 STORM FIX: the server is now AUTHORITATIVE. A local-
    // only note survives (and re-pushes) ONLY while its push is pending or it
    // was created <24h ago (covers an offline discharge). The old rule kept +
    // re-pushed EVERY orphan forever; because the pre-v3.16 backend filtered
    // gap notes to active patients, aged-out notes could never match and the
    // same 27 notes were re-saved thousands of times/day, keeping lastWriteAt
    // hot so every 30s ping forced a cold getAll on every device. The 24h
    // window also makes future server-side deletion safe: notes archived to
    // BigQuery by the nightly flush (v3.25) simply drop from local state here
    // instead of being resurrected.
    if (d.gapNotes) {
      var _gapKey = function(g) { return 'g|' + String(g.phn||'').replace(/\D/g,'') + '|' + String(g.date||''); };
      var _srvGap = {};
      d.gapNotes.forEach(function(g) {
        _srvGap[_gapKey(g)] = true;
        if (window._pendingPush) delete window._pendingPush[_gapKey(g)];   // confirmed on server
      });
      var _GAP_FRESH_MS = 24 * 60 * 60 * 1000;
      var _localGap = (st.gapNotes || []).filter(function(g) {
        if (_srvGap[_gapKey(g)]) return false;
        var _pend  = window._pendingPush && window._pendingPush[_gapKey(g)];
        var _fresh = g.createdAt && (Date.now() - g.createdAt) < _GAP_FRESH_MS;
        return !!(_pend || _fresh);   // else stale orphan — server wins, drop it
      });
      if (SHEETS_URL) _localGap.forEach(function(g) { push('saveGapNote', g); });
      st.gapNotes = d.gapNotes.concat(_localGap);
    }
    if (d.changelog) st.changelog = d.changelog;

    ['patients','claims','doctors','gapNotes','changelog'].forEach(function(k) { sv(k, st[k]); });
    window._lastSyncResponse.checkpoint = 'completed';
    window._lastSyncResponse.completedAt = new Date().toISOString();
    window._lastSyncResponse.stPatientsFinal = st.patients.length;
    window._lastSyncResponse.stClaimsFinal = st.claims.length;
    window._lastSyncOkAt = Date.now(); window._syncFailing = false;   // v4.73: resume-guard staleness marker
    if (d.lastWriteAt) window._lastSeenWriteAt = String(d.lastWriteAt);   // v4.75: ping-sync re-baseline
    // v5.19: a full pull is the delta baseline. No `ver` in the reply means
    // Router < v3.21 — _syncVer stays 0 and every sync remains a full pull.
    window._lastFullSyncAt = Date.now();
    window._syncVer = Number(d.ver) || 0;
    _applyServerRole(d);
    setSyncState('synced');
    // v5.04: we are demonstrably online RIGHT NOW — the one safe moment to
    // ship any buffered failure records. Fire-and-forget; a flush that
    // fails leaves the buffer intact for the next sync and is never itself
    // logged, so this cannot storm.
    // v5.08: logClientErrors is not on the resident allowlist, so a flush from
    // a resident device is refused and the buffer is dropped. Skip it — the
    // telemetry stays buffered locally rather than being thrown away.
    try { if (!isResident()) netlogFlush(); } catch (eNl) {}
    render();
    // If user is currently viewing the Recently Discharged pane, refresh it too
    var dischPane = document.getElementById('p-discharged');
    if (dischPane && dischPane.classList.contains('on')) {
      var searchEl = document.getElementById('discharged-search');
      renderDischarged(searchEl ? searchEl.value : '');
    }
  } catch(e) {
    window._lastSyncError = e.message || String(e);
    var _cpt = (window._lastSyncResponse && window._lastSyncResponse.checkpoint) || 'unknown';
    if (window._lastSyncResponse) {
      window._lastSyncResponse.checkpoint = 'EXCEPTION at ' + _cpt;
      window._lastSyncResponse.exception = e.message || String(e);
    }
    // v5.04: this is where a truncated/garbled body lands (r.json() throws
    // mid-parse). Previously indistinguishable from "no signal"; now it is
    // logged with the checkpoint that was in progress, which is what
    // identifies a response that arrived only partially.
    var _c = netlogClassify(e, null);
    netlogRecord('sync', {
      action: 'getAll', checkpoint: 'EXCEPTION at ' + _cpt, code: _c,
      errName: String(e && e.name || ''), errMsg: String(e && e.message || e),
      attempt: 1, recovered: false
    });
    _syncSoftFail(_c);   // v5.32: amber; red only if still failing after 3 min
  } finally {
    _syncInFlight = false;
  }
}

// Sync everything to Sheets then reload for a fresh session.
// st.doc is kept in localStorage so the doctor stays signed in.
async function logoutAndRefresh() {
  var btn = document.getElementById('logout-btn');
  if (btn) { btn.style.opacity = '0.4'; btn.style.pointerEvents = 'none'; }

  // Save all local state to device storage
  try {
    await sv('patients',  st.patients);
    await sv('claims',    st.claims);
    await sv('changelog', st.changelog);
    await sv('doctors',   st.doctors);
  } catch(e) {}

  // Trigger a single full sync to Sheets (non-blocking — fire and move on)
  if (SHEETS_URL) {
    setSyncState('syncing');
    syncFromSheets().catch(function() {});
  }

  // Short pause for visual feedback, then hard reload for a clean session
  // Note: PWAs cannot programmatically close themselves — reload gives a fresh state
  // with all data preserved in localStorage (including st.doc for auto sign-in).
  showToast('Syncing and reloading…');
  setTimeout(function() {
    location.reload(true);
  }, 1200);
}

// Track items that haven't yet been confirmed on Sheets — never dropped on sync.
// Cleared once the item appears in a sync response.
if (!window._pendingPush) window._pendingPush = {};

// ═══════════════════════════════════════════════════════════════════
// v5.68 — DURABLE OUTBOX. _pendingPush lives in memory; this mirrors it
// (plus in-flight Add-Patient batches, which have no _pendingPush entry
// until they fail) into localStorage so a write survives the app being
// closed or killed before the server answered. Restored at launch by
// _outboxRestore() (14_init.js, after loadLocal).
// ═══════════════════════════════════════════════════════════════════
if (!window._outboxBatch) window._outboxBatch = {};
var _outboxLastJson = null;
function _outboxPersist() {
  try {
    var out = [], pp = window._pendingPush || {}, ob = window._outboxBatch || {};
    Object.keys(pp).forEach(function(k) {
      var e = pp[k];
      if (!e || !e.action || !e.body) return;
      out.push({ k: k, a: e.action, b: e.body, w: e.wire || null, t: e.ts || Date.now() });
    });
    Object.keys(ob).forEach(function(k) {
      var e = ob[k];
      if (e && e.body) out.push({ k: 'batch|' + k, a: e.action, b: e.body, t: e.ts || Date.now() });
    });
    var js = out.length ? JSON.stringify(out) : '';
    if (js === _outboxLastJson) return;
    if (js) localStorage.setItem('kgh5:outbox', js); else localStorage.removeItem('kgh5:outbox');
    _outboxLastJson = js;
  } catch (e) {}
}
setInterval(_outboxPersist, 1000);
document.addEventListener('visibilitychange', function() { if (document.visibilityState === 'hidden') _outboxPersist(); });
window.addEventListener('pagehide', _outboxPersist);
// Launch: put every saved write back in the queue (and its row back on
// screen if a wipe removed it), then send them all at once.
function _outboxRestore() {
  var raw = null, list = null;
  try { raw = localStorage.getItem('kgh5:outbox'); } catch (e) { return 0; }
  if (!raw) return 0;
  try { list = JSON.parse(raw); } catch (e) { return 0; }
  if (!Array.isArray(list)) return 0;
  var pp = window._pendingPush || (window._pendingPush = {});
  var now = Date.now(), n = 0, touched = false;
  var ensure = function(arr, obj) {
    if (!arr || !obj || !obj.id) return;
    for (var i = 0; i < arr.length; i++) { if (String(arr[i].id) === String(obj.id)) return; }
    arr.push(obj); touched = true;
  };
  var reg = function(k, act, b, w) {
    if (!k || !act || !b || pp[k]) return;
    pp[k] = { action: act, body: b, ts: now, failAt: now, wire: w || null };
    n++;
    if (act === 'saveClaim')   ensure(st.claims, b);
    if (act === 'savePatient') ensure(st.patients, b);
  };
  list.forEach(function(e) {
    if (!e || !e.a || !e.b) return;
    if (e.t && (now - e.t) > 7 * 24 * 3600 * 1000) return;   // a week old — not ours to replay
    if (e.a === 'savePatientWithClaims') {
      if (e.b.patient && e.b.patient.id) reg(String(e.b.patient.id), 'savePatient', e.b.patient);
      (e.b.claims || []).forEach(function(c) { if (c && c.id) reg(String(c.id), 'saveClaim', c); });
    } else {
      reg(String(e.k), e.a, e.b, e.w);
    }
  });
  if (touched) { try { sv('patients', st.patients); sv('claims', st.claims); } catch (eSv) {} }
  if (n) { console.log('[outbox] restored ' + n + ' unsent write(s)'); try { _retryPendingPushes(true); } catch (eR) {} }
  _outboxPersist();
  return n;
}

// v4.25: In-flight guard — prevents a second fetch for the same ID while
// the first is still running. This was the root cause of the 31/05 duplicates:
// batchRound fired push() for 5 CCU claims, then syncFromSheets retried them
// from _pendingPush before the originals returned. Two concurrent saveClaim
// requests for the same ID raced past the server lock.
if (!window._pushInFlight) window._pushInFlight = {};
// v5.11: a coarse "a write went out recently" stamp for the mandatory-update
// reload gate in 14_init.js. _pushInFlight/_pendingPush only track
// saveClaim/savePatient/saveGapNote; deleteClaim and the rest are
// fire-and-forget, and aborting one of those mid-flight silently re-bills a
// claim the doctor just un-billed. This is set for EVERY action, so the
// reload simply waits out a quiet period instead.
if (!window._lastPushAt) window._lastPushAt = 0;

// ═══════════════════════════════════════════════════════════════════
// v5.12 — CLAIM-WRITE GATE
// A consult edit fans out into many claim writes (its 12xx rows rebuilt,
// some deleted, CCFPP notes on neighbours). Crud v3.21 can refuse the
// consult itself as stale. If the fan-out has already gone, the sheet
// ends up holding ANOTHER device's consult under THIS device's call-out
// rows — a double call-out at a mismatched tier.
//   beginClaimGate()  — push() starts CAPTURING saveClaim/deleteClaim
//   endClaimGate()    — stop capturing (always in a finally)
//   commitClaimGate() — send the consult; accepted → flush the captured
//                       ops (deduped, in order); refused (stale) → drop
//                       every row created inside the gate from st.claims so
//                       the sync's 2-minute grace re-push cannot resurrect
//                       it, and let the resync restore the truth.
//   A TRANSIENT failure (timeout / lock) is treated the same way, with a
//   "please redo" toast: the app's own retry of an EXISTING row is not
//   reliable (the next sync clears the pending entry), so flushing the
//   call-out rows on a maybe-saved consult is the double-bill again.
// ═══════════════════════════════════════════════════════════════════
function beginClaimGate() {
  var g = { ops: [], beforeIds: {}, t0: Date.now() };
  (st.claims || []).forEach(function(c){ if (c && c.id) g.beforeIds[String(c.id)] = 1; });
  window._claimGate = g;
  return g;
}
function endClaimGate() { var g = window._claimGate; window._claimGate = null; return g; }
async function commitClaimGate(g, consult) {
  if (!g || !consult) return true;
  var ok = await push('saveClaim', consult);          // gate is closed — a real send
  // v5.32: a timeout is "no answer yet", not "refused". Re-send the SAME
  // consult once more (after any background re-send of it finishes). If
  // the first one landed, Crud v3.21 sees an identical payload and answers
  // ok/unchanged — so this can never double-bill. Only if that fails too
  // do we fall through to the old "Not saved — please redo".
  if (!ok && wasQueued(consult)) {
    var _gw0 = Date.now(), _cid = String(consult.id);
    while (window._pushInFlight && window._pushInFlight[_cid] && (Date.now() - _gw0) < 30000) {
      await _netlogSleep(500);
    }
    await _netlogSleep(3000);
    ok = await push('saveClaim', consult);
    var _gpe = window._pendingPush && window._pendingPush[_cid];
    if (ok && _gpe && _gpe.queued) ok = false;   // only parked, not confirmed
  }
  if (ok) {
    // Keep the LAST write per row, in order. A row that is DELETED inside
    // the gate must not also be saved — the delete would land first and
    // the save would bounce off its tombstone with a spurious "changed on
    // another device". A deleted row is deleted.
    var deleted = {};
    g.ops.forEach(function(op){ if (op.action === 'deleteClaim') deleted[String(op.body && op.body.id)] = 1; });
    var seen = {}, ops = [];
    for (var i = g.ops.length - 1; i >= 0; i--) {
      var op = g.ops[i], id = String(op.body && op.body.id), k = op.action + '|' + id;
      if (seen[k]) continue; seen[k] = 1;
      if (op.action === 'saveClaim' && (deleted[id] || id === String(consult.id))) continue;
      ops.unshift(op);
    }
    ops.forEach(function(op){ push(op.action, op.body); });
    return true;
  }
  // Not accepted — stale (another device edited it) OR a transient failure
  // (timeout / lock). Either way NOTHING else is sent: the app's own retry
  // of an existing row is not reliable (the next sync clears it), so
  // flushing the call-out rows here would leave them on the sheet under
  // the OLD consult. Rows born inside the gate never reached the sheet and
  // must not survive locally either, or the merge's grace re-push would
  // create them. The doctor is told plainly and re-does the edit.
  var transient = !!(window._pendingPush && window._pendingPush[String(consult.id)]);
  if (transient) {
    delete window._pendingPush[String(consult.id)];
    try { showToast('Not saved — billing did not answer in time. Please redo that change.', 'error'); } catch (e) {}
  }
  st.claims = (st.claims || []).filter(function(c){ return g.beforeIds[String(c && c.id)]; });
  try { sv('claims', st.claims); } catch (e) {}
  if (transient) setTimeout(function(){ try { syncFromSheets().then(function(){ try { render(); } catch (e) {} }); } catch (e) {} }, 400);
  return false;
}

// ═══════════════════════════════════════════════════════════════════
// v5.31 — ONE-AT-A-TIME WRITE QUEUE (see version note above)
// FIFO promise chain. _writeQAcquire() resolves with a release function
// once every earlier queued write has released. depth = writes waiting or
// sending (read by the mandatory-update gate in 14_init.js).
// ═══════════════════════════════════════════════════════════════════
var WRITE_Q_ACTIONS_ = {
  saveClaim: 1, savePatient: 1, savePatients: 1, savePatientWithClaims: 1,
  deleteClaim: 1, deletePatient: 1, saveGapNote: 1, mergePatientDemographics: 1
};
var WRITE_Q_STALL_MS_ = 75000;   // > worst single push (30 + ~5 + 30 s) — v5.32: was 60 s
if (!window._writeQ) window._writeQ = { tail: Promise.resolve(), depth: 0 };
function _writeQAcquire() {
  var q = window._writeQ;
  q.depth++;
  var prev = q.tail, release;
  q.tail = new Promise(function(r){ release = r; });
  var _t0 = Date.now();
  return prev.then(function(){
    var released = false, valve = null;
    var rel = function(){
      if (released) return;
      released = true;
      if (valve) clearTimeout(valve);
      q.depth = Math.max(0, q.depth - 1);
      window._lastPushAt = Date.now();
      release();
    };
    valve = setTimeout(function(){
      if (!released) { console.warn('[writeQ] a write held the queue >75s — releasing'); rel(); }
    }, WRITE_Q_STALL_MS_);
    window._lastPushAt = Date.now();
    var waited = Date.now() - _t0;
    if (waited > 1000) console.log('[writeQ] waited ' + waited + 'ms, ' + (q.depth - 1) + ' behind');
    return rel;
  });
}

// v5.32: per-action write timeout. The Add-Patient batch and the demographics
// merge legitimately take ~16 s server-side at the 7am rush (Perf Log 25/09).
// v5.36: patient writes that carry a push number (Crud v3.27 proof).
var PSEQ_ACTIONS_ = { savePatient: 1, mergePatientDemographics: 1, savePatientWithClaims: 1 };
var PUSH_TIMEOUT_MS_ = { savePatientWithClaims: 30000, mergePatientDemographics: 30000 };

async function push(action, body, wire) {
  // v5.19: `wire` = fields that ride on the request ONLY (never stored on
  // the st.* object) — the notes editor's summaryBase. Same idea as the
  // v5.12 `arbitrate` flag on claims.
  // v5.12: inside a claim gate, capture instead of sending (see above).
  // Safety valve: a gate is synchronous and lives milliseconds. One left
  // open by an exception would silently swallow every claim save for the
  // rest of the session — so a gate older than 10s is discarded.
  // v5.60: stamp the signed-in alias on deletes (Router v3.30 logs it).
  if ((action === 'deleteClaim' || action === 'deletePatient') && body && typeof body === 'object' && !body.user) {
    try { if (st && st.doc && st.doc.alias) body.user = st.doc.alias; } catch (eDu) {}
  }
  if (window._claimGate && (Date.now() - (window._claimGate.t0 || 0)) > 10000) {
    console.warn('claim gate left open — discarded');
    window._claimGate = null;
  }
  if (window._claimGate && (action === 'saveClaim' || action === 'deleteClaim') && body) {
    window._claimGate.ops.push({ action: action, body: body });
    return true;
  }
  try { if (body && typeof body === 'object' && window._pushQ) window._pushQ.delete(body); } catch (eQd) {}   // v5.32
  if (!SHEETS_URL) return false;
  if (window._staleLocked) return false;   // v5.25: see syncFromSheets
  // Guard: never push a patient or claim with no id — prevents blank row creation
  if ((action === 'savePatient' || action === 'saveClaim') && (!body || !body.id)) {
    console.warn('push blocked — no id on', action, body);
    return false;
  }
  // Guard: never push a structurally empty patient
  if (action === 'savePatient' && body && !body.last && !body.first && !body.phn) {
    console.warn('push blocked — empty patient record', body);
    return false;
  }
  // Guard: never push a structurally empty claim
  if (action === 'saveClaim' && body && (!body.phn || !body.fee || !body.date)) {
    console.warn('push blocked — empty claim record', body);
    return false;
  }
  // v5.11: stamp EVERY action that gets past the structural guards above, so
  // the mandatory-update reload gate can wait out a quiet period rather than
  // aborting an untracked write (deleteClaim, savePatients, the log* calls).
  window._lastPushAt = Date.now();
  // v5.19: a delete supersedes any unconfirmed save of the same row — the
  // old save must never be re-sent by _retryPendingPushes and re-create it.
  if ((action === 'deleteClaim' || action === 'deletePatient') && body && body.id && window._pendingPush) {
    delete window._pendingPush[body.id];
  }

  // v4.25: In-flight guard — if a fetch for this exact ID is already running,
  // skip silently. The pending retry will catch it on the next sync cycle
  // once the in-flight request completes.
  // v4.89: saveGapNote joins both guards — keyed 'g|phn|date' (notes have no
  // id). Unguarded parallel note re-pushes were half the Aug-2026 sync storm.
  var _pKey = null;
  if ((action === 'savePatient' || action === 'saveClaim') && body && body.id) _pKey = body.id;
  if (action === 'saveGapNote' && body) {
    _pKey = 'g|' + String(body.phn || '').replace(/\D/g, '') + '|' + String(body.date || '');
  }
  // v5.32: queued re-send for these too (both are safe to repeat — see
  // version note). Keys are prefixed so they never collide with the
  // patient/claim ids the sync merge looks up.
  if (action === 'mergePatientDemographics' && body && body.id) _pKey = 'mpd|' + body.id;
  if ((action === 'deleteClaim' || action === 'deletePatient') && body && body.id) _pKey = 'del|' + body.id;
  if (_pKey) {
    if (window._pushInFlight[_pKey]) {
      // v5.04: the in-flight window grew (retry + 20s abort ceiling), so
      // "skip silently" now has teeth it did not have when a failure came
      // back in ~1s. Queue the NEWER body before returning, otherwise a
      // doctor who corrects a fee mid-retry gets a success toast for a
      // value that was never sent anywhere.
      var _qPrev = window._pendingPush[_pKey];
      window._pendingPush[_pKey] = { action: action, body: body, ts: Date.now(), queued: true, wire: wire || null,
                                     failAt: (_qPrev && _qPrev.failAt) || 0 };  // v5.12: tagged — see syncFromSheets; v5.19: keeps wire; v5.32: keeps failAt
      _outboxPersist();   // v5.68
      return true;  // true = don't trigger error handling
    }
    window._pushInFlight[_pKey] = true;
  }
  // Mark as pending until next successful sync confirms it
  var _pStart = Date.now();
  if (_pKey) {
    var _pPrev = window._pendingPush[_pKey];
    window._pendingPush[_pKey] = { action: action, body: body, ts: _pStart, wire: wire || null,   // v5.19: wire kept for retries
                                   failAt: (_pPrev && _pPrev.failAt) || 0 };                      // v5.32: first-failure time survives re-sends
  }
  // v5.68: an Add-Patient batch has no _pendingPush entry while in flight —
  // record it so it survives the app closing before the reply.
  var _obKey = (action === 'savePatientWithClaims' && body && body.id) ? String(body.id) : null;
  if (_obKey) window._outboxBatch[_obKey] = { action: action, body: body, ts: _pStart };
  if (_pKey || _obKey) _outboxPersist();   // v5.68: on disk before the first await
  // v5.04 review fix: with the retry chain, this push can be in flight for
  // up to ~25s — long enough for the doctor to save the SAME record again.
  // That newer save is queued into _pendingPush (see the in-flight guard
  // above). This push's completion must then leave the entry alone, or a
  // gap-note confirm / permanent-reject cleanup would silently discard an
  // edit whose caller was already told "saved".
  var _pendingIsNewer = function () {
    var q = _pKey && window._pendingPush[_pKey];
    return !!(q && q.ts > _pStart);
  };
  setSyncState('syncing');
  // v5.31: wait for this device's earlier writes to finish before sending.
  var _qRel = null;
  if (WRITE_Q_ACTIONS_[action]) {
    _qRel = await _writeQAcquire();
    // Locked out as too old while we waited — same as the early guard.
    if (window._staleLocked) {
      _qRel(); _qRel = null;
      if (_pKey) delete window._pushInFlight[_pKey];
      return false;
    }
  }
  try {
  try {
    // ─── v5.04: AUTO-RETRY + TELEMETRY (writes) ─────────────────────
    // Two things were wrong here. (1) No timeout at all — a hung POST sat
    // forever with the amber dot pulsing. (2) Any transport blip went
    // straight to the red banner with no record of what happened.
    // Retry is gated on NETLOG_IDEMPOTENT: a lost reply may mean the write
    // LANDED, so only upsert-by-key actions may be replayed. Append-only
    // actions fall through to _pendingPush exactly as before.
    var _pUrl = SHEETS_URL + '?action=' + action + '&key=' + SHARED_KEY;
    var _pDoor = (typeof currentDoor === 'function') ? currentDoor() : '';   // v5.35: door at SEND time
    // v5.36: per-load push number for patient writes (see version note)
    var _pSeq  = PSEQ_ACTIONS_[action] ? (window._pSeqN = (window._pSeqN || 0) + 1) : 0;
    var _pX    = _pSeq ? { _ps: { s: NETLOG_SESSION, n: _pSeq } } : null;
    var _pRef  = (typeof _netlogRef === 'function') ? _netlogRef(action, body, _pSeq) : '';   // v5.35 / v5.36
    var _pMax = NETLOG_IDEMPOTENT[action] ? 2 : 1;
    var resp = null, _pCode = '';
    var _pFrozenRedo = 0;   // v5.55
    for (var _pt = 1; _pt <= _pMax; _pt++) {
      var _pt0 = Date.now(), _pr = null, _pe = null;
      // v5.05: 12s → 20s. The first two days of Client Errors data
      // (18–19/08) showed 57 write timeouts hitting the 12s ceiling —
      // saves at peak routinely need longer (every write holds the script
      // lock and sorts inside it, so 7am writes queue behind each other).
      // Data said 12s was cutting off requests that would have succeeded;
      // 20s matches the sync ceiling. Worst case 20 + 1.35 + 20 ~= 41s,
      // still under the old single 45s wait.
      var _pCtrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var _pLim  = PUSH_TIMEOUT_MS_[action] || 20000;   // v5.55: named for the frozen check
      if (NETLOG_IDEMPOTENT[action]) _netTrack(_pCtrl, _pt0);   // v5.55: only re-sendable writes
      var _pTid  = setTimeout(function() { if (_pCtrl) _pCtrl.abort(); }, _pLim);   // v5.32: per-action
      try {
        // v5.12: opt this build into Crud v3.21 claim arbitration. The flag
        // rides on the wire only — never on the st.claims object.
        var _pBody = (action === 'saveClaim')
          ? JSON.stringify(Object.assign({}, body, { arbitrate: true }, wire || {}))
          : ((wire || _pX) ? JSON.stringify(Object.assign({}, body, wire || {}, _pX || {})) : JSON.stringify(body));   // v5.36: _pX
        _pr = await fetch(_pUrl, _pCtrl
          ? { method: 'POST', body: _pBody, signal: _pCtrl.signal }
          : { method: 'POST', body: _pBody });
      } catch (_pex) { _pe = _pex; }
      clearTimeout(_pTid);
      _netUntrack(_pCtrl);   // v5.55

      // v5.55: cut off by the device sleeping. Re-send at once, silently —
      // but ONLY upsert-keyed actions (NETLOG_IDEMPOTENT): a frozen request
      // may have landed before the freeze, and only those are safe to repeat.
      if (_pe && NETLOG_IDEMPOTENT[action] && _pFrozenRedo < 2 && _netWasFrozen(_pCtrl, _pt0, _pLim)) {
        _pFrozenRedo++;
        _pt--;
        continue;
      }

      if (_pr && _pr.ok) {
        if (_pt > 1) {
          netlogRecord('push', {
            action: action, checkpoint: 'post-returned', code: _pCode,
            attempt: _pt, recovered: true, durationMs: Date.now() - _pt0,
            door: _pDoor, ref: _pRef
          });
        }
        resp = _pr;
        break;
      }

      _pCode = netlogClassify(_pe, _pr);
      var _pNote = '';
      if (_pr && !_pe) { try { _pNote = String(await _pr.text() || '').slice(0, 200); } catch (eB2) {} }   // v5.22: relay reason
      netlogRecord('push', {
        action: action, checkpoint: _pe ? 'post-failed' : 'http-error', code: _pCode,
        errName: _pe ? String(_pe.name || '') : '',
        errMsg:  _pe ? String(_pe.message || _pe)
                     : ('HTTP ' + _pr.status + ' ' + (_pr.statusText || '') + (_pNote ? ' ' + _pNote : '')),
        httpStatus: _pr ? _pr.status : '',
        attempt: _pt, recovered: false, durationMs: Date.now() - _pt0,
        door: _pDoor, ref: _pRef
      });

      if (_pt >= _pMax || !netlogWorthRetry(_pCode)) {
        // v4.25 behaviour preserved: clear in-flight, leave the record in
        // _pendingPush so the next sync cycle retries it.
        if (_pKey) delete window._pushInFlight[_pKey];
        window._lastPushError = _pe ? (_pe.message || String(_pe))
                                    : ('HTTP ' + _pr.status);
        if (_pCode !== 'offline' && (_pe || (_pr && _pr.status >= 500)) && _doorFailover('push')) {
          if (_qRel) { _qRel(); _qRel = null; }   // v5.31: free the queue first or the re-push waits on itself
          return await push(action, body, wire);   // v5.20: same write, other door, right now
        }
        return _pushSoftFail(action, body, _pKey, _pCode);   // v5.32: queued → amber, not red
      }
      await _netlogSleep(netlogRetryDelay(_pCode));      // v5.13: longer pause after a 404
    }
    // v4.25: clear in-flight flag on completion (success or server rejection)
    if (_pKey) delete window._pushInFlight[_pKey];
    // v3.91: inspect the response BODY, not just the HTTP status. Apps Script
    // returns HTTP 200 even when saveRow rejects a record ({ok:false,error}).
    // Treating that as success let rejected patient saves pass silently — the
    // row never landed, and the orphan-claim healer then rebuilt it blank.
    var data = null, _parseErr = null;
    try { data = await resp.json(); } catch (_pj) { data = null; _parseErr = _pj; }
    // v5.04: a body that will not parse used to fall straight through to
    // setSyncState('synced') + return true — a save reported as succeeded
    // on the strength of a reply nobody could read. Treat it as transient:
    // the record stays in _pendingPush and the next sync re-sends it, which
    // is safe because every action that reaches _pendingPush is upsert-keyed.
    if (_parseErr) {
      window._lastPushError = 'Unreadable reply: ' + (_parseErr.message || _parseErr);
      netlogRecord('push', {
        action: action, checkpoint: 'post-parse', code: 'bad_json',
        errName: String(_parseErr.name || ''), errMsg: String(_parseErr.message || _parseErr),
        httpStatus: resp.status, attempt: 1, recovered: false,
        door: _pDoor, ref: _pRef
      });
      return _pushSoftFail(action, body, _pKey, 'bad_json');   // v5.32
    }
    // v4.76: a response carrying `error` is a FAILURE even without ok:false.
    // Router ≤v3.05 returned bare {error} for thrown backend exceptions (lock
    // timeout) and this branch missed it — the app treated the failed save as
    // success (Pt13 case, 2026-07-16). Router v3.06+ adds ok:false; v3.07
    // adds transient:true on thrown exceptions so we can tell "retry will
    // work" (lock timeout) from "retry can never work" (validation reject).
    if (data && (data.ok === false || (data.error && data.ok !== true))) {
      window._lastPushError = data.error || 'Server rejected the save';
      // v5.25: too old to be allowed to write. Drop the pending entry (a
      // retry can never make an old build new) and block the UI.
      if (data.staleClient) {
        if (_pKey && !_pendingIsNewer()) delete window._pendingPush[_pKey];
        setSyncState('error', { code: 'stale_client' });
        try { _staleClientLockout(data); } catch (eSc2) {}
        return false;
      }
      // v5.25: signed in under a retired alias ('AK' not 'AKhosla'). The
      // load-time ALIAS_MAP migration should have prevented this, so reaching
      // here means a spelling the map does not know. Clear the login and force
      // the picker — the doctor re-signs and saves again. NOT silent: the
      // server's message names the old alias and says nothing was billed.
      if (data.badAlias) {
        if (_pKey && !_pendingIsNewer()) delete window._pendingPush[_pKey];
        try { showToast(data.error, 'error'); } catch (eA1) {}
        try {
          st.doc = null; sv('doc', null);
          var _dl = document.getElementById('doc-label'); if (_dl) _dl.textContent = '';
          if (typeof _forceSignIn === 'function') _forceSignIn();
        } catch (eA2) {}
        setSyncState('synced');
        return false;
      }
      // v5.12: Crud v3.21 write arbitration. The sheet holds a NEWER copy
      // of this claim (edited on another device). Never retry blindly —
      // drop the pending entry and pull the newer row so the next save
      // starts from it. The toast is the only thing the doctor sees.
      if (data.stale) {
        if (_pKey && !_pendingIsNewer()) delete window._pendingPush[_pKey];
        // v5.19: Crud v3.23 summary stale guard — the caller
        // (savePatientNotes) owns the merge dialog; hand it the server row.
        if (data.field === 'summary') {
          window._lastPushStale = data;
          // Put the server's summary group on the local row NOW, whoever
          // sent this (notes editor, a retry, a hot-group re-assert): the
          // local tap must stop looking newer, or the next merge would
          // re-assert our text WITHOUT summaryBase and LWW would silently
          // overwrite theirs (second-pass review, 2026-09-10). The draft is
          // parked for the editor to offer as a merge.
          try { if (typeof _pnApplyStaleRow === 'function') _pnApplyStaleRow(body && body.id, data.patient, body && body.summary); } catch (e) {}
          setSyncState('synced');
          return false;
        }
        try { showToast('Changed on another device — refreshing this claim', 'warn'); } catch (e) {}
        // Resync so the next save starts from the newer row — but never
        // underneath an open editor (same guards as _autoRefreshSync); in
        // that case leave a marker and let the editor's close trigger it.
        setTimeout(function(){
          var _ed = function(id){ var el = document.getElementById(id); return el && el.classList.contains('on'); };
          var busy = _ed('p-claim') || _ed('p1') || _ed('disch-modal') || !!window._reviewEditing;
          if (busy) { window._staleResyncPending = true; return; }
          try { syncFromSheets().then(function(){ try { render(); } catch (e) {} }); } catch (e) {}
        }, 400);
        setSyncState('synced');
        return false;
      }
      // Permanent validation rejection → never succeeds on retry → drop it
      // from the pending-retry queue. Transient (thrown exception / bare
      // {error} from an old Router — assume transient) → KEEP it pending so
      // the next sync cycle retries automatically.
      var _transient = !!(data.transient || data.ok === undefined);
      if (_pKey && !_transient && !_pendingIsNewer()) {
        delete window._pendingPush[_pKey];   // v4.89: covers gap notes too
      }
      console.warn('push rejected by server — ' + action + ': ' + window._lastPushError +
                    (_transient ? ' (transient — will retry)' : ' (permanent)'));
      // Connection is fine — we got a clean 200 + JSON. This is a data
      // rejection, not a connectivity failure, so do NOT raise the wifi
      // banner; the caller surfaces the specific error to the user.
      // v5.32: a TRANSIENT rejection (lock timeout) is still queued for
      // re-send — mark it so the caller treats it as done, not failed.
      if (_transient) return _pushSoftFail(action, body, _pKey, 'lock');
      setSyncState('synced');
      return false;
    }
    window._lastPushError = null;
    // v5.32: sent and answered — no longer "unsent". Prefixed keys have no
    // sync confirmation, so they are done now.
    if (_pKey && window._pendingPush[_pKey] && !_pendingIsNewer()) {
      if (/^(mpd|del)\|/.test(_pKey)) delete window._pendingPush[_pKey];
      else delete window._pendingPush[_pKey].failAt;
    }
    // v5.12: Crud v3.21 stamps `savedAt` on every claim write and returns
    // it. Keep the local copy in step, or this device's NEXT save of the
    // same claim would be refused as stale against its own write.
    if (action === 'saveClaim' && data && data.savedAt && body && body.id) {
      try {
        body.savedAt = data.savedAt;
        var _lc = st.claims.find(function(x){ return String(x.id) === String(body.id); });
        if (_lc) _lc.savedAt = data.savedAt;
      } catch (e) {}
    }
    // v4.89: a gap-note save is confirmed by the server's locked write+flush
    // ({ok:true}) — clear its pending entry now rather than waiting for the
    // note to appear in a sync response.
    if (action === 'saveGapNote' && _pKey && !_pendingIsNewer()) delete window._pendingPush[_pKey];
    setSyncState('synced');
    return true;
  } catch(e) {
    // v4.25: clear in-flight flag on network failure too — the next sync
    // cycle will retry from _pendingPush.
    if (_pKey) delete window._pushInFlight[_pKey];
    // Network / transport failure — transient. Leave it in _pendingPush so
    // the next sync retries it.
    window._lastPushError = e.message || String(e);
    // v5.04: the transport attempts and the JSON-parse guard above handle
    // and log their own failures, so this is the last-resort net for
    // anything unforeseen after the response arrived.
    var _ec = netlogClassify(e, null);
    netlogRecord('push', {
      action: action, checkpoint: 'post-parse', code: _ec,
      errName: String(e && e.name || ''), errMsg: String(e && e.message || e),
      attempt: 1, recovered: false
    });
    return _pushSoftFail(action, body, _pKey, _ec);   // v5.32
  }
  } finally {
    if (_qRel) _qRel();   // v5.31: always hand the queue to the next write
    // v5.68: the batch is answered (landed, rejected, or split into queued
    // keyed saves by _pushSoftFail) — its outbox copy is no longer needed.
    if (_obKey && window._outboxBatch[_obKey] && window._outboxBatch[_obKey].ts === _pStart) {
      delete window._outboxBatch[_obKey];
      _outboxPersist();
    }
  }
}
