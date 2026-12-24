/**
 * CrimeDesk case updater — Apps Script web app for the Importer's Update screen.
 *
 * It can run inside the Crimedesk sheet (Extensions > Apps Script) or as its
 * own project at script.google.com. As its own project, paste the sheet's ID
 * into SHEET_ID below. Then run setup() once and deploy it as a web app.
 * Setup steps: UPDATE-SETUP.md.
 *
 * It answers two actions, both by POST, and only when the request carries the
 * secret code that setup() creates (the "k" value in the web app address):
 *   getCase  — returns one case with its hearings, documents, notes and people
 *   apply    — writes the changes you ticked, and records each in ChangeLog
 *
 * It never deletes anything. A change is skipped if the value in the sheet is
 * no longer what the Update screen showed you (someone edited it meanwhile).
 */

// Only needed when this is its own project (not opened from the sheet's
// Extensions menu): paste the sheet's ID between the quotes, then run setup()
// once. setup() remembers it, so later versions of this file work even with
// this line left blank. The ID is the long part of the sheet's address between
// /d/ and /edit.
var SHEET_ID = '';

var CHANGELOG_SHEET = 'ChangeLog';
var CHANGELOG_HEADERS = ['Timestamp', 'CaseID', 'Table', 'RowID', 'Field', 'OldValue', 'NewValue', 'Source'];
var DOCS_FOLDER_NAME = 'Documents_Files_';

// Columns the Update screen may change on a case or a person.
// Never changed: CaseID, CaseType, CaseName, Informant, Suppression,
// SuppressionDetails, EditorialWarning, WarningDetails, FollowUp, FollowUpDetails.
var CASE_FIELDS = ['CaseReference', 'Accused', 'PartiesCivil', 'DeceasedInquest', 'Court', 'Status',
  'Outcome', 'OutcomeCivil', 'FindingsInquest', 'Sentence', 'NonParole', 'SentenceExpiry',
  'EarliestReleaseDate', 'Judge', 'IncidentDate', 'Location', 'IncidentDetails', 'Summary', 'Charges',
  'Prosecutors', 'Defence lawyers', 'Lawyers (other)', 'LegalTeamsCivil', 'Victims', 'IncidentTags',
  'OtherDetails', 'OtherLegalDetails'];
var HEARING_FIELDS = ['Date', 'Summary'];
var PERSON_FIELDS = ['CustodyStatus', 'CustodyDetails'];
var CUSTODY_VALUES = ['', 'Remand', 'Jail', 'Bail', 'Parole', 'Released'];
var PERSON_ROLES = ['Accused', 'Plaintiff (civil)', 'Defendant (civil)'];

// ─── SETUP ──────────────────────────────────────────────────────────────────
/** Run once from the editor. Creates the secret code and finds the documents folder. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  if (SHEET_ID) props.setProperty('SHEET_ID', SHEET_ID);
  var secret = props.getProperty('SECRET');
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('SECRET', secret);
  }
  var folderMsg;
  try {
    var folder = findDocsFolder_();
    props.setProperty('DOCS_FOLDER_ID', folder.getId());
    folderMsg = 'Documents folder found: ' + folder.getName();
  } catch (err) {
    folderMsg = 'Documents folder NOT found (' + err.message + '). PDF saving will be off until DOCS_FOLDER_ID is set.';
  }
  getChangeLogSheet_();
  Logger.log('Sheet: ' + ss_().getName());
  Logger.log('Secret code: ' + secret);
  Logger.log('After deploying, add this to the end of the web app address: ?k=' + secret);
  Logger.log(folderMsg);
}

/** Run from the editor if you ever want a new code (old addresses stop working). */
function resetSecret() {
  PropertiesService.getScriptProperties().deleteProperty('SECRET');
  setup();
}

// ─── WEB APP ────────────────────────────────────────────────────────────────
function doGet(e) {
  return json_({ status: 'error', message: 'Use the CrimeDesk Importer Update screen.' });
}

function doPost(e) {
  try {
    var body = JSON.parse((e.postData && e.postData.contents) || '{}');
    var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    var given = (e.parameter && e.parameter.k) || body.k || '';
    if (!secret || given !== secret) {
      return json_({ status: 'error', message: 'Not authorised. Check the Update script address in Configure includes ?k=…' });
    }
    if (body.action === 'getCase') return json_(getCase_(String(body.caseId || '')));
    if (body.action === 'apply') return json_(apply_(String(body.caseId || ''), body.changes || [], String(body.source || '')));
    return json_({ status: 'error', message: 'Unknown action' });
  } catch (err) {
    return json_({ status: 'error', message: String(err && err.message || err) });
  }
}

