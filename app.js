/* Junk Bros Lawn Care FL. Local-first: saved on the phone, synced to a Google Sheet. */
(function () {
  'use strict';
  var K = 'jblawn.v1';
  var S = { clients: [], visits: [], payments: [], expenses: [], queue: [], cfg: { url: '', key: '' }, role: '' };
  try { Object.assign(S, JSON.parse(localStorage.getItem(K)) || {}); } catch (e) { /* start fresh */ }
  var view = 'route', open = null, busy = false, retry = null;

  var $ = function (s) { return document.querySelector(s); };
  function el(t, p) { var e = Object.assign(document.createElement(t), p || {}); e.append.apply(e, [].slice.call(arguments, 2)); return e; }
  function n(v) { return Number(v) || 0; }
  function money(v) { return (v < -0.004 ? '-$' : '$') + Math.abs(v).toFixed(2); }
  function today() { var d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
  function uid() { return window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function save() { try { localStorage.setItem(K, JSON.stringify(S)); } catch (e) { banner('This browser is not letting the app save on this phone.'); } }
  function banner(t) { $('#banner').textContent = t || ''; $('#banner').hidden = !t; }
  function status(t, kind) { $('#sync').textContent = t; $('#sync').className = 'sync ' + (kind || ''); }
  function owner() { return S.role !== 'crew' && S.role !== 'manager'; }
  function addDays(d, days) { var p = String(d).split('-'); return new Date(Date.UTC(+p[0], p[1] - 1, +p[2] + days)).toISOString().slice(0, 10); }
  function nice(d) { if (!d) return ''; var p = d.split('-'); return new Date(+p[0], p[1] - 1, +p[2]).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }
  function due(c) { return c.movedTo || c.nextDate; }
  function client(id) { return S.clients.find(function (c) { return c.id === id; }); }
  function month() { return today().slice(0, 7); }
  function sum(a, f) { return a.reduce(function (t, x) { return t + f(x); }, 0); }
  function active() { return S.clients.filter(function (c) { return c.active !== 'no'; }); }
  function paidFor(c, m) { return sum(S.payments.filter(function (p) { return p.clientId === c.id && p.month === m; }), function (p) { return n(p.amount); }); }
  function mowsIn(c, m) { return S.visits.filter(function (v) { return v.clientId === c.id && v.result === 'mowed' && v.date.indexOf(m) === 0; }).length; }
  function monthName(m) { var p = m.split('-'); return new Date(+p[0], p[1] - 1, 1).toLocaleDateString('en-US', { month: 'long' }); }
  function lastMonth() { return addDays(month() + '-01', -1).slice(0, 7); }
  // A month is due once its mows are all done, or once it is over. Months with no mows are never billed.
  function dueMonths(c) {
    var seen = {};
    S.visits.forEach(function (v) { if (v.clientId === c.id && v.result === 'mowed') seen[v.date.slice(0, 7)] = true; });
    return Object.keys(seen).sort().filter(function (m) {
      return (m < month() || mowsIn(c, m) >= (n(c.every) === 2 || n(c.every) === 13 ? 2 : 4)) && n(c.price) - paidFor(c, m) > 0.004;
    });
  }
  function owes(c) { return sum(dueMonths(c), function (m) { return n(c.price) - paidFor(c, m); }); }

  /* ---------- sync ---------- */
  function listFor(t) { return S[t.toLowerCase()]; }
  function applyLocal(o) {
    if (o.op === 'visit') {
      var v = o.row, c = client(v.clientId);
      if (S.visits.some(function (x) { return x.id === v.id; }) || !c || c.nextDate !== v.due) return;
      if (v.result === 'rain') c.movedTo = v.movedTo;
      else {
        var twice = Number(c.every) === 13, step = twice ? 7 : 7 * (Number(c.every) || 1), next = addDays(c.nextDate, step);
        // 13 = 1st and 3rd week of the month; weekly skips a 5th week.
        while (next <= v.date || (twice ? [1, 3].indexOf(Math.ceil(+next.slice(8) / 7)) < 0 : step === 7 && +next.slice(8) > 28)) next = addDays(next, step);
        c.nextDate = next; c.movedTo = '';
      }
      S.visits.push(Object.assign({}, v));
      return;
    }
    var list = listFor(o.tab), id = o.op === 'delete' ? o.id : o.row.id;
    var i = list.findIndex(function (r) { return r.id === id; });
    if (o.op === 'delete') { if (i >= 0) list.splice(i, 1); }
    else if (i >= 0) list[i] = Object.assign({}, o.row); else list.push(Object.assign({}, o.row));
  }
  function change(o) { applyLocal(o); S.queue.push(o); save(); render(); sync(); }
  function put(t, row) { change({ op: 'upsert', tab: t, row: row }); }
  function drop(t, id) { change({ op: 'delete', tab: t, id: id }); }
  function sync() {
    if (!S.cfg.url || !S.cfg.key) { status('Local only'); return; }
    if (busy) return;
    busy = true; clearTimeout(retry);
    var sent = S.queue.slice();
    status(sent.length ? 'Saving…' : 'Syncing…', 'wait');
    fetch(S.cfg.url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow',
      body: JSON.stringify({ key: S.cfg.key, action: sent.length ? 'apply' : 'list', ops: sent })
    }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      if (!j.ok) { var e = new Error(j.error); e.fatal = true; throw e; }
      S.queue = S.queue.filter(function (q) { return sent.indexOf(q) < 0; });
      S.role = j.role;
      banner(j.refused ? j.refused + ' change(s) were not allowed with this key and were undone.' : '');
      // Wipe guard: an empty sheet never silently replaces records held on this phone.
      if (j.role === 'owner' && !j.clients.length && S.clients.length && !sent.length && !S.queue.length) {
        $('#push').hidden = false; status('Sheet is empty', 'bad'); save(); render(); return;
      }
      $('#push').hidden = true;
      S.clients = j.clients; S.visits = j.visits; S.payments = j.payments; S.expenses = j.expenses;
      S.queue.forEach(applyLocal);
      save(); if (!open) render();
      status(S.queue.length ? 'Saving…' : 'Synced', S.queue.length ? 'wait' : 'ok');
      if (S.queue.length) retry = setTimeout(sync, 0);
    }).catch(function (e) {
      if (e.fatal) { banner('Sheet error: ' + e.message); status('Sheet error', 'bad'); }
      else { status(S.queue.length ? S.queue.length + ' waiting' : 'Offline', 'wait'); retry = setTimeout(sync, 30000); }
    }).then(function () { busy = false; });
  }

  /* ---------- screens ---------- */
  function field(label, name, type, val, req) {
    var i = el('input', { name: name, type: type, value: val == null ? '' : val, required: !!req });
    if (type === 'number') { i.step = '0.01'; i.min = '0'; i.inputMode = 'decimal'; }
    return el('label', {}, label, i);
  }
  function data(f) { return Object.fromEntries(new FormData(f)); }
  function button(text, fn, cls) { return el('button', { type: 'button', textContent: text, onclick: fn, className: cls || '' }); }
  function form(body, label, onSave) {
    var f = el('form', {}, body, el('div', { className: 'row' }, el('button', { className: 'p', textContent: label }),
      button('Cancel', function () { open = null; render(); })));
    f.onsubmit = function (e) { e.preventDefault(); var d = data(f); open = null; onSave(d); };
    return f;
  }
  function select(label, name, opts, val) {
    var s = el('select', { name: name });
    opts.forEach(function (o) { s.append(el('option', { value: o[0], textContent: o[1] })); });
    if (val != null && val !== '') s.value = String(val);
    return el('label', {}, label, s);
  }
  function show(mode, id) { return function () { open = { mode: mode, id: id }; render(); }; }
  function is(mode, id) { return open && open.mode === mode && open.id === id; }
  function head(title, pill, kind) { return el('div', { className: 'top' }, el('strong', { textContent: title }), el('span', { className: 'pill ' + (kind || ''), textContent: pill })); }
  function empty(t) { return el('div', { className: 'card mut', textContent: t }); }
  function remover(t, id) { var b = button('Remove', function () { if (b.textContent === 'Remove') b.textContent = 'Tap again to remove'; else drop(t, id); }); return b; }

  function routeCard(c) {
    var d = due(c), late = d < today();
    var box = el('div', { className: 'card' + (late ? ' late' : '') }, head(c.name, late ? 'Late · ' + nice(d) : d === today() ? 'Today' : nice(d), late ? 'bad' : d === today() ? 'ok' : ''));
    if (c.address) box.append(el('div', {}, el('a', { textContent: c.address, target: '_blank', rel: 'noopener', href: 'https://maps.google.com/?q=' + encodeURIComponent(c.address) })));
    if (c.notes) box.append(el('div', { className: 'mut note', textContent: c.notes }));
    if (c.movedTo) box.append(el('div', { className: 'mut', textContent: 'Moved for rain from ' + nice(c.nextDate) }));
    function visit(result, extra) { change({ op: 'visit', row: Object.assign({ id: uid(), clientId: c.id, date: today(), due: c.nextDate, result: result, movedTo: '' }, extra) }); }
    if (is('rain', c.id)) box.append(form(field('Move to', 'movedTo', 'date', addDays(today(), 1), true), 'Move mow', function (x) { visit('rain', x); }));
    else if (is('mow', c.id)) box.append(form(field('Day it was mowed', 'date', 'date', today(), true), 'Confirm mowed', function (x) { visit('mowed', x); }));
    else box.append(el('div', { className: 'row' }, button('Mowed', show('mow', c.id), 'p'), button('Rained out', show('rain', c.id))));
    return box;
  }
  function routeView() {
    var week = addDays(today(), 6);
    var list = active().slice().sort(function (a, b) { return String(due(a)).localeCompare(String(due(b))) || a.name.localeCompare(b.name); });
    var now = list.filter(function (c) { return due(c) <= week; }), later = list.filter(function (c) { return due(c) > week; });
    var out = [el('h2', { textContent: 'Next 7 days' })].concat(now.length ? now.map(routeCard) : [empty(list.length ? 'All caught up.' : 'No clients on the route yet.')]);
    if (later.length) out.push(el('h2', { textContent: 'Coming up' }));
    return out.concat(later.map(routeCard));
  }

  function clientFields(c) {
    return el('div', {}, field('Name', 'name', 'text', c.name, true), field('Address', 'address', 'text', c.address),
      el('div', { className: 'grid' }, owner() ? field('Price per month', 'price', 'number', c.price, true) : el('span', { hidden: true }),
        select('How often', 'every', [['1', 'Every week'], ['13', '1st & 3rd week'], ['2', 'Every 2 weeks']], c.every),
        field('Next mow', 'nextDate', 'date', c.nextDate, true),
        select('Status', 'active', [['yes', 'Active'], ['no', 'Paused']], c.active)),
      field('Gate code, yard notes', 'notes', 'text', c.notes));
  }
  function clientsView() {
    var out = [];
    if (is('client', 'new')) out.push(el('div', { className: 'card' }, form(clientFields({}), 'Add client', function (d) { put('Clients', Object.assign({ id: uid(), movedTo: '' }, d)); })));
    else out.push(el('div', { className: 'row' }, button('+ Add client', show('client', 'new'), 'p')), el('h2', { textContent: 'Clients' }));
    S.clients.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (c) {
      var mows = S.visits.filter(function (v) { return v.clientId === c.id && v.result === 'mowed' && v.date.indexOf(month()) === 0; }).length;
      var box = el('div', { className: 'card' }, !owner() ? head(c.name, c.active === 'no' ? 'Paused' : 'Active') : n(c.price) ? head(c.name, money(n(c.price)) + '/mo') : head(c.name, 'Set price', 'bad'),
        el('div', { className: 'mut', textContent: (c.active === 'no' ? 'Paused' : (n(c.every) === 13 ? '1st & 3rd week' : n(c.every) === 2 ? 'Every 2 weeks' : 'Every week') + ' · next ' + nice(due(c))) + ' · ' + mows + ' mowed this month' }));
      if (is('client', c.id)) box.append(form(clientFields(c), 'Save changes', function (d) {
        var cur = client(c.id) || c;
        put('Clients', Object.assign({}, cur, d, { movedTo: d.nextDate === cur.nextDate ? cur.movedTo : '' }));
      }));
      else box.append(el('div', { className: 'row' }, button('Edit', show('client', c.id))));
      out.push(box);
    });
    return out;
  }

  function stat(label, value) { return el('div', { className: 'card stat' }, el('div', { className: 'mut', textContent: label }), el('div', { className: 'num', textContent: value })); }
  function moneyView() {
    var m = month(), inM = function (x) { return String(x.date).indexOf(m) === 0; };
    var got = sum(S.payments.filter(inM), function (p) { return n(p.amount); }), spent = sum(S.expenses.filter(inM), function (p) { return n(p.amount); });
    var owed = sum(S.clients, owes);
    var label = monthName(m);
    var out = [el('div', { className: 'grid', style: 'margin-bottom:10px' }, stat('Collected in ' + label, money(got)), stat('Due now', money(owed)), stat('Expenses', money(spent)), stat('Net', money(got - spent)))];
    S.clients.filter(function (c) { return c.active !== 'no' || owes(c) > 0; }).forEach(function (c) {
      var left = owes(c), done = mowsIn(c, m);
      out.push(el('div', { className: 'card' }, head(c.name, left > 0 ? 'Owes ' + money(left) : 'Nothing due', left > 0 ? 'bad' : 'ok'),
        el('div', { className: 'mut', textContent: (left > 0 ? 'For ' + dueMonths(c).map(monthName).join(', ') + ' · ' : '') + done + ' mowed in ' + label + (paidFor(c, m) >= n(c.price) && n(c.price) ? ' · paid' : '') })));
    });
    var oldest = [].concat.apply([], S.clients.map(dueMonths)).sort()[0];
    if (S.clients.length) {
      if (is('pay', 'new')) out.push(el('div', { className: 'card' }, form(el('div', {}, select('Client', 'clientId', S.clients.map(function (c) { return [c.id, c.name]; })),
        el('div', { className: 'grid' }, field('Amount', 'amount', 'number', '', true), field('Date paid', 'date', 'date', today(), true),
          field('For which month\'s work', 'month', 'month', oldest || lastMonth(), true), select('Method', 'method', [['Zelle', 'Zelle'], ['Cash', 'Cash'], ['Square', 'Square'], ['Check', 'Check'], ['Other', 'Other']]))),
        'Save payment', function (d) { put('Payments', Object.assign({ id: uid(), note: '' }, d)); })));
      else out.push(el('div', { className: 'row' }, button('+ Record payment', show('pay', 'new'), 'p')));
    }
    if (is('exp', 'new')) out.push(el('div', { className: 'card' }, form(el('div', { className: 'grid' }, select('What for', 'category', [['Gas', 'Gas'], ['Mower repair', 'Mower repair'], ['Supplies', 'Supplies'], ['Other', 'Other']]),
      field('Amount', 'amount', 'number', '', true), field('Date', 'date', 'date', today(), true), field('Note', 'note', 'text')), 'Save expense', function (d) { put('Expenses', Object.assign({ id: uid() }, d)); })));
    else out.push(el('div', { className: 'row' }, button('+ Add expense', show('exp', 'new'))));
    var hist = S.payments.map(function (p) { var c = client(p.clientId); return { t: 'Payments', id: p.id, date: p.date, text: (c ? c.name : 'Client') + ' paid ' + money(n(p.amount)) + ' for ' + p.month }; })
      .concat(S.expenses.map(function (x) { return { t: 'Expenses', id: x.id, date: x.date, text: x.category + ' ' + money(n(x.amount)) + (x.note ? ' · ' + x.note : '') }; }))
      .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 30);
    if (hist.length) out.push(el('h2', { textContent: 'Recent' }));
    hist.forEach(function (h) { out.push(el('div', { className: 'card' }, el('div', { textContent: nice(h.date) + ' · ' + h.text }), el('div', { className: 'row' }, remover(h.t, h.id)))); });
    return out;
  }

  function render() {
    var crew = S.role === 'crew';
    if (crew || (view === 'money' && !owner())) view = 'route';
    $('#nav').hidden = crew;
    $('#nav').replaceChildren.apply($('#nav'), [['route', 'Route'], ['clients', 'Clients']].concat(owner() ? [['money', 'Money']] : []).map(function (t) {
      return button(t[1], function () { view = t[0]; open = null; render(); }, t[0] === view ? 'p' : '');
    }));
    var v = view === 'clients' ? clientsView() : view === 'money' ? moneyView() : routeView();
    $('#view').replaceChildren.apply($('#view'), v);
  }

  $('#gear').onclick = function () { $('#settings').hidden = !$('#settings').hidden; $('#url').value = S.cfg.url; $('#key').value = S.cfg.key; };
  $('#connect').onclick = function () { S.cfg = { url: $('#url').value.trim(), key: $('#key').value.trim() }; S.role = ''; banner(''); save(); $('#settings').hidden = true; sync(); };
  $('#push').onclick = function () {
    ['Clients', 'Payments', 'Expenses'].forEach(function (t) { listFor(t).forEach(function (r) { S.queue.push({ op: 'upsert', tab: t, row: r }); }); });
    $('#push').hidden = true; save(); sync();
  };
  window.addEventListener('online', sync);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });
  render(); sync();
  if (!S.cfg.url) $('#settings').hidden = false;
})();
