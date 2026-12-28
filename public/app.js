/* famdash client. Plain JavaScript (no build step) so it also runs in older TV browsers. */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var sheet = document.getElementById('sheet');
  var params = new URLSearchParams(location.search);
  var TV = params.get('tv') === '1';
  var EINK = params.get('eink') === '1';
  if (TV) document.body.classList.add('tv');
  if (EINK) document.body.classList.add('eink');

  var DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var LONGDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // person is 'family' (the shared Family calendar), 'everyone' (all calendars) or a person's id.
  var state = { data: null, person: localStorage.getItem('famdash_person') || 'family', error: '' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function dowOf(ymd) { return new Date(ymd + 'T12:00:00Z').getUTCDay(); }
  function addDays(ymd, n) { var d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function fmtTime(iso, tz) {
    return new Date(iso).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).replace(':00', '');
  }
  function api(path, opts) {
    opts = opts || {};
    opts.credentials = 'same-origin';
    opts.headers = opts.headers || {};
    if (opts.body && typeof opts.body !== 'string' && !(opts.body instanceof Blob)) {
      opts.body = JSON.stringify(opts.body);
      opts.headers['content-type'] = 'application/json';
    }
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error(j.error || ('Error ' + r.status));
        return j;
      });
    });
  }
  function person(id) {
    var ps = state.data ? state.data.people : [];
    for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i];
    return null;
  }
  function avatar(p, cls) {
    if (!p) return '';
    if (p.photo) return '<img class="av ' + (cls || '') + '" src="/api/photo/' + encodeURIComponent(p.id) + '" alt="">';
    return '<span class="av c-' + esc(p.color) + ' ' + esc(p.color) + ' ' + (cls || '') + '">' + esc(p.avatar || p.name.charAt(0)) + '</span>';
  }
  function calPeople(calId) {
    var cals = state.data.calendars;
    for (var i = 0; i < cals.length; i++) if (cals[i].id === calId) return cals[i].people;
    return ['all'];
  }
  function eventColor(ev) {
    var ids = calPeople(ev.calendarId);
    if (ids.indexOf('all') >= 0 || ids.length !== 1) return 'black';
    var p = person(ids[0]);
    return p ? p.color : 'black';
  }
  function visibleForPerson(ev) {
    if (state.person === 'everyone') return true;
    var ids = calPeople(ev.calendarId);
    if (state.person === 'family') return ids.indexOf('all') >= 0;
    return ids.indexOf('all') >= 0 || ids.indexOf(state.person) >= 0;
  }

  /* ---------- dashboard ---------- */
  function renderDashboard() {
    var d = state.data;
    if (!d) return;
    var today = d.today;
    var dt = new Date(today + 'T12:00:00Z');
    var nowTime = new Date().toLocaleTimeString('en-US', { timeZone: d.tz, hour: 'numeric', minute: '2-digit' });
    var wxBy = {};
    (d.weather.days || []).forEach(function (w) { wxBy[w.date] = w; });

    var tabs = '<button class="tab' + (state.person === 'family' ? ' on' : '') + '" data-person="family"><span class="av c-black">⌂</span>Family</button>' +
      d.people.map(function (p) {
        return '<button class="tab' + (state.person === p.id ? ' on b-' + esc(p.color) : '') + '" data-person="' + esc(p.id) + '">' + avatar(p) + esc(p.name) + '</button>';
      }).join('') +
      '<button class="tab' + (state.person === 'everyone' ? ' on' : '') + '" data-person="everyone"><span class="av c-black">★</span>Everyone</button>';

    var now = d.weather.now ? '<div class="now">' + (d.weather.now.svg || '') + '<div>' + d.weather.now.temp + '°<small>' + esc(d.weather.place || '') + '</small></div></div>' : '';

    var warn = '';
    var unconnected = d.calendars.filter(function (c) { return !c.connected; });
    if (unconnected.length) warn += '<div class="warn">' + unconnected.map(function (c) { return esc(c.name); }).join(', ') + ' ' + (unconnected.length === 1 ? 'calendar isn\'t' : 'calendars aren\'t') + ' connected yet. <a href="/settings">Add the address in Settings</a>.</div>';
    (d.calendarErrors || []).forEach(function (e) { warn += '<div class="warn">Couldn\'t read the ' + esc(e.calendar) + ' calendar: ' + esc(e.error) + '</div>'; });
    if (d.weather.error) warn += '<div class="warn">Weather is unavailable right now.</div>';
    if (d.meals.error) warn += '<div class="warn">Couldn\'t reach the meal planner.</div>';

    var days = d.dates.map(function (date) {
      var evs = d.events.filter(function (e) { return e.startDate <= date && e.endDate >= date && visibleForPerson(e); })
        .sort(function (a, b) { return a.allDay === b.allDay ? (a.start < b.start ? -1 : 1) : (a.allDay ? -1 : 1); });
      var w = wxBy[date];
      var meal = d.meals.byDate ? d.meals.byDate[date] : null;
      var label = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : LONGDAY[dowOf(date)];
      return '<section class="day' + (date === today ? ' today' : '') + '">' +
        '<div class="dh"><div><div class="dn">' + label + '</div><div class="dd">' + DAY[dowOf(date)] + ' ' + Number(date.slice(8)) + '</div></div>' +
        (w ? '<div class="wx" title="' + esc(w.text) + '">' + (w.svg || '') + '<b>' + (w.high != null ? w.high + '°' : '') + '</b> ' + (w.low != null ? w.low + '°' : '') + '</div>' : '') + '</div>' +
        '<ul class="evs">' + (evs.map(function (e) {
          return '<li><button class="ev b-' + esc(eventColor(e)) + (e.allDay ? ' allday' : '') + '" data-ev="' + esc(e.id) + '">' +
            (e.allDay ? '' : '<span class="t">' + esc(fmtTime(e.start, d.tz)) + '</span>') + esc(e.title) + '</button></li>';
        }).join('') || '<li class="none">Nothing planned</li>') + '</ul>' +
        (meal ? '<button class="meal" data-meal="' + date + '"><span>Dinner</span>' + esc(meal.title) + '</button>'
          : '<div class="meal empty"><span>Dinner</span>No dinner planned</div>') +
        '</section>';
    }).join('');

    app.className = '';
    app.innerHTML = '<div class="wrap">' +
      '<div class="top"><div class="clock"><h1>' + LONGDAY[dt.getUTCDay()] + ', ' + MONTH[dt.getUTCMonth()] + ' ' + dt.getUTCDate() + '</h1><div class="time">' + esc(nowTime) + '</div></div>' + now + '</div>' +
      '<div class="tabs">' + tabs + '</div><div style="height:12px"></div>' + warn +
      '<div class="main"><div class="week">' + days + '</div><div class="side">' + choresPanel() + '</div></div>' +
      '<div class="foot"><a href="/chores">Edit chores</a><a href="/settings">Settings</a><span>Updated ' + esc(nowTime) + '</span></div>' +
      '</div>';
  }

  function choresPanel() {
    var d = state.data, today = d.today;
    var ids = d.choreDays[today] || [];
    var done = d.done[today] || {};
    var people = person(state.person) ? [person(state.person)] : d.people;
    var html = '<div class="panel"><h2>Today\'s chores <a href="/chores">Edit</a></h2>';
    var any = false;
    people.forEach(function (p) {
      if (!p) return;
      var list = d.chores.filter(function (c) { return ids.indexOf(c.id) >= 0 && c.people.indexOf(p.id) >= 0; });
      html += '<div class="who">' + avatar(p) + esc(p.name) + '</div>';
      if (!list.length) html += '<div class="none">Nothing today</div>';
      list.forEach(function (c) {
        any = true;
        var key = c.id + (c.people.length > 1 ? ':' + p.id : '');
        var isDone = !!done[key];
        html += '<button class="chore' + (isDone ? ' done' : '') + '" data-chore="' + esc(key) + '" data-date="' + today + '" data-by="' + esc(p.id) + '"><span class="box">' + (isDone ? '✓' : '') + '</span><span>' + esc(c.title) + '</span></button>';
      });
    });
    html += '</div>';
    if (person(state.person)) {
      var p = person(state.person);
      html += '<div class="panel"><h2>' + esc(p ? p.name : '') + '\'s week</h2>';
      d.dates.slice(1).forEach(function (date) {
        var list = d.chores.filter(function (c) { return (d.choreDays[date] || []).indexOf(c.id) >= 0 && c.people.indexOf(state.person) >= 0; });
        if (!list.length) return;
        html += '<div class="who">' + LONGDAY[dowOf(date)] + '</div>';
        list.forEach(function (c) {
          var key = c.id + (c.people.length > 1 ? ':' + state.person : '');
          var isDone = !!(d.done[date] || {})[key];
          html += '<button class="chore' + (isDone ? ' done' : '') + '" data-chore="' + esc(key) + '" data-date="' + date + '" data-by="' + esc(state.person) + '"><span class="box">' + (isDone ? '✓' : '') + '</span><span>' + esc(c.title) + '</span></button>';
        });
      });
      html += '</div>';
    }
    if (!d.chores.length) html += '<div class="panel"><div class="none">No chores yet. <a href="/chores">Add the first one</a>.</div></div>';
    return html;
  }

  function showEvent(id) {
    var d = state.data, ev = null;
    for (var i = 0; i < d.events.length; i++) if (d.events[i].id === id) ev = d.events[i];
    if (!ev) return;
    var cal = null;
    for (var j = 0; j < d.calendars.length; j++) if (d.calendars[j].id === ev.calendarId) cal = d.calendars[j];
    var when;
    var s = new Date(ev.start), e = new Date(ev.end);
    var dayFmt = { timeZone: d.tz, weekday: 'long', month: 'long', day: 'numeric' };
    if (ev.allDay) {
      when = s.toLocaleDateString('en-US', dayFmt) + (ev.endDate !== ev.startDate ? ' to ' + new Date(ev.endDate + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }) : '') + ', all day';
    } else {
      when = s.toLocaleDateString('en-US', dayFmt) + ', ' + fmtTime(ev.start, d.tz) + ' to ' + fmtTime(ev.end, d.tz);
    }
    openSheet('<h3>' + esc(ev.title) + '</h3><div class="meta">' + esc(when) + (cal ? '<br>' + esc(cal.name) + ' calendar' : '') + '</div>' +
      (ev.location ? '<p><b>Where:</b> ' + esc(ev.location) + '</p>' : '') +
      (ev.description ? '<p>' + esc(ev.description.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')) + '</p>' : ''));
  }

  function showMeal(date) {
    var m = state.data.meals.byDate[date];
    if (!m) return;
    openSheet('<h3>' + esc(m.title) + '</h3><div class="meta">Dinner, ' + LONGDAY[dowOf(date)] + (m.meta ? ' · ' + esc(m.meta) : '') + '</div>' +
      (m.desc ? '<p>' + esc(m.desc) + '</p>' : '') +
      (m.prep && m.prep.length ? '<p><b>Prep:</b>\n' + m.prep.map(esc).join('\n') + '</p>' : ''));
  }

  function openSheet(inner) {
    sheet.innerHTML = '<div class="card"><button class="close" data-close aria-label="Close">×</button>' + inner + '</div>';
    sheet.hidden = false;
  }
  sheet.addEventListener('click', function (e) {
    if (e.target === sheet || e.target.hasAttribute('data-close')) sheet.hidden = true;
  });

  app.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('button') : null;
    if (!t) return;
    if (t.hasAttribute('data-person')) {
      state.person = t.getAttribute('data-person');
      localStorage.setItem('famdash_person', state.person);
      renderDashboard();
    } else if (t.hasAttribute('data-ev')) {
      showEvent(t.getAttribute('data-ev'));
    } else if (t.hasAttribute('data-meal')) {
      showMeal(t.getAttribute('data-meal'));
    } else if (t.hasAttribute('data-chore')) {
      var id = t.getAttribute('data-chore'), date = t.getAttribute('data-date');
      var doneMap = state.data.done[date] = state.data.done[date] || {};
      var nowDone = !doneMap[id];
      if (nowDone) doneMap[id] = { by: t.getAttribute('data-by') }; else delete doneMap[id];
      renderDashboard();
      api('/api/done', { method: 'POST', body: { date: date, id: id, done: nowDone, by: t.getAttribute('data-by') } })
        .then(function (cur) { state.data.done[date] = cur; renderDashboard(); })
        .catch(function (err) { alert('That didn\'t save: ' + err.message); load(); });
    }
  });

  function load() {
    return api('/api/dashboard').then(function (d) {
      state.data = d;
      if (state.person !== 'family' && state.person !== 'everyone' && !person(state.person)) state.person = 'family';
      renderDashboard();
    }).catch(function (err) {
      if (!state.data) app.innerHTML = '<div class="page"><h1>famdash</h1><p>Couldn\'t load the dashboard: ' + esc(err.message) + '</p></div>';
    });
  }

  /* ---------- chores editor ---------- */
  var editing = null;
  function choresPage() {
    Promise.all([api('/api/settings'), api('/api/chores')]).then(function (r) {
      var cfg = r[0], chores = r[1];
      state.data = state.data || { people: cfg.people };
      state.data.people = cfg.people;
      drawChores(cfg.people, chores);
    }).catch(function (err) { app.innerHTML = '<div class="page">Couldn\'t load chores: ' + esc(err.message) + '</div>'; });
  }
  function whenText(c) {
    var days = (c.days || []).map(function (d) { return DAY[d]; }).join(', ');
    if (c.freq === 'daily') return 'Every day';
    if (c.freq === 'weekly') return (c.days || []).length === 7 ? 'Every day' : 'Every ' + days;
    if (c.freq === 'biweekly') return 'Every other ' + days;
    if (c.monthMode === 'nth') return ({ 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', '-1': 'Last' })[c.nth] + ' ' + LONGDAY[c.nthWeekday] + ' of each month';
    return 'Monthly on day ' + c.monthDay;
  }
  function drawChores(people, chores) {
    var html = '<div class="page"><a class="back" href="/">← Dashboard</a><h1>Chores</h1>' +
      '<button class="btn" id="add">Add a chore</button><div id="form"></div>';
    people.forEach(function (p) {
      var mine = chores.filter(function (c) { return c.people.indexOf(p.id) >= 0; });
      html += '<div class="who" style="margin-top:18px">' + avatar(p) + esc(p.name) + '</div>';
      if (!mine.length) html += '<div class="none">No chores yet</div>';
      mine.forEach(function (c) {
        html += '<div class="row"><div class="grow"><b>' + esc(c.title) + '</b><small>' + esc(whenText(c)) + (c.people.length > 1 ? ' · shared' : '') + '</small></div>' +
          '<button class="btn ghost" data-edit="' + esc(c.id) + '">Edit</button></div>';
      });
    });
    html += '</div>';
    app.className = '';
    app.innerHTML = html;
    document.getElementById('add').onclick = function () { editing = { people: [], freq: 'weekly', days: [], monthMode: 'date', monthDay: 1, nth: 1, nthWeekday: 6, start: todayStr() }; drawForm(people, chores); };
    app.querySelectorAll('[data-edit]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-edit');
        editing = JSON.parse(JSON.stringify(chores.filter(function (c) { return c.id === id; })[0]));
        drawForm(people, chores);
      };
    });
  }
  function todayStr() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  }
  function drawForm(people, chores) {
    var c = editing;
    var f = document.getElementById('form');
    var freqs = [['weekly', 'Weekly'], ['biweekly', 'Every other week'], ['monthly', 'Monthly']];
    var html = '<form class="edit" onsubmit="return false">' +
      '<label>Chore</label><input type="text" id="title" maxlength="80" placeholder="Take out the trash" value="' + esc(c.title || '') + '">' +
      '<label>Who</label><div class="pills">' + people.map(function (p) {
        return '<button type="button" class="pill' + (c.people.indexOf(p.id) >= 0 ? ' on' : '') + '" data-who="' + esc(p.id) + '">' + esc(p.name) + '</button>';
      }).join('') + '</div>' +
      '<label>Repeats</label><div class="pills">' + freqs.map(function (x) {
        return '<button type="button" class="pill' + (c.freq === x[0] ? ' on' : '') + '" data-freq="' + x[0] + '">' + x[1] + '</button>';
      }).join('') + '</div>';
    if (c.freq !== 'monthly') {
      html += '<label>On these days</label><div class="pills">' + DAY.map(function (d, i) {
        return '<button type="button" class="pill' + (c.days.indexOf(i) >= 0 ? ' on' : '') + '" data-day="' + i + '">' + d + '</button>';
      }).join('') + '</div>';
    }
    if (c.freq === 'biweekly') {
      html += '<label>Starting the week of</label><input type="date" id="start" value="' + esc(c.start || todayStr()) + '"><div class="hint">It shows up that week, skips the next, and so on.</div>';
    }
    if (c.freq === 'monthly') {
      html += '<label>On</label><div class="pills"><button type="button" class="pill' + (c.monthMode !== 'nth' ? ' on' : '') + '" data-mm="date">A date</button><button type="button" class="pill' + (c.monthMode === 'nth' ? ' on' : '') + '" data-mm="nth">A weekday</button></div>';
      if (c.monthMode === 'nth') {
        html += '<div style="display:flex;gap:8px;margin-top:8px"><select id="nth">' + [[1, 'First'], [2, 'Second'], [3, 'Third'], [4, 'Fourth'], [-1, 'Last']].map(function (o) {
          return '<option value="' + o[0] + '"' + (Number(c.nth) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select><select id="nthWeekday">' + LONGDAY.map(function (d, i) {
          return '<option value="' + i + '"' + (Number(c.nthWeekday) === i ? ' selected' : '') + '>' + d + '</option>';
        }).join('') + '</select></div>';
      } else {
        html += '<input type="number" id="monthDay" min="1" max="31" value="' + esc(c.monthDay || 1) + '" style="margin-top:8px"><div class="hint">Day 31 falls on the last day of shorter months.</div>';
      }
    }
    html += '<div class="actions"><button class="btn" id="save">Save</button><button class="btn ghost" id="cancel">Cancel</button>' +
      (c.id ? '<button class="btn danger" id="del">Delete</button>' : '') + '</div></form>';
    f.innerHTML = html;
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var title = document.getElementById('title');
    function keep() { c.title = title.value; }
    f.querySelectorAll('[data-who]').forEach(function (b) { b.onclick = function () { keep(); var id = b.getAttribute('data-who'); var i = c.people.indexOf(id); if (i >= 0) c.people.splice(i, 1); else c.people.push(id); drawForm(people, chores); }; });
    f.querySelectorAll('[data-freq]').forEach(function (b) { b.onclick = function () { keep(); c.freq = b.getAttribute('data-freq'); drawForm(people, chores); }; });
    f.querySelectorAll('[data-day]').forEach(function (b) { b.onclick = function () { keep(); var n = Number(b.getAttribute('data-day')); var i = c.days.indexOf(n); if (i >= 0) c.days.splice(i, 1); else c.days.push(n); drawForm(people, chores); }; });
    f.querySelectorAll('[data-mm]').forEach(function (b) { b.onclick = function () { keep(); c.monthMode = b.getAttribute('data-mm'); drawForm(people, chores); }; });
    document.getElementById('cancel').onclick = function () { f.innerHTML = ''; editing = null; };
    document.getElementById('save').onclick = function () {
      keep();
      var s = document.getElementById('start'); if (s) c.start = s.value;
      var md = document.getElementById('monthDay'); if (md) c.monthDay = Number(md.value);
      var n = document.getElementById('nth'); if (n) c.nth = Number(n.value);
      var nw = document.getElementById('nthWeekday'); if (nw) c.nthWeekday = Number(nw.value);
      api('/api/chores', { method: 'POST', body: c }).then(choresPage).catch(function (err) { alert(err.message); });
    };
    var del = document.getElementById('del');
    if (del) del.onclick = function () {
      if (!confirm('Delete "' + c.title + '"?')) return;
      api('/api/chores/' + encodeURIComponent(c.id), { method: 'DELETE' }).then(choresPage);
    };
  }

  /* ---------- settings ---------- */
  var COLORS = ['blue', 'red', 'green', 'yellow', 'orange', 'purple', 'black'];
  function settingsPage() {
    api('/api/settings').then(function (cfg) { drawSettings(cfg); })
      .catch(function (err) { app.innerHTML = '<div class="page">Couldn\'t load settings: ' + esc(err.message) + '</div>'; });
  }
  function drawSettings(cfg) {
    var html = '<div class="page"><a class="back" href="/">← Dashboard</a><h1>Settings</h1><form class="edit" onsubmit="return false"><h2 style="margin:0">Family</h2>';
    cfg.people.forEach(function (p, i) {
      html += '<div class="row" style="box-shadow:none;padding:8px 0">' + avatar(p) +
        '<input type="text" data-pname="' + i + '" value="' + esc(p.name) + '" style="flex:1">' +
        '<select data-pcolor="' + i + '" style="width:auto">' + COLORS.map(function (c) { return '<option' + (p.color === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>' +
        '<label class="btn ghost" style="margin:0;font-weight:600">Photo<input type="file" accept="image/*" data-photo="' + esc(p.id) + '" hidden></label></div>';
    });
    html += '<h2 style="margin:20px 0 0">Calendars</h2><div class="hint">In Google Calendar on a computer, open Settings, pick the calendar, and copy <b>Secret address in iCal format</b> from the Integrate calendar section. Paste it here. The address stays on the server and never shows on screens.</div>';
    cfg.calendars.forEach(function (c, i) {
      html += '<label>' + esc(c.name) + ' ' + (c.connected ? '<span style="color:var(--green)">connected</span>' : '<span style="color:var(--red)">not connected</span>') + '</label>' +
        '<input type="url" data-curl="' + i + '" placeholder="' + (c.connected ? 'Paste a new address to replace it' : 'https://calendar.google.com/calendar/ical/…/basic.ics') + '">' +
        '<div class="pills" style="margin-top:6px"><span class="hint" style="margin:0 6px 0 0">Shows for</span>' +
        '<button type="button" class="pill' + (c.people.indexOf('all') >= 0 ? ' on' : '') + '" data-cp="' + i + ':all">Everyone</button>' +
        cfg.people.map(function (p) { return '<button type="button" class="pill' + (c.people.indexOf(p.id) >= 0 ? ' on' : '') + '" data-cp="' + i + ':' + esc(p.id) + '">' + esc(p.name) + '</button>'; }).join('') + '</div>';
    });
    html += '<div class="actions"><button class="btn" id="save">Save settings</button></div></form>' +
      '<div class="panel"><h2>Other screens</h2><div class="hint">Add <b>?tv=1</b> to the address for a TV (it rotates through each person), or <b>?eink=1</b> for a plain black and white look. The e-ink frame uses <b>/frame.png</b>, and <b>/frame.png?p=</b> plus a person\'s id shows one person (' + cfg.people.map(function (p) { return esc(p.id); }).join(', ') + ').</div></div></div>';
    app.className = '';
    app.innerHTML = html;
    app.querySelectorAll('[data-cp]').forEach(function (b) {
      b.onclick = function () {
        var parts = b.getAttribute('data-cp').split(':'), c = cfg.calendars[Number(parts[0])], id = parts[1];
        if (id === 'all') c.people = ['all'];
        else {
          c.people = c.people.filter(function (x) { return x !== 'all'; });
          var i = c.people.indexOf(id); if (i >= 0) c.people.splice(i, 1); else c.people.push(id);
          if (!c.people.length) c.people = ['all'];
        }
        readInputs(cfg); drawSettings(cfg);
      };
    });
    app.querySelectorAll('[data-photo]').forEach(function (inp) {
      inp.onchange = function () {
        var file = inp.files[0]; if (!file) return;
        shrink(file, 400).then(function (blob) {
          return api('/api/photo/' + encodeURIComponent(inp.getAttribute('data-photo')), { method: 'PUT', body: blob, headers: { 'content-type': 'image/jpeg' } });
        }).then(function (next) { readInputs(cfg); next.calendars = cfg.calendars; drawSettings(next); })
          .catch(function (err) { alert(err.message); });
      };
    });
    document.getElementById('save').onclick = function () {
      readInputs(cfg);
      api('/api/settings', { method: 'POST', body: cfg }).then(function (next) { drawSettings(next); alert('Saved'); })
        .catch(function (err) { alert(err.message); });
    };
  }
  function readInputs(cfg) {
    app.querySelectorAll('[data-pname]').forEach(function (i) { cfg.people[Number(i.getAttribute('data-pname'))].name = i.value; });
    app.querySelectorAll('[data-pcolor]').forEach(function (i) { cfg.people[Number(i.getAttribute('data-pcolor'))].color = i.value; });
    app.querySelectorAll('[data-curl]').forEach(function (i) { if (i.value.trim()) cfg.calendars[Number(i.getAttribute('data-curl'))].url = i.value.trim(); });
  }
  function shrink(file, size) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var s = Math.min(img.width, img.height), cv = document.createElement('canvas');
        cv.width = cv.height = size;
        cv.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
        cv.toBlob(function (b) { b ? resolve(b) : reject(new Error('Couldn\'t read that picture')); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { reject(new Error('Couldn\'t read that picture')); };
      img.src = URL.createObjectURL(file);
    });
  }

  /* ---------- start ---------- */
  if (location.pathname === '/chores') choresPage();
  else if (location.pathname === '/settings') settingsPage();
  else {
    load();
    setInterval(load, 5 * 60 * 1000);
    setInterval(function () { if (state.data && sheet.hidden) renderDashboard(); }, 60 * 1000);
    if (TV) {
      setInterval(function () {
        if (!state.data || !sheet.hidden) return;
        var ids = ['family'].concat(state.data.people.map(function (p) { return p.id; }), ['everyone']);
        state.person = ids[(ids.indexOf(state.person) + 1) % ids.length];
        renderDashboard();
      }, 45 * 1000);
    }
  }
})();