// ─── READ ───────────────────────────────────────────────────────────────────
function getCase_(caseId) {
  if (!caseId) return { status: 'error', message: 'No CaseID given' };
  var cases = table_('Cases');
  var r = findRow_(cases, 'CaseID', caseId);
  if (r < 0) return { status: 'error', message: 'Case ' + caseId + ' not found' };
  var caseObj = rowObj_(cases, r);

  var hearings = rowsFor_(table_('Hearings'), caseId);
  var documents = rowsFor_(table_('Documents'), caseId);
  var notes = rowsFor_(table_('Notes'), caseId).map(function (n) {
    // NoteText can be long; the Update screen only needs a preview.
    if (n.NoteText && n.NoteText.length > 300) n.NoteText = n.NoteText.slice(0, 300) + '…';
    return n;
  });

  var people = [];
  var casePeople = rowsFor_(table_('CasePeople'), caseId);
  var ppl = table_('People');
  // Everyone in People, by name only, so the Update screen can spot an existing person.
  var peopleIndex = [];
  for (var r2 = 1; r2 < ppl.values.length; r2++) {
    var pid = ppl.values[r2][ppl.col.PersonID];
    if (pid) peopleIndex.push({ PersonID: pid, FullName: ppl.values[r2][ppl.col.FullName] || '', Alias: ppl.col.Alias === undefined ? '' : ppl.values[r2][ppl.col.Alias] });
  }
  if (casePeople.length) {
    casePeople.forEach(function (cp) {
      var pr = findRow_(ppl, 'PersonID', cp.PersonID);
      if (pr < 0) return;
      var p = rowObj_(ppl, pr);
      people.push({ PersonID: p.PersonID, FullName: p.FullName, Role: cp.Role, CustodyStatus: p.CustodyStatus, CustodyDetails: p.CustodyDetails || '' });
    });
  }

  return {
    status: 'success',
    docsFolder: !!PropertiesService.getScriptProperties().getProperty('DOCS_FOLDER_ID'),
    caseData: caseObj, hearings: hearings, documents: documents, notes: notes, people: people, peopleIndex: peopleIndex
  };
}

