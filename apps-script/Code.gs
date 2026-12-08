/**
 * Junk Bros Lawn Care FL: Google Apps Script backend.
 * Script properties needed: OWNER_KEY and CREW_KEY (two different long strings).
 * Optional MANAGER_KEY: add and edit clients and mark mows.
 * CREW_KEY: route, mows and rain moves only.
 * Neither one ever receives prices, payments or expenses. Every change is copied to a Log tab.
 */
var TABS = {
  Clients: ['id', 'name', 'address', 'price', 'every', 'nextDate', 'movedTo', 'notes', 'active', 'updatedAt'],
  Visits: ['id', 'clientId', 'date', 'due', 'result', 'movedTo', 'by', 'updatedAt'],
  Payments: ['id', 'clientId', 'month', 'date', 'amount', 'method', 'note', 'updatedAt'],
  Expenses: ['id', 'date', 'category', 'amount', 'note', 'updatedAt'],
  Log: ['when', 'who', 'op', 'tab', 'id', 'data']
};
var NUMS = ['price', 'every', 'amount', 'updatedAt'];

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var props = PropertiesService.getScriptProperties();
    var owner = props.getProperty('OWNER_KEY'), crew = props.getProperty('CREW_KEY');
    if (!owner || !crew || owner === crew) return json_({ ok: false, error: 'Set two different keys, OWNER_KEY and CREW_KEY, in Script properties.' });
    var manager = props.getProperty('MANAGER_KEY');
    if (manager && (manager === owner || manager === crew)) return json_({ ok: false, error: 'MANAGER_KEY must be different from the other keys.' });
    var role = body.key === owner ? 'owner' : manager && body.key === manager ? 'manager' : body.key === crew ? 'crew' : '';
    if (!role) return json_({ ok: false, error: 'unauthorized' });
    try { importInbox_(); } catch (x) { console.warn('Inbox skipped: ' + x); }
    var refused = 0;
    if (body.action === 'apply') {
      (body.ops || []).forEach(function (op) { if (!apply_(op, role)) refused++; });
    } else if (body.action !== 'list') {
      return json_({ ok: false, error: 'unknown action' });
    }
    var boss = role === 'owner';
    var clients = read_('Clients');
    if (role === 'crew') clients = clients.filter(function (c) { return c.active !== 'no'; });
    if (!boss) clients.forEach(function (c) { c.price = 0; });
    return json_({ ok: true, role: role, refused: refused, clients: clients, visits: read_('Visits'),
      payments: boss ? read_('Payments') : [], expenses: boss ? read_('Expenses') : [] });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) { /* not held */ }
  }
}

function doGet() { return json_({ ok: true, message: 'Lawn care backend is running.' }); }

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function find1_(tab, id) { return read_(tab).filter(function (r) { return r.id === id; })[0]; }

function addDays_(d, days) {
  var p = String(d).split('-');
  return new Date(Date.UTC(+p[0], p[1] - 1, +p[2] + days)).toISOString().slice(0, 10);
}

function log_(role, op, tab, id, data) {
  var log = sheet_('Log');
  put_(log, log.getLastRow() + 1, 'Log', [new Date().toISOString(), role, op, tab, id, JSON.stringify(data)]);
}

function visit_(v, role) {
  var ok = /^\d{4}-\d{2}-\d{2}$/;
  if (!v || !v.id || !ok.test(v.date) || (v.result !== 'mowed' && v.result !== 'rain')) return false;
  if (find1_('Visits', String(v.id))) return true; // already saved
  var c = find1_('Clients', String(v.clientId));
  if (!c || c.active === 'no') return false;
  if (v.due !== c.nextDate) return true; // another phone already handled this mow
  if (v.result === 'rain') {
    if (!ok.test(v.movedTo)) return false;
    c.movedTo = v.movedTo;
  } else {
    var twice = Number(c.every) === 13, step = twice ? 7 : 7 * (Number(c.every) || 1), next = addDays_(c.nextDate, step);
    // 13 = 1st and 3rd week of the month; weekly skips a 5th week.
        while (next <= v.date || (twice ? [1, 3].indexOf(Math.ceil(+next.slice(8) / 7)) < 0 : step === 7 && +next.slice(8) > 28)) next = addDays_(next, step);
    c.nextDate = next;
    c.movedTo = '';
  }
  c.updatedAt = Date.now();
  write_('Clients', c);
  write_('Visits', { id: v.id, clientId: v.clientId, date: v.date, due: v.due, result: v.result, movedTo: v.movedTo, by: role, updatedAt: Date.now() });
  log_(role, 'visit', 'Visits', v.id, v);
  return true;
}

