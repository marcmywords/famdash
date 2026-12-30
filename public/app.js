/* famdash client. Plain JavaScript (no build step) so it also runs in older TV browsers. */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var sheet = document.getElementById('sheet');
  var params = new URLSearchParams(location.search);
  var TV = params.get('tv') === '1';
  var EINK = params.get('eink') === '1';
  var DEMO = params.get('demo') === '1'; // sample chores and streaks, nothing saved
  // saver=1: a Windows screensaver (Lively Wallpaper and the like). Straight into photo mode,
  // no cursor, and taps don't close it, since the screensaver app closes itself on input.
  var SAVER = params.get('saver') === '1';
  // still=1: the full dashboard as a still picture for a colour e-ink frame that refreshes every
  // so often. Nothing that changes by the minute (no clock, no now-line), no buttons, no motion.
  var STILL = params.get('still') === '1';
  // The background drifts gently while the page loads, then settles once something is drawn.
  (function () {
    var el = document.getElementById('app');
    if (!el || !window.MutationObserver) { document.documentElement.classList.remove('booting'); return; }
    var mo = new MutationObserver(function () {
      if (!el.classList.contains('loading')) { document.documentElement.classList.remove('booting'); mo.disconnect(); }
    });
    mo.observe(el, { attributes: true, attributeFilter: ['class'] });
    setTimeout(function () { document.documentElement.classList.remove('booting'); mo.disconnect(); }, 20000);
  })();
  var STILL_EVENTS = 4, STILL_CHORES = 4; // the most a day column, or a person's chores, shows on the frame
  // What the frame shows: 'photo' (the big photo), 'full' (a small photo, more room for the week
  // and chores) or 'person'. Siri sets it; ?view= and ?p= on the address override it for previews.
  // A person's view uses the full layout too, with their own streak and the bonus jobs they can pick up.
  function stillFull() { return STILL && (state.view === 'full' || state.view === 'person'); }
  function stillPhotoHtml() {
    var d = state.data;
    if (!(d.photos && d.photos.album)) return '';
    return '<div class="still-photo' + (stillFull() ? ' small' : '') + '" id="stillPhoto"><img class="sp-back" alt=""><img class="sp-img" alt=""><div class="sp-date">' +
      esc(new Date().toLocaleDateString('en-US', { timeZone: d.tz, weekday: 'long', month: 'long', day: 'numeric' })) + '</div></div>';
  }
  if (STILL) document.body.classList.add('still');
  if (SAVER) document.body.classList.add('saver');
  // Opened from the Home Screen icon: the page runs up under the status bar.
  if (window.navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)) document.body.classList.add('standalone');
  if (TV) document.body.classList.add('tv');
  if (EINK) document.body.classList.add('eink');

  var DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var LONGDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // person is 'family' (the shared Family calendar), 'everyone' (all calendars) or a person's id.
  var state = { data: null, person: (STILL ? params.get('p') : localStorage.getItem('famdash_person')) || 'family', error: '' };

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
    return '<span class="av pc-' + esc(p.color) + ' ' + (cls || '') + '">' + esc(p.avatar || p.name.charAt(0)) + '</span>';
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
  var MOBILE = window.matchMedia ? window.matchMedia('(max-width: 900px)') : { matches: false };
  if (MOBILE.addEventListener) MOBILE.addEventListener('change', function () { renderDashboard(); });

  function localMinutes(iso, tz) {
    var parts = new Date(iso).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':');
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  function timeRange(e, tz) {
    var s = fmtTime(e.start, tz), en = fmtTime(e.end, tz);
    var sp = s.slice(-2) === en.slice(-2) ? s.slice(0, -3) : s;
    return sp + ' – ' + en;
  }
  // Google Calendar's own event colours, so a calendar here can match its colour there.
  var GCOLORS = [['Tomato', '#d50000'], ['Flamingo', '#e67c73'], ['Tangerine', '#f4511e'], ['Banana', '#f6bf26'], ['Sage', '#33b679'], ['Basil', '#0b8043'],
    ['Peacock', '#039be5'], ['Blueberry', '#3f51b5'], ['Lavender', '#7986cb'], ['Grape', '#8e24aa'], ['Graphite', '#616161'], ['Cocoa', '#795548']];
  var PERSON_HEX = { blue: '#4a90e2', red: '#ec6a9a', green: '#36b5a8', yellow: '#f2b705', orange: '#f28c38', purple: '#a26ad8', black: '#ffffff' };
  function calColor(ev) {
    var c = (state.data.calendars || []).find(function (x) { return x.id === ev.calendarId; });
    if (c && c.color) return c.color;
    var ps = personsFor(ev);
    return ps.length === 1 ? PERSON_HEX[ps[0].color] || '#ffffff' : '#ffffff';
  }
  // The same line icons as photo mode, tinted by the weather on light backgrounds.
  function wxIcon(w) {
    return '<span class="wi wi-' + esc(w.icon || 'cloud') + '">' + (w.line || w.svg || '') + '</span>';
  }
  function personsFor(ev) {
    var ids = calPeople(ev.calendarId);
    if (ids.indexOf('all') >= 0) return [];
    return ids.map(person).filter(Boolean);
  }
  function eventDots(ev) {
    return personsFor(ev).map(function (p) {
      return '<i class="dot pc-' + esc(p.color) + '">' + esc(p.avatar || p.name.charAt(0)) + '</i>';
    }).join('');
  }
  // A chore for several people is one shared job unless it's set to "each does their own".
  function isShared(c) { return c.people.length > 1 && !c.each; }
  function doneKey(c, pid) { return c.people.length > 1 && c.each ? c.id + ':' + pid : c.id; }
  function doneEntry(map, c, pid) {
    if (!map) return null;
    if (map[doneKey(c, pid)]) return map[doneKey(c, pid)];
    if (isShared(c)) for (var k in map) if (k.indexOf(c.id + ':') === 0) return map[k];
    return null;
  }
  function choreStats(pid) {
    var d = state.data, today = d.today, ids = d.choreDays[today] || [], done = d.done[today] || {};
    var list = d.chores.filter(function (c) { return ids.indexOf(c.id) >= 0 && c.people.indexOf(pid) >= 0; });
    var n = list.filter(function (c) { return doneEntry(done, c, pid); }).length;
    return { total: list.length, done: n };
  }
  // Lays out overlapping timed events side by side.
  function layoutDay(items) {
    items.sort(function (a, b) { return a.s - b.s || b.e - a.e; });
    var cluster = [], clusterEnd = -1, out = [];
    function flush() {
      var cols = [];
      cluster.forEach(function (it) {
        for (var c = 0; c < cols.length; c++) if (cols[c] <= it.s) break;
        cols[c] = it.e; it.col = c;
      });
      cluster.forEach(function (it) { it.cols = cols.length; out.push(it); });
      cluster = [];
    }
    items.forEach(function (it) {
      if (cluster.length && it.s >= clusterEnd) { flush(); clusterEnd = -1; }
      cluster.push(it); clusterEnd = Math.max(clusterEnd, it.e);
    });
    if (cluster.length) flush();
    return out;
  }

  // How many day columns fit at a readable width beside the chores panel (desktop layout).
  var MIN_DAY = 180;
  function weekCols() {
    if (STILL && window.innerHeight > window.innerWidth) return 7;
    var calW = window.innerWidth - 44 - 300 - 16 - 52;
    return Math.max(3, Math.min(7, Math.floor(calW / (STILL ? 150 : MIN_DAY))));
  }
  // Photo mode's strip runs the full width, so it fits a few more.
  function stripCols() {
    var w = window.innerWidth - Math.min(128, Math.max(48, window.innerWidth * 0.08));
    return Math.max(3, Math.min(7, Math.floor(w / 170)));
  }
  var CHEV_L = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var CHEV_R = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var colsT = null;
  window.addEventListener('resize', function () {
    clearTimeout(colsT);
    colsT = setTimeout(function () {
      if (photo.on) { if (stripCols() !== state.stripShown) drawPhotoInfo(); }
      else if (!MOBILE.matches && state.data && weekCols() !== state.colsShown) renderDashboard();
    }, 150);
  });
  function renderDashboard() {
    var d = state.data;
    if (!d) return;
    var today = d.today, tz = d.tz;
    var nowTime = new Date().toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
    var wxBy = {};
    (d.weather.days || []).forEach(function (w) { wxBy[w.date] = w; });

    var HOUSE = '<svg viewBox="0 0 256 256" width="24" height="24" aria-hidden="true" fill="currentColor"><path d="M224,120v96a8,8,0,0,1-8,8H160a8,8,0,0,1-8-8V164a4,4,0,0,0-4-4H108a4,4,0,0,0-4,4v52a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V120a16,16,0,0,1,4.69-11.31l80-80a16,16,0,0,1,22.62,0l80,80A16,16,0,0,1,224,120Z"/></svg>'; // Phosphor house-fill, MIT
    var GROUP = '<svg viewBox="0 0 256 256" width="26" height="26" aria-hidden="true" fill="currentColor"><path d="M230.4,219.19A8,8,0,0,1,224,232H32a8,8,0,0,1-6.4-12.8A67.88,67.88,0,0,1,53,197.51a40,40,0,1,1,53.93,0,67.42,67.42,0,0,1,21,14.29,67.42,67.42,0,0,1,21-14.29,40,40,0,1,1,53.93,0A67.85,67.85,0,0,1,230.4,219.19ZM27.2,126.4a8,8,0,0,0,11.2-1.6,52,52,0,0,1,83.2,0,8,8,0,0,0,12.8,0,52,52,0,0,1,83.2,0,8,8,0,0,0,12.8-9.61A67.85,67.85,0,0,0,203,93.51a40,40,0,1,0-53.93,0,67.42,67.42,0,0,0-21,14.29,67.42,67.42,0,0,0-21-14.29,40,40,0,1,0-53.93,0A67.88,67.88,0,0,0,25.6,115.2,8,8,0,0,0,27.2,126.4Z"/></svg>'; // Phosphor users-four-fill, MIT
    var who = '<button class="who-circle' + (state.person === 'family' ? ' on' : '') + '" data-person="family" aria-label="Family calendar" title="Family">' + HOUSE + '</button>' +
      '<button class="who-circle' + (state.person === 'everyone' ? ' on' : '') + '" data-person="everyone" aria-label="Everyone" title="Everyone">' + GROUP + '</button>' +
      d.people.map(function (p) {
        var st = choreStats(p.id);
        var pct = st.total ? Math.round(st.done / st.total * 100) : 0;
        return '<button class="who-card pc-' + esc(p.color) + (state.person === p.id ? ' on' : '') + '" data-person="' + esc(p.id) + '" aria-label="' + esc(p.name) + '" title="' + esc(p.name) + '">' + avatar(p) +
          '<span class="wc"><span class="wl"><span class="wn">' + esc(p.name) + '</span>' + streakChip(p.id, 15) + '<span class="wcount">' + (st.total ? st.done + '/' + st.total : '') + '</span></span>' +
          '<span class="bar' + (st.total && st.done === st.total ? ' full' : '') + '"><span style="width:' + pct + '%"></span></span></span>' +
          (streakOf(p.id).count ? '<span class="sbadge' + (streakOf(p.id).lit ? ' on' : '') + '">' + streakOf(p.id).count + '</span>' : '') + '</button>';
      }).join('');

    var now = d.weather.now ? '<div class="now">' + wxIcon(d.weather.now) + '<b>' + d.weather.now.temp + '°</b><small>' + esc(d.weather.now.text) + '</small></div>' : '';

    var warn = '';
    var unconnected = d.calendars.filter(function (c) { return !c.connected; });
    if (unconnected.length) warn += '<div class="warn">' + unconnected.map(function (c) { return esc(c.name); }).join(', ') + ' ' + (unconnected.length === 1 ? 'calendar isn\'t' : 'calendars aren\'t') + ' connected yet. <a href="/settings">Add it in Settings</a>.</div>';
    (d.calendarErrors || []).forEach(function (e) { warn += '<div class="warn">Couldn\'t read the ' + esc(e.calendar) + ' calendar: ' + esc(e.error) + '</div>'; });
    if (d.weather.error) warn += '<div class="warn">Weather is unavailable right now.</div>';
    if (d.meals.error) warn += '<div class="warn">Couldn\'t reach the meal planner.</div>';

    // events per day, split into all-day and timed
    var perDay = {}, minH = 7, maxH = 21;
    d.dates.forEach(function (date) {
      var evs = d.events.filter(function (e) { return e.startDate <= date && e.endDate >= date && visibleForPerson(e); });
      var allDay = [], timed = [];
      evs.forEach(function (e) {
        if (e.allDay) { allDay.push(e); return; }
        var s = e.startDate < date ? 0 : localMinutes(e.start, tz);
        var en = e.endDate > date ? 1440 : localMinutes(e.end, tz);
        if (en <= s) en = s + 30;
        timed.push({ ev: e, s: s, e: en });
        minH = Math.min(minH, Math.floor(s / 60));
        maxH = Math.max(maxH, Math.ceil(en / 60));
      });
      perDay[date] = { allDay: allDay, timed: layoutDay(timed) };
    });
    minH = Math.max(0, minH); maxH = Math.min(24, maxH);
    var span = (maxH - minH) * 60;

    function dayHead(date) {
      var w = wxBy[date];
      var n = Number(date.slice(8));
      return '<div class="dh"><div class="dname">' + (date === today ? '<span class="num today-num">' + n + '</span>' : '<span class="num">' + n + '</span>') + '<span class="dday">' + DAY[dowOf(date)] + '</span></div>' +
        (w ? '<div class="wx" title="' + esc(w.text) + '">' + wxIcon(w) + '<span><b>' + (w.high != null ? w.high + '°' : '') + '</b> ' + (w.low != null ? w.low + '°' : '') + '</span></div>' : '') + '</div>';
    }
    function mealPill(date) {
      var meal = d.meals.byDate ? d.meals.byDate[date] : null;
      return meal ? '<button class="meal" data-meal="' + date + '"><span class="mi">🍴</span><span class="mt">' + esc(meal.title) + '</span></button>'
        : '<div class="meal empty"><span class="mi">🍴</span><span class="mt">No dinner planned</span></div>';
    }
    function allDayPills(date, asList) {
      var out = perDay[date].allDay.map(function (e) {
        var ps = personsFor(e), c = ps.length === 1 ? ps[0].color : 'black';
        return '<button class="adp pc-' + esc(c) + '" data-ev="' + esc(e.id) + '">' + esc(e.title) + eventDots(e) + '</button>';
      });
      return asList ? out : out.join('');
    }
    function evBlock(it, mode) {
      var e = it.ev, ps = personsFor(e), c = ps.length === 1 ? ps[0].color : 'black';
      var style = mode === 'grid'
        ? ' style="top:' + ((it.s - minH * 60) / span * 100).toFixed(2) + '%;height:calc(' + ((it.e - it.s) / span * 100).toFixed(2) + '% - 3px);left:calc(' + (it.col / it.cols * 100).toFixed(2) + '% + 2px);width:calc(' + (100 / it.cols).toFixed(2) + '% - 4px)"'
        : '';
      return '<button class="evb pc-' + esc(c) + ((it.e - it.s) < 50 && mode === 'grid' ? ' short' : '') + '" data-ev="' + esc(e.id) + '"' + style + '>' +
        '<span class="et">' + esc(e.title) + '</span><span class="etm">' + esc(timeRange(e, tz)) + '</span><span class="dots">' + eventDots(e) + '</span></button>';
    }

    var board;
    if (STILL) {
      // The frame: one clean column per day, events listed in order with their own times.
      // The full view has room for two weeks, one above the other.
      var nS = weekCols(), weeksS = stillFull() && d.dates.length >= nS * 2 ? 2 : 1;
      board = '<div class="cal still-cal">' + [0, 1].slice(0, weeksS).map(function (wk) {
        return '<div class="still-week" style="grid-template-columns:repeat(' + nS + ',minmax(0,1fr))">' + d.dates.slice(wk * nS, wk * nS + nS).map(function (date) {
        // At most four things a day, so a busy day can't push the photo off the frame; past
        // that, three and a "+N more" line.
        var pd = perDay[date], items = allDayPills(date, true).concat(pd.timed.map(function (it) { return evBlock(it, 'list'); }));
        var capE = stillFull() ? 5 : STILL_EVENTS;
        if (items.length > capE) items = items.slice(0, capE - 1).concat('<div class="smore">+' + (items.length - capE + 1) + ' more</div>');
        // Next week isn't meal planned until the weekend, so its empty dinner slots stay blank.
        var meal = wk && !(d.meals.byDate || {})[date] ? '' : mealPill(date);
        return '<div class="sday' + (date === today ? ' today' : '') + '">' + dayHead(date) + meal + items.join('') + '</div>';
        }).join('') + '</div>';
      }).join('') + '</div>';
    } else if (MOBILE.matches) {
      board = '<div class="agenda">' + d.dates.map(function (date) {
        var pd = perDay[date];
        return '<section class="aday' + (date === today ? ' today' : '') + '">' + dayHead(date) + mealPill(date) + allDayPills(date) +
          (pd.timed.map(function (it) { return evBlock(it, 'list'); }).join('') || (pd.allDay.length ? '' : '<div class="none">Nothing planned</div>')) +
          '</section>';
      }).join('') + '</div>';
    } else {
      var hours = '';
      for (var h = minH + 1; h < maxH; h++) {
        hours += '<div class="hr" style="top:' + (((h - minH) * 60) / span * 100).toFixed(2) + '%"><span>' + (h % 12 || 12) + (h < 12 ? ' am' : ' pm') + '</span></div>';
      }
      var nowLine = '';
      var nowMin = localMinutes(new Date().toISOString(), tz);
      if (!STILL && nowMin > minH * 60 && nowMin < maxH * 60) nowLine = '<div class="nowline" style="top:' + ((nowMin - minH * 60) / span * 100).toFixed(2) + '%"></div>';
      // Only as many days as stay readable at this width, with arrows (or a swipe) to move along.
      var nShow = weekCols(), off = Math.max(0, Math.min(d.dates.length - nShow, state.dayOff || 0));
      state.dayOff = off; state.colsShown = nShow;
      var shown = d.dates.slice(off, off + nShow), gridCols = ' style="grid-template-columns:52px repeat(' + nShow + ',minmax(0,1fr))"';
      var nav = nShow < d.dates.length && !STILL ? '<div class="gut weeknav"><button data-wk="-1" aria-label="Earlier days"' + (off ? '' : ' disabled') + '>' + CHEV_L + '</button><button data-wk="1" aria-label="Later days"' + (off + nShow < d.dates.length ? '' : ' disabled') + '>' + CHEV_R + '</button></div>' : '<div class="gut"></div>';
      board = '<div class="cal">' +
        '<div class="cal-head"' + gridCols + '>' + nav + shown.map(function (date) {
          return '<div class="col-head' + (date === today ? ' today' : '') + '">' + dayHead(date) + mealPill(date) + '<div class="adps">' + allDayPills(date) + '</div></div>';
        }).join('') + '</div>' +
        '<div class="cal-body"' + gridCols + '><div class="gut">' + hours + '</div><div class="lines">' + hours + '</div>' + shown.map(function (date) {
          return '<div class="col' + (date === today ? ' today' : '') + '">' + (date === today ? nowLine : '') + perDay[date].timed.map(function (it) { return evBlock(it, 'grid'); }).join('') + '</div>';
        }).join('') + '</div></div>';
    }

    app.className = '';
    if (STILL) {
      document.body.classList.toggle('portrait', window.innerHeight > window.innerWidth);
      document.body.classList.toggle('full', stillFull());
      document.body.classList.toggle('solo', !!person(state.person));
    }
    app.innerHTML = '<div class="wrap">' +
      (STILL && !stillFull() ? stillPhotoHtml() : '') +
      '<header class="top">' + (stillFull()
        // The frame's full view: whose view is showing, as the family, everyone and avatar buttons.
        ? '<nav class="whoav">' + who.split('<button class="who-card')[0] + d.people.map(function (p) {
            return '<span class="who-av pc-' + esc(p.color) + (state.person === p.id ? ' on' : '') + '" title="' + esc(p.name) + '">' + avatar(p) + '</span>';
          }).join('') + '</nav>'
        : '') + '<div class="title"><h1>' + esc(d.familyName || 'Our Family') + '</h1>' + (STILL
        ? '<span class="time stilldate">' + esc(new Date().toLocaleDateString('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' })) + '</span>'
        : '<span class="time">' + esc(nowTime) + '</span>') + '</div>' + tripChip() + now +
      '<button class="gear photos-btn" data-photos aria-label="Photo mode" title="Photo mode">' + PHOTO_ICON + '</button>' +
      '<a class="gear settings-btn" href="/settings" aria-label="Settings">' + GEAR_ICON + '</a></header>' +
      '<nav class="whobar">' + who + '</nav>' + warn +
      // The frame's full view: under the header, a small photo, the family streak and the month's race.
      (stillFull() ? '<div class="still-top">' + stillPhotoHtml() + (person(state.person) ? streakHero(person(state.person)) : familyHero()) + (d.chores.some(function (c) { return c.freq !== 'bonus'; }) ? leaderboard() : '') + '</div>' : '') +
      '<div class="main' + (person(state.person) ? ' person-view' : '') + '">' + board + '<aside class="side">' + (person(state.person) ? '' : photoSlot()) + choresPanel() + (person(state.person) ? photoSlot() : '') + '</aside></div>' +
      '</div>';
    playIntro();
    mountPhotoCard();
    if (STILL) { mountStillPhoto(); fitStillLeft(); fitStillWeek(); }
    else { markStuck(); startFlameBurst(); }
  }
  // Portrait frame: the hourly strip shows only when the left column still ends no lower than
  // the chores beside it; the weather card then stretches to meet the chores' bottom edge.
  // Coming up shows only the days that fit whole; a later day that would be cut off is dropped.
  function fitStillWeek() {
    var box = app.querySelector('.sweek');
    if (!box) return;
    var days = box.querySelectorAll('.swday');
    for (var i = days.length - 1; i > 0 && box.scrollHeight > box.clientHeight + 1; i--) days[i].remove();
  }
  function fitStillLeft() {
    var left = app.querySelector('.still-left'), chores = left && left.parentNode.querySelector(':scope>.panel');
    if (!left || !chores || !document.body.classList.contains('portrait')) return;
    left.style.alignSelf = chores.style.alignSelf = 'flex-start';
    var box = left.querySelector('.hrs');
    if (box && left.offsetHeight > chores.offsetHeight + 1) box.remove();
    left.style.alignSelf = chores.style.alignSelf = '';
  }
  // First paint of a page: things rise a little and fade in, once per load. Never on the TV,
  // the e-ink frames or the screensaver, which need the settled frame.
  var introDone = false;
  function playIntro() {
    if (introDone) return;
    introDone = true;
    if (TV || EINK || SAVER || STILL) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    app.classList.add('intro');
    setTimeout(function () { app.classList.remove('intro'); }, 1400);
  }

  function iconSvg(name, map) {
    var d = (map || (state.data && state.data.icons) || {})[name];
    return d ? '<svg viewBox="0 0 256 256" aria-hidden="true" fill="currentColor"><path d="' + d + '"/></svg>' : '';
  }
  var SHARED_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5"/><circle cx="16.5" cy="9" r="2.4"/><path d="M16 14c2.4 0 4 1.7 4.5 4.3"/></svg>';
  function choreButton(c, pid, date, doneMap) {
    var key = doneKey(c, pid);
    var entry = doneEntry(doneMap, c, pid), isDone = !!entry;
    var p = person(pid), shared = isShared(c);
    // On a shared job, show who checked it off when it was someone else.
    var who = shared && isDone && entry.by && entry.by !== pid ? person(entry.by) : null;
    var tail = who ? '<span class="cby" title="' + esc(who.name) + ' did it">' + avatar(who) + '</span>' : (shared && !isDone ? '<span class="cshared" title="Shared: one check counts for everyone">' + SHARED_ICON + '</span>' : '');
    return '<button class="chore pc-' + esc(p ? p.color : 'black') + (isDone ? ' done' : '') + (isDone && state.justChecked === key + '@' + date ? ' pop' : '') + '" data-chore="' + esc(key) + '" data-date="' + date + '" data-by="' + esc(pid) + '"><span class="box">' + (isDone ? '✓' : '') + '</span><span class="ci">' + iconSvg(c.iconName) + '</span><span class="ct">' + esc(c.title) + '</span>' + tail + '</button>';
  }

  function choresPanel() {
    var d = state.data, today = d.today;
    var ids = d.choreDays[today] || [];
    var done = d.done[today] || {};
    var people = person(state.person) ? [person(state.person)] : d.people;
    var hero = person(state.person) ? streakHero(person(state.person)) : familyHero();
    var html = hero;
    if (STILL) html = '';
    var solo = person(state.person);
    html += '<div class="panel"><h2>' + (STILL && solo ? esc(solo.name) + '\'s chores' : 'Today\'s chores') + ' <a href="/chores">Edit</a>' + (STILL ? stillStreak() : '') + '</h2>';
    people.forEach(function (p) {
      if (!p) return;
      var list = d.chores.filter(function (c) { return ids.indexOf(c.id) >= 0 && c.people.indexOf(p.id) >= 0; });
      var stp = choreStats(p.id), more = '';
      var capC = stillFull() ? 6 : person(state.person) ? 8 : STILL_CHORES;
      if (STILL && list.length > capC) {
        // On the frame: what's still to do comes first, then "+N more" past the fourth.
        list = list.filter(function (c) { return !doneEntry(done, c, p.id); }).concat(list.filter(function (c) { return doneEntry(done, c, p.id); }));
        more = '<div class="smore">+' + (list.length - capC + 1) + ' more</div>';
        list = list.slice(0, capC - 1);
      }
      html += '<div class="cgroup pc-' + esc(p.color) + '"><div class="cwho">' + avatar(p) + '<span class="cname">' + esc(p.name) + '</span>' + streakChip(p.id, 18) + (STILL && stp.total ? '<span class="ccount">' + stp.done + '/' + stp.total + '</span>' : '') + '</div>' +
        (stp.total ? '<div class="hbar thin' + (stp.done === stp.total ? ' full' : '') + '"><span style="width:' + Math.round(stp.done / stp.total * 100) + '%"></span></div>' : '');
      if (!list.length) html += '<div class="none">Nothing today</div>';
      list.forEach(function (c) { html += choreButton(c, p.id, today, done); });
      html += more + '</div>';
    });
    var addFor = person(state.person) ? '&p=' + encodeURIComponent(state.person) : '';
    html += '<a class="addchore" href="/chores?add=1' + addFor + '"><span>+</span> Add a chore</a>';
    html += '</div>';
    if (STILL) return html + (stillFull() ? (person(state.person) ? bonusPanel() + stillWeek(person(state.person)) : '') : stillLeft()); // the frame: today's chores, then the trip and the weather (the full view has them on top)
    if (person(state.person)) {
      var p = person(state.person);
      var week = '';
      d.dates.slice(1).forEach(function (date) {
        var list = d.chores.filter(function (c) { return (d.choreDays[date] || []).indexOf(c.id) >= 0 && c.people.indexOf(state.person) >= 0; });
        if (!list.length) return;
        week += '<div class="cwho small">' + LONGDAY[dowOf(date)] + '</div>';
        list.forEach(function (c) { week += choreButton(c, state.person, date, d.done[date] || {}); });
      });
      if (week) html += '<div class="panel"><h2>' + esc(p.name) + '\'s week</h2>' + week + '</div>';
    }
    if (!d.chores.length) html += '<div class="panel"><div class="none">No chores yet. <a href="/chores">Add the first one</a>.</div></div>';
    html += bonusPanel();
    if (d.chores.some(function (c) { return c.freq !== 'bonus'; })) html += leaderboard();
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
    openSheet('<h3>' + esc(ev.title) + '</h3><div class="meta">' + esc(when) + (cal ? '<br>' + esc(cal.name) + (cal.hidden ? '' : ' calendar') : '') + '</div>' +
      (ev.location ? '<p><b>Where:</b> ' + esc(ev.location) + '</p>' : '') +
      (ev.description ? '<p>' + esc(ev.description.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')) + '</p>' : '') +
      (ev.voice ? '<div class="actions"><button class="btn danger" data-delev="' + esc(ev.id) + '">Delete event</button></div>' : ''));
    var del = sheet.querySelector('[data-delev]');
    if (del) del.onclick = function () {
      if (!confirm('Delete "' + ev.title + '"?')) return;
      api('/api/events/' + encodeURIComponent(ev.id), { method: 'DELETE' }).then(function () { sheet.hidden = true; load(); });
    };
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
    if (t.hasAttribute('data-wk')) {
      state.dayOff = (state.dayOff || 0) + Number(t.getAttribute('data-wk')) * weekCols();
      renderDashboard();
    } else if (t.hasAttribute('data-person')) {
      state.person = t.getAttribute('data-person');
      localStorage.setItem('famdash_person', state.person);
      renderDashboard();
    } else if (t.hasAttribute('data-bonus')) {
      claimBonus(t.getAttribute('data-bonus'));
    } else if (t.hasAttribute('data-bundo')) {
      if (DEMO) { var bid = t.getAttribute('data-bundo'); state.data.bonusToday = state.data.bonusToday.filter(function (e) { return e.id !== bid; }); renderDashboard(); return; }
      t.disabled = true;
      api('/api/bonus/' + encodeURIComponent(t.getAttribute('data-bundo')), { method: 'DELETE' }).then(load, function () { t.disabled = false; });
    } else if (t.hasAttribute('data-photos')) {
      startPhotos(true);
    } else if (t.hasAttribute('data-ev')) {
      showEvent(t.getAttribute('data-ev'));
    } else if (t.hasAttribute('data-meal')) {
      showMeal(t.getAttribute('data-meal'));
    } else if (t.hasAttribute('data-chore')) {
      var id = t.getAttribute('data-chore'), date = t.getAttribute('data-date');
      var doneMap = state.data.done[date] = state.data.done[date] || {};
      var by = t.getAttribute('data-by');
      var nowDone = !doneMap[id];
      if (nowDone && id.indexOf(':') < 0) for (var k0 in doneMap) if (k0.indexOf(id + ':') === 0) nowDone = false;
      var wasFinished = date === state.data.today && streakOf(by).finished;
      var famWas = familyStreak().finished;
      if (nowDone) doneMap[id] = { by: by }; else { delete doneMap[id]; if (id.indexOf(':') < 0) for (var k1 in doneMap) if (k1.indexOf(id + ':') === 0) delete doneMap[k1]; }
      state.justChecked = nowDone ? id + '@' + date : null;
      if (nowDone && date === state.data.today && !wasFinished && streakOf(by).finished) {
        state.celebrate = { pid: person(state.person) ? by : (!famWas && familyStreak().finished ? '_family' : by) };
        setTimeout(function () { state.celebrate = null; }, 2200);
        haptic.finish();
      } else if (nowDone) haptic.check();
      renderDashboard();
      setTimeout(function () { state.justChecked = null; }, 800);
      if (DEMO) return;
      api('/api/done', { method: 'POST', body: { date: date, id: id, done: nowDone, by: by } })
        .then(function (cur) {
          var mine = Object.keys(state.data.done[date] || {}).sort().join(), theirs = Object.keys(cur).sort().join();
          state.data.done[date] = cur;
          if (mine !== theirs) renderDashboard();
        })
        .catch(function (err) { alert('That didn\'t save: ' + err.message); load(); });
    }
  });

  // Haptics. Android uses the Vibration API. iPhone Safari has no such API, but since iOS 18
  // flipping a switch-style checkbox gives a light tap, so a hidden one is flipped for each beat.
  var haptic = (function () {
    function iosTap() {
      // A fresh switch each time, put in <head> where it can't show, flipped through its label
      // and removed again.
      var lbl = document.createElement('label'), box = document.createElement('input');
      box.type = 'checkbox'; box.setAttribute('switch', '');
      lbl.setAttribute('aria-hidden', 'true'); lbl.style.display = 'none';
      lbl.appendChild(box); document.head.appendChild(lbl);
      lbl.click();
      document.head.removeChild(lbl);
    }
    var canVibrate = typeof navigator.vibrate === 'function';
    // beats: [ms from now, strength 1-3]; vib: the matching Android pattern
    function play(beats, vib) {
      if (canVibrate) { try { navigator.vibrate(vib); } catch (e) {} return; }
      beats.forEach(function (b) {
        for (var i = 0; i < b[1]; i++) {
          if (b[0] + i * 28 === 0) iosTap(); else setTimeout(iosTap, b[0] + i * 28);
        }
      });
    }
    return {
      // a single crisp tick when a chore is checked
      check: function () { play([[0, 1]], 14); },
      // the last chore of the day: three quick build-up taps, then a heavy burst timed with
      // the flame's swell (it peaks about halfway through its 0.9s pop), then an echo
      finish: function () { play([[0, 1], [140, 1], [310, 3], [520, 1]], [12, 128, 14, 156, 70, 140, 22]); }
    };
  })();

  // A sideways swipe on the week moves it along when not every day fits.
  var swipe = null;
  app.addEventListener('touchstart', function (e) {
    var cal = e.target.closest && e.target.closest('.cal');
    swipe = cal && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  app.addEventListener('touchend', function (e) {
    if (!swipe || !state.data || MOBILE.matches) return;
    var t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5 || weekCols() >= state.data.dates.length) return;
    state.dayOff = (state.dayOff || 0) + (dx < 0 ? 1 : -1) * weekCols();
    renderDashboard();
  }, { passive: true });
  // ?crops=1: a check sheet of every album photo, with the people band found and whether it
  // fills a 21:9, 16:9 or portrait screen, or shows whole over a blur.
  function cropSheet() {
    app.className = '';
    app.innerHTML = '<div class="page"><h1>Photo crops</h1><div class="cropgrid">Loading…</div></div>';
    api('/api/photos').then(function (r) {
      var list = r.photos || [], grid = app.querySelector('.cropgrid');
      grid.innerHTML = '';
      list.forEach(function (p, i) {
        findFocus(p).then(function (f) {
          var a = p.w / p.h, row = document.createElement('div');
          row.className = 'croprow';
          var marks = [['21:9', 21 / 9], ['16:9', 16 / 9], ['9:16', 9 / 16]].map(function (s2) {
            return '<span class="' + (cropFits(p, f, s2[1]) ? 'ok' : 'blur') + '">' + s2[0] + ' ' + (cropFits(p, f, s2[1]) ? 'crop' : 'whole') + '</span>';
          }).join('');
          row.innerHTML = '<div class="cthumb" style="aspect-ratio:' + a.toFixed(3) + '"><img src="' + esc(p.u) + '=w240" alt="">' +
            (f.by ? '<i style="top:' + (f.by[0] * 100).toFixed(1) + '%;height:' + ((f.by[1] - f.by[0]) * 100).toFixed(1) + '%"></i>' : '') +
            (f.top != null ? '<u style="top:' + (f.top * 100).toFixed(1) + '%"></u>' : '') + '</div>' +
            '<div><b>' + (i + 1) + '</b> ' + (a < 1 ? 'tall' : 'wide') + (f.by ? ' · people band ' + Math.round((f.by[1] - f.by[0]) * 100) + '% of height' : ' · no people found') + '<div class="cmarks">' + marks + '</div>' +
            '<div class="cprevs"><div class="cprev" style="aspect-ratio:21/9"><img alt=""></div><div class="cprev" style="aspect-ratio:16/9"><img alt=""></div></div></div>';
          grid.appendChild(row);
          // What the screen would show, with the blurred strip marked along the bottom.
          [21 / 9, 16 / 9].forEach(function (sa, n) {
            var im = row.querySelectorAll('.cprev img')[n];
            im.src = p.u + '=w900';
            if (cropFits(p, f, sa)) placeCrop(im, p, f, 0.34); else im.classList.add('fit');
          });
        });
      });
    });
  }
  function load() {
    if (params.get('crops') === '1') { cropSheet(); return Promise.resolve(); }
    return api('/api/dashboard' + (STILL ? '?days=14' : '')).then(function (d) {
      if (DEMO) demoData(d);
      if (STILL && params.get('stress') === '1') stressData(d);
      state.data = d;
      if (STILL) {
        var disp = d.display || {}, pinned = params.get('view') || params.get('p');
        state.view = params.get('view') || (params.get('p') ? 'person' : disp.view || 'photo');
        if (!params.get('p')) state.person = !params.get('view') && disp.view === 'person' && disp.person ? disp.person : 'family';
        // Follow Siri's changes: look again every minute unless the address pins a view.
        if (!pinned && !state.following) { state.following = true; setInterval(load, 60000); }
      }
      if (state.person !== 'family' && state.person !== 'everyone' && !person(state.person)) state.person = 'family';
      renderDashboard();
    }).catch(function (err) {
      if (!state.data) app.innerHTML = '<div class="page"><h1>famdash</h1><p>Couldn\'t load the dashboard: ' + esc(err.message) + '</p></div>';
    });
  }

  /* ---------- streaks ---------- */
  // An original layered flame: outer tongue in the person's colour, a lighter middle, a warm core.
  // Our own flame: one bold rounded shape with a warm core. Flat fills, no gradients.
  // The flame: the two-tipped icon, outline and core. When the day's last chore is celebrated the
  // drama comes from around it (squash and explode, smoke burst, heat shockwave), not its shape.
  var FL_OUTER = 'M18.5 2.5C22.8 7.6 28.0 13.4 28.0 21.6C28.0 28.7 22.7 33.5 16.0 33.5C9.3 33.5 4.0 28.7 4.0 21.9C4.0 17.3 6.0 13.7 8.8 11.3C9.1 14.3 10.2 16.2 12.1 17.0C11.9 11.4 14.2 6.4 18.5 2.5Z';
  var FL_CORE = 'M16.0 17.6C18.7 20.6 21.0 23.0 21.0 26.4C21.0 29.3 18.8 31.4 16.0 31.4C13.2 31.4 11.0 29.3 11.0 26.4C11.0 23.0 13.3 20.6 16.0 17.6Z';
  function flameSvg(size, lit, cel) {
    return '<svg class="flame' + (lit ? ' lit' : '') + '" viewBox="0 0 32 36" width="' + size + '" height="' + Math.round(size * 1.125) + '" aria-hidden="true">' +
      '<g class="fo"><path class="fo1" stroke-linejoin="round" stroke-width="2.4" d="' + FL_OUTER + '"/>' +
      '<g class="fi"><path class="fi1" d="' + FL_CORE + '"/></g></g>' +
      (lit ? '<g class="fsps"><circle class="fsp s1" cx="11.5" cy="13" r="1.7"/><circle class="fsp s2" cx="20.5" cy="11" r="1.4"/><circle class="fsp s3" cx="16" cy="7" r="1.2"/><circle class="fsp s4" cx="13.5" cy="9" r="1"/></g>' : '') + '</svg>';
  }
  // Starts the drawn burst on a freshly rendered celebrating flame: the outline 0.12s in, as the
  // flame ignites, and each tongue tip that breaks off at its own moment.
  // A quick cel-drawn smoke burst behind the flame: 7 frames, one beat each, from the flash out to
  // the last thinning puffs. Only drawn for the celebration.
  var SMOKE = '<svg class="smoke" viewBox="0 0 86 89" aria-hidden="true">' + '<g class="sf" style="--d:0.20s"><polygon points="72.4,65.1 54.1,65.8 61.7,79.9 47.1,70.5 42.2,85.5 38.2,70.3 23.1,79.1 31.6,65.3 13.3,63.8 30.3,57.8 17.4,46.7 34.9,51.4 33.5,35.8 43.3,49.0 54.0,36.3 51.6,51.7 69.4,47.8 55.9,58.4" fill="#ffe7a1"/><circle cx="43" cy="60" r="12" fill="#fff6dc"/></g><g class="sf" style="--d:0.27s"><polygon points="62.3,69.0 50.3,67.0 51.0,77.4 43.3,69.3 36.0,77.7 36.1,67.3 24.2,69.7 32.2,61.8 21.3,57.2 33.3,55.5 28.5,46.0 39.0,51.3 42.5,41.3 46.5,51.1 56.7,45.4 52.4,55.1 64.6,56.3 53.9,61.4" fill="#ffe7a1" opacity=".75"/><g><circle cx="64.1" cy="51.4" r="9.7" fill="#dcbca2"/><circle cx="62.3" cy="55.7" r="7.6" fill="#dcbca2"/><circle cx="57.9" cy="59.6" r="7.2" fill="#dcbca2"/><circle cx="51.6" cy="62.4" r="8.5" fill="#dcbca2"/><circle cx="43.7" cy="63.1" r="7.1" fill="#dcbca2"/><circle cx="36.2" cy="62.3" r="7.6" fill="#dcbca2"/><circle cx="29.8" cy="59.8" r="8.4" fill="#dcbca2"/><circle cx="25.2" cy="55.6" r="6.9" fill="#dcbca2"/><circle cx="23.9" cy="51.2" r="8.1" fill="#dcbca2"/><circle cx="25.5" cy="42.9" r="9.2" fill="#dcbca2"/><circle cx="29.7" cy="35.6" r="8.0" fill="#dcbca2"/><circle cx="36.4" cy="31.1" r="9.8" fill="#dcbca2"/><circle cx="43.9" cy="29.2" r="8.6" fill="#dcbca2"/><circle cx="51.6" cy="30.9" r="8.4" fill="#dcbca2"/><circle cx="58.2" cy="35.9" r="9.9" fill="#dcbca2"/><circle cx="62.3" cy="42.7" r="8.1" fill="#dcbca2"/><circle cx="64.1" cy="51.4" r="8.8" fill="#efd9c6"/><circle cx="62.3" cy="55.7" r="6.7" fill="#efd9c6"/><circle cx="57.9" cy="59.6" r="6.3" fill="#efd9c6"/><circle cx="51.6" cy="62.4" r="7.6" fill="#efd9c6"/><circle cx="43.7" cy="63.1" r="6.2" fill="#efd9c6"/><circle cx="36.2" cy="62.3" r="6.7" fill="#efd9c6"/><circle cx="29.8" cy="59.8" r="7.5" fill="#efd9c6"/><circle cx="25.2" cy="55.6" r="6.0" fill="#efd9c6"/><circle cx="23.9" cy="51.2" r="7.2" fill="#efd9c6"/><circle cx="25.5" cy="42.9" r="8.3" fill="#efd9c6"/><circle cx="29.7" cy="35.6" r="7.1" fill="#efd9c6"/><circle cx="36.4" cy="31.1" r="8.9" fill="#efd9c6"/><circle cx="43.9" cy="29.2" r="7.7" fill="#efd9c6"/><circle cx="51.6" cy="30.9" r="7.5" fill="#efd9c6"/><circle cx="58.2" cy="35.9" r="9.0" fill="#efd9c6"/><circle cx="62.3" cy="42.7" r="7.2" fill="#efd9c6"/><circle cx="62.3" cy="49.1" r="7.1" fill="#fdf3ea"/><circle cx="60.9" cy="54.0" r="5.3" fill="#fdf3ea"/><circle cx="56.6" cy="57.9" r="5.0" fill="#fdf3ea"/><circle cx="50.0" cy="60.4" r="6.1" fill="#fdf3ea"/><circle cx="42.5" cy="61.5" r="5.0" fill="#fdf3ea"/><circle cx="34.8" cy="60.5" r="5.4" fill="#fdf3ea"/><circle cx="28.3" cy="57.8" r="6.0" fill="#fdf3ea"/><circle cx="24.0" cy="54.0" r="4.8" fill="#fdf3ea"/><circle cx="22.4" cy="49.3" r="5.8" fill="#fdf3ea"/><circle cx="23.9" cy="40.8" r="6.6" fill="#fdf3ea"/><circle cx="28.3" cy="33.7" r="5.7" fill="#fdf3ea"/><circle cx="34.6" cy="28.8" r="7.1" fill="#fdf3ea"/><circle cx="42.4" cy="27.2" r="6.1" fill="#fdf3ea"/><circle cx="50.1" cy="28.9" r="6.0" fill="#fdf3ea"/><circle cx="56.4" cy="33.5" r="7.2" fill="#fdf3ea"/><circle cx="60.9" cy="40.9" r="5.8" fill="#fdf3ea"/></g></g><g class="sf" style="--d:0.34s"><g><circle cx="69.0" cy="49.2" r="9.3" fill="#dcbca2"/><circle cx="66.4" cy="54.7" r="8.4" fill="#dcbca2"/><circle cx="60.4" cy="59.2" r="8.0" fill="#dcbca2"/><circle cx="52.2" cy="62.4" r="9.4" fill="#dcbca2"/><circle cx="42.3" cy="63.0" r="8.0" fill="#dcbca2"/><circle cx="33.0" cy="61.6" r="8.5" fill="#dcbca2"/><circle cx="25.3" cy="58.2" r="9.2" fill="#dcbca2"/><circle cx="20.2" cy="52.9" r="7.7" fill="#dcbca2"/><circle cx="19.2" cy="46.9" r="10.4" fill="#dcbca2"/><circle cx="21.6" cy="36.7" r="10.2" fill="#dcbca2"/><circle cx="27.4" cy="28.1" r="9.0" fill="#dcbca2"/><circle cx="36.0" cy="23.1" r="10.8" fill="#dcbca2"/><circle cx="45.5" cy="21.4" r="9.6" fill="#dcbca2"/><circle cx="55.0" cy="24.1" r="9.4" fill="#dcbca2"/><circle cx="62.9" cy="30.7" r="10.9" fill="#dcbca2"/><circle cx="67.6" cy="39.5" r="9.1" fill="#dcbca2"/><circle cx="69.0" cy="49.2" r="8.4" fill="#efd9c6"/><circle cx="66.4" cy="54.7" r="7.5" fill="#efd9c6"/><circle cx="60.4" cy="59.2" r="7.1" fill="#efd9c6"/><circle cx="52.2" cy="62.4" r="8.5" fill="#efd9c6"/><circle cx="42.3" cy="63.0" r="7.1" fill="#efd9c6"/><circle cx="33.0" cy="61.6" r="7.6" fill="#efd9c6"/><circle cx="25.3" cy="58.2" r="8.3" fill="#efd9c6"/><circle cx="20.2" cy="52.9" r="6.8" fill="#efd9c6"/><circle cx="19.2" cy="46.9" r="9.5" fill="#efd9c6"/><circle cx="21.6" cy="36.7" r="9.3" fill="#efd9c6"/><circle cx="27.4" cy="28.1" r="8.1" fill="#efd9c6"/><circle cx="36.0" cy="23.1" r="9.9" fill="#efd9c6"/><circle cx="45.5" cy="21.4" r="8.7" fill="#efd9c6"/><circle cx="55.0" cy="24.1" r="8.5" fill="#efd9c6"/><circle cx="62.9" cy="30.7" r="10.0" fill="#efd9c6"/><circle cx="67.6" cy="39.5" r="8.2" fill="#efd9c6"/><circle cx="67.3" cy="47.1" r="6.7" fill="#fdf3ea"/><circle cx="64.9" cy="52.7" r="6.0" fill="#fdf3ea"/><circle cx="59.0" cy="57.4" r="5.7" fill="#fdf3ea"/><circle cx="50.5" cy="60.2" r="6.8" fill="#fdf3ea"/><circle cx="40.9" cy="61.1" r="5.6" fill="#fdf3ea"/><circle cx="31.5" cy="59.6" r="6.1" fill="#fdf3ea"/><circle cx="23.6" cy="56.0" r="6.7" fill="#fdf3ea"/><circle cx="18.8" cy="51.2" r="5.5" fill="#fdf3ea"/><circle cx="17.3" cy="44.4" r="7.6" fill="#fdf3ea"/><circle cx="19.8" cy="34.3" r="7.4" fill="#fdf3ea"/><circle cx="25.8" cy="26.0" r="6.5" fill="#fdf3ea"/><circle cx="34.0" cy="20.5" r="7.9" fill="#fdf3ea"/><circle cx="43.8" cy="19.2" r="6.9" fill="#fdf3ea"/><circle cx="53.3" cy="21.9" r="6.8" fill="#fdf3ea"/><circle cx="60.9" cy="28.1" r="8.0" fill="#fdf3ea"/><circle cx="66.0" cy="37.4" r="6.6" fill="#fdf3ea"/></g></g><g class="sf" style="--d:0.41s"><mask id="smk4"><rect width="86" height="89" fill="#fff"/><circle cx="72.6" cy="43.3" r="3.3"/><circle cx="68.7" cy="50.1" r="3.0"/><circle cx="61.1" cy="55.4" r="2.8"/><circle cx="51.0" cy="58.2" r="3.4"/><circle cx="39.5" cy="59.0" r="2.8"/><circle cx="28.5" cy="56.8" r="3.0"/><circle cx="19.6" cy="52.2" r="3.3"/><circle cx="14.8" cy="46.5" r="2.7"/><circle cx="13.1" cy="37.1" r="3.8"/><circle cx="16.8" cy="25.6" r="3.7"/><circle cx="24.7" cy="16.8" r="3.2"/><circle cx="34.8" cy="10.5" r="4.0"/><circle cx="46.6" cy="10.1" r="3.4"/><circle cx="57.6" cy="14.0" r="3.4"/><circle cx="66.8" cy="21.3" r="4.0"/><circle cx="71.6" cy="32.9" r="3.2"/></mask><g mask="url(#smk4)"><circle cx="70.8" cy="47.2" r="8.8" fill="#dcbca2"/><circle cx="67.4" cy="53.2" r="8.0" fill="#dcbca2"/><circle cx="60.5" cy="58.1" r="7.6" fill="#dcbca2"/><circle cx="51.2" cy="61.2" r="9.0" fill="#dcbca2"/><circle cx="40.6" cy="61.4" r="7.5" fill="#dcbca2"/><circle cx="30.6" cy="59.5" r="8.1" fill="#dcbca2"/><circle cx="22.7" cy="55.4" r="8.8" fill="#dcbca2"/><circle cx="17.8" cy="49.5" r="7.3" fill="#dcbca2"/><circle cx="17.3" cy="41.9" r="9.9" fill="#dcbca2"/><circle cx="20.5" cy="30.7" r="9.7" fill="#dcbca2"/><circle cx="27.2" cy="21.6" r="8.5" fill="#dcbca2"/><circle cx="36.9" cy="16.6" r="10.3" fill="#dcbca2"/><circle cx="47.2" cy="15.5" r="9.1" fill="#dcbca2"/><circle cx="57.2" cy="19.1" r="8.9" fill="#dcbca2"/><circle cx="65.4" cy="27.0" r="10.4" fill="#dcbca2"/><circle cx="69.9" cy="37.2" r="8.6" fill="#dcbca2"/><circle cx="70.8" cy="47.2" r="7.9" fill="#efd9c6"/><circle cx="67.4" cy="53.2" r="7.1" fill="#efd9c6"/><circle cx="60.5" cy="58.1" r="6.7" fill="#efd9c6"/><circle cx="51.2" cy="61.2" r="8.1" fill="#efd9c6"/><circle cx="40.6" cy="61.4" r="6.6" fill="#efd9c6"/><circle cx="30.6" cy="59.5" r="7.2" fill="#efd9c6"/><circle cx="22.7" cy="55.4" r="7.9" fill="#efd9c6"/><circle cx="17.8" cy="49.5" r="6.4" fill="#efd9c6"/><circle cx="17.3" cy="41.9" r="9.0" fill="#efd9c6"/><circle cx="20.5" cy="30.7" r="8.8" fill="#efd9c6"/><circle cx="27.2" cy="21.6" r="7.6" fill="#efd9c6"/><circle cx="36.9" cy="16.6" r="9.4" fill="#efd9c6"/><circle cx="47.2" cy="15.5" r="8.2" fill="#efd9c6"/><circle cx="57.2" cy="19.1" r="8.0" fill="#efd9c6"/><circle cx="65.4" cy="27.0" r="9.5" fill="#efd9c6"/><circle cx="69.9" cy="37.2" r="7.7" fill="#efd9c6"/><circle cx="69.2" cy="45.2" r="6.4" fill="#fdf3ea"/><circle cx="66.0" cy="51.4" r="5.7" fill="#fdf3ea"/><circle cx="59.1" cy="56.3" r="5.4" fill="#fdf3ea"/><circle cx="49.6" cy="59.1" r="6.5" fill="#fdf3ea"/><circle cx="39.2" cy="59.7" r="5.3" fill="#fdf3ea"/><circle cx="29.2" cy="57.7" r="5.7" fill="#fdf3ea"/><circle cx="21.1" cy="53.4" r="6.3" fill="#fdf3ea"/><circle cx="16.5" cy="47.8" r="5.1" fill="#fdf3ea"/><circle cx="15.5" cy="39.5" r="7.2" fill="#fdf3ea"/><circle cx="18.8" cy="28.4" r="7.0" fill="#fdf3ea"/><circle cx="25.7" cy="19.6" r="6.1" fill="#fdf3ea"/><circle cx="35.0" cy="14.2" r="7.5" fill="#fdf3ea"/><circle cx="45.6" cy="13.4" r="6.5" fill="#fdf3ea"/><circle cx="55.6" cy="17.1" r="6.4" fill="#fdf3ea"/><circle cx="63.5" cy="24.5" r="7.6" fill="#fdf3ea"/><circle cx="68.4" cy="35.2" r="6.2" fill="#fdf3ea"/></g></g><g class="sf" style="--d:0.48s"><mask id="smk5"><rect width="86" height="89" fill="#fff"/><circle cx="73.0" cy="41.8" r="4.4"/><circle cx="68.4" cy="48.6" r="3.9"/><circle cx="60.1" cy="53.7" r="3.6"/><circle cx="49.4" cy="56.2" r="4.5"/><circle cx="37.6" cy="56.6" r="3.6"/><circle cx="26.6" cy="53.9" r="3.9"/><circle cx="17.9" cy="48.8" r="4.4"/><circle cx="13.7" cy="42.8" r="3.4"/><circle cx="12.7" cy="32.4" r="5.0"/><circle cx="17.2" cy="20.8" r="4.8"/><circle cx="25.8" cy="12.4" r="4.1"/><circle cx="36.5" cy="6.5" r="5.2"/><circle cx="48.5" cy="6.9" r="4.5"/><circle cx="59.5" cy="11.6" r="4.3"/><circle cx="68.5" cy="19.7" r="5.3"/><circle cx="72.7" cy="31.9" r="4.1"/></mask><g mask="url(#smk5)"><circle cx="71.4" cy="45.2" r="8.0" fill="#dcbca2"/><circle cx="67.3" cy="51.2" r="7.1" fill="#dcbca2"/><circle cx="59.6" cy="56.0" r="6.7" fill="#dcbca2"/><circle cx="49.8" cy="58.8" r="8.1" fill="#dcbca2"/><circle cx="38.7" cy="58.7" r="6.7" fill="#dcbca2"/><circle cx="28.6" cy="56.3" r="7.2" fill="#dcbca2"/><circle cx="20.8" cy="51.8" r="7.9" fill="#dcbca2"/><circle cx="16.3" cy="45.5" r="6.4" fill="#dcbca2"/><circle cx="16.4" cy="36.7" r="8.9" fill="#dcbca2"/><circle cx="20.4" cy="25.4" r="8.7" fill="#dcbca2"/><circle cx="27.9" cy="16.6" r="7.5" fill="#dcbca2"/><circle cx="38.1" cy="12.0" r="9.3" fill="#dcbca2"/><circle cx="48.9" cy="11.6" r="8.1" fill="#dcbca2"/><circle cx="59.0" cy="16.1" r="7.9" fill="#dcbca2"/><circle cx="67.0" cy="24.7" r="9.4" fill="#dcbca2"/><circle cx="71.2" cy="35.5" r="7.6" fill="#dcbca2"/><circle cx="71.4" cy="45.2" r="7.1" fill="#efd9c6"/><circle cx="67.3" cy="51.2" r="6.2" fill="#efd9c6"/><circle cx="59.6" cy="56.0" r="5.8" fill="#efd9c6"/><circle cx="49.8" cy="58.8" r="7.2" fill="#efd9c6"/><circle cx="38.7" cy="58.7" r="5.8" fill="#efd9c6"/><circle cx="28.6" cy="56.3" r="6.3" fill="#efd9c6"/><circle cx="20.8" cy="51.8" r="7.0" fill="#efd9c6"/><circle cx="16.3" cy="45.5" r="5.5" fill="#efd9c6"/><circle cx="16.4" cy="36.7" r="8.0" fill="#efd9c6"/><circle cx="20.4" cy="25.4" r="7.8" fill="#efd9c6"/><circle cx="27.9" cy="16.6" r="6.6" fill="#efd9c6"/><circle cx="38.1" cy="12.0" r="8.4" fill="#efd9c6"/><circle cx="48.9" cy="11.6" r="7.2" fill="#efd9c6"/><circle cx="59.0" cy="16.1" r="7.0" fill="#efd9c6"/><circle cx="67.0" cy="24.7" r="8.5" fill="#efd9c6"/><circle cx="71.2" cy="35.5" r="6.7" fill="#efd9c6"/><circle cx="70.0" cy="43.3" r="5.7" fill="#fdf3ea"/><circle cx="66.0" cy="49.6" r="5.0" fill="#fdf3ea"/><circle cx="58.5" cy="54.4" r="4.7" fill="#fdf3ea"/><circle cx="48.3" cy="56.9" r="5.8" fill="#fdf3ea"/><circle cx="37.5" cy="57.2" r="4.6" fill="#fdf3ea"/><circle cx="27.3" cy="54.7" r="5.1" fill="#fdf3ea"/><circle cx="19.4" cy="50.0" r="5.6" fill="#fdf3ea"/><circle cx="15.2" cy="44.0" r="4.4" fill="#fdf3ea"/><circle cx="14.8" cy="34.6" r="6.4" fill="#fdf3ea"/><circle cx="18.8" cy="23.4" r="6.2" fill="#fdf3ea"/><circle cx="26.5" cy="14.9" r="5.3" fill="#fdf3ea"/><circle cx="36.4" cy="9.9" r="6.7" fill="#fdf3ea"/><circle cx="47.4" cy="9.8" r="5.7" fill="#fdf3ea"/><circle cx="57.6" cy="14.2" r="5.6" fill="#fdf3ea"/><circle cx="65.3" cy="22.5" r="6.8" fill="#fdf3ea"/><circle cx="69.8" cy="33.8" r="5.4" fill="#fdf3ea"/></g></g><g class="sf" style="--d:0.55s"><mask id="smk6"><rect width="86" height="89" fill="#fff"/><circle cx="73.0" cy="40.5" r="4.2"/><circle cx="58.9" cy="52.1" r="3.5"/><circle cx="35.7" cy="54.2" r="3.5"/><circle cx="16.6" cy="45.7" r="4.2"/><circle cx="12.7" cy="28.0" r="4.8"/><circle cx="27.0" cy="8.2" r="4.0"/><circle cx="50.4" cy="4.2" r="4.3"/><circle cx="69.7" cy="18.6" r="5.1"/></mask><g mask="url(#smk6)"><circle cx="71.8" cy="43.1" r="6.3" fill="#dcbca2"/><circle cx="58.6" cy="53.8" r="5.4" fill="#dcbca2"/><circle cx="36.6" cy="55.8" r="5.3" fill="#dcbca2"/><circle cx="18.9" cy="48.0" r="6.3" fill="#dcbca2"/><circle cx="15.6" cy="31.4" r="7.0" fill="#dcbca2"/><circle cx="28.6" cy="11.5" r="6.0" fill="#dcbca2"/><circle cx="50.6" cy="7.8" r="6.4" fill="#dcbca2"/><circle cx="68.6" cy="22.4" r="7.4" fill="#dcbca2"/><circle cx="71.8" cy="43.1" r="5.4" fill="#efd9c6"/><circle cx="58.6" cy="53.8" r="4.5" fill="#efd9c6"/><circle cx="36.6" cy="55.8" r="4.4" fill="#efd9c6"/><circle cx="18.9" cy="48.0" r="5.4" fill="#efd9c6"/><circle cx="15.6" cy="31.4" r="6.1" fill="#efd9c6"/><circle cx="28.6" cy="11.5" r="5.1" fill="#efd9c6"/><circle cx="50.6" cy="7.8" r="5.5" fill="#efd9c6"/><circle cx="68.6" cy="22.4" r="6.5" fill="#efd9c6"/><circle cx="70.7" cy="41.6" r="4.3" fill="#fdf3ea"/><circle cx="57.7" cy="52.6" r="3.6" fill="#fdf3ea"/><circle cx="35.8" cy="54.7" r="3.6" fill="#fdf3ea"/><circle cx="17.8" cy="46.6" r="4.3" fill="#fdf3ea"/><circle cx="14.3" cy="29.8" r="4.9" fill="#fdf3ea"/><circle cx="27.6" cy="10.1" r="4.1" fill="#fdf3ea"/><circle cx="49.5" cy="6.4" r="4.4" fill="#fdf3ea"/><circle cx="67.3" cy="20.8" r="5.2" fill="#fdf3ea"/></g></g><g class="sf" style="--d:0.62s"><mask id="smk7"><rect width="86" height="89" fill="#fff"/><circle cx="71.8" cy="38.2" r="1.8"/><circle cx="34.2" cy="50.3" r="1.5"/><circle cx="14.0" cy="23.1" r="2.1"/><circle cx="51.9" cy="1.8" r="1.8"/></mask><g mask="url(#smk7)"><circle cx="71.1" cy="39.7" r="4.2" fill="#dcbca2"/><circle cx="34.8" cy="51.2" r="3.6" fill="#dcbca2"/><circle cx="15.7" cy="25.1" r="4.7" fill="#dcbca2"/><circle cx="52.0" cy="4.0" r="4.2" fill="#dcbca2"/><circle cx="71.1" cy="39.7" r="3.3" fill="#efd9c6"/><circle cx="34.8" cy="51.2" r="2.7" fill="#efd9c6"/><circle cx="15.7" cy="25.1" r="3.8" fill="#efd9c6"/><circle cx="52.0" cy="4.0" r="3.3" fill="#efd9c6"/><circle cx="70.4" cy="38.9" r="2.7" fill="#fdf3ea"/><circle cx="34.2" cy="50.5" r="2.1" fill="#fdf3ea"/><circle cx="15.0" cy="24.2" r="3.0" fill="#fdf3ea"/><circle cx="51.3" cy="3.1" r="2.7" fill="#fdf3ea"/></g></g>' + '</svg>';
  var HEAT = '<svg class="heatdefs" width="0" height="0" aria-hidden="true"><filter id="fdheat" x="-8%" y="-30%" width="116%" height="160%"><feTurbulence type="fractalNoise" baseFrequency="0.018 0.045" numOctaves="1" seed="4"/><feDisplacementMap in="SourceGraphic" scale="0" xChannelSelector="R" yChannelSelector="G"/></filter></svg>';
  function burstFx() { return SMOKE + '<i class="shock"></i>'; }
  // The heat shockwave: as the flame explodes, the whole card ripples through a heat warp that
  // swells and dies away in under half a second.
  function heatAt(hero, t) {
    var f = document.getElementById('fdheat');
    if (!f) return;
    var u = (t - 0.2) / 0.42;
    if (u <= 0 || u >= 1) { hero.style.filter = ''; return; }
    var amp = 4.5 * Math.sin(Math.PI * Math.min(1, u * 1.6)) * Math.pow(1 - u, 0.6) + 1.2 * Math.pow(1 - u, 2);
    f.firstChild.setAttribute('baseFrequency', (0.018 + 0.014 * u).toFixed(3) + ' ' + (0.045 + 0.03 * u).toFixed(3));
    f.lastChild.setAttribute('scale', amp.toFixed(1));
    hero.style.filter = 'url(#fdheat)';
  }
  function startFlameBurst(root) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    (root || app).querySelectorAll('.hero.celebrate').forEach(function (hero) {
      var t0 = performance.now();
      (function step() {
        var t = (performance.now() - t0) / 1000;
        heatAt(hero, t);
        if (t < 0.7) requestAnimationFrame(step); else hero.style.filter = '';
      })();
    });
  }

  var CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ck" d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // The last seven days, ending today: a filled check for a full day, a shield for a saved day,
  // a hollow ring for a missed day, a faint dot for no chores, a light outline ahead.
  function weekRow(id, hist, todayCode) {
    var d = state.data, today = d.today, mon = addDaysYmd(today, -6);
    var intro = !(state.weekShown || {})[id];
    state.weekShown = state.weekShown || {};
    state.weekShown[id] = true;
    var html = '<div class="wkrow' + (intro ? ' intro' : '') + '">';
    for (var i = 0; i < 7; i++) {
      var date = addDaysYmd(mon, i), code = date === today ? todayCode : date > today ? 'ahead' : (hist[date] || 'none');
      if (date === today && state.data.pausedToday) code = 'p';
      var cls = { f: 'full', s: 'saved', m: 'miss', none: 'nochores', ahead: 'ahead', open: 'open', p: 'paused' }[code] || 'nochores';
      var cel = date === today && code === 'f' && state.celebrate && state.celebrate.pid === id ? ' popin' : '';
      html += '<span class="wk ' + cls + (date === today ? ' today' : '') + cel + '" style="--i:' + i + '"><small>' + DAY[dowOf(date)].slice(0, 2) + '</small><i>' +
        (cls === 'full' ? CHECK : cls === 'saved' ? SHIELD : cls === 'paused' ? PAUSE_ICON : '') + '</i></span>';
    }
    return html + '</div>';
  }
  function addDaysYmd(ymd, n) {
    var t = new Date(ymd + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  }
  function familyStreak() {
    var d = state.data, s = (d.streaks || {})._family || { base: 0, best: 0, hist: {} };
    var rows = d.people.map(function (p) { var st = choreStats(p.id); return { p: p, due: st.total, done: st.done, ok: st.total > 0 && st.done === st.total }; });
    var due = rows.filter(function (r) { return r.due; });
    var paused = !!d.pausedToday;
    var finished = !paused && due.length > 0 && due.every(function (r) { return r.ok; });
    var count = s.base + (finished ? 1 : 0);
    return { count: count, best: Math.max(s.best || 0, count), finished: finished, rows: rows, due: due, hist: s.hist || {}, paused: paused,
      lit: finished || ((paused || !due.length) && s.base > 0), left: due.filter(function (r) { return !r.ok; }) };
  }
  // The frame's left column: three cards on one grid (icon, a big line, a small line), the
  // weather card stretching to the bottom with the next hours in three-hour steps.
  function stillLeft() {
    var d = state.data, today = d.today, out = '';
    function card(cls, icon, big, small, extra) {
      return '<div class="panel sl ' + cls + '"><div class="sl-row"><span class="sl-ic">' + icon + '</span><span class="sl-tx"><b>' + big + '</b><small>' + small + '</small></span></div>' + (extra || '') + '</div>';
    }
    var t = d.trip;
    if (t) out += '<div class="panel sl sl-trip' + (t.phase === 'pack' ? ' pack' : '') + '"><div class="sl-row"><span class="sl-ic">' + SUITCASE + '</span><span class="sl-tx"><b class="sl-line">' + esc(tripText(t)) + '</b>' +
      (t.phase === 'pack' ? '<small>' + esc(packText(t)) + '</small>' : '') + '</span></div></div>';
    var wn = d.weather.now, wd = (d.weather.days || []).filter(function (w) { return w.date === today; })[0];
    if (wn) {
      var hrs = (d.weather.hourly || []).slice(0, 4).map(function (h) {
        var lab = h.hour === 12 ? 'Noon' : h.hour === 0 ? 'Midnight' : (h.hour % 12 || 12) + (h.hour < 12 ? ' AM' : ' PM');
        return '<div class="hr3" title="' + esc(h.text) + (h.rain ? ', ' + h.rain + '% rain' : '') + '"><span class="h3t">' + lab + '</span><span class="h3v">' + wxIcon(h) + '<b>' + h.temp + '°</b></span><span class="h3r">' + (h.rain >= 10 ? h.rain + '%' : '') + '</span></div>';
      }).join('');
      out += card('sl-wx', wxIcon(wn), wn.temp + '°', esc(wn.text) + (wd && wd.high != null ? '<br>High ' + wd.high + '° · Low ' + wd.low + '°' : ''),
        hrs ? '<div class="hrs">' + hrs + '</div>' : '');
    }
    return '<div class="still-left">' + (stillFull() ? stillPhotoHtml() : '') + out + '</div>';
  }
  // The family streak, tucked into the top right of the frame's chores panel.
  function stillStreak() {
    if (!state.data.chores.some(function (c) { return c.freq !== 'bonus'; })) return '';
    var solo = person(state.person);
    var k = solo ? streakOf(solo.id) : familyStreak();
    return '<span class="h2streak' + (k.lit ? ' on' : '') + '">' + flameSvg(22, k.lit) + '<b>' + k.count + '</b><span>' + (solo ? 'day streak' : 'day family streak') + '</span></span>';
  }
  // The frame's third card in a person's view: their chores for the next few days.
  function stillWeek(p) {
    var d = state.data, out = '', days = 0;
    d.dates.slice(1, 8).forEach(function (date) {
      if (days >= 3) return;
      var list = d.chores.filter(function (c) { return c.freq !== 'bonus' && (d.choreDays[date] || []).indexOf(c.id) >= 0 && c.people.indexOf(p.id) >= 0; });
      if (!list.length) return;
      days++;
      // Up to five chores a day; past that, four and a "+N more".
      var shown = list.length > 5 ? list.slice(0, 4) : list;
      out += '<div class="swday"><b>' + LONGDAY[dowOf(date)] + '</b><span>' + shown.map(function (c) {
        return '<i class="ci">' + iconSvg(c.iconName) + '</i>' + esc(c.title);
      }).join('</span><span>') + '</span>' + (list.length > shown.length ? '<small>+' + (list.length - shown.length) + ' more</small>' : '') + '</div>';
    });
    return '<div class="panel sweek pc-' + esc(p.color) + '"><h2>Coming up</h2>' + (out || '<div class="none">Nothing else this week</div>') + '</div>';
  }
  function familyHero() {
    var d = state.data;
    if (!d.chores.some(function (c) { return c.freq !== 'bonus'; })) return '';
    var k = familyStreak();
    var cel = state.celebrate && state.celebrate.pid === '_family' ? ' celebrate' : '';
    // One short line in every state, so the card keeps its height when the day is finished.
    var msg = k.paused ? pausedShort()
      : !k.due.length ? 'No chores today'
      : k.finished ? 'Everyone\'s done today'
      : (k.left.length === 1 ? esc(k.left[0].p.name) + ' is the last one left' : k.left.length + ' people still have chores');
    var who = k.due.map(function (r) { return '<span class="fwho' + (r.ok ? ' ok' : '') + '" title="' + esc(r.p.name) + (r.ok ? ' is done' : ' has chores left') + '">' + avatar(r.p) + '</span>'; }).join('');
    return '<div class="panel hero fam' + (k.lit ? ' on' : '') + cel + '"><div class="hero-top"><div class="hero-flame">' + flameSvg(54, k.lit, !!cel) + (cel ? burstFx() : '') + sparks() + '</div>' + (cel ? HEAT : '') +
      '<div class="hero-txt"><div class="hero-n">' + streakNum(k.count, cel) + ' day family streak</div><div class="hero-msg">' + msg + '</div>' +
      (who ? '<div class="fwhos">' + who + '</div>' : '') + '</div></div>' +
      weekRow('_family', k.hist, k.finished ? 'f' : 'open') +
      (k.best > k.count ? '<div class="hero-sub">Best ' + k.best + '</div>' : '') + '</div>';
  }
  function pausedShort() { return state.data.pausedOnTrip ? 'Paused while you\'re away' : 'Paused today'; }
  function pausedMsg(whose) {
    return whose + (state.data.pausedOnTrip ? ' is paused while you\'re away.' : ' is paused today.') + ' Chores done today don\'t count either way.';
  }
  var PAUSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7v10M15 7v10" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
  // The streak number. On the moment the day is finished, the old number bursts into sparks that
  // rise away while the new one gathers out of sparks rising from below.
  function streakNum(n, cel) {
    if (!cel || n < 1) return '<b>' + n + '</b>';
    var fx = '';
    for (var i = 0; i < 8; i++) fx += '<i class="nup"></i>';
    for (var j = 0; j < 8; j++) fx += '<i class="nform"></i>';
    for (var m = 0; m < 12; m++) fx += '<i class="nfk"></i>';
    return '<b class="numfx"><span class="nold">' + (n - 1) + '</span><span class="nnew">' + n + '</span>' + fx + '</b>';
  }
  function sparks() { return new Array(23).join('<i class="spark"></i>'); }
  var SUITCASE = '<svg viewBox="0 0 256 256" aria-hidden="true" fill="currentColor"><path d="M192,48H168V24A24,24,0,0,0,144,0H112A24,24,0,0,0,88,24V48H64A16,16,0,0,0,48,64V208a16,16,0,0,0,16,16H80v16a8,8,0,0,0,16,0V224h64v16a8,8,0,0,0,16,0V224h16a16,16,0,0,0,16-16V64A16,16,0,0,0,192,48ZM96,192a8,8,0,0,1-16,0V80a8,8,0,0,1,16,0Zm40,0a8,8,0,0,1-16,0V80a8,8,0,0,1,16,0ZM152,48H104V24a8,8,0,0,1,8-8h32a8,8,0,0,1,8,8Zm24,144a8,8,0,0,1-16,0V80a8,8,0,0,1,16,0Z"/></svg>'; // Phosphor suitcase-rolling-fill, MIT
  function tripText(t) {
    if (!t) return '';
    if (t.phase === 'during') return t.days === 0 ? t.name + ' starts today' : 'Enjoy ' + t.name + '!';
    return t.name + (t.days === 1 ? ' tomorrow' : ' in ' + t.days + ' days');
  }
  function packText(t) {
    if (!t || t.phase !== 'pack') return '';
    var lead = t.days === 7 ? '1 week to go' : t.days === 1 ? '1 day to go' : t.days + ' days to go';
    return lead + ': start laundry and packing';
  }
  function tripChip() {
    var t = state.data.trip;
    if (!t) return '';
    return '<div class="trip' + (t.phase === 'pack' ? ' pack' : '') + (t.phase === 'during' ? ' during' : '') + '">' + SUITCASE + '<span><b>' + esc(tripText(t)) + '</b>' +
      (t.phase === 'pack' ? '<small>' + esc(packText(t)) + '</small>' : '') + '</span></div>';
  }
  var SHIELD = '<svg viewBox="0 0 256 256" aria-hidden="true" fill="currentColor"><path d="M224,56v56c0,52.72-25.52,84.67-46.93,102.19-23.06,18.86-46,25.27-47,25.53a8,8,0,0,1-4.2,0c-1-.26-23.91-6.67-47-25.53C57.52,196.67,32,164.72,32,112V56A16,16,0,0,1,48,40H208A16,16,0,0,1,224,56Z"/></svg>'; // Phosphor shield-fill, MIT
  var CROWN = '<svg viewBox="0 0 256 256" aria-hidden="true" fill="currentColor"><path d="M239.75,90.81c0,.11,0,.21-.07.32L217,195a16,16,0,0,1-15.72,13H54.71A16,16,0,0,1,39,195L16.32,91.13c0-.11-.05-.21-.07-.32A16,16,0,0,1,44,77.39l33.67,36.29,35.8-80.29a1,1,0,0,0,0-.1,16,16,0,0,1,29.06,0,1,1,0,0,0,0,.1l35.8,80.29L212,77.39a16,16,0,0,1,27.71,13.42Z"/></svg>'; // Phosphor crown-simple-fill, MIT
  function shieldsHtml(n, big) {
    if (!n) return '';
    var out = '';
    for (var i = 0; i < n; i++) out += '<i class="shield' + (big ? ' big' : '') + '">' + SHIELD + '</i>';
    return '<span class="shields" title="' + n + ' streak shield' + (n === 1 ? '' : 's') + '">' + out + '</span>';
  }
  // Streak right now: days through yesterday, plus today once today's chores are all done.
  function streakOf(pid) {
    var st = choreStats(pid), s = (state.data.streaks || {})[pid] || { base: 0, best: 0 };
    var paused = !!state.data.pausedToday;
    var finished = !paused && st.total > 0 && st.done === st.total;
    var count = s.base + (finished ? 1 : 0);
    var run = (s.run || 0) + (finished ? 1 : 0);
    return { count: count, best: Math.max(s.best, count), finished: finished, due: st.total, done: st.done, lit: finished || ((paused || st.total === 0) && s.base > 0), paused: paused,
      shields: s.shields || 0, monthBest: Math.max(s.monthBest || 0, run), monthDays: (s.monthDays || 0) + (finished ? 1 : 0), lastMonth: s.lastMonth };
  }
  function streakChip(pid, size) {
    var k = streakOf(pid);
    var cel = state.celebrate && state.celebrate.pid === pid ? ' celebrate' : '';
    return '<span class="streak' + (k.lit ? ' on' : '') + cel + '" title="' + k.count + ' day streak">' + flameSvg(size || 18, k.lit) + '<b>' + k.count + '</b>' + shieldsHtml(k.shields) + '</span>';
  }
  function streakHero(p) {
    var k = streakOf(p.id);
    var cel = state.celebrate && state.celebrate.pid === p.id ? ' celebrate' : '';
    var left = k.due - k.done;
    var msg = k.paused ? pausedShort()
      : k.due === 0 ? 'No chores today'
      : k.finished ? 'All done today. Nice work!'
      : (left === 1 ? '1 chore left today' : left + ' chores left today');
    var s = (state.data.streaks || {})[p.id] || {};
    return '<div class="panel hero pc-' + esc(p.color) + (k.lit ? ' on' : '') + cel + '"><div class="hero-top"><div class="hero-flame">' + flameSvg(54, k.lit, !!cel) + (cel ? burstFx() : '') + sparks() + '</div>' + (cel ? HEAT : '') +
      '<div class="hero-txt"><div class="hero-n">' + streakNum(k.count, cel) + ' day streak' + shieldsHtml(k.shields, true) + '</div><div class="hero-msg">' + esc(msg) + '</div>' +
      (k.shields ? '<div class="hero-sub">' + k.shields + ' shield' + (k.shields === 1 ? '' : 's') + ': a missed day won\'t break your streak.</div>' : '') + '</div></div>' +
      weekRow(p.id, s.hist || {}, k.due === 0 ? 'none' : k.finished ? 'f' : 'open') +
      (k.best > k.count ? '<div class="hero-sub">Best ' + k.best + '</div>' : '') +
      '</div>';
  }

  function monthName(ym) { return MONTH[Number(ym.slice(5, 7)) - 1]; }
  function leaderboard() {
    var d = state.data, ym = d.today.slice(0, 7);
    var rows = d.people.map(function (p) { var k = streakOf(p.id); return { p: p, best: k.monthBest, days: k.monthDays, last: k.lastMonth }; })
      .sort(function (a, b) { return b.best - a.best || b.days - a.days; });
    var top = rows[0] && rows[0].best > 0 ? rows[0] : null;
    var max = Math.max.apply(null, rows.map(function (r) { return r.best; }).concat([1]));
    var prize = (d.prizes || {})[ym];
    var html = '<div class="panel board"><h2>' + monthName(ym) + ' race <a href="/settings">Prize</a></h2>' +
      (prize ? '<div class="prize">' + CROWN + '<span>Winner gets <b>' + esc(prize) + '</b></span></div>' : '');
    rows.forEach(function (r, i) {
      var lead = top && r.best === top.best && r.days === top.days;
      html += '<div class="brow pc-' + esc(r.p.color) + (lead ? ' lead' : '') + '"><span class="brank">' + (lead ? CROWN : (i + 1)) + '</span>' + avatar(r.p) +
        '<span class="bname">' + esc(r.p.name) + '</span><span class="bbar"><span style="width:' + Math.round(r.best / max * 100) + '%"></span></span><span class="bnum">' + r.best + '</span></div>';
    });
    html += '<div class="hint" style="margin:8px 0 2px">Longest streak this month wins. Most full days breaks a tie.</div>';
    // Last month's champion, for the first week of a new month.
    if (Number(d.today.slice(8)) <= 7) {
      var last = d.people.map(function (p) { var k = streakOf(p.id); return { p: p, lm: k.lastMonth }; })
        .filter(function (r) { return r.lm && r.lm.best > 0; })
        .sort(function (a, b) { return b.lm.best - a.lm.best || b.lm.days - a.lm.days; });
      if (last.length) {
        var lm = last[0].lm, lp = (d.prizes || {})[lm.month];
        html += '<div class="champ pc-' + esc(last[0].p.color) + '">' + CROWN + '<span><b>' + esc(last[0].p.name) + '</b> won ' + monthName(lm.month) + ' with a ' + lm.best + ' day streak' + (lp ? ' and gets ' + esc(lp) : '') + '.</span></div>';
      }
    }
    return html + '</div>';
  }
  function bonusPanel() {
    var d = state.data;
    if (!d.bonus || !d.bonus.length) {
      return (d.bonusToday && d.bonusToday.length) ? '<div class="panel bonus"><h2>Bonus jobs <a href="/chores">Edit</a></h2>' + bonusDone() + '</div>' : '';
    }
    var only = person(state.person);
    var html = '<div class="panel bonus"><h2>Bonus jobs <a href="/chores">Edit</a></h2><div class="hint" style="margin:0 0 8px">Do one to earn a streak shield.</div>';
    d.bonus.forEach(function (c) {
      if (only && c.people.length && c.people.indexOf(only.id) < 0) return;
      html += '<button class="bjob" data-bonus="' + esc(c.id) + '"><span class="ci">' + (c.iconName && c.iconName !== 'sparkle' ? iconSvg(c.iconName) : SHIELD) + '</span><span>' + esc(c.title) + '</span><small>' + (c.again ? 'Any time' : 'Once') + '</small></button>';
    });
    return html + bonusDone() + '</div>';
  }
  function bonusDone() {
    var d = state.data;
    return (d.bonusToday || []).map(function (e) {
      var p = person(e.pid);
      return '<div class="bdone">' + avatar(p) + '<span>' + esc(p ? p.name : '') + ' did <b>' + esc(e.title) + '</b></span><button class="undopill" data-bundo="' + esc(e.id) + '">Undo</button></div>';
    }).join('');
  }
  function claimBonus(id) {
    var c = state.data.bonus.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    var who = state.data.people.filter(function (p) { return !c.people.length || c.people.indexOf(p.id) >= 0; });
    openSheet('<h2>' + esc(c.title) + '</h2><p>Who did it? They earn a streak shield.</p><div class="pick">' + who.map(function (p) {
      return '<button class="pickp pc-' + esc(p.color) + '" data-bwho="' + esc(p.id) + '">' + avatar(p) + '<span>' + esc(p.name) + '</span></button>';
    }).join('') + '</div>');
    sheet.querySelectorAll('[data-bwho]').forEach(function (b) {
      b.onclick = function () {
        var pid = b.getAttribute('data-bwho');
        sheet.hidden = true;
        if (DEMO) return;
        api('/api/bonus', { method: 'POST', body: { choreId: id, pid: pid } })
          .then(function () { state.celebrate = { pid: pid, shield: true }; setTimeout(function () { state.celebrate = null; }, 2200); return load(); })
          .catch(function (err) { alert(err.message); });
      };
    });
  }

  // still=1&stress=1: a busy day for checking the frame's layout. Only this page changes.
  function stressData(d) {
    var t = d.today, cal = (d.calendars.filter(function (c) { return (c.people || []).indexOf('all') >= 0; })[0] || d.calendars[0] || {}).id;
    var at = function (h, m) { return t + 'T' + (h < 10 ? '0' : '') + h + ':' + (m ? m : '00') + ':00-08:00'; };
    [['School drop-off', 7, 8], ['Dentist for Sawyer', 9, 10], ['Team standup', 10, 11], ['Lunch with Grandma', 12, 13], ['Piano lesson', 15, 16], ['Basketball practice', 17, 19], ['Book club', 19, 21]]
      .forEach(function (x, i) { d.events.push({ id: 'st' + i, title: x[0], start: at(x[1]), end: at(x[2]), startDate: t, endDate: t, calendarId: cal }); });
    d.events.push({ id: 'stA', title: 'Early release day', allDay: true, startDate: t, endDate: t, calendarId: cal });
    var p = d.people[0];
    ['Fold laundry', 'Water the plants', 'Feed the dog', 'Wipe the counters', 'Take out recycling'].forEach(function (title, i) {
      d.chores.push({ id: 'sc' + i, title: title, people: [p.id], freq: 'daily', iconName: 'check-circle' });
      (d.choreDays[t] = d.choreDays[t] || []).push('sc' + i);
    });
  }
  function demoData(d) {
    var ps = d.people, t = d.today, mk = function (id, title, pi) { return { id: id, title: title, people: [ps[pi].id], freq: 'daily', start: t, points: 1 }; };
    d.chores = [mk('d1', 'Make bed', 2), mk('d2', 'Feed the dog', 2), mk('d3', 'Unload dishwasher', 3), mk('d4', 'Homework', 3), mk('d5', 'Water plants', 1), mk('d6', 'Laundry', 0), { id: 'd7', title: 'Clean the kitchen', people: ps.map(function (x) { return x.id; }), freq: 'daily', start: t }];
    var auto = { d7: 'broom', d1: 'bed', d2: 'dog', d3: 'fork-knife', d4: 'pencil-simple', d5: 'plant', d6: 'washing-machine' };
    d.chores.forEach(function (c) { c.iconName = d.icons[auto[c.id]] ? auto[c.id] : 'check-circle'; });
    d.dates.forEach(function (x) { d.choreDays[x] = d.chores.map(function (c) { return c.id; }); });
    d.done = {}; d.dates.forEach(function (x) { d.done[x] = {}; });
    d.done[t] = { d1: {}, d3: {}, d4: {}, d5: {}, d7: { by: ps[1].id } };
    d.streaks = {};
    d.streaks[ps[0].id] = { base: 3, best: 9, shields: 0, run: 3, monthBest: 8, monthDays: 20 };
    d.streaks[ps[1].id] = { base: 11, best: 11, shields: 1, run: 11, monthBest: 11, monthDays: 24 };
    d.streaks[ps[2].id] = { base: 6, best: 14, shields: 2, run: 6, monthBest: 9, monthDays: 22 };
    d.streaks[ps[3].id] = { base: 0, best: 2, shields: 0, run: 0, monthBest: 2, monthDays: 9 };
    var hist = function (codes) { var h = {}; codes.split('').forEach(function (c, i) { if (c !== '-') h[addDays(t, -(codes.length - i))] = c; }); return h; };
    d.streaks[ps[0].id].hist = hist('mfff'); d.streaks[ps[1].id].hist = hist('ffff'); d.streaks[ps[2].id].hist = hist('fsff'); d.streaks[ps[3].id].hist = hist('ffmm');
    d.streaks._family = { base: 4, best: 12, hist: hist('mfff') };
    d.bonus = [{ id: 'b1', title: 'Wash the car', people: [], freq: 'bonus' }, { id: 'b2', title: 'Clean out the garage', people: [], freq: 'bonus' }, { id: 'b3', title: 'Pull weeds', people: [], freq: 'bonus', again: true }];
    d.bonusToday = d.people && d.people[1] ? [{ id: 'demo1', pid: d.people[1].id, title: 'Pull weeds', choreId: 'b3' }] : [];
    d.prizes = {}; d.prizes[t.slice(0, 7)] = 'Picks Friday movie night';
    d.trip = { name: 'Spring break', start: addDays(t, 6), end: addDays(t, 12), days: 6, phase: 'pack', packDays: 7 };
  }

  /* ---------- photo mode ---------- */
  var GEAR_ICON = '<svg viewBox="0 0 256 256" aria-hidden="true" fill="currentColor"><path d="M128,80a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,80Zm0,80a32,32,0,1,1,32-32A32,32,0,0,1,128,160Zm109.94-52.79a8,8,0,0,0-3.89-5.4l-29.83-17-.12-33.62a8,8,0,0,0-2.83-6.08,111.91,111.91,0,0,0-36.72-20.67,8,8,0,0,0-6.46.59L128,41.85,97.88,25a8,8,0,0,0-6.47-.6A112.1,112.1,0,0,0,54.73,45.15a8,8,0,0,0-2.83,6.07l-.15,33.65-29.83,17a8,8,0,0,0-3.89,5.4,106.47,106.47,0,0,0,0,41.56,8,8,0,0,0,3.89,5.4l29.83,17,.12,33.62a8,8,0,0,0,2.83,6.08,111.91,111.91,0,0,0,36.72,20.67,8,8,0,0,0,6.46-.59L128,214.15,158.12,231a7.91,7.91,0,0,0,3.9,1,8.09,8.09,0,0,0,2.57-.42,112.1,112.1,0,0,0,36.68-20.73,8,8,0,0,0,2.83-6.07l.15-33.65,29.83-17a8,8,0,0,0,3.89-5.4A106.47,106.47,0,0,0,237.94,107.21Zm-15,34.91-28.57,16.25a8,8,0,0,0-3,3c-.58,1-1.19,2.06-1.81,3.06a7.94,7.94,0,0,0-1.22,4.21l-.15,32.25a95.89,95.89,0,0,1-25.37,14.3L134,199.13a8,8,0,0,0-3.91-1h-.19c-1.21,0-2.43,0-3.64,0a8.08,8.08,0,0,0-4.1,1l-28.84,16.1A96,96,0,0,1,67.88,201l-.11-32.2a8,8,0,0,0-1.22-4.22c-.62-1-1.23-2-1.8-3.06a8.09,8.09,0,0,0-3-3.06l-28.6-16.29a90.49,90.49,0,0,1,0-28.26L61.67,97.63a8,8,0,0,0,3-3c.58-1,1.19-2.06,1.81-3.06a7.94,7.94,0,0,0,1.22-4.21l.15-32.25a95.89,95.89,0,0,1,25.37-14.3L122,56.87a8,8,0,0,0,4.1,1c1.21,0,2.43,0,3.64,0a8.08,8.08,0,0,0,4.1-1l28.84-16.1A96,96,0,0,1,188.12,55l.11,32.2a8,8,0,0,0,1.22,4.22c.62,1,1.23,2,1.8,3.06a8.09,8.09,0,0,0,3,3.06l28.6,16.29A90.49,90.49,0,0,1,222.9,142.12Z"/></svg>'; // Phosphor gear-six, MIT
  var PHOTO_ICON = '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8.6" cy="9.6" r="1.8" fill="currentColor"/><path d="M4 17.5l4.8-4.6 3.4 3.2 3.3-3.6 4.5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  var IDLE_MINUTES = 10;
  var photo = { on: false, list: null, order: [], i: 0, timer: null, clock: null, el: null, front: 0, lastInput: Date.now() };
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  // Ask Google for a size that covers the whole screen once cropped.
  function sizedUrl(p) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = window.innerWidth * dpr, H = window.innerHeight * dpr;
    var aspect = p.w && p.h ? p.w / p.h : 1.5;
    var w = Math.min(2560, Math.round(Math.max(W, H * aspect)));
    return p.u + '=w' + w;
  }

  /* Smart crop: find where the interest is in a photo from a tiny copy of it, so the crop
     keeps faces and subjects in view. Uses the browser's face detector where it has one,
     otherwise a quick map of detail and skin tones, weighted toward the middle. */
  var focusCache = {};
  try { focusCache = JSON.parse(localStorage.getItem('famdash_focus') || '{}'); } catch (e) {}
  function focusKey(p) { return 'v3' + p.u.slice(-24); }
  function saveFocus(p, f) {
    focusCache[focusKey(p)] = f;
    var keys = Object.keys(focusCache);
    if (keys.length > 400) delete focusCache[keys[0]];
    try { localStorage.setItem('famdash_focus', JSON.stringify(focusCache)); } catch (e) {}
  }
  function findFocus(p) {
    var known = focusCache[focusKey(p)];
    if (known) return Promise.resolve(known);
    return new Promise(function (resolve) {
      var done = false, fallback = { x: 0.5, y: 0.42 };
      function finish(f) { if (done) return; done = true; saveFocus(p, f); resolve(f); }
      setTimeout(function () { if (!done) { done = true; resolve(fallback); } }, 2500);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) return finish(fallback);
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
        var faces = (typeof window.FaceDetector === 'function') ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 8 }).detect(cv).catch(function () { return []; }) : Promise.resolve([]);
        faces.then(function (list) {
          if (list && list.length) {
            var sx = 0, sy = 0, sw = 0;
            list.forEach(function (f) { var b = f.boundingBox, a = b.width * b.height; sx += (b.x + b.width / 2) * a; sy += (b.y + b.height / 2) * a; sw += a; });
            var y0 = 1, y1 = 0, x0 = 1, x1 = 0;
            list.forEach(function (f) { var b = f.boundingBox; y0 = Math.min(y0, (b.y - b.height * 0.3) / h); y1 = Math.max(y1, (b.y + b.height * 1.15) / h); x0 = Math.min(x0, b.x / w); x1 = Math.max(x1, (b.x + b.width) / w); });
            return finish({ x: sx / sw / w, y: sy / sw / h, faces: list.length, by: [Math.max(0, y0), Math.min(1, y1)], bx: [x0, x1], top: Math.max(0, y0) });
          }
          var data = cx.getImageData(0, 0, w, h).data, tx = 0, ty = 0, tw = 0;
          // Where the people are: skin-toned detail, lightly weighted toward the middle. Its
          // spread (the band holding most of it) says whether a tight crop can keep everyone.
          var sk = [], skTotal = 0;
          for (var y = 1; y < h - 1; y++) {
            for (var x = 1; x < w - 1; x++) {
              var i = (y * w + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
              var lum = r * 0.3 + g * 0.59 + b * 0.11;
              var lr = (y * w + x + 1) * 4, dn = ((y + 1) * w + x) * 4;
              var edge = Math.abs(lum - (data[lr] * 0.3 + data[lr + 1] * 0.59 + data[lr + 2] * 0.11)) + Math.abs(lum - (data[dn] * 0.3 + data[dn + 1] * 0.59 + data[dn + 2] * 0.11));
              var skin = (r > 95 && g > 40 && b > 20 && r > g && r > b && r - Math.min(g, b) > 15 && Math.abs(r - g) > 15) ? 3 : 1;
              var sat = Math.max(r, g, b) - Math.min(r, g, b);
              var dx = x / w - 0.5, dy = y / h - 0.45, center = 1.2 - Math.min(1, Math.sqrt(dx * dx + dy * dy) * 1.6);
              var wt = (edge + sat * 0.15) * skin * center;
              tx += x * wt; ty += y * wt; tw += wt;
              if (skin > 1) { var dd = Math.sqrt(dx * dx + dy * dy), sw2 = (edge + 6) * Math.max(0.15, Math.min(1.3, 1.3 - dd * 1.4)); sk.push([x / w, y / h, sw2]); skTotal += sw2; }
            }
          }
          if (!tw) return finish(fallback);
          var out = { x: tx / tw / w, y: ty / tw / h };
          if (sk.length > w * h * 0.01) {
            var band = function (k) {
              sk.sort(function (a, b) { return a[k] - b[k]; });
              var lo = null, hi = null, c = 0;
              for (var j = 0; j < sk.length; j++) { c += sk[j][2]; if (lo === null && c >= skTotal * 0.12) lo = sk[j][k]; if (c >= skTotal * 0.88) { hi = sk[j][k]; break; } }
              return [lo, hi === null ? sk[sk.length - 1][k] : hi];
            };
            out.by = band(1); out.bx = band(0);
            // Where the highest heads are: the top few percent of the skin, sorted by height.
            sk.sort(function (a, b) { return a[1] - b[1]; });
            for (var q = 0, cq = 0; q < sk.length; q++) { cq += sk[q][2]; if (cq >= skTotal * 0.04) { out.top = Math.max(0, sk[q][1] - 0.05); break; } }
          }
          finish(out);
        });
      };
      img.onerror = function () { finish(fallback); };
      img.src = '/api/photo-thumb?u=' + encodeURIComponent(p.u) + '&w=160';
    });
  }
  // Can a photo fill a screen of this shape without cutting anyone off? Wide enough overlap
  // always crops; otherwise it crops only when the band where the people are fits in view.
  function cropFits(p, f, screenAspect) {
    var a = p.w && p.h ? p.w / p.h : 1.5, k = Math.min(a / screenAspect, screenAspect / a);
    if (k >= FIT_BELOW) return true;
    if (k < 0.2 || !f || !f.by) return false;
    if (a < screenAspect) {
      // Tall photo: the heads and most of the people have to fit, heads first.
      var top = f.top != null ? Math.min(f.top, f.by[0]) : f.by[0] - 0.06;
      return f.by[1] - Math.max(0, top) <= k * 1.08;
    }
    return f.bx[1] - f.bx[0] <= k * 1.02;
  }
  // Place the crop so the focus sits a little above the middle, since the strip covers the bottom.
  // Where to put the subject in photo mode: the middle of the clear part of the screen,
  // above the blurred strip with the clock and week, so faces stay out of the blur.
  function clearTarget(el, H) {
    var root = el.closest && el.closest('.photomode');
    var info = root && root.querySelector('.pm-info'), blur = root && root.querySelector('.pm-blur');
    var top = H;
    [info, blur].forEach(function (x) {
      if (!x) return;
      var r = x.getBoundingClientRect();
      if (r.height > 0 && r.top > 0) top = Math.min(top, r.top);
    });
    var t = (top / H) * 0.48;
    return Math.max(0.24, Math.min(0.45, t));
  }
  function placeCrop(el, p, f, targetY) {
    var box = el.parentNode && el.parentNode.getBoundingClientRect ? el.parentNode.getBoundingClientRect() : null;
    var W = box && box.width ? box.width : window.innerWidth, H = box && box.height ? box.height : window.innerHeight, aspect = p.w && p.h ? p.w / p.h : 1.5;
    var iw, ih;
    // Photo mode: when filling the screen would throw away more than half the photo (a portrait
    // photo on a wide screen, say), show the whole photo over a blurred copy of itself instead.
    var fit = el.classList && el.classList.contains('pm-img') && !cropFits(p, f, W / H);
    if (el.classList && el.classList.contains('pm-img')) el.classList.toggle('fit', fit);
    if (fit) {
      if (W / H > aspect) { ih = H; iw = H * aspect; } else { iw = W; ih = W / aspect; }
      var t = targetY || clearTarget(el, H);
      // Across: centre the photo. Down (a wide photo on a tall screen): centre it in the clear
      // part above the strip.
      var fy = ih >= H - 1 ? 50 : Math.max(0, Math.min(H - ih, t * H - ih / 2)) / (H - ih) * 100;
      el.style.objectPosition = '50% ' + fy.toFixed(1) + '%';
      el._focus = f; el._photo = p; el._ty = targetY; el._fit = true;
      return true;
    }
    if (W / H > aspect) { iw = W; ih = W / aspect; } else { ih = H; iw = H * aspect; }
    function pos(focus, img, box, target) {
      var extra = img - box;
      if (extra <= 1) return 50;
      var off = Math.min(extra, Math.max(0, focus * img - box * target));
      return off / extra * 100;
    }
    var ty = targetY || clearTarget(el, H);
    var px = pos(f.x, iw, W, 0.5), py = pos(f.y, ih, H, ty);
    // A tight crop of a tall photo: centre the people's band where the subject goes, and keep
    // all of the band on screen.
    if (f.by && W / H > aspect && Math.min(aspect / (W / H), (W / H) / aspect) < FIT_BELOW && ih - H > 1) {
      var mid = (f.by[0] + f.by[1]) / 2, off = mid * ih - ty * H;
      off = Math.max(f.by[1] * ih - H, Math.min(f.by[0] * ih, off));
      py = Math.max(0, Math.min(ih - H, off)) / (ih - H) * 100;
    }
    // Never cut off heads: whatever the crop, the top of the frame stays above the highest
    // head, with a little room. If that means losing feet at the bottom, so be it, since the
    // bottom sits under the blurred strip anyway.
    if (ih - H > 1) {
      var spare = 1 - H / ih, wt = py / 100 * spare;
      var head = f.top != null ? f.top : f.by ? f.by[0] - 0.06 : f.y - 0.3;
      head = Math.max(0, head - 0.03);
      if (wt > head) py = spare > 0 ? head / spare * 100 : 0;
    }
    el.style.objectPosition = px.toFixed(1) + '% ' + py.toFixed(1) + '%';
    el._focus = f; el._photo = p; el._ty = targetY; el._fit = false;
    return false;
  }
  var FIT_BELOW = 0.5;
  // Keep a photo's blurred twins and the blurred backdrop in step with how the photo is shown.
  function syncLayers(i, im) {
    var tw = photo.el.querySelectorAll('.pm-bw')[i], bk = photo.el.querySelectorAll('.pm-back')[i];
    if (tw) tw.querySelectorAll('img').forEach(function (t) { t.style.objectPosition = im.style.objectPosition; t.classList.toggle('fit', !!im._fit); });
    if (bk) bk.classList.toggle('on', !!im._fit);
  }
  window.addEventListener('resize', function () {
    if (!photo.on || !photo.el) return;
    photo.el.querySelectorAll('.pm-img').forEach(function (im, i) { if (im._focus) { placeCrop(im, im._photo, im._focus, im._ty); syncLayers(i, im); } });
  });

  /* A photo card on the dashboard that shows the album too. It lives outside the
     re-drawn page so it doesn't reload every minute. */
  var card = { el: null, i: 0, timer: null, loading: false, front: 0 };
  // The frame's photo across the top, like a wall calendar. One photo per picture, cropped
  // with the same people-aware rules as photo mode, or shown whole over a blurred copy.
  function mountStillPhoto() {
    var box = document.getElementById('stillPhoto');
    if (!box) return;
    function show(list) {
      if (!list || !list.length) { box.classList.add('empty'); return; }
      if (!state.stillPick) {
        var wide = list.filter(function (q) { return q.w && q.h && q.w / q.h >= 1.2; });
        var pool = wide.length ? wide : list;
        state.stillPick = pool[params.get('seed') ? (parseInt(params.get('seed'), 10) || 0) % pool.length : Math.floor(Math.random() * pool.length)];
      }
      var p = state.stillPick, img = box.querySelector('.sp-img'), back = box.querySelector('.sp-back');
      var url = p.u + '=w2000';
      findFocus(p).then(function (f) {
        var r = box.getBoundingClientRect();
        var fit = !cropFits(p, f, r.width / Math.max(1, r.height));
        img.classList.toggle('fit', fit);
        if (!fit) placeCrop(img, p, f, 0.45);
        back.src = url; img.src = url;
      });
    }
    if (photo.list && photo.list.length) show(photo.list);
    else api('/api/photos').then(function (r) { photo.list = r.photos || []; show(photo.list); }).catch(function () { box.classList.add('empty'); });
  }
  function photoSlot() {
    var ph = state.data && state.data.photos;
    return ph && ph.album && !EINK && !STILL ? '<div id="photoSlot"></div>' : '';
  }
  function mountPhotoCard() {
    var slot = document.getElementById('photoSlot');
    if (!slot) return;
    if (!card.el) {
      card.el = document.createElement('button');
      card.el.className = 'panel photo-card';
      card.el.setAttribute('aria-label', 'Photo mode');
      card.el.innerHTML = '<img alt=""><img alt=""><span class="pc-hint">' + PHOTO_ICON + '</span>';
      card.el.addEventListener('click', function (e) { e.stopPropagation(); startPhotos(true); });
    }
    slot.appendChild(card.el);
    if (photo.list && photo.list.length) { if (!card.timer) startCard(); return; }
    if (card.loading) return;
    card.loading = true;
    api('/api/photos').then(function (r) {
      if (r.photos && r.photos.length) { photo.list = r.photos; startCard(); }
      else if (card.el.parentNode) card.el.parentNode.removeChild(card.el);
    }).catch(function () {});
  }
  // Pick up photos added to or removed from the album. The server re-reads the album at most
  // once an hour; screens that stay open check it every 30 minutes.
  function refreshAlbum() {
    if (!photo.list || DEMO) return;
    api('/api/photos').then(function (r) {
      if (!r.photos || !r.photos.length) return;
      var key = function (l) { return l.map(function (x) { return x.u; }).join('|'); };
      if (key(r.photos) === key(photo.list)) return;
      photo.list = r.photos;
      photo.order = shuffle(r.photos.slice()); photo.i = 0;
      card.order = shuffle(r.photos.slice()); card.i = 0;
    }).catch(function () {});
  }
  if (!EINK) setInterval(refreshAlbum, 30 * 60 * 1000);
  function startCard() {
    if (card.timer) return;
    card.order = shuffle(photo.list.slice());
    cardNext();
    var secs = (state.data.photos && state.data.photos.seconds) || 60;
    card.timer = setInterval(function () { if (!photo.on && document.body.contains(card.el)) cardNext(); }, Math.max(30, secs) * 1000);
  }
  function cardNext() {
    var p = card.order[card.i++ % card.order.length];
    if (!p || !p.u) return;
    var imgs = card.el.querySelectorAll('img'), back = imgs[1 - card.front];
    var w = Math.min(1200, Math.round((card.el.clientWidth || 400) * Math.min(window.devicePixelRatio || 1, 2) * 1.4));
    findFocus(p).then(function (f) {
      back.onload = function () {
        placeCrop(back, p, f, 0.45);
        back.classList.add('show');
        imgs[card.front].classList.remove('show');
        card.front = 1 - card.front;
      };
      back.src = p.u + '=w' + w;
    });
  }
  function startPhotos(asked) {
    if (photo.on || EINK) return;
    var cfgPhotos = state.data && state.data.photos;
    if (DEMO && (!cfgPhotos || !cfgPhotos.album)) { photo.list = [{ u: '' }]; photo.order = photo.list; photo.i = 0; showPhotoMode(); return; }
    if (!cfgPhotos || !cfgPhotos.album) {
      if (asked) openSheet('<h2>Photo mode</h2><p>Paste a shared Google Photos album link in <a href="/settings">Settings</a> first, then this button shows its photos.</p>');
      return;
    }
    var ready = photo.list ? Promise.resolve({ photos: photo.list }) : api('/api/photos');
    ready.then(function (r) {
      if (!r.photos || !r.photos.length) {
        if (asked) openSheet('<h2>Photo mode</h2><p>' + esc(r.error || 'The album has no photos yet.') + '</p>');
        return;
      }
      photo.list = r.photos;
      photo.order = shuffle(r.photos.slice());
      photo.i = 0;
      showPhotoMode();
    }).catch(function (err) { if (asked) openSheet('<h2>Photo mode</h2><p>' + esc(err.message) + '</p>'); });
  }
  function showPhotoMode() {
    sheet.hidden = true;
    photo.on = true;
    var el = document.createElement('div');
    el.className = 'photomode';
    el.innerHTML = '<img class="pm-back" alt=""><img class="pm-back" alt=""><img class="pm-img" alt=""><img class="pm-img" alt=""><div class="pm-bw"><img class="pm-bimg" alt=""><img class="pm-bimg far" alt=""></div><div class="pm-bw"><img class="pm-bimg" alt=""><img class="pm-bimg far" alt=""></div>' +
      '<div class="pm-blur"><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="pm-info"></div>';
    document.body.appendChild(el);
    document.body.classList.add('in-photos');
    photo.el = el;
    el.addEventListener('click', stopPhotos);
    nextPhoto();
    drawPhotoInfo();
    if (STILL) return; // one photo per picture; the frame asks for a new picture itself
    var secs = (state.data.photos && state.data.photos.seconds) || 60;
    photo.timer = setInterval(nextPhoto, secs * 1000);
    photo.clock = setInterval(drawPhotoInfo, 30 * 1000);
  }
  function nextPhoto() {
    if (!photo.on) return;
    // Only photos shaped like the screen: portrait photos on a portrait screen, landscape ones
    // on a landscape screen, so each fills the screen. If the album has none of that shape,
    // any photo will do.
    var box = photo.el.getBoundingClientRect(), tall = (box.height || window.innerHeight) > (box.width || window.innerWidth);
    var suits = function (q) { return !q.w || !q.h || (tall ? q.h > q.w : q.w >= q.h); };
    var any = photo.order.some(suits), p, tries = 0;
    do {
      p = photo.order[photo.i % photo.order.length];
      photo.i++;
      if (photo.i % photo.order.length === 0) shuffle(photo.order);
    } while (any && !suits(p) && ++tries < photo.order.length * 2);
    var imgs = photo.el.querySelectorAll('.pm-img');
    if (!p.u) return;
    var back = imgs[1 - photo.front], url = sizedUrl(p);
    findFocus(p).then(function (f) {
      if (!photo.on) return;
      placeCrop(back, p, f);
      // A blurred twin of the photo, a little larger than the screen, keeps the blur
      // full strength right to the bottom edge (a backdrop blur thins out at the edge).
      // Two layers: one lined up exactly with the photo for the feathered part, and one
      // drawn past the screen edges so the very bottom has no thin edge.
      var twins = photo.el.querySelectorAll('.pm-bw'), twin = twins[1 - photo.front];
      var backs = photo.el.querySelectorAll('.pm-back');
      back.onload = function () {
        if (twin) {
          twin.querySelectorAll('img').forEach(function (im) { im.src = url; });
          twin.classList.add('show'); twins[photo.front].classList.remove('show');
        }
        if (back._fit) backs[1 - photo.front].src = url;
        syncLayers(1 - photo.front, back);
        backs[1 - photo.front].classList.add('show'); backs[photo.front].classList.remove('show');
        back.classList.add('show');
        imgs[photo.front].classList.remove('show');
        photo.front = 1 - photo.front;
      };
      back.onerror = function () { setTimeout(nextPhoto, 1000); };
      back.src = url;
    });
  }
  function stopPhotos() {
    if (!photo.on || SAVER) return;
    photo.on = false;
    clearInterval(photo.timer); clearInterval(photo.clock);
    if (photo.el) photo.el.parentNode.removeChild(photo.el);
    photo.el = null;
    document.body.classList.remove('in-photos');
    photo.lastInput = Date.now();
    renderDashboard();
  }
  function drawPhotoInfo() {
    var d = state.data;
    if (!photo.on || !d) return;
    var tz = d.tz, today = d.today, nowMs = Date.now();
    var nowTime = new Date().toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).replace(/\s?(AM|PM)$/, '');
    var ampm = /PM/.test(new Date().toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric' })) ? 'pm' : 'am';
    var w0 = (d.weather.days || [])[0], n = d.weather.now;
    var wx = n ? '<div class="pm-wx"><div class="pm-now">' + (n.line || '') + '<span class="pm-temp">' + n.temp + '°</span></div>' +
      '<div class="pm-cond">' + esc(n.text) + (w0 && w0.high != null ? '<span>H ' + w0.high + '° · L ' + (w0.low != null ? w0.low : '–') + '°</span>' : '') + '</div></div>' : '';
    function evLine(e) {
      var col = calColor(e);
      return '<li class="pm-chip' + (col === '#ffffff' ? ' plain' : '') + '" style="--ec:' + esc(col) + '"><span class="pm-et">' + esc(e.title) + '</span>' + (e.allDay ? '' : '<span class="pm-t">' + esc(fmtTime(e.start, tz)) + '</span>') + '</li>';
    }
    function dayEvents(date, onlyAhead) {
      return d.events.filter(function (e) {
        if (!(e.startDate <= date && e.endDate >= date) || !visibleForPerson(e)) return false;
        return !onlyAhead || e.allDay || new Date(e.end).getTime() > nowMs;
      }).sort(function (a, b) { return (a.allDay ? 0 : 1) - (b.allDay ? 0 : 1) || (a.start < b.start ? -1 : 1); });
    }
    var wxBy = {};
    (d.weather.days || []).forEach(function (x) { wxBy[x.date] = x; });
    var nStrip = stripCols(); state.stripShown = nStrip;
    var days = d.dates.slice(0, nStrip).map(function (date, i) {
      var evs = dayEvents(date, i === 0), w2 = wxBy[date], meal = d.meals.byDate ? d.meals.byDate[date] : null;
      return '<div class="pm-day' + (i === 0 ? ' today' : '') + '">' +
        '<div class="pm-dh"><span class="pm-dd">' + parseInt(date.slice(8), 10) + '</span><span class="pm-dn">' + DAY[dowOf(date)] + '</span></div>' +
        (w2 ? '<div class="pm-dwx">' + (w2.line || '') + '<b>' + (w2.high != null ? w2.high + '°' : '') + '</b><em>' + (w2.low != null ? w2.low + '°' : '') + '</em></div>' : '') +
        '<ul>' + (evs.slice(0, 2).map(evLine).join('') || '<li class="pm-free">Free</li>') + '</ul>' +
        (evs.length > 2 ? '<div class="pm-more">+' + (evs.length - 2) + ' more</div>' : '') +
        (meal ? '<div class="pm-meal">' + (d.weather.forkSvg || '') + '<span>' + esc(meal.title) + '</span></div>' : '') + '</div>';
    }).join('');
    photo.el.querySelector('.pm-info').innerHTML =
      '<div class="pm-top"><div class="pm-clock">' + (STILL
        ? '<div class="pm-date">' + esc(new Date().toLocaleDateString('en-US', { timeZone: tz, weekday: 'long' })) + '<small>' + esc(new Date().toLocaleDateString('en-US', { timeZone: tz, month: 'long', day: 'numeric' })) + ' · Updated ' + esc(nowTime) + ' ' + ampm + '</small></div>'
        : '<div class="pm-time">' + esc(nowTime) + '<small>' + ampm + '</small></div>') + '</div>' + wx + '</div>' +
      '<div class="pm-week" style="grid-template-columns:repeat(' + nStrip + ',minmax(0,1fr))">' + days + '</div>';
  }
  ['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach(function (ev) {
    window.addEventListener(ev, function () { photo.lastInput = Date.now(); }, { passive: true });
  });
  // Coming back to a page left in the background counts as use, so it doesn't open on the screensaver.
  // A soft shadow under the person bar once it is stuck at the top of a scrolled page.
  function markStuck() {
    var bar = app.querySelector('.whobar');
    if (bar) bar.classList.toggle('stuck', bar.getBoundingClientRect().top <= (parseFloat(getComputedStyle(bar).top) || 0) + 1 && window.scrollY > 4);
  }
  window.addEventListener('scroll', markStuck, { passive: true });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) photo.lastInput = Date.now(); });
  // Phones never drift into the screensaver: it's for wall screens and computers left open.
  var PHONE = /iPhone|iPod|Android.*Mobile/.test(navigator.userAgent) || Math.min(screen.width, screen.height) < 600;
  function checkIdle() {
    if (PHONE || STILL || photo.on || !state.data || !sheet.hidden || location.pathname !== '/') return;
    if (Date.now() - photo.lastInput > IDLE_MINUTES * 60 * 1000) startPhotos(false);
  }

  /* ---------- chores editor ---------- */
  var editing = null;
  var CHORE_ICONS = {};
  function choresPage() {
    Promise.all([api('/api/settings'), api('/api/chores'), api('/api/chore-icons')]).then(function (r) {
      CHORE_ICONS = r[2] || {};
      var cfg = r[0], chores = r[1];
      state.data = state.data || { people: cfg.people };
      state.data.people = cfg.people;
      drawChores(cfg.people, chores);
    }).catch(function (err) { app.innerHTML = '<div class="page">Couldn\'t load chores: ' + esc(err.message) + '</div>'; });
  }
  function whenText(c) {
    var days = (c.days || []).map(function (d) { return DAY[d]; }).join(', ');
    if (c.freq === 'bonus') return c.again ? 'Bonus job, any time' : 'Bonus job, once';
    if (c.freq === 'daily') return 'Every day';
    if (c.freq === 'once') return 'Just on ' + new Date(c.date + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
    if (c.freq === 'weekly') return (c.days || []).length === 7 ? 'Every day' : 'Every ' + days;
    if (c.freq === 'biweekly') return 'Every other ' + days;
    if (c.monthMode === 'nth') return ({ 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', '-1': 'Last' })[c.nth] + ' ' + LONGDAY[c.nthWeekday] + ' of each month';
    return 'Monthly on day ' + c.monthDay;
  }
  function drawChores(people, chores) {
    var html = '<div class="page"><a class="back" href="/">← Dashboard</a><h1>Chores</h1>' +
      '<button class="btn" id="add">Add a chore</button><div id="form"></div>';
    var bonus = chores.filter(function (c) { return c.freq === 'bonus'; });
    chores = chores.filter(function (c) { return c.freq !== 'bonus'; }).concat(bonus);
    people.forEach(function (p) {
      var mine = chores.filter(function (c) { return c.freq !== 'bonus' && c.people.indexOf(p.id) >= 0; });
      html += '<div class="who" style="margin-top:18px">' + avatar(p) + esc(p.name) + '</div>';
      if (!mine.length) html += '<div class="none">No chores yet</div>';
      mine.forEach(function (c) {
        html += '<div class="row pc-' + esc(p.color) + '"><span class="ci big">' + iconSvg(c.icon || autoIcon(c), CHORE_ICONS) + '</span><div class="grow"><b>' + esc(c.title) + '</b><small>' + esc(whenText(c)) + (c.people.length > 1 && c.freq !== 'bonus' ? (c.each ? ' · each their own' : ' · shared') : '') + '</small></div>' +
          '<button class="btn ghost" data-edit="' + esc(c.id) + '">Edit</button></div>';
      });
    });
    html += '<div class="who" style="margin-top:22px">Bonus jobs</div>';
    if (!bonus.length) html += '<div class="none">None yet. Add a chore and pick Bonus job.</div>';
    bonus.forEach(function (c) {
      var by = c.claimed ? people.filter(function (x) { return x.id === c.claimed.pid; })[0] : null;
      html += '<div class="row' + (c.claimed ? ' claimed' : '') + '"><span class="ci big">' + iconSvg(c.icon || c.iconName || 'sparkle', CHORE_ICONS) + '</span><div class="grow"><b>' + esc(c.title) + '</b><small>' + (c.claimed ? 'Done by ' + esc(by ? by.name : 'someone') + ' on ' + esc(new Date(c.claimed.date + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })) + ' · ' : '') + esc(whenText(c)) + (c.people.length ? ' · ' + c.people.map(function (id) { var p = people.filter(function (x) { return x.id === id; })[0]; return p ? esc(p.name) : ''; }).join(', ') : ' · anyone') + '</small></div>' +
        '<button class="btn ghost" data-edit="' + esc(c.id) + '">Edit</button></div>';
    });
    html += '</div>';
    app.className = '';
    app.innerHTML = html;
    playIntro();
    document.getElementById('add').onclick = function () { editing = { people: [], freq: 'weekly', days: [], monthMode: 'date', monthDay: 1, nth: 1, nthWeekday: 6, start: todayStr() }; drawForm(people, chores); };
    // Arrived from the dashboard's "Add a chore": open the form straight away, for that person if one was picked.
    if (params.get('add') === '1' && !state.addOpened) {
      state.addOpened = true;
      var forP = params.get('p');
      editing = { people: forP && people.some(function (x) { return x.id === forP; }) ? [forP] : [], freq: 'weekly', days: [], monthMode: 'date', monthDay: 1, nth: 1, nthWeekday: 6, start: todayStr() };
      drawForm(people, chores);
      if (history.replaceState) history.replaceState(null, '', '/chores');
    }
    app.querySelectorAll('[data-edit]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-edit');
        editing = JSON.parse(JSON.stringify(chores.filter(function (c) { return c.id === id; })[0]));
        drawForm(people, chores);
      };
    });
  }
  function autoIcon(c) { return c.iconName || ''; }
  function todayStr() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  }
  function drawForm(people, chores) {
    var c = editing;
    var f = document.getElementById('form');
    var freqs = [['weekly', 'Weekly'], ['biweekly', 'Every other week'], ['monthly', 'Monthly'], ['bonus', 'Bonus job']];
    var html = '<form class="edit" onsubmit="return false">' +
      '<label>Chore</label><input type="text" id="title" maxlength="80" placeholder="Take out the trash" value="' + esc(c.title || '') + '">' +
      '<label>Who</label><div class="pills">' + people.map(function (p) {
        return '<button type="button" class="pill' + (c.people.indexOf(p.id) >= 0 ? ' on' : '') + '" data-who="' + esc(p.id) + '">' + esc(p.name) + '</button>';
      }).join('') + '</div>' +
      (c.people.length > 1 && c.freq !== 'bonus' ? '<div class="seg two" style="grid-template-columns:1fr 1fr;margin-top:10px"><button type="button" class="' + (!c.each ? 'on' : '') + '" data-each="0">One shared job</button><button type="button" class="' + (c.each ? 'on' : '') + '" data-each="1">Each person does their own</button></div><div class="hint">' + (c.each ? 'Everyone checks off their own, like brushing teeth.' : 'When anyone checks it off, it\'s done for everyone, like cleaning the kitchen.') + '</div>' : '') +
      '<label>Repeats</label><div class="pills">' + freqs.map(function (x) {
        return '<button type="button" class="pill' + (c.freq === x[0] ? ' on' : '') + '" data-freq="' + x[0] + '">' + x[1] + '</button>';
      }).join('') + '</div>';
    if (c.freq === 'bonus') {
      html += '<div class="hint">A bigger, optional job in the bonus bucket. Whoever does it earns a streak shield, which saves their streak on a day they miss. Leave Who empty so anyone can do it.</div>' +
        '<label class="check"><input type="checkbox" id="again"' + (c.again ? ' checked' : '') + '> Keep it in the bucket after it\'s done</label>';
    } else if (c.freq !== 'monthly') {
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
    html += '<label>Icon</label><div class="iconpick"><button type="button" class="ip' + (!c.icon ? ' on' : '') + '" data-icon="">Auto</button>' +
      Object.keys(CHORE_ICONS).map(function (n) {
        return '<button type="button" class="ip' + (c.icon === n ? ' on' : '') + '" data-icon="' + n + '" title="' + n.replace(/-/g, ' ') + '">' + iconSvg(n, CHORE_ICONS) + '</button>';
      }).join('') + '</div><div class="hint">Auto picks an icon from the chore\'s name.</div>';
    html += '<div class="actions"><button class="btn" id="save">Save</button><button class="btn ghost" id="cancel">Cancel</button>' +
      (c.id ? '<button class="btn danger" id="del">Delete</button>' : '') + '</div></form>';
    f.innerHTML = html;
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var title = document.getElementById('title');
    function keep() { c.title = title.value; }
    f.querySelectorAll('[data-who]').forEach(function (b) { b.onclick = function () { keep(); var id = b.getAttribute('data-who'); var i = c.people.indexOf(id); if (i >= 0) c.people.splice(i, 1); else c.people.push(id); drawForm(people, chores); }; });
    f.querySelectorAll('[data-freq]').forEach(function (b) { b.onclick = function () { keep(); c.freq = b.getAttribute('data-freq'); drawForm(people, chores); }; });
    f.querySelectorAll('[data-day]').forEach(function (b) { b.onclick = function () { keep(); var n = Number(b.getAttribute('data-day')); var i = c.days.indexOf(n); if (i >= 0) c.days.splice(i, 1); else c.days.push(n); drawForm(people, chores); }; });
    f.querySelectorAll('[data-icon]').forEach(function (b) { b.onclick = function () { keep(); c.icon = b.getAttribute('data-icon'); drawForm(people, chores); }; });
    f.querySelectorAll('[data-each]').forEach(function (b) { b.onclick = function () { keep(); c.each = b.getAttribute('data-each') === '1'; drawForm(people, chores); }; });
    f.querySelectorAll('[data-mm]').forEach(function (b) { b.onclick = function () { keep(); c.monthMode = b.getAttribute('data-mm'); drawForm(people, chores); }; });
    document.getElementById('cancel').onclick = function () { f.innerHTML = ''; editing = null; };
    document.getElementById('save').onclick = function () {
      keep();
      var s = document.getElementById('start'); if (s) c.start = s.value;
      var md = document.getElementById('monthDay'); if (md) c.monthDay = Number(md.value);
      var n = document.getElementById('nth'); if (n) c.nth = Number(n.value);
      var nw = document.getElementById('nthWeekday'); if (nw) c.nthWeekday = Number(nw.value);
      var ag = document.getElementById('again'); if (ag) c.again = ag.checked;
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
    function sec(title, hint, body, extra) {
      return '<section class="sec"' + (extra || '') + '><h2>' + title + '</h2>' + (hint ? '<p class="hint">' + hint + '</p>' : '') + body + '</section>';
    }
    function lbl(t, forId) { return '<label class="lbl"' + (forId ? ' for="' + forId + '"' : '') + '>' + t + '</label>'; }
    function seg(items) {
      return '<div class="seg" style="grid-template-columns:repeat(' + items.length + ',1fr)">' + items.map(function (x) {
        return '<button type="button" class="' + (x.on ? 'on' : '') + '" ' + x.attr + '>' + x.label + '</button>';
      }).join('') + '</div>';
    }
    var html = '<div class="page set"><a class="back" href="/">← Dashboard</a><h1>Settings</h1><form onsubmit="return false">';

    // Family
    var fam = lbl('Name on the dashboard', 'familyName') + '<input type="text" id="familyName" maxlength="40" value="' + esc(cfg.familyName || 'Our Family') + '">' +
      lbl('People') + '<div class="plist">';
    cfg.people.forEach(function (p, i) {
      fam += '<div class="prow pc-' + esc(p.color) + '">' + avatar(p) +
        '<input type="text" data-pname="' + i + '" value="' + esc(p.name) + '" aria-label="Name">' +
        '<select data-pcolor="' + i + '" aria-label="Colour">' + COLORS.map(function (c) { return '<option' + (p.color === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>' +
        '<label class="btn ghost sm">Photo<input type="file" accept="image/*" data-photo="' + esc(p.id) + '" hidden></label></div>';
    });
    fam += '</div>';
    html += sec('Family', '', fam);

    // Calendars
    var cals = '';
    var EVERY = '<span class="av evry">' + '<svg viewBox="0 0 256 256" width="26" height="26" aria-hidden="true" fill="currentColor"><path d="M230.4,219.19A8,8,0,0,1,224,232H32a8,8,0,0,1-6.4-12.8A67.88,67.88,0,0,1,53,197.51a40,40,0,1,1,53.93,0,67.42,67.42,0,0,1,21,14.29,67.42,67.42,0,0,1,21-14.29,40,40,0,1,1,53.93,0A67.85,67.85,0,0,1,230.4,219.19ZM27.2,126.4a8,8,0,0,0,11.2-1.6,52,52,0,0,1,83.2,0,8,8,0,0,0,12.8,0,52,52,0,0,1,83.2,0,8,8,0,0,0,12.8-9.61A67.85,67.85,0,0,0,203,93.51a40,40,0,1,0-53.93,0,67.42,67.42,0,0,0-21,14.29,67.42,67.42,0,0,0-21-14.29,40,40,0,1,0-53.93,0A67.88,67.88,0,0,0,25.6,115.2,8,8,0,0,0,27.2,126.4Z"/></svg>' + '</span>';
    cfg.calendars.forEach(function (c, i) {
      var all = c.people.indexOf('all') >= 0;
      cals += '<div class="calcard"><div class="calhead"><input type="text" class="fname" data-cname="' + i + '" maxlength="30" placeholder="Calendar name" value="' + esc(c.name) + '" aria-label="Calendar name">' +
        '<span class="calright">' + (c.connected ? '<span class="badge ok">Connected</span>' : '<span class="badge no">Not connected</span>') +
        '<button type="button" class="undo" data-cdel="' + i + '" aria-label="Remove ' + esc(c.name || 'calendar') + '" title="Remove calendar">×</button></span></div>' +
        '<input type="url" data-curl="' + i + '" aria-label="' + esc(c.name) + ' calendar address" placeholder="' + (c.connected ? 'Paste a new address to replace it' : 'Paste the secret iCal address') + '">' +
        lbl('Colour') + '<div class="gcolors"><button type="button" class="gc auto' + (c.color ? '' : ' on') + '" data-cc="' + i + ':" title="Person colour">Auto</button>' +
        GCOLORS.map(function (g) { return '<button type="button" class="gc' + (c.color === g[1] ? ' on' : '') + '" data-cc="' + i + ':' + g[1] + '" title="' + g[0] + '" aria-label="' + g[0] + '" style="--g:' + g[1] + '"></button>'; }).join('') + '</div>' +
        lbl('Shows for') + '<div class="whoseg" style="grid-template-columns:repeat(' + (cfg.people.length + 1) + ',1fr)">' +
        '<button type="button" class="wseg' + (all ? ' on' : '') + '" data-cp="' + i + ':all">' + EVERY + '<span>Everyone</span></button>' +
        cfg.people.map(function (p) {
          return '<button type="button" class="wseg pc-' + esc(p.color) + (!all && c.people.indexOf(p.id) >= 0 ? ' on' : '') + '" data-cp="' + i + ':' + esc(p.id) + '">' + avatar(p) + '<span>' + esc(p.name) + '</span></button>';
        }).join('') + '</div></div>';
    });
    cals += '<button type="button" class="btn ghost wide" id="addCal">Add a calendar</button>';
    html += sec('Calendars', 'In Google Calendar on a computer, open Settings, pick the calendar and copy <b>Secret address in iCal format</b>. Paste it here. Other apps\' iCal or webcal links work too. It stays on the server and never shows on screens.', cals);

    // Trips
    cfg.trips = cfg.trips || [];
    cfg.tripOverrides = cfg.tripOverrides || {};
    var trips = '<div id="foundTrips"><p class="hint">Looking through your calendars…</p></div>';
    if (cfg.trips.length) trips += lbl('Added by hand');
    cfg.trips.forEach(function (t, i) {
      trips += '<div class="tcard"><div class="tline"><input type="text" data-tname="' + i + '" maxlength="40" placeholder="Where to?" value="' + esc(t.name) + '" aria-label="Trip name">' +
        '<button type="button" class="undo" data-tdel="' + i + '" aria-label="Remove trip">×</button></div>' +
        '<div class="tdates"><label class="mini">Leave<input type="date" data-tstart="' + i + '" value="' + esc(t.start) + '"></label>' +
        '<label class="mini">Back<input type="date" data-tend="' + i + '" value="' + esc(t.end || '') + '"></label></div></div>';
    });
    trips += '<button type="button" class="btn ghost wide" id="addTrip">Add a trip by hand</button>' +
      lbl('Packing heads-up', 'packDays') + '<select id="packDays">' + [0, 3, 5, 7, 10, 14].map(function (n) {
        return '<option value="' + n + '"' + ((cfg.packDays == null ? 7 : cfg.packDays) === n ? ' selected' : '') + '>' + (n === 0 ? 'Off' : n === 7 ? '1 week before' : n === 14 ? '2 weeks before' : n + ' days before') + '</option>';
      }).join('') + '</select>';
    html += sec('Trips', 'famdash finds trips in your calendars from hotel stays, flights and trip events, and counts down to the next one. Bookings that run into each other count as one trip.', trips);

    // Streak pause
    cfg.streakPauses = cfg.streakPauses || [];
    var pz = '<label class="check"><input type="checkbox" id="pauseOnTrips"' + (cfg.pauseOnTrips !== false ? ' checked' : '') + '> Pause streaks on trip days</label>';
    cfg.streakPauses.forEach(function (r, i) {
      pz += '<div class="tcard"><div class="tdates"><label class="mini">From<input type="date" data-pstart="' + i + '" value="' + esc(r.start) + '"></label>' +
        '<label class="mini">Through<input type="date" data-pend="' + i + '" value="' + esc(r.end || '') + '"></label>' +
        '<button type="button" class="undo" data-pdel="' + i + '" aria-label="Remove pause">×</button></div></div>';
    });
    pz += '<button type="button" class="btn ghost wide" id="addPause">Pause streaks for other dates</button>';
    html += sec('Streak pause', 'On a paused day nobody\'s streak grows or breaks, the family\'s included. Trips come from the Trips list above, so hide a trip there if it shouldn\'t pause anything.', pz);

    // Photo mode
    var ph = cfg.photos || { album: '', seconds: 60 };
    html += sec('Photo mode', 'In Google Photos, open the album, tap Share, then <b>Create link</b> or <b>Copy link</b>, and paste it here. famdash switches to photos after ' + IDLE_MINUTES + ' minutes with no taps, or when you press the photo button. A tap goes back.',
      lbl('Shared album link', 'album') + '<input type="url" id="album" placeholder="https://photos.app.goo.gl/…" value="' + esc(ph.album) + '">' +
      lbl('Show each photo for', 'photoSecs') + '<select id="photoSecs">' + [[15, '15 seconds'], [30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [300, '5 minutes']].map(function (o) {
        return '<option value="' + o[0] + '"' + (ph.seconds === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>');

    // E-ink frames
    cfg.frames = cfg.frames || [];
    var frames = '';
    cfg.frames.forEach(function (f, i) {
      frames += '<div class="calcard"><div class="calhead"><input type="text" class="fname" data-fname="' + i + '" maxlength="20" value="' + esc(f.name) + '" aria-label="Frame name">' +
        (cfg.frames.length > 1 ? '<button type="button" class="undo" data-fdel="' + i + '" aria-label="Remove frame">×</button>' : '') + '</div>' +
        lbl('Hung') + seg([{ label: 'Portrait', attr: 'data-forient="' + i + ':portrait"', on: f.orient !== 'landscape' }, { label: 'Landscape', attr: 'data-forient="' + i + ':landscape"', on: f.orient === 'landscape' }]) +
        lbl('Shows') + seg([{ label: 'Calendar', attr: 'data-fmode="' + i + ':calendar"', on: f.mode !== 'photo' }, { label: 'Photo + 2 days', attr: 'data-fmode="' + i + ':photo"', on: f.mode === 'photo' }]) +
        (f.mode !== 'photo' ? lbl('Whose calendar') + '<select data-fview="' + i + '"><option value="family"' + (f.view === 'family' ? ' selected' : '') + '>Family</option><option value="everyone"' + (f.view === 'everyone' ? ' selected' : '') + '>Everyone</option>' +
          cfg.people.map(function (p) { return '<option value="' + esc(p.id) + '"' + (f.view === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select>' : '') +
        '<p class="hint">Picture address for this frame: <code>' + esc(location.origin) + '/frame.png?f=' + esc(f.id) + '&amp;key=</code> plus your family key.</p></div>';
    });
    if (cfg.frames.length < 4) frames += '<button type="button" class="btn ghost wide" id="addFrame">Add a frame</button>';
    html += sec('E-ink frames', 'Each wall frame has its own layout. Changes show the next time the frame wakes up.', frames);

    // Monthly race
    var ym = todayStr().slice(0, 7), mname = MONTH[Number(ym.slice(5, 7)) - 1];
    html += sec('Monthly race', 'Whoever builds the longest chore streak this month wins.',
      lbl(mname + '\'s prize', 'prize') + '<input type="text" id="prize" maxlength="80" placeholder="Picks Friday dinner" value="' + esc((cfg.prizes || {})[ym] || '') + '">');

    html += '<div class="savebar"><button class="btn wide" id="save">Save settings</button></div></form>' +
      sec('Siri and voice', 'Ask Siri for today\'s chores, add chores and check them off, add events, and switch what the frame shows, from an iPad, iPhone, Apple Watch or HomePod.', '<a class="btn ghost wide" href="/voice">Set up Siri</a>') +
      sec('Other screens', 'Add <b>?tv=1</b> to the address for a TV (it rotates through each person), or <b>?eink=1</b> for a plain black and white look. The e-ink frame uses <b>/frame.png</b>, and <b>/frame.png?p=</b> plus a person\'s id shows one person (' + cfg.people.map(function (p) { return esc(p.id); }).join(', ') + ').', '') +
      '</div>';
    app.className = '';
    app.innerHTML = html;
    playIntro();
    app.querySelectorAll('[data-cc]').forEach(function (b) {
      b.onclick = function () {
        var parts = b.getAttribute('data-cc').split(':');
        cfg.calendars[Number(parts[0])].color = parts[1];
        readInputs(cfg); drawSettings(cfg);
      };
    });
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
    function frameSet(attr, field) {
      app.querySelectorAll('[' + attr + ']').forEach(function (b) {
        b.onclick = function () { readInputs(cfg); var v = b.getAttribute(attr).split(':'); cfg.frames[Number(v[0])][field] = v[1]; drawSettings(cfg); };
      });
    }
    frameSet('data-forient', 'orient');
    frameSet('data-fmode', 'mode');
    app.querySelectorAll('[data-fdel]').forEach(function (b) { b.onclick = function () { readInputs(cfg); cfg.frames.splice(Number(b.getAttribute('data-fdel')), 1); drawSettings(cfg); }; });
    document.getElementById('addCal').onclick = function () {
      readInputs(cfg);
      cfg.calendars.push({ name: '', people: ['all'], color: '', connected: false });
      drawSettings(cfg);
      var ins = app.querySelectorAll('[data-cname]'); if (ins.length) ins[ins.length - 1].focus();
    };
    app.querySelectorAll('[data-cdel]').forEach(function (b) {
      b.onclick = function () {
        var c = cfg.calendars[Number(b.getAttribute('data-cdel'))];
        if (c.id && !confirm('Remove the ' + (c.name || 'calendar') + ' calendar from famdash? Its events stop showing once you save. Nothing changes in the calendar itself.')) return;
        readInputs(cfg); cfg.calendars.splice(Number(b.getAttribute('data-cdel')), 1); drawSettings(cfg);
      };
    });
    var af = document.getElementById('addFrame');
    if (af) af.onclick = function () { readInputs(cfg); cfg.frames.push({ id: 'frame' + (cfg.frames.length + 1), name: 'Frame ' + (cfg.frames.length + 1), orient: 'portrait', mode: 'calendar', view: 'family' }); drawSettings(cfg); };
    document.getElementById('addPause').onclick = function () { readInputs(cfg); var t = state.data && state.data.today || ''; cfg.streakPauses.push({ start: t, end: t }); drawSettings(cfg); };
    app.querySelectorAll('[data-pdel]').forEach(function (b) {
      b.onclick = function () { readInputs(cfg); cfg.streakPauses.splice(Number(b.getAttribute('data-pdel')), 1); drawSettings(cfg); };
    });
    document.getElementById('addTrip').onclick = function () { readInputs(cfg); cfg.trips.push({ name: '', start: '', end: '' }); drawSettings(cfg); };
    app.querySelectorAll('[data-tdel]').forEach(function (b) {
      b.onclick = function () { readInputs(cfg); cfg.trips.splice(Number(b.getAttribute('data-tdel')), 1); drawSettings(cfg); };
    });
    api('/api/trips').then(function (r) {
      var box = document.getElementById('foundTrips');
      if (!box) return;
      var list = r.trips || [];
      if (!list.length) { box.innerHTML = '<p class="hint">No trips found in your calendars in the next 6 months.</p>'; return; }
      box.innerHTML = list.map(function (t) {
        var o = cfg.tripOverrides[t.key] || {};
        var when = new Date(t.start + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) +
          (t.end ? ' to ' + new Date(t.end + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) : '');
        return '<div class="tcard' + (o.hidden ? ' hid' : '') + '"><div class="tline"><input type="text" data-oname="' + esc(t.key) + '" maxlength="40" placeholder="' + esc(t.autoName) + '" value="' + esc(o.name || '') + '" aria-label="Trip name">' +
          '<label class="hidebox"><input type="checkbox" data-ohide="' + esc(t.key) + '"' + (o.hidden ? ' checked' : '') + '> Hide</label></div>' +
          '<div class="tw">' + esc(when) + (t.bookings > 1 ? ' · ' + t.bookings + ' bookings' : '') + '</div></div>';
      }).join('');
      box.insertAdjacentHTML('afterbegin', '<label class="lbl">Found in your calendars</label>');
    }).catch(function () { var box = document.getElementById('foundTrips'); if (box) box.innerHTML = ''; });
    document.getElementById('save').onclick = function () {
      readInputs(cfg);
      api('/api/settings', { method: 'POST', body: cfg }).then(function (next) { drawSettings(next); alert('Saved'); })
        .catch(function (err) { alert(err.message); });
    };
  }
  function readInputs(cfg) {
    var fn = document.getElementById('familyName'); if (fn) cfg.familyName = fn.value;
    app.querySelectorAll('[data-tname]').forEach(function (i) { var t = cfg.trips[Number(i.getAttribute('data-tname'))]; if (t) t.name = i.value; });
    app.querySelectorAll('[data-tstart]').forEach(function (i) { var t = cfg.trips[Number(i.getAttribute('data-tstart'))]; if (t) t.start = i.value; });
    app.querySelectorAll('[data-tend]').forEach(function (i) { var t = cfg.trips[Number(i.getAttribute('data-tend'))]; if (t) t.end = i.value; });
    var pd = document.getElementById('packDays'); if (pd) cfg.packDays = Number(pd.value);
    var pt = document.getElementById('pauseOnTrips'); if (pt) cfg.pauseOnTrips = pt.checked;
    app.querySelectorAll('[data-pstart]').forEach(function (i) { var r = (cfg.streakPauses || [])[Number(i.getAttribute('data-pstart'))]; if (r) r.start = i.value; });
    app.querySelectorAll('[data-pend]').forEach(function (i) { var r = (cfg.streakPauses || [])[Number(i.getAttribute('data-pend'))]; if (r) r.end = i.value; });
    app.querySelectorAll('[data-fname]').forEach(function (i) { var f = cfg.frames[Number(i.getAttribute('data-fname'))]; if (f) f.name = i.value; });
    app.querySelectorAll('[data-fview]').forEach(function (i) { var f = cfg.frames[Number(i.getAttribute('data-fview'))]; if (f) f.view = i.value; });
    cfg.tripOverrides = cfg.tripOverrides || {};
    app.querySelectorAll('[data-oname]').forEach(function (i) {
      var k = i.getAttribute('data-oname'), h = app.querySelector('[data-ohide="' + k + '"]');
      cfg.tripOverrides[k] = { name: i.value.trim(), hidden: !!(h && h.checked) };
    });
    var pz = document.getElementById('prize');
    if (pz) { cfg.prize = pz.value; cfg.prizeMonth = todayStr().slice(0, 7); cfg.prizes = cfg.prizes || {}; cfg.prizes[cfg.prizeMonth] = pz.value; }
    var al = document.getElementById('album'), ps = document.getElementById('photoSecs');
    if (al && ps) cfg.photos = { album: al.value.trim(), seconds: Number(ps.value) };
    app.querySelectorAll('[data-pname]').forEach(function (i) { cfg.people[Number(i.getAttribute('data-pname'))].name = i.value; });
    app.querySelectorAll('[data-pcolor]').forEach(function (i) { cfg.people[Number(i.getAttribute('data-pcolor'))].color = i.value; });
    app.querySelectorAll('[data-curl]').forEach(function (i) { if (i.value.trim()) cfg.calendars[Number(i.getAttribute('data-curl'))].url = i.value.trim(); });
    app.querySelectorAll('[data-cname]').forEach(function (i) { var c = cfg.calendars[Number(i.getAttribute('data-cname'))]; if (c) c.name = i.value; });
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


  /* ---------- voice (Siri) setup ---------- */
  function voicePage() {
    api('/api/voice-key').then(drawVoice).catch(function (err) { app.innerHTML = '<div class="page">Couldn\'t load voice setup: ' + esc(err.message) + '</div>'; });
  }
  function drawVoice(v) {
    var base = location.origin + '/api/voice/';
    var hdr = '<b>Headers:</b> add <code>X-Famdash-Voice</code> with the value <code>' + esc(v.voiceKey) + '</code>';
    var html = '<div class="page"><a class="back" href="/settings">← Settings</a><h1>Siri and voice</h1>' +
      '<p class="hint">Build these in the Shortcuts app on each iPad (or on your iPhone, so the HomePod can run them). The shortcut\'s name is what you say to Siri. ' +
      'The voice key below can only read and add chores, check them off, add events and switch the frame\'s view, so it\'s safe inside a shortcut. Don\'t share the shortcuts outside the family, and reset the key here if one gets out.</p>' +
      '<p class="hint">For "show my dashboard" to know who\'s talking, each person builds their own shortcuts on their own iPhone and turns on Recognize My Voice and Personal Requests for the HomePod in the Home app.</p>';
    var showStep = function (view, extra) {
      return '• <i>Get Contents of URL</i>: <code>' + esc(base) + 'show</code>, POST, JSON: <code>view</code> = <code>' + view + '</code>' + (extra || '') + '<br>• ' + hdr + '<br>• <i>Speak Text</i>: Contents of URL';
    };
    html += '<div class="panel" style="margin:14px 0"><h2>The frame, for everyone</h2>' +
      '<p><b>"Show the full dashboard"</b> (also name a copy "Show the family dashboard")<br>' + showStep('full') + '</p>' +
      '<p><b>"Show the photo"</b> (back to the big photo)<br>' + showStep('photo') + '</p>' +
      '<p><b>"Check off a chore"</b> (anyone\'s chore, from a shared iPad)<br>• <i>Ask for Input</i> (Text): "Which chore?"<br>• <i>Get Contents of URL</i>: <code>' + esc(base) + 'done</code>, POST, JSON: <code>title</code> = Provided Input<br>• ' + hdr + '<br>• <i>Speak Text</i>: Contents of URL<br>' +
      '<span class="hint">Say the chore, like "unload the dishwasher". If two people have it, say whose: "Connor\'s vacuum".</span></p></div>';
    v.people.forEach(function (p) {
      var who = esc(p.id);
      html += '<div class="panel" style="margin:14px 0"><h2>' + esc(p.name) + '</h2>' +
        '<p><b>1. "' + esc(p.name) + '\'s chores"</b> (reads today\'s list)<br>• <i>Get Contents of URL</i>: <code>' + esc(base) + 'chores?person=' + who + '</code><br>• ' + hdr + '<br>• <i>Speak Text</i>: Contents of URL</p>' +
        '<p><b>2. "Add a chore for ' + esc(p.name) + '"</b><br>• <i>Ask for Input</i> (Text): "What\'s the chore, and when?"<br>• <i>Get Contents of URL</i>: <code>' + esc(base) + 'add-chore</code>, Method <b>POST</b>, Request Body <b>JSON</b>: <code>person</code> = <code>' + who + '</code>, <code>title</code> = Provided Input<br>• ' + hdr + '<br>• <i>Speak Text</i>: Contents of URL<br><span class="hint">Say it like "feed the dog tomorrow", "clean room Saturday" or "trash every Tuesday".</span></p>' +
        '<p><b>3. "Check off"</b> (one of ' + esc(p.name) + '\'s chores)<br>• <i>Ask for Input</i> (Text): "Which chore?"<br>• <i>Get Contents of URL</i>: <code>' + esc(base) + 'done</code>, POST, JSON: <code>person</code> = <code>' + who + '</code>, <code>title</code> = Provided Input<br>• ' + hdr + '<br>• <i>Speak Text</i>: Contents of URL</p>' +
        '<p><b>4. "Add to famdash"</b> (calendar event)<br>• <i>Ask for Input</i> (Text): "What\'s the event?"<br>• <i>Ask for Input</i> (Date and Time): "When is it?"<br>• <i>Format Date</i>: Provided Input, format <b>ISO 8601</b>, include time<br>• <i>Get Contents of URL</i>: <code>' + esc(base) + 'add-event</code>, POST, JSON: <code>person</code> = <code>' + who + '</code>, <code>title</code> = first Provided Input, <code>start</code> = Formatted Date<br>• ' + hdr + '<br>• <i>Speak Text</i>: Contents of URL</p>' +
        '<p><b>5. "Show my dashboard"</b> (on ' + esc(p.name) + '\'s own iPhone; it shows for 30 minutes, then the frame goes back)<br>' + showStep('my', ', <code>person</code> = <code>' + who + '</code>') + '</p></div>';
    });
    html += '<div class="actions"><button class="btn danger" id="resetvk">Reset the voice key</button></div><p class="hint">Resetting stops every existing shortcut until you paste the new key into it.</p></div>';
    app.className = '';
    app.innerHTML = html;
    document.getElementById('resetvk').onclick = function () {
      if (!confirm('Reset the voice key? Every shortcut will need the new one.')) return;
      api('/api/voice-key', { method: 'POST' }).then(drawVoice);
    };
  }

  // ?fx=<ms>: the last-chore streak burst on its own, frozen at that moment, for checking the
  // animation frame by frame. Shows no family data.
  function fxPreview(ms) {
    app.className = '';
    // Show the motion even where the device asks for less, since this page exists to check it.
    try {
      Array.prototype.forEach.call(document.styleSheets, function (sh) {
        for (var i = sh.cssRules.length - 1; i >= 0; i--) {
          var r = sh.cssRules[i];
          if (r.media && /reduced-motion/.test(r.media.mediaText)) sh.deleteRule(i);
        }
      });
    } catch (e) {}
    app.innerHTML = '<div style="padding:40px;max-width:420px;zoom:' + (Number(params.get('fxz')) || 1) + '"><div class="panel hero pc-green on celebrate"><div class="hero-top"><div class="hero-flame">' +
      flameSvg(54, true, true) + burstFx() + sparks() + '</div>' + HEAT + '<div class="hero-txt"><div class="hero-n">' + streakNum(5, ' celebrate') + ' day streak</div><div class="hero-msg">All done today. Nice work!</div></div></div></div></div>';
    if (params.get('fxdbg')) app.insertAdjacentHTML('beforeend', '<style>.spark{opacity:1!important;outline:1px solid red;animation:none!important}.hero-flame{outline:1px solid blue}</style>');
    var hero = app.querySelector('.hero');
    if (ms < 0) { var t0 = performance.now(); (function step() { var t = (performance.now() - t0) / 1000; heatAt(hero, t); if (t < 0.7) requestAnimationFrame(step); })(); setTimeout(function () { fxPreview(ms); }, 2200); return; } // ?fx=-1 replays it
    // Hold every animation at that moment, catching any that start a frame or two late.
    var n = 0, hold = setInterval(function () {
      heatAt(hero, ms / 1000);
      (document.getAnimations ? document.getAnimations() : []).forEach(function (a) { a.pause(); a.currentTime = ms; });
      if (++n > 40) clearInterval(hold);
    }, 16);
  }

  /* ---------- start ---------- */
  if (params.get('fx') !== null) fxPreview(Number(params.get('fx')) || 0);
  else if (location.pathname === '/chores') choresPage();
  else if (location.pathname === '/voice') voicePage();
  else if (location.pathname === '/settings') settingsPage();
  else {
    var first = load();
    setInterval(load, 5 * 60 * 1000);
    setInterval(function () { if (state.data && sheet.hidden && !photo.on) renderDashboard(); }, 60 * 1000);
    setInterval(checkIdle, 30 * 1000);
    if (params.get('photos') === '1' || SAVER) first.then(function () { startPhotos(true); });
    if (TV) {
      setInterval(function () {
        if (!state.data || !sheet.hidden) return;
        var ids = ['family', 'everyone'].concat(state.data.people.map(function (p) { return p.id; }));
        state.person = ids[(ids.indexOf(state.person) + 1) % ids.length];
        renderDashboard();
      }, 45 * 1000);
    }
  }
  /* ---------- scrollbars ----------
     Native scrollbars are hidden; a thin rounded pill appears over whatever is scrolling and
     fades out about a second after it stops, like Safari. Dragging the pill scrolls too. */
  (function () {
    if (EINK || STILL) return;
    var pill = document.createElement('div');
    pill.className = 'fd-pill';
    document.body.appendChild(pill);
    var cur = null, hideT = null, drag = null;
    function isDoc(el) { return el === document || el === document.documentElement || el === document.body || el === document.scrollingElement; }
    function geom(el) {
      if (isDoc(el)) {
        var se = document.scrollingElement || document.documentElement;
        return { top: 0, right: window.innerWidth, h: window.innerHeight, sh: se.scrollHeight, st: se.scrollTop, el: se };
      }
      var r = el.getBoundingClientRect();
      return { top: r.top, right: r.right, h: el.clientHeight, sh: el.scrollHeight, st: el.scrollTop, el: el };
    }
    function place(el) {
      var g = geom(el);
      if (g.sh <= g.h + 1) { pill.classList.remove('on'); return; }
      var pad = 4, track = g.h - pad * 2;
      var th = Math.max(36, track * g.h / g.sh);
      var y = g.top + pad + (track - th) * (g.st / (g.sh - g.h));
      pill.style.height = Math.round(th) + 'px';
      pill.style.transform = 'translate3d(0,' + Math.round(y) + 'px,0)';
      pill.style.right = Math.max(2, window.innerWidth - g.right + 3) + 'px';
      cur = g.el;
      pill.classList.add('on');
    }
    function show(el, ms) {
      place(el);
      clearTimeout(hideT);
      hideT = setTimeout(function () { if (!drag && !pill.matches(':hover')) pill.classList.remove('on'); }, ms || 1000);
    }
    document.addEventListener('scroll', function (e) { if (!document.body.classList.contains('in-photos')) show(e.target); }, true);
    // Pointing at something that scrolls shows the pill too, so you can see there's more.
    var lastHover = null;
    document.addEventListener('mousemove', function (e) {
      if (drag || document.body.classList.contains('in-photos')) return;
      var el = e.target, found = null;
      while (el && el !== document.body && el.nodeType === 1) {
        if (el.scrollHeight > el.clientHeight + 1) { var oy = getComputedStyle(el).overflowY; if (oy === 'auto' || oy === 'scroll') { found = el; break; } }
        el = el.parentNode;
      }
      if (!found) { var se = document.scrollingElement || document.documentElement; if (se.scrollHeight > window.innerHeight + 1) found = se; }
      if (found && found !== lastHover) show(found, 1200);
      lastHover = found;
    }, { passive: true });
    pill.addEventListener('mouseleave', function () { if (!drag) show(cur, 700); });
    pill.addEventListener('pointerdown', function (e) {
      if (!cur) return;
      e.preventDefault();
      var g = geom(cur);
      drag = { y: e.clientY, st: g.st, ratio: (g.sh - g.h) / Math.max(1, (g.h - 8) - pill.offsetHeight) };
      pill.classList.add('drag');
      pill.setPointerCapture(e.pointerId);
    });
    pill.addEventListener('pointermove', function (e) { if (drag && cur) cur.scrollTop = drag.st + (e.clientY - drag.y) * drag.ratio; });
    function endDrag() { if (!drag) return; drag = null; pill.classList.remove('drag'); show(cur, 800); }
    pill.addEventListener('pointerup', endDrag);
    pill.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', function () { if (cur && pill.classList.contains('on')) place(cur); });
  })();
})();