// ─── WRITE ──────────────────────────────────────────────────────────────────
function apply_(caseId, changes, source) {
  if (!caseId) return { status: 'error', message: 'No CaseID given' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = ss_();
    var tz = ss.getSpreadsheetTimeZone();
    var cases = table_('Cases');
    var caseRow = findRow_(cases, 'CaseID', caseId);
    if (caseRow < 0) return { status: 'error', message: 'Case ' + caseId + ' not found' };

    var log = [];
    var results = [];
    var touchedCase = false;
    var touchedPeople = {};
    var now = new Date();

    changes.forEach(function (c, i) {
      try {
        var res;
        switch (c.type) {
          case 'case_set':
            if (CASE_FIELDS.indexOf(c.field) < 0) throw new Error('Field not allowed: ' + c.field);
            res = setCell_(cases, caseRow, c.field, c.old, c.value);
            log.push([now, caseId, 'Cases', caseId, c.field, res.old, c.value, source]);
            touchedCase = true;
            break;
          case 'person_set':
            if (PERSON_FIELDS.indexOf(c.field) < 0) throw new Error('Field not allowed: ' + c.field);
            var ppl = table_('People');
            var pr = findRow_(ppl, 'PersonID', c.personId);
            if (pr < 0) throw new Error('Person not found');
            if (c.field === 'CustodyStatus' && CUSTODY_VALUES.indexOf(c.value) < 0) throw new Error('Custody status not allowed: ' + c.value);
            res = setCell_(ppl, pr, c.field, c.old, c.value);
            log.push([now, caseId, 'People', c.personId, c.field, res.old, c.value, source]);
            touchedPeople[c.personId] = true;
            break;
          case 'hearing_link':
            var hs = table_('Hearings');
            var hr = findRow_(hs, 'HearingID', c.hearingId);
            if (hr < 0) throw new Error('Hearing not found');
            if (hs.values[hr][hs.col.CaseID] !== caseId) throw new Error('Hearing belongs to another case');
            res = setCell_(hs, hr, 'MoreInformation', c.old, c.value);
            log.push([now, caseId, 'Hearings', c.hearingId, 'MoreInformation', res.old, c.value, source]);
            touchedCase = true;
            break;
          case 'person_link':
          case 'person_add':
            if (PERSON_ROLES.indexOf(c.Role) < 0) throw new Error('Role not allowed: ' + c.Role);
            var personId = c.personId;
            if (c.type === 'person_add') {
              if (!String(c.FullName || '').trim()) throw new Error('No name given');
              if (CUSTODY_VALUES.indexOf(c.CustodyStatus || '') < 0) throw new Error('Custody status not allowed: ' + c.CustodyStatus);
              personId = appendRow_('People', 'PersonID', {
                FullName: String(c.FullName).trim(), CustodyStatus: c.CustodyStatus || '', CustodyDetails: c.CustodyDetails || '',
                LastModified: now, CreatedAt: now
              });
              log.push([now, caseId, 'People', personId, '(new row)', '', String(c.FullName).trim() + (c.CustodyStatus ? ' | ' + c.CustodyStatus : ''), source]);
            } else {
              if (findRow_(table_('People'), 'PersonID', personId) < 0) throw new Error('Person not found');
            }
            var already = rowsFor_(table_('CasePeople'), caseId).some(function (cp) { return cp.PersonID === personId; });
            if (already) throw new Error('Skipped: already linked to this case');
            var cpid = appendRow_('CasePeople', 'CasePeopleID', { CaseID: caseId, PersonID: personId, Role: c.Role });
            log.push([now, caseId, 'CasePeople', cpid, '(new row)', '', personId + ' | ' + c.Role, source]);
            res = { id: personId };
            touchedCase = true;
            break;
          case 'hearing_set':
            if (HEARING_FIELDS.indexOf(c.field) < 0) throw new Error('Field not allowed: ' + c.field);
            var hs2 = table_('Hearings');
            var hr2 = findRow_(hs2, 'HearingID', c.hearingId);
            if (hr2 < 0) throw new Error('Hearing not found');
            if (hs2.values[hr2][hs2.col.CaseID] !== caseId) throw new Error('Hearing belongs to another case');
            if (c.field === 'Date') {
              var dc = hs2.col.Date, now2 = hs2.values[hr2][dc];
              if (norm_(now2) !== norm_(c.old)) throw new Error('Skipped: Date changed since you loaded the case (now "' + now2 + '")');
              hs2.sheet.getRange(hr2 + 1, dc + 1).setValue(Utilities.parseDate(c.value, tz, 'd/M/yyyy HH:mm'));
              res = { old: now2 };
            } else {
              res = setCell_(hs2, hr2, c.field, c.old, c.value);
            }
            log.push([now, caseId, 'Hearings', c.hearingId, c.field, res.old, c.value, source]);
            res = {};
            touchedCase = true;
            break;
          case 'hearing_add':
            var when = Utilities.parseDate(c.Date + ' ' + (c.Time || '08:00'), tz, 'd/M/yyyy HH:mm');
            var hid = appendRow_('Hearings', 'HearingID', {
              CaseID: caseId, Court: c.Court || '', Hearing: c.Hearing || '', Date: when,
              Summary: c.Summary || '', MoreInformation: c.MoreInformation || ''
            });
            log.push([now, caseId, 'Hearings', hid, '(new row)', '', [c.Hearing, c.Court, c.Date, c.Time || '08:00', c.Summary, c.MoreInformation].join(' | '), source]);
            res = { id: hid };
            touchedCase = true;
            break;
          case 'document_add':
            var folderId = PropertiesService.getScriptProperties().getProperty('DOCS_FOLDER_ID');
            if (!folderId) throw new Error('Documents folder not set up. Run setup() in the script.');
            var did = newId_(table_('Documents'), 'DocumentID');
            var fname = did + '.File.' + Utilities.formatDate(now, tz, 'HHmmss') + '.pdf';
            var blob = Utilities.newBlob(Utilities.base64Decode(c.base64), 'application/pdf', fname);
            DriveApp.getFolderById(folderId).createFile(blob);
            appendRow_('Documents', 'DocumentID', {
              CaseID: caseId, DocumentName: c.DocumentName || 'Document',
              File: DOCS_FOLDER_NAME + '/' + fname, Date: textDate_(c.Date)
            }, did);
            log.push([now, caseId, 'Documents', did, '(new row)', '', (c.DocumentName || '') + ' | ' + fname, source]);
            res = { id: did };
            touchedCase = true;
            break;
          case 'note_add':
            var nid = appendRow_('Notes', 'NoteID', {
              CaseID: caseId, NoteTitle: c.NoteTitle || '', NoteText: c.NoteText || '',
              Date: textDate_(c.Date), DocLink: c.DocLink || ''
            });
            log.push([now, caseId, 'Notes', nid, '(new row)', '', (c.NoteTitle || '') + ' | ' + (c.DocLink || ''), source]);
            res = { id: nid };
            touchedCase = true;
            break;
          default:
            throw new Error('Unknown change type: ' + c.type);
        }
        results.push({ index: i, ok: true, id: res && res.id });
      } catch (err) {
        results.push({ index: i, ok: false, message: String(err && err.message || err) });
      }
    });

    if (touchedCase) touchLastModified_(cases, caseRow, now);
    Object.keys(touchedPeople).forEach(function (pid) {
      var ppl = table_('People');
      var pr = findRow_(ppl, 'PersonID', pid);
      if (pr >= 0) touchLastModified_(ppl, pr, now);
    });
    if (log.length) {
      var ls = getChangeLogSheet_();
      ls.getRange(ls.getLastRow() + 1, 1, log.length, CHANGELOG_HEADERS.length).setValues(log);
    }
    SpreadsheetApp.flush();
    return { status: 'success', results: results };
  } finally {
    lock.releaseLock();
  }
}