function apply_(op, role) {
  if (op.op === 'visit') return visit_(op.row, role);
  var tab = op.tab;
  var managing = role === 'manager' && tab === 'Clients' && op.op === 'upsert';
  if ((role !== 'owner' && !managing) || !TABS[tab] || tab === 'Log') return false;
  var id = String(op.op === 'delete' ? op.id || '' : (op.row && op.row.id) || '');
  if (!id) return false;
  var old = find1_(tab, id);
  if (op.op === 'delete') {
    if (old) sheet_(tab).deleteRow(find_(tab, id));
  } else if (op.op === 'upsert') {
    var row = {};
    TABS[tab].forEach(function (h) { row[h] = op.row[h]; });
    if (managing) row.price = old ? old.price : 0; // only the owner sets prices
    row.updatedAt = Date.now();
    write_(tab, row);
  } else return false;
  log_(role, op.op, tab, id, op.op === 'delete' ? old || {} : row);
  return true;
}

function sheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]);
    sh.setFrozenRows(1);
  }
  return sh;
}

// Text cells are formatted as plain text first, so "=..." is never read as a formula.
function put_(sh, at, tab, vals) {
  if (at > sh.getMaxRows()) sh.insertRowAfter(sh.getMaxRows());
  var range = sh.getRange(at, 1, 1, vals.length);
  range.setNumberFormats([TABS[tab].map(function (h) { return NUMS.indexOf(h) >= 0 ? '0.##' : '@'; })]);
  range.setValues([vals]);
}

function find_(tab, id) {
  var sh = sheet_(tab), last = sh.getLastRow();
  if (last < 2) return -1;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return -1;
}

function write_(tab, row) {
  var sh = sheet_(tab);
  var vals = TABS[tab].map(function (h) {
    var v = row[h];
    if (v === undefined || v === null || v === '') return '';
    return NUMS.indexOf(h) >= 0 ? Number(v) || 0 : String(v);
  });
  var at = find_(tab, String(row.id));
  put_(sh, at > 0 ? at : sh.getLastRow() + 1, tab, vals);
}

function read_(tab) {
  var sh = sheet_(tab), last = sh.getLastRow();
  if (last < 2) return [];
  var tz = Session.getScriptTimeZone();
  return sh.getRange(2, 1, last - 1, TABS[tab].length).getValues().filter(function (r) { return r[0]; }).map(function (r) {
    var o = {};
    TABS[tab].forEach(function (h, i) {
      var v = r[i];
      if (v instanceof Date) v = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
      o[h] = NUMS.indexOf(h) >= 0 ? Number(v) || 0 : String(v == null ? '' : v);
    });
    return o;
  });
}

/*
 * Drive inbox: files named lawn-*.json in the "JB Lawn Inbox" folder (top level of
 * My Drive) are imported the next time the app syncs, then moved to the trash.
 * It can only add or update clients, payments and expenses. It never deletes rows.
 */
var INBOX = 'JB Lawn Inbox';

// Run this once from the editor to approve the Drive permission.
function setupInbox() { importInbox_(); }

function importInbox_() {
  var folders = DriveApp.getRootFolder().getFoldersByName(INBOX);
  if (!folders.hasNext()) return;
  var folder = folders.next(), boss = folder.getOwner().getEmail(), files = folder.getFiles();
  while (files.hasNext()) {
    var f = files.next(), name = f.getName();
    if (!/^lawn-.*\.json$/.test(name) || f.getOwner().getEmail() !== boss) continue;
    try {
      JSON.parse(f.getBlob().getDataAsString()).ops.forEach(inboxOp_);
      f.setTrashed(true);
    } catch (err) {
      f.setName('error-' + name);
      log_('inbox', 'error', 'Log', name, { error: String(err) });
    }
  }
}

function inboxOp_(op) {
  var tab = op.tab, row = op.row || {};
  if (['Clients', 'Payments', 'Expenses'].indexOf(tab) < 0 || !row.id) throw new Error('Not allowed: ' + tab);
  if (tab === 'Payments' && row.client) { // a client name may be given instead of an id
    var match = read_('Clients').filter(function (c) { return c.name.toLowerCase() === String(row.client).toLowerCase(); });
    if (match.length !== 1) throw new Error('No single client named ' + row.client);
    row.clientId = match[0].id;
  }
  var old = find1_(tab, String(row.id)), out = {};
  TABS[tab].forEach(function (h) { out[h] = row[h] !== undefined ? row[h] : old ? old[h] : ''; });
  if (tab === 'Clients') {
    if (!out.name || !out.nextDate) throw new Error('A client needs a name and a next mow date');
    out.every = out.every || 1;
    out.active = out.active || 'yes';
  } else if (!(Number(out.amount) > 0) || !out.date) throw new Error('Needs an amount and a date');
  out.updatedAt = Date.now();
  write_(tab, out);
  log_('inbox', 'upsert', tab, out.id, out);
}