// ─── HELPERS ────────────────────────────────────────────────────────────────
/** The Crimedesk sheet: the one this script sits in, or SHEET_ID. */
function ss_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  var id = SHEET_ID || PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('SHEET_ID is empty. Paste the sheet ID at the top of the script and run setup.');
  return SpreadsheetApp.openById(id);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Reads a tab: display values, a header → column index map and the sheet. */
function table_(name) {
  var sheet = ss_().getSheetByName(name);
  if (!sheet) throw new Error('Tab not found: ' + name);
  var values = sheet.getDataRange().getDisplayValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var col = {};
  headers.forEach(function (h, i) { if (h && !(h in col)) col[h] = i; });
  return { name: name, sheet: sheet, values: values, headers: headers, col: col };
}

function findRow_(t, key, id) {
  var c = t.col[key];
  if (c === undefined || !id) return -1;
  for (var r = 1; r < t.values.length; r++) if (t.values[r][c] === id) return r;
  return -1;
}

function rowObj_(t, r) {
  var o = {};
  t.headers.forEach(function (h, i) { if (h) o[h] = t.values[r][i]; });
  return o;
}

function rowsFor_(t, caseId) {
  var out = [];
  var c = t.col.CaseID;
  if (c === undefined) return out;
  for (var r = 1; r < t.values.length; r++) if (t.values[r][c] === caseId) out.push(rowObj_(t, r));
  return out;
}

/** Writes one cell if it still holds what the Update screen showed. */
function setCell_(t, r, field, expectedOld, value) {
  var c = t.col[field];
  if (c === undefined) throw new Error('Column not found: ' + field);
  var current = t.values[r][c];
  if (norm_(current) !== norm_(expectedOld)) {
    throw new Error('Skipped: ' + field + ' changed since you loaded the case (now "' + current + '")');
  }
  var cell = t.sheet.getRange(r + 1, c + 1);
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(value))) cell.setValue("'" + value);
  else cell.setValue(value);
  t.values[r][c] = String(value);
  return { old: current };
}

function norm_(v) { return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim(); }

/** D/M/YYYY dates are kept as text, as the Importer does. */
function textDate_(d) { return d ? "'" + d : ''; }

function newId_(t, key) {
  var c = t.col[key];
  var used = {};
  if (c !== undefined) for (var r = 1; r < t.values.length; r++) used[t.values[r][c]] = true;
  for (var n = 0; n < 50; n++) {
    var bytes = Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    if (!used[bytes]) return bytes;
  }
  throw new Error('Could not make a new ID');
}

/** Adds a row in the tab's own column order. Columns not given stay blank. */
function appendRow_(name, idKey, obj, id) {
  var t = table_(name);
  id = id || newId_(t, idKey);
  obj[idKey] = id;
  var row = t.headers.map(function (h) { return h in obj ? obj[h] : ''; });
  t.sheet.appendRow(row);
  return id;
}

function touchLastModified_(t, r, now) {
  var c = t.col.LastModified;
  if (c !== undefined) t.sheet.getRange(r + 1, c + 1).setValue(now);
}

function getChangeLogSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(CHANGELOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(CHANGELOG_SHEET);
    sh.getRange(1, 1, 1, CHANGELOG_HEADERS.length).setValues([CHANGELOG_HEADERS]);
    sh.setFrozenRows(1);
  }
  return sh;
}

/** AppSheet keeps uploads in a Documents_Files_ folder beside the sheet. */
function findDocsFolder_() {
  var file = DriveApp.getFileById(ss_().getId());
  var parents = file.getParents();
  while (parents.hasNext()) {
    var p = parents.next();
    var hits = p.getFoldersByName(DOCS_FOLDER_NAME);
    if (hits.hasNext()) return hits.next();
  }
  throw new Error('no "' + DOCS_FOLDER_NAME + '" folder next to this sheet');
}
