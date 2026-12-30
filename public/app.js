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
      else if (!STILL) fitEventTitles();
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
      // In the grid the title and time sit in their own box, so a short event can lay them out
      // on one line (a container query on the event's height) instead of clipping them.
      var txt = '<span class="et">' + esc(e.title) + '</span><span class="etm">' + esc(timeRange(e, tz)) + '</span>';
      return '<button class="evb pc-' + esc(c) + ((it.e - it.s) < 50 && mode === 'grid' ? ' short' : '') + (ps.length > 1 ? ' multi' : '') + '" data-ev="' + esc(e.id) + '"' + style + '>' +
        (mode === 'grid' ? '<span class="evi">' + txt + '</span>' : txt) + '<span class="dots">' + eventDots(e) + '</span></button>';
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
    if (STILL) { mountStillPhoto(); fitStillLeft(); fitStillSide(); fitStillWeek(); }
    else { markStuck(); fitEventTitles(); if (TV) fitTvSide(); startFlameBurst(); startShieldBurst(); }
  }
  // The TV can't be scrolled, so the side column is trimmed to what fits.
  function fitTvSide() {
    var side = app.querySelector('.side');
    if (!side) return;
    var over = function () { return side.scrollHeight > side.clientHeight + 1; };
    // A person's page ends with a photo; on the TV their week matters more, so it goes first.
    while (over() && side.lastElementChild && !side.lastElementChild.classList.contains('panel')) side.lastElementChild.remove();
    // Then from the bottom up: whole cards, except a person's week, which loses its later days
    // one whole day at a time. Today's chores always stay.
    var guard = 40;
    while (over() && guard--) {
      var cards = side.querySelectorAll(':scope>.panel:not(.hero)'), last = cards[cards.length - 1];
      if (!last || cards.length < 2) break;
      if (last.classList.contains('pweek')) {
        var labels = last.querySelectorAll('.cwho');
        if (labels.length > 1) {
          var lab = labels[labels.length - 1];
          while (lab.nextSibling) lab.nextSibling.remove();
          lab.remove();
          continue;
        }
      }
      last.remove();
    }
  }
  // A short event in the grid shows its title and time on one line. Where the title would be
  // cut off, the time gives way, since the block's place in the grid already says when it is.
  function fitEventTitles() {
    app.querySelectorAll('.cal .evb .evi').forEach(function (b) {
      var ev = b.parentNode, t = b.querySelector('.et');
      ev.classList.remove('notime');
      if (t && getComputedStyle(b).flexDirection === 'row' && t.scrollWidth > t.clientWidth + 1) ev.classList.add('notime');
    });
  }
  // Portrait frame: the weather card stretches to meet the chores' bottom edge (see fitStillLeft).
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
    // Marc wants the 3-hourly forecast kept: when the left column runs taller than the chores,
    // the row grows and the photo above gives up the height. Only a photo squeezed below
    // 300px gives the forecast up.
    var box = left.querySelector('.hrs');
    left.style.alignSelf = chores.style.alignSelf = '';
    var ph = app.querySelector('.wrap>.still-photo');
    if (box && ph && ph.offsetHeight < 300) box.remove();
  }
  // Landscape frame: the side column can't scroll, so when a busy chores list pushes the
  // weather card past the bottom edge, the hourly strip goes first.
  function fitStillSide() {
    var side = app.querySelector('.side'), box = side && side.querySelector('.hrs');
    if (!side || document.body.classList.contains('portrait') || stillFull()) return;
    var last = side.lastElementChild;
    if (box && (side.scrollHeight > side.clientHeight + 1 || (last && last.getBoundingClientRect().bottom > window.innerHeight - 4))) box.remove();
    // A tall chores list can squeeze the photo above to a thin strip; then leave it out and
    // let the calendar and chores take the whole frame.
    var ph = app.querySelector('.wrap>.still-photo'), main = app.querySelector('.wrap>.main');
    if (ph && main && ph.offsetHeight < 140) { ph.remove(); main.style.flex = '1 1 auto'; main.style.minHeight = '0'; }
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
      if (week) html += '<div class="panel pweek"><h2>' + esc(p.name) + '\'s week</h2>' + week + '</div>';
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
  // A quick cel-drawn smoke pulse behind the flame: 7 frames, one beat each. After the flash, a ring
  // of billowing lobes pushes outward and is carved away from the inside into thin swept crescents.
  // Only drawn for the celebration (made by famdash-flame/smoke/gen2.py).
  var SMOKE = '<svg class="smoke" viewBox="0 0 86 89" aria-hidden="true">' + '<g class="sf" style="--d:0.20s"><polygon points="64.6,65.7 52.4,66.9 56.7,76.6 46.5,70.9 42.4,80.7 39.0,70.7 28.4,76.0 33.3,66.5 21.2,64.8 32.2,60.1 24.2,52.2 36.1,54.7 36.0,44.3 43.3,52.7 51.0,44.6 50.3,55.0 62.3,53.1 53.9,60.6" fill="#ffe7a1"/><circle cx="43" cy="62" r="10" fill="#fff6dc"/><path fill="#f7bf86" d="M33.9 70.3C33.2 71.2 31.4 71.6 30.1 72.0C28.9 72.3 27.7 72.4 26.5 72.5C25.3 72.5 24.2 72.3 23.2 72.0C22.2 71.7 21.2 71.3 20.5 70.7C19.8 70.1 19.1 69.4 18.9 68.5C18.6 67.7 19.7 66.2 19.1 65.5C18.6 64.7 16.6 64.8 15.8 64.2C15.0 63.6 14.7 62.7 14.4 61.9C14.2 61.1 14.2 60.2 14.3 59.3C14.5 58.4 15.0 57.5 15.6 56.7C16.2 55.8 16.9 55.0 17.9 54.3C18.9 53.6 20.3 52.4 21.5 52.4C22.8 52.4 24.2 53.7 25.4 54.2C26.5 54.7 27.5 55.1 28.4 55.4C29.3 55.8 30.2 56.0 30.9 56.2C31.7 56.5 32.4 56.6 32.9 56.8C33.5 57.0 33.9 57.1 34.3 57.3C34.6 57.4 34.9 57.6 35.0 57.8C35.2 58.1 35.3 58.3 35.3 58.7C35.3 59.0 35.2 59.4 35.1 59.9C35.0 60.4 34.8 60.9 34.7 61.6C34.5 62.2 34.3 63.0 34.2 63.8C34.1 64.7 34.0 65.5 34.0 66.6C33.9 67.7 34.5 69.4 33.9 70.3Z"/><path fill="#f7bf86" d="M22.3 59.0C21.0 59.2 19.2 58.2 18.0 57.5C16.8 56.9 15.8 56.0 15.2 55.1C14.6 54.3 14.1 53.3 14.3 52.4C14.5 51.5 16.5 50.9 16.5 49.9C16.4 48.9 14.4 47.6 14.0 46.5C13.7 45.4 14.0 44.3 14.5 43.4C15.0 42.5 15.7 41.6 16.9 41.1C18.1 40.6 20.7 41.0 21.6 40.3C22.5 39.7 21.7 38.0 22.4 37.3C23.0 36.6 24.2 36.2 25.4 36.0C26.6 35.8 28.0 35.9 29.4 36.2C30.8 36.5 32.9 36.9 33.6 37.8C34.3 38.7 33.5 40.5 33.5 41.6C33.6 42.7 33.6 43.6 33.7 44.5C33.8 45.4 34.0 46.2 34.1 46.8C34.3 47.5 34.5 48.1 34.6 48.6C34.7 49.1 34.8 49.6 34.8 49.9C34.8 50.3 34.8 50.6 34.6 50.9C34.5 51.2 34.2 51.4 33.9 51.6C33.6 51.9 33.1 52.1 32.6 52.4C32.0 52.7 31.4 52.9 30.7 53.3C30.0 53.7 29.2 54.1 28.3 54.6C27.5 55.1 26.6 55.7 25.6 56.4C24.6 57.2 23.6 58.9 22.3 59.0Z"/><path fill="#f7bf86" d="M28.3 40.9C27.5 40.0 27.8 38.4 27.8 37.3C27.9 36.3 28.2 35.2 28.6 34.3C29.1 33.4 29.7 32.6 30.4 31.9C31.1 31.3 31.9 30.7 32.9 30.4C33.8 30.0 34.8 29.8 35.9 29.9C36.9 30.1 38.2 31.4 39.2 31.3C40.2 31.2 40.9 29.6 41.9 29.2C42.8 28.8 43.9 28.8 44.9 29.0C45.9 29.1 46.9 29.4 47.8 29.9C48.7 30.4 49.6 31.0 50.3 31.8C51.0 32.6 51.6 33.5 52.1 34.5C52.5 35.5 53.2 37.0 52.8 38.0C52.3 38.9 50.3 39.6 49.4 40.3C48.4 41.0 47.6 41.6 46.9 42.2C46.2 42.8 45.6 43.4 45.0 43.9C44.5 44.4 44.1 44.8 43.7 45.2C43.3 45.5 43.0 45.8 42.6 46.1C42.3 46.3 42.0 46.4 41.7 46.4C41.4 46.5 41.1 46.4 40.7 46.3C40.3 46.2 39.9 45.9 39.4 45.7C38.9 45.4 38.4 45.1 37.7 44.7C37.0 44.4 36.2 43.9 35.4 43.5C34.5 43.1 33.5 42.7 32.4 42.3C31.2 41.8 29.0 41.7 28.3 40.9Z"/><path fill="#f7bf86" d="M46.7 36.3C47.0 35.3 49.0 34.3 50.2 33.7C51.4 33.1 52.8 32.8 54.0 32.7C55.1 32.6 56.5 32.7 57.3 33.2C58.2 33.8 58.0 35.6 59.1 36.0C60.2 36.3 62.5 35.4 63.8 35.6C65.1 35.8 66.2 36.5 66.9 37.3C67.7 38.0 68.3 39.0 68.4 40.1C68.4 41.2 66.8 43.0 67.1 43.9C67.4 44.9 69.6 45.1 70.1 45.9C70.5 46.6 70.4 47.8 70.1 48.7C69.8 49.7 69.1 50.7 68.2 51.6C67.3 52.5 65.9 54.0 64.6 54.1C63.3 54.2 61.7 52.8 60.5 52.3C59.3 51.9 58.3 51.5 57.3 51.2C56.3 50.9 55.4 50.7 54.6 50.5C53.8 50.3 53.1 50.2 52.5 50.0C51.9 49.9 51.4 49.8 51.0 49.6C50.6 49.5 50.3 49.3 50.0 49.1C49.8 48.8 49.7 48.6 49.5 48.2C49.4 47.8 49.4 47.4 49.3 46.9C49.3 46.4 49.2 45.8 49.1 45.1C49.1 44.4 49.0 43.6 48.8 42.7C48.6 41.9 48.3 41.0 48.0 39.9C47.6 38.8 46.3 37.3 46.7 36.3Z"/><path fill="#f7bf86" d="M64.5 53.0C65.8 53.0 67.1 54.1 68.1 54.8C69.0 55.5 69.8 56.3 70.4 57.1C70.9 57.9 71.4 58.8 71.6 59.7C71.7 60.5 71.7 61.4 71.5 62.1C71.2 62.9 70.9 63.7 70.1 64.3C69.3 64.8 67.3 64.8 66.9 65.5C66.4 66.2 67.4 67.6 67.2 68.4C67.0 69.3 66.4 69.9 65.7 70.5C65.0 71.0 64.1 71.5 63.2 71.8C62.2 72.1 61.1 72.2 59.9 72.2C58.8 72.2 57.6 72.0 56.4 71.7C55.2 71.3 53.4 70.9 52.7 70.1C52.0 69.2 52.5 67.5 52.4 66.4C52.3 65.4 52.2 64.5 52.0 63.7C51.9 62.8 51.6 62.1 51.5 61.5C51.3 60.8 51.1 60.3 51.0 59.8C50.9 59.3 50.8 59.0 50.8 58.6C50.8 58.3 50.8 58.0 51.0 57.8C51.1 57.6 51.3 57.5 51.7 57.3C52.0 57.1 52.5 57.0 53.0 56.9C53.6 56.7 54.3 56.6 55.0 56.4C55.8 56.2 56.6 56.0 57.6 55.7C58.5 55.4 59.5 55.0 60.6 54.6C61.8 54.1 63.3 52.9 64.5 53.0Z"/><path fill="#ffe9cf" d="M30.7 70.5C30.2 71.1 28.9 71.1 28.0 71.2C27.1 71.3 26.3 71.3 25.5 71.2C24.7 71.2 24.0 71.0 23.3 70.8C22.6 70.5 22.0 70.2 21.5 69.8C21.0 69.4 20.5 69.0 20.3 68.4C20.0 67.8 20.4 66.9 20.1 66.4C19.7 65.9 18.5 65.9 18.0 65.5C17.5 65.1 17.2 64.5 16.9 63.9C16.7 63.4 16.6 62.8 16.6 62.2C16.6 61.6 16.7 60.9 17.0 60.3C17.2 59.7 17.5 59.0 18.0 58.4C18.5 57.8 19.1 56.8 19.9 56.6C20.7 56.5 22.0 57.3 22.8 57.6C23.7 57.9 24.4 58.1 25.1 58.3C25.8 58.6 26.5 58.8 27.0 58.9C27.6 59.1 28.1 59.3 28.6 59.5C29.0 59.7 29.4 59.9 29.8 60.1C30.1 60.3 30.3 60.5 30.5 60.7C30.7 61.0 30.9 61.3 31.0 61.6C31.1 61.9 31.1 62.3 31.1 62.7C31.1 63.2 31.1 63.6 31.1 64.1C31.1 64.7 31.0 65.2 31.0 65.9C30.9 66.5 30.9 67.1 30.9 67.9C30.8 68.7 31.2 70.0 30.7 70.5Z"/><path fill="#ffe9cf" d="M19.7 54.7C18.9 54.6 18.0 53.6 17.4 52.9C16.7 52.3 16.3 51.6 16.0 51.0C15.8 50.3 15.6 49.6 15.8 49.0C16.0 48.4 17.2 48.0 17.3 47.3C17.3 46.6 16.3 45.7 16.3 44.9C16.2 44.2 16.5 43.5 16.8 42.9C17.2 42.3 17.7 41.7 18.5 41.3C19.2 40.9 20.8 41.0 21.4 40.6C22.0 40.1 21.7 39.1 22.1 38.6C22.6 38.1 23.4 37.8 24.2 37.6C25.0 37.4 25.9 37.3 26.9 37.3C27.9 37.4 29.4 37.4 30.0 37.9C30.5 38.5 30.0 39.8 30.1 40.6C30.1 41.4 30.1 42.1 30.1 42.8C30.2 43.4 30.2 44.0 30.2 44.6C30.3 45.2 30.3 45.7 30.3 46.1C30.3 46.6 30.2 47.0 30.2 47.4C30.1 47.7 29.9 48.1 29.7 48.4C29.6 48.7 29.3 49.0 29.0 49.2C28.7 49.5 28.3 49.8 27.9 50.1C27.4 50.3 26.9 50.6 26.4 50.9C25.8 51.2 25.2 51.6 24.5 51.9C23.9 52.3 23.2 52.7 22.4 53.1C21.6 53.6 20.6 54.7 19.7 54.7Z"/><path fill="#ffe9cf" d="M29.2 38.3C28.8 37.8 29.3 36.7 29.5 36.0C29.7 35.2 30.0 34.6 30.4 34.0C30.7 33.5 31.2 32.9 31.7 32.5C32.2 32.1 32.8 31.7 33.5 31.5C34.1 31.2 34.8 31.0 35.5 31.0C36.2 31.1 37.1 31.7 37.8 31.6C38.5 31.5 39.0 30.6 39.6 30.4C40.3 30.1 41.0 30.1 41.7 30.1C42.4 30.2 43.1 30.3 43.8 30.5C44.5 30.8 45.1 31.1 45.7 31.5C46.3 32.0 46.9 32.4 47.4 33.1C47.9 33.7 48.9 34.5 48.7 35.2C48.6 35.8 47.2 36.5 46.6 37.1C45.9 37.6 45.4 38.1 44.9 38.6C44.4 39.0 43.9 39.4 43.5 39.8C43.0 40.2 42.7 40.5 42.3 40.8C41.9 41.1 41.6 41.3 41.2 41.5C40.9 41.7 40.5 41.8 40.2 41.8C39.8 41.9 39.4 41.9 39.0 41.8C38.6 41.8 38.2 41.7 37.7 41.5C37.3 41.4 36.8 41.2 36.2 41.0C35.6 40.8 35.0 40.5 34.3 40.3C33.6 40.0 32.9 39.8 32.1 39.4C31.2 39.1 29.7 38.9 29.2 38.3Z"/><path fill="#ffe9cf" d="M52.5 36.3C52.9 35.7 54.5 35.4 55.4 35.3C56.3 35.1 57.3 35.0 58.1 35.1C58.9 35.2 59.8 35.4 60.3 35.8C60.9 36.3 60.8 37.3 61.5 37.7C62.2 38.0 63.7 37.7 64.5 38.0C65.3 38.2 66.0 38.7 66.4 39.3C66.9 39.8 67.3 40.5 67.4 41.2C67.5 41.9 66.7 43.0 67.0 43.7C67.2 44.3 68.4 44.5 68.7 45.1C69.1 45.7 69.0 46.4 68.9 47.1C68.8 47.8 68.5 48.5 68.0 49.2C67.6 49.9 66.9 51.1 66.1 51.3C65.2 51.4 64.0 50.5 63.1 50.2C62.2 49.8 61.5 49.6 60.7 49.3C60.0 49.0 59.3 48.8 58.7 48.6C58.1 48.3 57.6 48.1 57.1 47.9C56.6 47.7 56.2 47.5 55.8 47.3C55.4 47.1 55.1 46.8 54.9 46.5C54.6 46.3 54.4 46.0 54.3 45.6C54.1 45.2 54.0 44.8 53.9 44.4C53.8 43.9 53.7 43.5 53.6 42.9C53.5 42.3 53.4 41.7 53.3 41.1C53.2 40.4 53.1 39.8 52.9 39.0C52.8 38.1 52.1 36.9 52.5 36.3Z"/><path fill="#ffe9cf" d="M66.3 55.0C67.1 55.1 67.8 56.1 68.3 56.6C68.9 57.2 69.3 57.7 69.6 58.3C69.9 58.9 70.1 59.5 70.2 60.1C70.3 60.7 70.3 61.3 70.1 61.8C70.0 62.3 69.7 62.9 69.3 63.3C68.8 63.7 67.7 63.9 67.4 64.3C67.1 64.8 67.6 65.7 67.5 66.3C67.3 66.8 66.9 67.3 66.5 67.7C66.1 68.1 65.5 68.5 64.9 68.8C64.3 69.0 63.6 69.3 62.8 69.4C62.1 69.5 61.3 69.6 60.4 69.5C59.6 69.5 58.2 69.6 57.7 69.1C57.1 68.6 57.2 67.3 57.1 66.6C56.9 65.8 56.8 65.2 56.6 64.6C56.5 64.0 56.3 63.4 56.2 62.9C56.1 62.4 56.0 62.0 56.0 61.6C55.9 61.2 55.9 60.8 56.0 60.5C56.0 60.2 56.1 59.9 56.3 59.6C56.4 59.4 56.6 59.1 56.9 58.9C57.2 58.7 57.6 58.5 58.0 58.3C58.4 58.1 58.9 57.9 59.4 57.7C60.0 57.5 60.6 57.2 61.3 57.0C61.9 56.7 62.6 56.4 63.5 56.1C64.3 55.8 65.5 55.0 66.3 55.0Z"/></g><g class="sf" style="--d:0.27s"><polygon points="57.0,68.5 48.9,67.7 48.8,74.7 43.2,69.6 37.9,74.9 37.4,68.0 29.3,69.1 34.2,63.5 27.2,60.0 35.1,58.3 32.4,51.8 39.7,54.9 42.6,48.4 45.9,54.8 53.0,51.4 50.7,58.0 58.7,59.3 51.9,63.2" fill="#ffe7a1" opacity=".6"/><path fill="#f7bf86" d="M31.4 73.7C30.7 74.6 28.3 75.0 26.8 75.3C25.3 75.6 23.7 75.7 22.3 75.6C20.9 75.5 19.5 75.3 18.3 74.9C17.1 74.5 16.0 73.9 15.2 73.2C14.3 72.5 13.5 71.6 13.2 70.6C13.0 69.6 14.1 68.0 13.5 67.2C13.0 66.3 10.7 66.4 9.8 65.7C8.9 65.0 8.4 64.0 8.1 63.0C7.8 62.0 7.7 60.9 7.9 59.9C8.1 58.8 8.5 57.7 9.2 56.6C9.8 55.6 10.6 54.5 11.7 53.6C12.8 52.6 14.4 51.0 15.8 51.0C17.1 51.0 18.8 52.7 20.1 53.4C21.4 54.1 22.4 54.6 23.5 55.1C24.6 55.6 25.5 55.9 26.4 56.3C27.3 56.6 28.1 56.8 28.7 57.1C29.4 57.4 29.9 57.6 30.4 57.8C30.8 58.1 31.1 58.3 31.3 58.6C31.5 58.9 31.6 59.3 31.7 59.7C31.7 60.2 31.7 60.6 31.6 61.3C31.5 61.9 31.4 62.5 31.3 63.3C31.2 64.1 31.1 65.0 31.1 66.0C31.0 67.0 31.0 68.1 31.1 69.3C31.2 70.6 32.2 72.7 31.4 73.7Z"/><path fill="#f7bf86" d="M16.0 56.9C14.6 57.0 12.7 55.8 11.5 55.1C10.3 54.4 9.3 53.5 8.7 52.6C8.0 51.7 7.5 50.6 7.8 49.7C8.1 48.8 10.4 48.2 10.4 47.2C10.3 46.1 8.0 44.6 7.7 43.5C7.3 42.3 7.6 41.1 8.2 40.1C8.7 39.1 9.6 38.1 10.9 37.5C12.2 36.9 15.0 37.4 16.0 36.7C16.9 36.0 15.9 34.2 16.6 33.4C17.2 32.6 18.5 32.2 19.7 32.0C20.9 31.8 22.3 31.8 23.8 32.1C25.3 32.4 27.5 32.8 28.4 33.7C29.3 34.7 28.9 36.6 29.1 37.8C29.3 39.0 29.4 40.0 29.6 41.0C29.8 41.9 30.1 42.8 30.3 43.6C30.5 44.3 30.7 45.0 30.8 45.6C30.9 46.2 31.0 46.7 31.0 47.2C30.9 47.7 30.9 48.1 30.7 48.4C30.5 48.8 30.2 49.1 29.8 49.4C29.4 49.8 28.9 50.0 28.2 50.4C27.6 50.7 26.9 51.0 26.1 51.4C25.3 51.8 24.3 52.3 23.3 52.8C22.3 53.3 21.3 53.8 20.1 54.5C18.9 55.2 17.5 56.8 16.0 56.9Z"/><path fill="#f7bf86" d="M24.3 36.3C23.5 35.4 24.1 33.4 24.3 32.1C24.5 30.8 25.0 29.6 25.6 28.6C26.2 27.5 27.0 26.5 27.9 25.7C28.8 25.0 29.9 24.3 31.0 23.9C32.1 23.5 33.3 23.2 34.5 23.4C35.7 23.6 37.1 25.1 38.3 24.9C39.4 24.8 40.2 23.0 41.4 22.6C42.5 22.2 43.7 22.2 44.9 22.3C46.1 22.4 47.4 22.8 48.5 23.3C49.6 23.9 50.7 24.6 51.6 25.5C52.6 26.4 53.5 27.4 54.1 28.6C54.7 29.8 55.9 31.6 55.4 32.7C54.9 33.8 52.4 34.4 51.1 35.1C49.9 35.9 48.9 36.5 48.0 37.1C47.1 37.8 46.3 38.4 45.6 39.0C44.9 39.5 44.3 40.0 43.8 40.4C43.3 40.8 42.8 41.2 42.4 41.4C41.9 41.7 41.6 41.8 41.1 41.9C40.7 41.9 40.3 41.9 39.8 41.7C39.3 41.6 38.7 41.4 38.1 41.1C37.4 40.8 36.7 40.5 35.9 40.1C35.0 39.7 34.1 39.3 33.0 38.9C31.9 38.5 30.7 38.1 29.3 37.7C27.8 37.3 25.2 37.3 24.3 36.3Z"/><path fill="#f7bf86" d="M50.6 31.1C51.2 30.0 53.2 29.1 54.5 28.5C55.8 27.9 57.3 27.5 58.5 27.4C59.7 27.4 61.1 27.5 61.9 28.1C62.8 28.7 62.4 30.7 63.6 31.1C64.7 31.5 67.3 30.5 68.8 30.7C70.2 31.0 71.4 31.7 72.2 32.6C73.0 33.4 73.8 34.5 73.8 35.7C73.8 36.9 72.1 38.9 72.5 39.9C72.8 40.9 75.2 41.0 75.7 41.8C76.3 42.6 76.2 43.7 75.9 44.7C75.6 45.7 74.9 46.8 74.0 47.8C73.0 48.8 71.6 50.3 70.2 50.5C68.8 50.8 66.9 49.6 65.5 49.2C64.1 48.8 62.9 48.5 61.8 48.3C60.7 48.0 59.7 47.8 58.8 47.6C57.8 47.4 57.0 47.3 56.3 47.1C55.6 46.9 55.0 46.7 54.5 46.5C54.0 46.3 53.7 46.1 53.3 45.8C53.0 45.5 52.8 45.1 52.6 44.7C52.5 44.2 52.4 43.7 52.3 43.1C52.2 42.5 52.2 41.8 52.1 41.0C52.0 40.2 52.0 39.3 51.9 38.4C51.7 37.4 51.6 36.4 51.4 35.2C51.2 34.0 50.1 32.2 50.6 31.1Z"/><path fill="#f7bf86" d="M70.3 51.6C71.7 51.7 73.2 53.3 74.2 54.2C75.3 55.1 76.1 56.1 76.7 57.2C77.4 58.2 77.8 59.3 78.0 60.3C78.1 61.3 78.1 62.4 77.8 63.3C77.5 64.2 77.0 65.1 76.1 65.8C75.3 66.4 73.0 66.4 72.5 67.2C71.9 68.0 73.1 69.6 72.9 70.5C72.6 71.5 71.9 72.3 71.1 73.0C70.3 73.6 69.2 74.2 68.1 74.6C66.9 75.0 65.6 75.2 64.2 75.3C62.8 75.3 61.3 75.3 59.8 75.0C58.4 74.6 56.0 74.4 55.2 73.4C54.5 72.4 55.4 70.4 55.4 69.1C55.3 67.9 55.3 66.8 55.2 65.8C55.1 64.9 55.0 64.0 54.8 63.2C54.7 62.4 54.6 61.8 54.5 61.2C54.4 60.6 54.3 60.1 54.4 59.7C54.4 59.2 54.5 58.9 54.7 58.6C54.9 58.3 55.2 58.1 55.6 57.9C56.0 57.6 56.6 57.4 57.2 57.2C57.9 57.0 58.7 56.7 59.5 56.4C60.4 56.1 61.4 55.8 62.5 55.4C63.5 55.0 64.6 54.5 65.9 53.9C67.2 53.2 68.9 51.6 70.3 51.6Z"/><path fill="#ffe9cf" d="M27.9 73.9C27.4 74.5 25.6 74.4 24.5 74.5C23.4 74.6 22.3 74.5 21.3 74.3C20.3 74.1 19.4 73.9 18.6 73.6C17.7 73.2 17.0 72.8 16.4 72.3C15.8 71.8 15.2 71.3 14.9 70.6C14.6 69.9 15.1 68.9 14.6 68.3C14.2 67.8 12.9 67.7 12.3 67.2C11.7 66.7 11.3 66.1 11.0 65.4C10.7 64.8 10.6 64.0 10.5 63.2C10.5 62.5 10.6 61.7 10.8 60.8C11.1 60.0 11.4 59.2 11.9 58.4C12.4 57.6 13.0 56.1 13.9 56.0C14.8 55.8 16.3 57.0 17.3 57.4C18.3 57.9 19.1 58.3 19.9 58.6C20.7 59.0 21.5 59.3 22.2 59.6C22.9 59.9 23.5 60.1 24.0 60.4C24.6 60.6 25.0 60.9 25.4 61.2C25.8 61.4 26.1 61.7 26.3 62.0C26.6 62.3 26.8 62.7 26.9 63.1C27.0 63.5 27.1 63.9 27.2 64.5C27.3 65.0 27.3 65.5 27.3 66.2C27.4 66.8 27.4 67.5 27.4 68.3C27.5 69.1 27.6 69.8 27.7 70.8C27.7 71.7 28.5 73.3 27.9 73.9Z"/><path fill="#ffe9cf" d="M13.8 51.5C12.8 51.4 11.9 50.4 11.3 49.8C10.7 49.1 10.2 48.5 9.9 47.8C9.7 47.2 9.5 46.4 9.7 45.8C10.0 45.2 11.3 44.9 11.3 44.2C11.4 43.5 10.3 42.4 10.3 41.6C10.2 40.8 10.5 40.0 10.9 39.4C11.3 38.7 11.9 38.0 12.7 37.6C13.5 37.2 15.2 37.3 15.8 36.8C16.5 36.4 16.0 35.3 16.5 34.8C16.9 34.3 17.7 34.0 18.5 33.8C19.3 33.6 20.2 33.5 21.2 33.5C22.2 33.6 23.7 33.6 24.4 34.2C25.0 34.7 24.9 36.1 25.1 37.0C25.3 37.8 25.4 38.5 25.5 39.2C25.6 39.9 25.7 40.6 25.8 41.2C25.9 41.8 25.9 42.4 25.9 42.9C25.9 43.4 25.9 43.8 25.8 44.3C25.7 44.7 25.5 45.1 25.3 45.5C25.1 45.9 24.8 46.2 24.4 46.5C24.1 46.9 23.6 47.2 23.1 47.5C22.6 47.8 22.1 48.0 21.4 48.4C20.8 48.7 20.1 49.0 19.4 49.3C18.6 49.6 17.8 50.0 16.9 50.3C16.0 50.7 14.7 51.6 13.8 51.5Z"/><path fill="#ffe9cf" d="M25.4 33.5C24.9 32.9 25.7 31.5 26.0 30.6C26.4 29.7 26.9 29.0 27.4 28.3C28.0 27.6 28.6 26.9 29.3 26.4C30.0 25.9 30.7 25.5 31.5 25.2C32.3 24.9 33.1 24.7 33.9 24.7C34.8 24.7 35.8 25.5 36.5 25.3C37.3 25.2 37.9 24.2 38.7 23.9C39.4 23.6 40.3 23.6 41.2 23.6C42.0 23.7 42.9 23.8 43.8 24.1C44.6 24.3 45.5 24.7 46.3 25.2C47.1 25.7 48.0 26.3 48.7 27.0C49.4 27.7 50.8 28.7 50.6 29.4C50.4 30.2 48.6 30.8 47.7 31.5C46.8 32.1 46.1 32.6 45.4 33.1C44.7 33.6 44.1 34.0 43.5 34.4C42.9 34.9 42.4 35.3 41.9 35.6C41.4 35.9 41.0 36.2 40.5 36.3C40.1 36.5 39.7 36.7 39.2 36.8C38.8 36.8 38.3 36.8 37.8 36.8C37.3 36.7 36.8 36.6 36.2 36.5C35.6 36.4 34.9 36.2 34.2 36.0C33.5 35.7 32.7 35.5 31.8 35.3C30.9 35.0 30.0 34.8 29.0 34.5C27.9 34.2 25.9 34.2 25.4 33.5Z"/><path fill="#ffe9cf" d="M57.4 31.8C57.9 31.1 59.5 30.9 60.4 30.7C61.3 30.5 62.3 30.4 63.1 30.5C63.9 30.6 64.8 30.8 65.3 31.2C65.9 31.7 65.7 32.8 66.4 33.2C67.1 33.5 68.8 33.2 69.6 33.5C70.5 33.8 71.3 34.3 71.8 34.9C72.3 35.5 72.8 36.2 72.9 37.0C73.0 37.8 72.1 39.0 72.3 39.7C72.6 40.4 73.9 40.6 74.3 41.1C74.6 41.7 74.6 42.4 74.5 43.1C74.4 43.8 74.0 44.5 73.5 45.2C73.0 45.9 72.4 47.1 71.5 47.3C70.6 47.5 69.1 46.8 68.1 46.6C67.1 46.4 66.3 46.1 65.5 45.9C64.7 45.7 63.9 45.5 63.3 45.3C62.6 45.1 62.0 44.9 61.4 44.7C60.9 44.4 60.4 44.2 60.0 43.9C59.5 43.7 59.2 43.4 58.9 43.0C58.6 42.7 58.3 42.3 58.1 41.9C57.9 41.5 57.8 41.1 57.7 40.6C57.6 40.0 57.5 39.5 57.5 38.9C57.4 38.3 57.4 37.6 57.4 36.9C57.3 36.2 57.3 35.5 57.3 34.6C57.3 33.8 56.9 32.4 57.4 31.8Z"/><path fill="#ffe9cf" d="M72.3 53.9C73.2 54.0 73.9 55.3 74.5 56.1C75.2 56.8 75.6 57.6 75.9 58.4C76.2 59.1 76.4 59.9 76.5 60.6C76.6 61.4 76.5 62.1 76.3 62.8C76.1 63.4 75.8 64.1 75.3 64.6C74.8 65.1 73.5 65.2 73.1 65.8C72.8 66.4 73.4 67.3 73.2 68.0C73.0 68.6 72.6 69.2 72.0 69.7C71.5 70.2 70.8 70.7 70.1 71.1C69.3 71.5 68.5 71.8 67.5 72.0C66.6 72.2 65.6 72.4 64.5 72.5C63.5 72.5 61.7 72.8 61.1 72.2C60.5 71.6 60.9 70.0 60.8 69.1C60.7 68.2 60.7 67.4 60.6 66.7C60.5 65.9 60.4 65.2 60.4 64.6C60.3 64.0 60.2 63.4 60.2 62.9C60.2 62.4 60.2 62.0 60.3 61.6C60.4 61.2 60.5 60.8 60.7 60.5C60.9 60.2 61.2 59.9 61.5 59.6C61.8 59.3 62.3 59.1 62.8 58.8C63.3 58.5 63.8 58.2 64.5 57.9C65.1 57.6 65.8 57.2 66.6 56.9C67.4 56.5 68.2 56.0 69.1 55.5C70.0 55.1 71.4 53.8 72.3 53.9Z"/><path fill="#f7bf86" d="M20.7 28.3C20.5 28.1 21.1 27.4 21.4 27.0C21.7 26.6 22.1 26.3 22.5 26.0C22.9 25.7 23.3 25.5 23.8 25.3C24.2 25.0 24.7 24.8 25.2 24.7C25.7 24.6 26.2 24.4 26.8 24.4C27.3 24.4 28.3 24.3 28.5 24.6C28.7 24.9 28.1 25.8 27.9 26.4C27.6 26.9 27.4 27.3 27.1 27.7C26.8 28.0 26.4 28.3 26.0 28.5C25.6 28.7 25.2 28.8 24.6 28.8C24.1 28.9 23.5 28.8 22.9 28.8C22.2 28.7 21.0 28.6 20.7 28.3Z"/><path fill="#f7bf86" d="M57.8 23.9C58.0 23.6 59.0 23.8 59.5 23.9C60.1 23.9 60.6 24.1 61.1 24.2C61.6 24.4 62.1 24.6 62.5 24.8C63.0 25.0 63.4 25.3 63.9 25.5C64.3 25.8 64.7 26.1 65.0 26.5C65.3 26.9 66.0 27.5 65.8 27.8C65.6 28.0 64.4 28.0 63.8 28.0C63.1 28.0 62.6 28.0 62.0 27.9C61.5 27.9 61.1 27.7 60.6 27.5C60.2 27.3 59.9 27.1 59.5 26.7C59.2 26.4 58.9 26.0 58.6 25.5C58.3 25.0 57.7 24.2 57.8 23.9Z"/></g><g class="sf" style="--d:0.34s"><path fill="#f7bf86" d="M28.5 74.8C27.8 75.6 25.1 75.6 23.4 75.8C21.8 75.9 20.3 75.8 18.8 75.6C17.4 75.3 16.0 75.0 14.8 74.5C13.6 74.0 12.6 73.3 11.7 72.6C10.9 71.9 10.1 71.1 9.8 70.1C9.5 69.2 10.3 67.8 9.8 67.0C9.2 66.2 7.3 66.1 6.5 65.4C5.7 64.7 5.2 63.7 4.9 62.8C4.6 61.8 4.4 60.7 4.5 59.6C4.6 58.5 4.9 57.3 5.4 56.2C5.9 55.0 6.5 53.8 7.5 52.7C8.4 51.6 9.9 49.7 11.0 49.6C12.1 49.5 13.2 51.6 14.2 52.4C15.2 53.2 16.1 53.9 16.9 54.6C17.8 55.2 18.6 55.8 19.4 56.3C20.1 56.8 20.8 57.2 21.4 57.7C22.0 58.1 22.6 58.5 23.0 58.9C23.5 59.3 23.8 59.7 24.1 60.1C24.4 60.5 24.6 61.0 24.8 61.5C25.0 62.0 25.1 62.6 25.3 63.2C25.4 63.9 25.5 64.6 25.7 65.4C25.9 66.2 26.0 67.1 26.3 68.0C26.5 69.0 26.8 70.0 27.2 71.1C27.5 72.2 29.1 74.0 28.5 74.8Z"/><path fill="#f7bf86" d="M11.0 51.5C9.8 51.5 8.2 50.4 7.2 49.8C6.2 49.2 5.4 48.4 4.9 47.7C4.4 46.9 4.0 46.1 4.3 45.3C4.5 44.6 6.4 44.1 6.4 43.2C6.4 42.3 4.6 41.0 4.3 39.9C4.1 38.8 4.4 37.8 4.9 36.9C5.4 35.9 6.1 35.0 7.2 34.5C8.3 33.9 10.8 34.2 11.6 33.6C12.4 33.0 11.5 31.5 12.0 30.8C12.5 30.2 13.6 29.8 14.5 29.6C15.5 29.4 16.7 29.4 18.0 29.6C19.2 29.8 21.2 30.1 22.0 30.8C22.8 31.5 22.6 32.9 22.9 33.8C23.1 34.7 23.2 35.5 23.4 36.3C23.5 37.0 23.7 37.8 23.7 38.4C23.8 39.1 23.9 39.8 23.9 40.4C23.8 41.0 23.8 41.5 23.7 42.1C23.5 42.6 23.3 43.1 23.1 43.6C22.8 44.1 22.5 44.6 22.1 45.0C21.7 45.4 21.2 45.8 20.7 46.3C20.2 46.7 19.6 47.1 18.9 47.5C18.2 47.9 17.5 48.3 16.7 48.7C15.9 49.1 15.1 49.6 14.2 50.0C13.2 50.5 12.2 51.5 11.0 51.5Z"/><path fill="#f7bf86" d="M22.0 30.9C21.4 30.1 22.3 27.9 22.8 26.6C23.2 25.3 23.9 24.2 24.7 23.1C25.5 22.1 26.4 21.2 27.4 20.4C28.4 19.7 29.5 19.1 30.7 18.7C31.8 18.3 33.0 18.1 34.1 18.2C35.3 18.3 36.6 19.5 37.7 19.4C38.7 19.2 39.6 17.8 40.7 17.4C41.7 17.0 43.0 17.0 44.2 17.1C45.4 17.3 46.7 17.6 47.9 18.0C49.1 18.5 50.3 19.2 51.4 20.0C52.4 20.8 53.5 21.8 54.4 22.9C55.3 24.0 56.9 25.9 56.5 26.8C56.2 27.7 53.5 27.8 52.2 28.2C50.9 28.7 49.8 29.1 48.8 29.5C47.8 29.9 46.8 30.4 46.0 30.8C45.1 31.2 44.4 31.5 43.7 31.8C43.0 32.1 42.3 32.4 41.7 32.6C41.1 32.8 40.6 32.9 40.0 33.0C39.4 33.1 38.8 33.1 38.1 33.0C37.5 33.0 36.8 32.9 36.0 32.7C35.2 32.6 34.4 32.4 33.4 32.2C32.5 32.1 31.5 31.9 30.3 31.7C29.2 31.5 28.0 31.4 26.6 31.2C25.2 31.1 22.6 31.6 22.0 30.9Z"/><path fill="#f7bf86" d="M56.5 26.8C57.1 25.9 58.9 25.2 60.0 24.7C61.1 24.2 62.3 24.0 63.3 23.9C64.3 23.9 65.4 24.0 66.1 24.5C66.8 25.0 66.4 26.6 67.4 27.0C68.4 27.4 70.7 26.6 71.9 26.9C73.2 27.2 74.2 27.9 75.0 28.6C75.7 29.4 76.4 30.4 76.5 31.5C76.6 32.5 75.3 34.3 75.6 35.1C75.9 36.0 77.8 36.0 78.3 36.7C78.8 37.3 78.7 38.2 78.5 39.1C78.3 39.9 77.8 40.8 77.0 41.6C76.3 42.5 75.0 43.8 73.9 44.1C72.8 44.4 71.5 43.7 70.4 43.5C69.3 43.2 68.4 43.0 67.5 42.8C66.6 42.5 65.8 42.3 65.0 42.1C64.2 41.8 63.5 41.6 62.9 41.3C62.2 41.0 61.6 40.8 61.1 40.4C60.6 40.1 60.1 39.7 59.7 39.3C59.3 38.9 58.9 38.5 58.6 38.0C58.3 37.5 58.1 37.0 57.9 36.4C57.7 35.8 57.5 35.2 57.4 34.5C57.2 33.8 57.1 33.1 57.0 32.3C56.9 31.5 56.7 30.8 56.7 29.8C56.6 28.9 56.0 27.7 56.5 26.8Z"/><path fill="#f7bf86" d="M75.0 50.2C76.1 50.3 77.6 52.2 78.5 53.3C79.4 54.4 80.0 55.5 80.5 56.6C81.0 57.8 81.3 58.9 81.4 60.0C81.4 61.0 81.3 62.1 81.0 63.0C80.7 63.9 80.2 64.9 79.4 65.5C78.6 66.2 76.7 66.2 76.2 67.0C75.7 67.7 76.6 69.1 76.3 70.0C76.0 70.9 75.3 71.7 74.5 72.4C73.7 73.1 72.6 73.7 71.5 74.2C70.4 74.7 69.0 75.0 67.6 75.2C66.2 75.5 64.7 75.6 63.1 75.4C61.6 75.3 58.8 75.3 58.2 74.5C57.6 73.7 59.0 71.9 59.3 70.8C59.6 69.7 59.9 68.7 60.1 67.8C60.3 66.9 60.4 66.0 60.5 65.2C60.6 64.5 60.7 63.8 60.8 63.1C61.0 62.5 61.1 61.9 61.2 61.4C61.4 60.9 61.6 60.5 61.9 60.1C62.2 59.7 62.5 59.3 63.0 59.0C63.4 58.6 63.9 58.2 64.5 57.8C65.1 57.4 65.8 57.0 66.6 56.5C67.3 56.0 68.1 55.5 69.0 54.9C69.9 54.3 70.7 53.6 71.7 52.9C72.7 52.1 73.9 50.2 75.0 50.2Z"/><path fill="#ffe9cf" d="M25.4 74.9C24.9 75.4 22.8 75.0 21.7 74.9C20.5 74.8 19.5 74.5 18.4 74.2C17.4 73.9 16.5 73.6 15.7 73.2C14.8 72.8 14.1 72.3 13.5 71.8C12.9 71.2 12.3 70.7 12.0 70.1C11.6 69.5 11.9 68.6 11.5 68.0C11.1 67.5 10.0 67.4 9.5 66.9C8.9 66.4 8.6 65.7 8.2 65.0C7.9 64.4 7.7 63.6 7.6 62.8C7.5 62.0 7.5 61.1 7.5 60.2C7.6 59.4 7.8 58.4 8.2 57.5C8.5 56.6 8.9 54.8 9.6 54.7C10.4 54.5 11.8 56.1 12.7 56.7C13.6 57.3 14.4 57.8 15.2 58.2C16.0 58.7 16.7 59.1 17.4 59.5C18.0 59.9 18.7 60.3 19.2 60.6C19.7 61.0 20.2 61.3 20.6 61.6C21.0 61.9 21.3 62.2 21.6 62.6C21.9 62.9 22.1 63.3 22.3 63.7C22.5 64.2 22.6 64.7 22.8 65.2C22.9 65.8 23.1 66.4 23.2 67.0C23.4 67.7 23.5 68.4 23.7 69.2C24.0 70.0 24.2 70.8 24.5 71.8C24.7 72.7 25.9 74.4 25.4 74.9Z"/><path fill="#ffe9cf" d="M9.9 45.8C9.2 45.7 8.5 45.0 8.0 44.5C7.5 44.1 7.2 43.6 7.0 43.1C6.8 42.6 6.7 42.1 6.8 41.6C7.0 41.1 8.0 40.9 8.1 40.3C8.2 39.7 7.4 38.8 7.4 38.1C7.4 37.4 7.7 36.7 8.0 36.2C8.4 35.6 8.9 35.0 9.6 34.6C10.3 34.2 11.6 34.2 12.1 33.8C12.6 33.4 12.3 32.5 12.6 32.1C13.0 31.7 13.6 31.5 14.2 31.4C14.7 31.2 15.4 31.2 16.1 31.2C16.9 31.3 17.9 31.3 18.5 31.8C19.1 32.2 19.4 33.2 19.7 33.9C20.0 34.5 20.2 35.1 20.4 35.6C20.6 36.2 20.8 36.8 20.9 37.3C21.0 37.8 21.0 38.3 21.0 38.7C21.0 39.2 21.0 39.7 20.8 40.1C20.7 40.5 20.5 41.0 20.3 41.3C20.0 41.7 19.7 42.1 19.4 42.5C19.0 42.8 18.6 43.1 18.2 43.4C17.7 43.7 17.2 43.9 16.7 44.2C16.1 44.4 15.5 44.6 14.8 44.8C14.2 45.0 13.5 45.2 12.7 45.4C11.9 45.6 10.7 46.0 9.9 45.8Z"/><path fill="#ffe9cf" d="M23.0 28.4C22.6 27.9 23.9 26.4 24.4 25.6C25.0 24.7 25.7 24.0 26.4 23.3C27.0 22.7 27.8 22.1 28.6 21.6C29.3 21.1 30.2 20.7 31.0 20.4C31.8 20.1 32.6 19.9 33.4 19.9C34.2 19.9 35.1 20.4 35.8 20.3C36.6 20.2 37.1 19.4 37.9 19.1C38.7 18.9 39.5 18.9 40.4 18.9C41.3 18.9 42.2 19.0 43.1 19.2C44.1 19.4 45.1 19.7 46.0 20.1C46.9 20.5 47.9 21.0 48.8 21.6C49.7 22.3 51.5 23.2 51.4 23.8C51.3 24.5 49.1 25.0 48.1 25.5C47.0 26.0 46.2 26.4 45.3 26.8C44.5 27.2 43.8 27.6 43.1 28.0C42.4 28.4 41.8 28.7 41.2 29.0C40.6 29.3 40.1 29.5 39.6 29.7C39.1 29.9 38.6 30.1 38.1 30.1C37.6 30.2 37.2 30.2 36.6 30.2C36.0 30.2 35.4 30.1 34.8 30.1C34.1 30.0 33.4 29.8 32.6 29.7C31.8 29.6 30.9 29.4 29.9 29.3C29.0 29.2 28.0 29.0 26.8 28.9C25.7 28.8 23.4 29.0 23.0 28.4Z"/><path fill="#ffe9cf" d="M63.1 28.5C63.6 28.0 64.6 27.8 65.3 27.6C66.0 27.5 66.7 27.4 67.3 27.5C67.9 27.6 68.6 27.7 69.0 28.0C69.4 28.4 69.3 29.2 69.8 29.6C70.4 29.9 71.7 29.7 72.5 30.0C73.2 30.3 73.9 30.8 74.3 31.3C74.8 31.9 75.3 32.5 75.4 33.2C75.5 33.9 74.9 34.8 75.1 35.4C75.3 36.0 76.4 36.1 76.6 36.5C76.9 36.9 76.9 37.5 76.8 38.0C76.7 38.5 76.5 39.0 76.1 39.6C75.7 40.1 75.2 40.9 74.5 41.1C73.7 41.4 72.5 41.1 71.7 41.1C70.8 41.0 70.1 40.9 69.5 40.8C68.8 40.7 68.1 40.6 67.5 40.4C66.9 40.3 66.4 40.1 65.9 39.9C65.4 39.7 64.9 39.5 64.5 39.2C64.1 38.9 63.7 38.6 63.4 38.2C63.1 37.9 62.8 37.5 62.6 37.0C62.3 36.6 62.2 36.2 62.1 35.7C62.0 35.3 61.9 34.8 61.9 34.3C61.9 33.8 61.9 33.2 62.0 32.6C62.1 32.0 62.2 31.4 62.3 30.8C62.5 30.1 62.6 29.0 63.1 28.5Z"/><path fill="#ffe9cf" d="M76.6 52.2C77.4 52.3 78.0 54.0 78.4 54.9C78.9 55.7 79.1 56.6 79.3 57.4C79.5 58.3 79.6 59.1 79.6 59.9C79.6 60.7 79.5 61.4 79.3 62.1C79.0 62.8 78.8 63.4 78.3 63.9C77.8 64.5 76.8 64.7 76.5 65.2C76.1 65.8 76.5 66.6 76.3 67.2C76.1 67.8 75.6 68.4 75.1 68.9C74.6 69.5 73.9 70.0 73.2 70.5C72.4 70.9 71.5 71.3 70.6 71.7C69.7 72.1 68.7 72.4 67.6 72.6C66.4 72.8 64.5 73.4 64.0 72.9C63.4 72.5 64.2 70.7 64.4 69.8C64.5 68.8 64.6 68.0 64.7 67.2C64.7 66.4 64.8 65.7 64.8 65.1C64.9 64.4 64.9 63.8 65.0 63.3C65.0 62.7 65.1 62.2 65.2 61.8C65.4 61.4 65.5 61.0 65.7 60.7C65.9 60.3 66.2 60.0 66.6 59.6C66.9 59.3 67.3 59.0 67.8 58.6C68.3 58.2 68.9 57.9 69.5 57.4C70.1 57.0 70.8 56.6 71.5 56.1C72.2 55.5 72.9 55.0 73.8 54.4C74.6 53.7 75.8 52.2 76.6 52.2Z"/><path fill="#f7bf86" d="M15.3 24.4C15.1 24.2 15.8 23.4 16.1 23.0C16.5 22.6 16.9 22.3 17.3 21.9C17.8 21.6 18.2 21.3 18.7 21.0C19.2 20.7 19.7 20.5 20.3 20.3C20.8 20.1 21.3 19.9 21.9 19.8C22.5 19.7 23.7 19.4 23.8 19.6C24.0 19.9 23.3 20.8 23.0 21.3C22.7 21.9 22.4 22.3 22.0 22.7C21.7 23.1 21.3 23.4 20.8 23.6C20.4 23.9 19.9 24.1 19.3 24.2C18.8 24.3 18.2 24.4 17.5 24.4C16.8 24.5 15.5 24.7 15.3 24.4Z"/><path fill="#f7bf86" d="M62.6 19.0C62.7 18.7 63.9 19.0 64.5 19.2C65.1 19.3 65.6 19.5 66.1 19.7C66.7 19.9 67.2 20.2 67.7 20.5C68.2 20.8 68.7 21.1 69.1 21.4C69.6 21.7 70.0 22.1 70.4 22.5C70.7 22.9 71.5 23.7 71.3 23.9C71.1 24.1 69.8 23.8 69.2 23.7C68.5 23.6 67.9 23.5 67.4 23.4C66.8 23.2 66.3 23.0 65.9 22.8C65.4 22.5 65.0 22.2 64.6 21.8C64.2 21.4 63.9 21.0 63.5 20.5C63.2 20.1 62.4 19.2 62.6 19.0Z"/><path fill="#f7bf86" d="M3.2 50.4C2.9 50.4 2.7 49.5 2.6 49.0C2.5 48.6 2.5 48.1 2.5 47.6C2.5 47.2 2.5 46.7 2.6 46.3C2.7 45.8 2.8 45.4 2.9 44.9C3.1 44.5 3.2 44.0 3.5 43.6C3.8 43.2 4.2 42.4 4.5 42.4C4.8 42.5 5.1 43.4 5.2 43.9C5.4 44.4 5.6 44.9 5.6 45.3C5.7 45.8 5.7 46.2 5.7 46.6C5.6 47.1 5.4 47.5 5.2 47.9C5.0 48.3 4.7 48.7 4.4 49.1C4.0 49.5 3.5 50.4 3.2 50.4Z"/></g><g class="sf" style="--d:0.41s"><path fill="#f7bf86" d="M26.5 74.9C26.1 75.4 23.0 75.2 21.4 75.1C19.8 75.0 18.3 74.6 17.0 74.2C15.6 73.9 14.3 73.4 13.2 72.8C12.1 72.2 11.1 71.5 10.3 70.8C9.5 70.1 8.7 69.4 8.3 68.5C8.0 67.7 8.4 66.6 7.9 65.9C7.4 65.2 6.0 64.9 5.4 64.2C4.7 63.5 4.3 62.6 3.9 61.7C3.6 60.8 3.4 59.7 3.4 58.6C3.3 57.5 3.5 56.3 3.7 55.2C4.0 54.0 4.4 52.7 5.1 51.5C5.8 50.3 7.1 48.0 7.8 48.0C8.5 47.9 8.7 50.2 9.2 51.3C9.6 52.3 10.2 53.2 10.7 54.1C11.2 54.9 11.8 55.7 12.3 56.5C12.8 57.2 13.3 57.9 13.8 58.5C14.3 59.1 14.8 59.7 15.2 60.3C15.6 60.8 16.0 61.3 16.3 61.8C16.7 62.4 17.0 62.9 17.4 63.4C17.8 64.0 18.1 64.6 18.5 65.3C18.9 66.0 19.4 66.7 19.9 67.4C20.4 68.2 20.9 69.0 21.6 69.8C22.2 70.6 22.9 71.4 23.7 72.3C24.5 73.2 26.8 74.5 26.5 74.9Z"/><path fill="#f7bf86" d="M8.0 45.7C7.3 45.6 5.9 44.9 5.2 44.5C4.5 44.0 3.9 43.5 3.6 43.0C3.2 42.5 3.0 41.9 3.1 41.3C3.3 40.8 4.6 40.4 4.6 39.7C4.6 39.0 3.4 37.9 3.3 37.1C3.2 36.2 3.5 35.3 3.9 34.5C4.3 33.7 5.0 32.9 5.8 32.4C6.7 31.9 8.4 31.9 9.0 31.4C9.6 30.9 9.1 29.9 9.5 29.5C9.8 29.0 10.6 28.7 11.3 28.6C12.0 28.5 12.8 28.5 13.7 28.6C14.5 28.8 16.0 29.2 16.6 29.6C17.1 29.9 16.9 30.4 16.9 30.9C17.0 31.3 17.0 31.8 17.0 32.3C16.9 32.7 16.9 33.2 16.8 33.7C16.7 34.2 16.5 34.7 16.4 35.2C16.2 35.8 16.0 36.3 15.7 36.8C15.5 37.4 15.2 38.0 14.9 38.6C14.6 39.1 14.2 39.7 13.9 40.3C13.6 40.8 13.3 41.3 12.9 41.7C12.6 42.2 12.2 42.6 11.8 43.0C11.4 43.4 11.1 43.7 10.6 44.1C10.2 44.4 9.8 44.7 9.4 45.0C9.0 45.2 8.7 45.7 8.0 45.7Z"/><path fill="#f7bf86" d="M20.4 26.5C20.0 26.0 21.3 23.7 22.1 22.6C22.8 21.4 23.7 20.4 24.7 19.4C25.6 18.5 26.7 17.7 27.7 17.1C28.8 16.4 29.9 15.9 31.0 15.5C32.1 15.2 33.2 14.9 34.2 14.9C35.3 14.9 36.4 15.7 37.4 15.6C38.3 15.5 39.1 14.5 40.1 14.2C41.2 14.0 42.3 14.0 43.5 14.1C44.7 14.2 45.9 14.4 47.1 14.8C48.4 15.2 49.6 15.7 50.8 16.4C52.1 17.0 53.3 17.8 54.4 18.8C55.5 19.7 57.5 21.6 57.3 22.2C57.1 22.7 54.5 22.0 53.2 22.0C51.9 22.0 50.6 22.1 49.5 22.1C48.3 22.2 47.2 22.3 46.2 22.5C45.2 22.6 44.3 22.8 43.4 22.9C42.5 23.0 41.7 23.2 40.9 23.3C40.1 23.4 39.4 23.5 38.7 23.6C38.0 23.7 37.3 23.7 36.5 23.8C35.7 23.9 34.9 23.9 34.0 24.0C33.1 24.1 32.2 24.1 31.1 24.2C30.1 24.3 29.0 24.5 27.9 24.7C26.8 24.8 25.6 25.1 24.3 25.4C23.0 25.7 20.7 27.0 20.4 26.5Z"/><path fill="#f7bf86" d="M62.0 24.2C62.4 23.8 63.7 23.0 64.5 22.7C65.3 22.3 66.0 22.1 66.8 22.1C67.5 22.1 68.2 22.1 68.8 22.5C69.3 22.9 69.1 24.0 69.9 24.3C70.6 24.6 72.3 24.2 73.3 24.5C74.2 24.8 75.1 25.4 75.8 26.1C76.4 26.7 77.0 27.6 77.2 28.4C77.4 29.3 76.6 30.6 76.9 31.2C77.1 31.9 78.4 32.0 78.8 32.5C79.1 32.9 79.1 33.6 78.9 34.2C78.7 34.8 78.4 35.4 77.8 36.0C77.3 36.5 76.2 37.5 75.5 37.7C74.9 38.0 74.5 37.6 74.0 37.4C73.5 37.2 73.0 37.1 72.5 36.8C72.0 36.6 71.5 36.4 71.0 36.1C70.5 35.8 70.0 35.4 69.5 35.1C69.0 34.7 68.6 34.3 68.1 33.9C67.6 33.5 67.1 33.0 66.6 32.5C66.1 32.0 65.6 31.5 65.2 31.0C64.8 30.6 64.4 30.1 64.0 29.7C63.7 29.2 63.4 28.7 63.2 28.3C62.9 27.8 62.7 27.4 62.5 26.9C62.3 26.5 62.2 26.0 62.1 25.6C62.0 25.2 61.6 24.7 62.0 24.2Z"/><path fill="#f7bf86" d="M78.2 48.6C78.9 48.6 80.2 50.9 80.8 52.1C81.5 53.2 81.9 54.4 82.1 55.6C82.4 56.7 82.5 57.9 82.5 59.0C82.5 60.0 82.3 61.0 82.0 61.9C81.6 62.8 81.2 63.7 80.6 64.3C79.9 65.0 78.5 65.2 78.1 65.9C77.6 66.6 78.1 67.6 77.7 68.4C77.4 69.2 76.7 70.0 75.9 70.7C75.1 71.3 74.2 72.0 73.1 72.5C72.0 73.1 70.8 73.6 69.4 74.0C68.1 74.3 66.6 74.7 65.1 74.8C63.6 74.9 60.6 75.1 60.2 74.6C59.8 74.2 62.0 72.9 62.7 72.0C63.5 71.2 64.2 70.3 64.8 69.5C65.4 68.8 65.9 68.0 66.3 67.2C66.8 66.5 67.2 65.8 67.6 65.2C68.0 64.5 68.3 63.9 68.7 63.4C69.0 62.8 69.3 62.3 69.7 61.8C70.0 61.3 70.4 60.9 70.8 60.3C71.2 59.8 71.6 59.3 72.1 58.7C72.6 58.1 73.1 57.4 73.6 56.7C74.2 56.0 74.7 55.3 75.2 54.4C75.8 53.6 76.3 52.7 76.8 51.7C77.3 50.8 77.6 48.5 78.2 48.6Z"/><path fill="#ffe9cf" d="M24.1 74.8C23.8 75.1 21.6 74.3 20.4 74.0C19.3 73.7 18.2 73.3 17.3 72.8C16.3 72.4 15.4 71.9 14.7 71.4C13.9 70.9 13.2 70.4 12.6 69.9C12.0 69.4 11.5 68.8 11.1 68.3C10.8 67.8 10.8 67.1 10.4 66.6C10.0 66.2 9.3 65.9 8.9 65.4C8.4 64.9 8.1 64.3 7.7 63.6C7.4 63.0 7.1 62.2 6.9 61.4C6.7 60.7 6.5 59.8 6.4 58.9C6.3 58.0 6.3 57.0 6.4 56.0C6.5 55.0 6.6 53.0 7.1 52.9C7.6 52.8 8.6 54.7 9.4 55.4C10.1 56.2 10.8 56.9 11.4 57.5C12.1 58.2 12.7 58.7 13.3 59.2C13.8 59.8 14.4 60.2 14.9 60.7C15.4 61.1 15.8 61.5 16.2 61.9C16.6 62.3 16.9 62.6 17.2 63.0C17.5 63.3 17.7 63.7 18.0 64.2C18.2 64.6 18.5 65.1 18.8 65.7C19.1 66.2 19.3 66.8 19.7 67.5C20.0 68.1 20.4 68.8 20.8 69.6C21.2 70.3 21.7 71.1 22.3 72.0C22.8 72.8 24.4 74.4 24.1 74.8Z"/><path fill="#ffe9cf" d="M8.3 40.2C7.8 40.1 7.4 39.8 7.1 39.6C6.8 39.4 6.6 39.2 6.4 38.9C6.3 38.7 6.2 38.3 6.4 38.0C6.5 37.7 7.0 37.5 7.1 37.1C7.2 36.7 6.8 36.1 6.9 35.6C7.0 35.0 7.2 34.4 7.5 33.9C7.9 33.4 8.3 32.9 8.7 32.6C9.2 32.2 10.0 32.1 10.4 31.8C10.7 31.5 10.6 31.0 10.8 30.7C11.1 30.5 11.4 30.3 11.7 30.3C12.1 30.2 12.4 30.2 12.8 30.3C13.2 30.4 13.7 30.5 14.1 30.8C14.5 31.1 15.0 31.5 15.3 31.8C15.6 32.2 15.8 32.5 16.0 32.9C16.2 33.2 16.3 33.5 16.4 33.9C16.5 34.3 16.5 34.6 16.5 35.0C16.4 35.4 16.3 35.7 16.2 36.1C16.0 36.5 15.8 37.0 15.6 37.4C15.3 37.7 15.0 38.2 14.8 38.5C14.5 38.8 14.1 39.1 13.8 39.3C13.5 39.6 13.1 39.8 12.7 39.9C12.3 40.1 11.9 40.2 11.5 40.3C11.0 40.4 10.6 40.4 10.1 40.4C9.5 40.4 8.8 40.3 8.3 40.2Z"/><path fill="#ffe9cf" d="M21.4 24.7C21.1 24.4 22.8 22.9 23.6 22.2C24.4 21.4 25.3 20.8 26.1 20.2C27.0 19.6 27.8 19.1 28.7 18.7C29.5 18.3 30.3 17.9 31.1 17.7C31.9 17.4 32.7 17.2 33.5 17.1C34.2 17.1 34.9 17.3 35.6 17.2C36.3 17.1 36.8 16.6 37.5 16.5C38.2 16.3 39.1 16.3 39.9 16.3C40.8 16.3 41.7 16.3 42.7 16.4C43.6 16.6 44.7 16.8 45.7 17.0C46.7 17.3 47.8 17.6 48.9 18.1C50.0 18.5 52.2 19.3 52.1 19.8C52.0 20.2 49.6 20.3 48.4 20.6C47.3 20.9 46.3 21.1 45.3 21.4C44.4 21.7 43.5 21.9 42.7 22.2C41.9 22.4 41.2 22.7 40.5 22.9C39.9 23.1 39.3 23.3 38.7 23.5C38.1 23.6 37.7 23.7 37.1 23.8C36.6 23.9 36.1 23.9 35.5 24.0C34.9 24.0 34.3 24.0 33.5 24.0C32.8 24.1 32.0 24.0 31.2 24.1C30.3 24.1 29.4 24.1 28.4 24.1C27.4 24.2 26.4 24.3 25.2 24.4C24.0 24.5 21.7 25.1 21.4 24.7Z"/><path fill="#ffe9cf" d="M67.7 26.9C68.1 26.6 68.5 26.4 68.8 26.2C69.2 26.1 69.6 26.0 69.9 26.0C70.2 26.1 70.6 26.1 70.9 26.4C71.2 26.6 71.1 27.1 71.5 27.3C72.0 27.6 72.8 27.6 73.3 27.9C73.9 28.1 74.4 28.6 74.8 29.0C75.2 29.5 75.6 30.0 75.8 30.5C75.9 31.0 75.7 31.7 75.9 32.1C76.1 32.5 76.6 32.6 76.8 32.9C77.0 33.2 77.0 33.5 76.9 33.8C76.8 34.1 76.7 34.3 76.4 34.6C76.1 34.8 75.8 35.1 75.3 35.3C74.8 35.5 74.2 35.7 73.6 35.8C73.1 35.9 72.7 35.9 72.2 35.9C71.8 35.9 71.4 35.8 70.9 35.7C70.5 35.6 70.1 35.5 69.7 35.3C69.4 35.1 69.0 34.8 68.6 34.6C68.3 34.3 67.9 33.9 67.6 33.6C67.3 33.2 67.0 32.8 66.7 32.5C66.5 32.1 66.3 31.7 66.2 31.4C66.1 31.0 66.0 30.6 66.0 30.3C66.0 29.9 66.1 29.6 66.2 29.2C66.3 28.8 66.5 28.5 66.7 28.1C67.0 27.7 67.3 27.2 67.7 26.9Z"/><path fill="#ffe9cf" d="M79.2 50.2C79.7 50.3 80.0 52.2 80.2 53.2C80.4 54.1 80.5 55.1 80.5 55.9C80.6 56.8 80.5 57.7 80.4 58.5C80.3 59.2 80.1 60.0 79.8 60.6C79.6 61.3 79.3 61.9 79.0 62.4C78.6 62.9 77.9 63.2 77.6 63.7C77.3 64.2 77.5 64.8 77.2 65.4C76.9 65.9 76.5 66.5 76.0 67.0C75.5 67.6 74.9 68.1 74.2 68.7C73.5 69.2 72.7 69.7 71.8 70.2C70.9 70.7 70.0 71.2 68.9 71.7C67.9 72.1 65.8 73.0 65.4 72.7C65.1 72.4 66.4 70.7 66.8 69.8C67.2 68.9 67.6 68.1 67.9 67.3C68.2 66.6 68.4 65.8 68.7 65.2C68.9 64.5 69.1 63.9 69.3 63.3C69.5 62.8 69.6 62.3 69.8 61.8C70.0 61.4 70.2 61.0 70.4 60.6C70.7 60.3 70.9 59.9 71.2 59.5C71.6 59.1 71.9 58.7 72.4 58.3C72.8 57.8 73.3 57.3 73.8 56.8C74.3 56.2 74.9 55.7 75.4 55.0C76.0 54.3 76.6 53.6 77.2 52.8C77.8 52.0 78.7 50.1 79.2 50.2Z"/><path fill="#f7bf86" d="M12.2 21.5C12.1 21.4 12.9 20.6 13.3 20.2C13.7 19.8 14.1 19.4 14.6 19.0C15.0 18.7 15.5 18.4 16.0 18.1C16.5 17.8 17.0 17.5 17.6 17.2C18.1 17.0 18.7 16.7 19.3 16.5C19.9 16.4 21.0 16.0 21.1 16.1C21.3 16.3 20.4 17.1 20.1 17.6C19.7 18.0 19.3 18.4 18.9 18.8C18.5 19.2 18.0 19.5 17.5 19.8C17.1 20.1 16.6 20.3 16.0 20.6C15.5 20.8 14.9 20.9 14.2 21.1C13.6 21.3 12.4 21.7 12.2 21.5Z"/><path fill="#f7bf86" d="M64.8 16.2C64.9 16.1 66.0 16.5 66.6 16.7C67.2 16.8 67.8 17.1 68.3 17.4C68.8 17.6 69.4 17.9 69.9 18.2C70.4 18.5 70.8 18.8 71.3 19.2C71.8 19.5 72.2 19.9 72.6 20.3C73.0 20.7 73.8 21.4 73.7 21.6C73.5 21.7 72.4 21.3 71.8 21.1C71.2 20.9 70.6 20.7 70.1 20.5C69.5 20.3 69.0 20.0 68.5 19.7C68.1 19.4 67.6 19.1 67.2 18.7C66.8 18.4 66.4 18.0 66.0 17.6C65.6 17.2 64.7 16.4 64.8 16.2Z"/></g><g class="sf" style="--d:0.48s"><path fill="#f7bf86" d="M25.5 74.4C25.4 74.6 22.2 74.0 20.7 73.6C19.1 73.2 17.8 72.7 16.5 72.1C15.2 71.6 14.1 70.9 13.0 70.3C12.0 69.6 11.1 68.9 10.3 68.3C9.6 67.6 8.9 66.9 8.4 66.2C8.0 65.5 7.9 64.7 7.5 64.1C7.0 63.5 6.3 63.0 5.8 62.4C5.3 61.7 4.9 60.8 4.6 59.9C4.3 59.0 4.0 58.0 3.8 57.0C3.7 55.9 3.6 54.8 3.7 53.6C3.7 52.4 3.8 51.1 4.2 49.8C4.6 48.6 5.5 45.9 5.8 45.9C6.2 45.9 5.9 48.5 6.1 49.7C6.3 50.9 6.6 52.0 6.9 53.0C7.2 54.1 7.6 55.0 8.0 55.9C8.4 56.8 8.8 57.6 9.2 58.4C9.6 59.1 10.1 59.8 10.4 60.4C10.8 61.1 11.2 61.6 11.6 62.1C12.0 62.7 12.3 63.2 12.8 63.8C13.2 64.4 13.7 65.0 14.3 65.7C14.9 66.4 15.5 67.1 16.2 67.8C17.0 68.5 17.8 69.3 18.7 70.0C19.6 70.8 20.6 71.6 21.8 72.3C22.9 73.0 25.7 74.1 25.5 74.4Z"/><path fill="#f7bf86" d="M6.8 40.0C6.5 40.0 5.5 39.8 5.0 39.6C4.5 39.4 4.2 39.2 4.0 38.9C3.8 38.6 3.6 38.3 3.7 37.9C3.7 37.5 4.2 37.2 4.2 36.7C4.3 36.2 3.9 35.5 4.0 34.8C4.1 34.2 4.3 33.4 4.7 32.8C5.0 32.1 5.5 31.5 6.0 31.0C6.6 30.5 7.5 30.3 7.9 29.9C8.3 29.5 8.3 29.0 8.6 28.7C8.9 28.5 9.3 28.3 9.7 28.3C10.1 28.2 10.5 28.3 11.0 28.4C11.4 28.6 12.3 29.1 12.5 29.2C12.8 29.4 12.6 29.3 12.6 29.4C12.6 29.5 12.6 29.6 12.5 29.8C12.4 30.0 12.3 30.3 12.1 30.6C12.0 30.9 11.8 31.3 11.6 31.7C11.3 32.1 11.1 32.5 10.8 33.0C10.5 33.5 10.1 34.1 9.8 34.7C9.5 35.3 9.2 35.9 9.0 36.4C8.7 36.9 8.5 37.4 8.3 37.8C8.1 38.2 7.9 38.5 7.7 38.8C7.6 39.1 7.4 39.4 7.3 39.6C7.1 39.8 7.0 39.9 6.9 40.0C6.8 40.0 7.1 40.1 6.8 40.0Z"/><path fill="#f7bf86" d="M19.1 23.3C18.9 23.0 20.8 20.8 21.8 19.8C22.8 18.7 23.9 17.9 25.0 17.1C26.1 16.3 27.2 15.7 28.3 15.1C29.4 14.6 30.5 14.1 31.6 13.8C32.6 13.5 33.7 13.2 34.6 13.1C35.6 13.0 36.4 13.2 37.3 13.1C38.2 13.0 38.9 12.6 39.9 12.5C40.8 12.4 41.9 12.4 43.0 12.5C44.1 12.6 45.3 12.7 46.6 13.0C47.8 13.3 49.1 13.6 50.4 14.1C51.7 14.6 53.1 15.2 54.4 16.0C55.7 16.7 58.2 18.4 58.1 18.7C58.0 18.9 55.2 17.8 53.8 17.5C52.4 17.2 51.1 17.0 49.8 16.8C48.5 16.7 47.3 16.6 46.2 16.6C45.1 16.6 44.0 16.6 43.0 16.6C42.0 16.7 41.1 16.7 40.3 16.8C39.4 16.9 38.7 17.0 37.9 17.1C37.2 17.1 36.5 17.2 35.7 17.4C34.8 17.5 33.9 17.6 33.0 17.8C32.0 18.0 31.0 18.2 29.9 18.5C28.8 18.8 27.7 19.1 26.5 19.6C25.3 20.0 24.1 20.5 22.8 21.1C21.6 21.7 19.3 23.5 19.1 23.3Z"/><path fill="#f7bf86" d="M66.4 22.9C66.6 22.7 67.2 22.0 67.6 21.8C68.1 21.5 68.4 21.4 68.8 21.3C69.2 21.3 69.7 21.3 70.0 21.5C70.4 21.7 70.6 22.2 71.1 22.5C71.6 22.7 72.5 22.8 73.2 23.1C73.9 23.4 74.6 24.0 75.1 24.5C75.7 25.1 76.2 25.7 76.5 26.3C76.8 27.0 76.6 27.7 76.9 28.2C77.1 28.7 77.6 28.9 77.8 29.2C78.0 29.6 77.9 29.9 77.8 30.3C77.7 30.6 77.5 30.9 77.1 31.2C76.7 31.4 75.8 31.8 75.5 32.0C75.2 32.1 75.5 32.0 75.3 32.0C75.2 31.9 75.1 31.8 74.9 31.7C74.7 31.5 74.5 31.3 74.2 31.1C74.0 30.8 73.7 30.5 73.3 30.2C73.0 29.8 72.6 29.4 72.2 29.0C71.8 28.6 71.3 28.0 70.8 27.6C70.3 27.1 69.8 26.6 69.4 26.2C68.9 25.7 68.5 25.4 68.2 25.0C67.8 24.7 67.5 24.4 67.3 24.2C67.0 23.9 66.8 23.7 66.7 23.5C66.5 23.3 66.4 23.2 66.4 23.1C66.4 23.0 66.2 23.1 66.4 22.9Z"/><path fill="#f7bf86" d="M80.2 46.5C80.5 46.5 81.4 49.1 81.8 50.3C82.1 51.5 82.2 52.8 82.3 54.0C82.3 55.1 82.2 56.2 82.1 57.3C81.9 58.3 81.6 59.3 81.3 60.1C81.0 61.0 80.6 61.8 80.2 62.4C79.7 63.1 79.0 63.5 78.5 64.1C78.1 64.7 78.1 65.4 77.6 66.1C77.2 66.8 76.5 67.4 75.8 68.1C75.1 68.8 74.2 69.4 73.2 70.1C72.2 70.7 71.1 71.3 69.9 71.9C68.6 72.4 67.3 72.9 65.8 73.3C64.3 73.7 61.2 74.3 61.0 74.1C60.8 73.9 63.6 72.7 64.7 72.0C65.8 71.3 66.8 70.5 67.6 69.8C68.5 69.1 69.3 68.3 70.0 67.6C70.7 66.9 71.3 66.2 71.8 65.6C72.4 64.9 72.9 64.3 73.3 63.7C73.7 63.1 74.1 62.7 74.4 62.1C74.8 61.6 75.1 61.1 75.5 60.5C75.9 59.9 76.3 59.3 76.7 58.5C77.1 57.8 77.5 57.0 77.9 56.2C78.3 55.3 78.7 54.4 79.0 53.4C79.3 52.4 79.7 51.3 79.9 50.1C80.0 49.0 79.9 46.4 80.2 46.5Z"/><path fill="#ffe9cf" d="M23.9 73.9C23.8 74.0 21.4 72.9 20.3 72.4C19.2 71.9 18.2 71.3 17.3 70.7C16.4 70.2 15.6 69.6 14.9 69.0C14.1 68.5 13.5 67.9 13.0 67.4C12.4 66.8 11.9 66.3 11.5 65.9C11.1 65.4 10.9 65.0 10.6 64.5C10.2 64.1 9.9 63.8 9.5 63.3C9.2 62.8 8.8 62.2 8.4 61.6C8.1 61.0 7.7 60.2 7.4 59.5C7.1 58.7 6.8 57.8 6.5 56.9C6.3 56.0 6.0 55.0 5.9 53.9C5.8 52.9 5.5 50.6 5.7 50.6C6.0 50.6 6.7 52.8 7.2 53.7C7.6 54.7 8.1 55.5 8.6 56.3C9.1 57.2 9.6 57.9 10.1 58.5C10.5 59.2 11.0 59.8 11.4 60.3C11.9 60.9 12.3 61.3 12.6 61.8C13.0 62.2 13.3 62.5 13.6 62.9C13.9 63.3 14.1 63.7 14.5 64.1C14.8 64.6 15.1 65.1 15.6 65.6C16.0 66.1 16.4 66.7 17.0 67.4C17.5 68.0 18.1 68.7 18.8 69.4C19.4 70.1 20.2 70.8 21.1 71.6C21.9 72.3 24.0 73.8 23.9 73.9Z"/><path fill="#ffe9cf" d="M8.3 35.1C8.1 35.0 7.8 35.3 7.6 35.4C7.4 35.4 7.3 35.4 7.3 35.4C7.2 35.3 7.1 35.2 7.2 35.1C7.2 35.0 7.4 34.8 7.5 34.5C7.6 34.3 7.6 33.9 7.7 33.6C7.9 33.2 8.1 32.7 8.4 32.3C8.6 31.9 8.9 31.4 9.2 31.1C9.5 30.8 9.8 30.6 10.0 30.4C10.2 30.2 10.3 29.9 10.4 29.8C10.5 29.7 10.6 29.7 10.7 29.7C10.8 29.7 10.9 29.8 10.9 30.0C11.0 30.1 10.9 30.5 11.0 30.6C11.2 30.7 11.7 30.6 12.0 30.6C12.3 30.6 12.4 30.6 12.6 30.7C12.7 30.8 12.8 30.9 12.8 31.1C12.8 31.3 12.8 31.5 12.7 31.7C12.7 32.0 12.5 32.3 12.4 32.6C12.2 32.9 12.0 33.4 11.7 33.7C11.5 34.1 11.2 34.5 11.0 34.8C10.8 35.1 10.6 35.4 10.4 35.6C10.2 35.8 10.0 35.9 9.8 36.0C9.6 36.1 9.5 36.1 9.3 36.1C9.1 36.0 9.0 35.9 8.8 35.8C8.7 35.6 8.5 35.1 8.3 35.1Z"/><path fill="#ffe9cf" d="M20.2 22.2C20.1 22.0 22.2 20.6 23.2 19.9C24.2 19.3 25.3 18.7 26.2 18.3C27.2 17.8 28.1 17.4 29.0 17.0C29.9 16.7 30.8 16.4 31.6 16.2C32.4 15.9 33.1 15.7 33.8 15.6C34.5 15.5 35.0 15.5 35.6 15.4C36.2 15.3 36.7 15.1 37.4 15.0C38.1 14.9 38.9 14.9 39.7 14.8C40.6 14.8 41.5 14.8 42.5 14.8C43.4 14.9 44.5 15.0 45.6 15.1C46.7 15.3 47.9 15.4 49.2 15.7C50.4 16.0 53.0 16.7 53.0 16.9C52.9 17.0 50.2 16.8 49.0 16.8C47.7 16.8 46.6 16.9 45.5 16.9C44.4 17.0 43.4 17.1 42.5 17.2C41.6 17.4 40.8 17.5 40.0 17.6C39.2 17.8 38.6 17.9 37.9 18.0C37.3 18.1 36.9 18.2 36.3 18.3C35.8 18.4 35.3 18.4 34.7 18.5C34.0 18.6 33.3 18.7 32.6 18.8C31.8 18.9 31.0 19.1 30.1 19.3C29.2 19.4 28.2 19.6 27.2 19.9C26.2 20.2 25.1 20.5 23.9 20.8C22.7 21.2 20.3 22.3 20.2 22.2Z"/><path fill="#ffe9cf" d="M71.1 26.3C71.2 26.1 71.0 25.8 71.1 25.6C71.1 25.4 71.1 25.4 71.2 25.3C71.3 25.3 71.4 25.3 71.5 25.4C71.7 25.5 71.8 25.7 72.0 25.8C72.3 26.0 72.6 26.2 73.0 26.5C73.3 26.7 73.7 27.1 74.0 27.5C74.4 27.9 74.7 28.3 75.0 28.6C75.2 29.0 75.3 29.3 75.4 29.6C75.5 29.8 75.7 30.0 75.8 30.1C75.9 30.2 75.9 30.3 75.8 30.4C75.7 30.4 75.6 30.4 75.4 30.4C75.2 30.4 74.8 30.1 74.7 30.2C74.5 30.3 74.4 30.8 74.3 31.0C74.2 31.2 74.1 31.3 73.9 31.3C73.8 31.4 73.6 31.4 73.4 31.4C73.2 31.3 73.0 31.2 72.7 31.0C72.5 30.9 72.2 30.6 72.0 30.4C71.7 30.1 71.3 29.7 71.0 29.4C70.7 29.1 70.4 28.7 70.2 28.4C69.9 28.1 69.7 27.8 69.6 27.6C69.5 27.4 69.4 27.1 69.4 27.0C69.4 26.8 69.5 26.7 69.6 26.6C69.7 26.4 69.9 26.4 70.1 26.3C70.3 26.3 70.9 26.4 71.1 26.3Z"/><path fill="#ffe9cf" d="M80.5 47.7C80.7 47.7 80.7 50.0 80.7 51.0C80.7 52.0 80.6 53.0 80.4 53.9C80.3 54.9 80.1 55.7 79.9 56.5C79.7 57.3 79.4 58.0 79.1 58.6C78.9 59.3 78.6 59.8 78.3 60.3C78.0 60.8 77.7 61.2 77.4 61.6C77.2 62.1 77.0 62.5 76.7 63.0C76.4 63.5 76.0 64.0 75.5 64.5C75.1 65.1 74.5 65.7 73.9 66.3C73.3 66.9 72.6 67.5 71.7 68.2C70.9 68.8 70.1 69.5 69.1 70.1C68.1 70.7 65.9 72.0 65.7 71.9C65.6 71.7 67.5 70.1 68.2 69.3C68.9 68.5 69.5 67.7 70.1 67.0C70.7 66.2 71.1 65.5 71.6 64.8C72.0 64.2 72.4 63.6 72.7 63.0C73.0 62.5 73.3 61.9 73.6 61.5C73.8 61.0 74.0 60.7 74.3 60.3C74.5 59.9 74.7 59.5 75.0 59.1C75.3 58.7 75.7 58.2 76.0 57.6C76.4 57.1 76.7 56.5 77.1 55.8C77.5 55.1 77.9 54.4 78.3 53.5C78.7 52.7 79.1 51.8 79.4 50.9C79.8 49.9 80.3 47.7 80.5 47.7Z"/></g><g class="sf" style="--d:0.55s"><path fill="#f7bf86" d="M25.2 73.7C25.1 73.8 21.7 72.8 20.2 72.2C18.7 71.7 17.3 70.9 16.1 70.2C14.9 69.5 13.8 68.8 12.8 68.1C11.8 67.4 11.0 66.7 10.2 66.0C9.5 65.3 8.9 64.6 8.3 64.0C7.8 63.4 7.4 62.9 7.0 62.3C6.6 61.7 6.3 61.2 5.9 60.5C5.5 59.8 5.2 59.0 4.8 58.2C4.5 57.3 4.2 56.3 3.9 55.2C3.7 54.2 3.4 53.0 3.3 51.8C3.2 50.6 3.1 49.2 3.3 47.8C3.5 46.5 4.1 43.5 4.3 43.5C4.4 43.5 4.0 46.5 4.0 47.8C4.1 49.1 4.3 50.4 4.5 51.6C4.8 52.8 5.1 53.8 5.5 54.8C5.8 55.8 6.2 56.7 6.6 57.5C7.0 58.4 7.4 59.1 7.8 59.7C8.2 60.4 8.5 60.9 8.9 61.4C9.2 62.0 9.6 62.5 10.1 63.1C10.6 63.7 11.1 64.3 11.8 65.0C12.4 65.7 13.2 66.4 14.0 67.2C14.9 67.9 15.8 68.7 16.9 69.5C18.0 70.2 19.2 71.0 20.6 71.7C22.0 72.4 25.2 73.6 25.2 73.7Z"/><path fill="#f7bf86" d="M6.3 34.6C6.2 34.6 5.3 34.9 5.0 35.0C4.7 35.1 4.5 35.1 4.3 35.0C4.1 35.0 4.0 34.9 3.9 34.7C3.9 34.5 3.9 34.2 3.9 33.8C4.0 33.5 4.1 33.1 4.3 32.6C4.4 32.1 4.7 31.4 5.0 30.9C5.3 30.4 5.7 29.8 6.0 29.3C6.3 28.9 6.6 28.5 6.9 28.3C7.2 28.0 7.4 27.8 7.6 27.7C7.9 27.6 8.1 27.6 8.2 27.7C8.4 27.8 8.5 27.9 8.7 28.2C8.8 28.4 9.1 29.2 9.2 29.2C9.3 29.3 9.3 28.6 9.3 28.5C9.3 28.3 9.3 28.2 9.3 28.2C9.3 28.2 9.2 28.3 9.1 28.4C8.9 28.6 8.8 28.8 8.6 29.0C8.4 29.3 8.1 29.7 7.9 30.1C7.6 30.5 7.3 31.1 7.0 31.6C6.7 32.2 6.4 32.8 6.2 33.2C6.0 33.7 5.9 34.0 5.7 34.4C5.6 34.7 5.5 34.9 5.5 35.1C5.5 35.2 5.5 35.3 5.5 35.3C5.5 35.4 5.6 35.3 5.7 35.2C5.8 35.0 6.4 34.6 6.3 34.6Z"/><path fill="#f7bf86" d="M17.8 20.5C17.7 20.4 20.0 18.1 21.2 17.2C22.5 16.2 23.8 15.5 25.0 14.8C26.2 14.1 27.5 13.5 28.6 13.0C29.8 12.5 30.9 12.2 31.9 11.8C33.0 11.5 34.0 11.3 34.8 11.1C35.7 10.9 36.4 10.8 37.2 10.7C38.0 10.6 38.7 10.5 39.6 10.5C40.5 10.5 41.6 10.5 42.7 10.6C43.8 10.6 45.0 10.8 46.3 11.0C47.5 11.2 48.9 11.4 50.3 11.8C51.7 12.2 53.2 12.6 54.7 13.3C56.2 13.9 59.2 15.5 59.1 15.6C59.1 15.7 56.0 14.3 54.5 13.8C53.0 13.4 51.5 13.1 50.1 12.8C48.7 12.6 47.4 12.4 46.1 12.3C44.9 12.2 43.7 12.2 42.7 12.2C41.6 12.2 40.7 12.2 39.8 12.3C38.9 12.3 38.3 12.4 37.5 12.5C36.8 12.6 36.1 12.6 35.2 12.8C34.4 12.9 33.5 13.1 32.5 13.4C31.4 13.6 30.3 13.9 29.2 14.3C28.0 14.7 26.8 15.1 25.5 15.7C24.3 16.3 22.9 16.9 21.6 17.7C20.4 18.5 17.8 20.6 17.8 20.5Z"/><path fill="#f7bf86" d="M70.3 22.1C70.4 22.0 70.4 21.2 70.5 20.9C70.5 20.7 70.6 20.5 70.7 20.4C70.8 20.3 71.0 20.2 71.3 20.3C71.5 20.3 71.8 20.4 72.2 20.6C72.5 20.8 72.9 21.1 73.4 21.4C73.8 21.8 74.4 22.3 74.9 22.7C75.3 23.2 75.8 23.7 76.1 24.2C76.5 24.6 76.7 25.0 76.9 25.3C77.0 25.6 77.1 25.9 77.1 26.1C77.1 26.3 77.0 26.4 76.9 26.5C76.7 26.6 76.5 26.6 76.2 26.6C75.9 26.7 75.0 26.5 74.9 26.6C74.8 26.6 75.4 26.9 75.6 27.0C75.8 27.1 75.8 27.1 75.9 27.1C75.9 27.1 75.8 27.0 75.8 26.8C75.7 26.7 75.5 26.5 75.3 26.2C75.1 25.9 74.8 25.6 74.5 25.2C74.1 24.8 73.6 24.3 73.2 23.9C72.8 23.5 72.2 23.0 71.8 22.6C71.4 22.3 71.1 22.0 70.8 21.8C70.5 21.5 70.3 21.4 70.1 21.3C70.0 21.2 69.9 21.1 69.9 21.1C69.8 21.2 69.9 21.2 69.9 21.4C70.0 21.5 70.2 22.1 70.3 22.1Z"/><path fill="#f7bf86" d="M81.8 44.0C81.9 44.0 82.5 46.9 82.7 48.3C82.8 49.6 82.7 50.9 82.6 52.1C82.5 53.3 82.2 54.5 82.0 55.5C81.7 56.5 81.4 57.5 81.1 58.3C80.8 59.2 80.4 59.9 80.1 60.6C79.7 61.3 79.4 61.8 79.0 62.3C78.6 62.9 78.3 63.4 77.7 63.9C77.2 64.5 76.6 65.2 75.9 65.8C75.2 66.5 74.3 67.2 73.4 67.9C72.5 68.6 71.4 69.3 70.2 70.0C69.0 70.7 67.7 71.4 66.2 72.0C64.8 72.6 61.4 73.5 61.4 73.5C61.3 73.4 64.5 72.2 65.8 71.5C67.1 70.8 68.3 70.0 69.4 69.2C70.4 68.5 71.4 67.7 72.2 67.0C73.0 66.3 73.7 65.5 74.4 64.9C75.0 64.2 75.5 63.6 76.0 63.0C76.4 62.4 76.8 62.0 77.1 61.4C77.5 60.9 77.8 60.4 78.2 59.8C78.5 59.2 78.9 58.5 79.3 57.7C79.7 56.9 80.1 56.0 80.4 55.1C80.8 54.1 81.1 53.0 81.4 51.9C81.6 50.8 81.9 49.5 81.9 48.2C82.0 46.9 81.6 44.0 81.8 44.0Z"/></g><g class="sf" style="--d:0.62s"><path fill="#f7bf86" d="M24.9 72.6C24.9 72.6 21.3 71.4 19.7 70.7C18.2 70.0 16.8 69.2 15.6 68.4C14.3 67.6 13.3 66.8 12.3 66.0C11.4 65.3 10.6 64.5 9.8 63.8C9.1 63.1 8.6 62.5 8.1 61.9C7.6 61.3 7.3 60.9 6.9 60.4C6.5 59.8 6.2 59.4 5.9 58.8C5.5 58.1 5.1 57.4 4.8 56.5C4.4 55.7 4.0 54.7 3.7 53.6C3.4 52.6 3.1 51.4 2.9 50.1C2.7 48.8 2.5 47.4 2.6 45.9C2.6 44.5 3.1 41.3 3.2 41.3C3.2 41.3 2.9 44.5 2.9 45.9C2.9 47.4 3.2 48.8 3.4 50.0C3.7 51.3 4.0 52.4 4.4 53.5C4.7 54.5 5.1 55.4 5.5 56.3C5.9 57.1 6.3 57.8 6.7 58.4C7.0 59.0 7.3 59.5 7.7 60.0C8.0 60.5 8.3 60.9 8.8 61.5C9.3 62.1 9.8 62.7 10.5 63.4C11.2 64.1 11.9 64.9 12.8 65.6C13.7 66.4 14.7 67.3 15.9 68.1C17.1 68.9 18.4 69.7 19.9 70.5C21.4 71.2 24.9 72.6 24.9 72.6Z"/><path fill="#f7bf86" d="M6.8 29.1C6.8 29.1 5.8 29.9 5.4 30.3C5.1 30.6 4.8 30.9 4.6 31.0C4.4 31.2 4.3 31.3 4.2 31.3C4.1 31.3 4.0 31.2 4.1 31.0C4.1 30.8 4.1 30.6 4.3 30.2C4.4 29.9 4.7 29.3 4.9 28.9C5.2 28.4 5.5 27.9 5.7 27.6C5.9 27.3 6.1 27.0 6.3 26.9C6.4 26.8 6.5 26.7 6.6 26.8C6.6 26.8 6.7 27.0 6.6 27.2C6.6 27.5 6.6 27.8 6.5 28.2C6.5 28.7 6.3 29.9 6.4 29.9C6.4 29.9 6.7 28.8 6.8 28.4C6.9 28.0 7.0 27.6 7.1 27.4C7.2 27.2 7.2 27.1 7.2 27.0C7.2 27.0 7.1 27.1 7.0 27.2C6.9 27.3 6.7 27.6 6.5 27.9C6.3 28.2 6.0 28.7 5.7 29.2C5.5 29.6 5.3 30.1 5.1 30.5C4.9 30.8 4.9 31.1 4.8 31.3C4.8 31.4 4.8 31.5 4.8 31.5C4.9 31.5 4.9 31.4 5.1 31.2C5.2 31.0 5.4 30.7 5.7 30.4C6.0 30.0 6.8 29.1 6.8 29.1Z"/><path fill="#f7bf86" d="M16.8 17.9C16.8 17.9 19.5 15.6 20.9 14.7C22.3 13.7 23.7 13.0 25.0 12.3C26.4 11.6 27.7 11.1 28.9 10.7C30.1 10.2 31.2 9.9 32.3 9.6C33.3 9.3 34.2 9.1 35.1 8.9C35.9 8.8 36.5 8.7 37.2 8.6C37.9 8.5 38.5 8.5 39.4 8.4C40.2 8.4 41.2 8.4 42.3 8.4C43.4 8.5 44.6 8.5 45.9 8.7C47.2 8.8 48.6 9.0 50.1 9.4C51.6 9.7 53.2 10.1 54.9 10.7C56.5 11.3 59.9 12.9 59.8 12.9C59.8 12.9 56.4 11.4 54.8 10.9C53.1 10.4 51.5 10.1 50.0 9.8C48.5 9.5 47.1 9.4 45.8 9.2C44.5 9.1 43.4 9.1 42.3 9.1C41.2 9.1 40.3 9.1 39.4 9.2C38.6 9.2 38.0 9.3 37.3 9.3C36.6 9.4 36.0 9.5 35.2 9.6C34.4 9.8 33.5 10.0 32.5 10.2C31.4 10.5 30.3 10.8 29.1 11.2C27.9 11.6 26.6 12.1 25.3 12.7C23.9 13.3 22.5 14.0 21.1 14.9C19.7 15.7 16.9 18.0 16.8 17.9Z"/><path fill="#f7bf86" d="M73.9 22.0C73.9 22.0 73.4 20.9 73.2 20.4C73.0 20.0 72.8 19.7 72.7 19.5C72.6 19.3 72.6 19.1 72.6 19.0C72.7 19.0 72.8 19.0 73.0 19.1C73.2 19.2 73.4 19.3 73.8 19.6C74.1 19.9 74.6 20.3 74.9 20.7C75.3 21.0 75.7 21.5 76.0 21.8C76.2 22.1 76.4 22.4 76.5 22.5C76.6 22.7 76.6 22.8 76.5 22.8C76.4 22.9 76.2 22.8 75.9 22.7C75.7 22.6 75.4 22.4 74.9 22.1C74.4 21.9 73.2 21.3 73.2 21.3C73.2 21.3 74.3 22.0 74.7 22.3C75.1 22.6 75.3 22.8 75.5 22.9C75.7 23.1 75.9 23.2 75.9 23.2C76.0 23.2 75.9 23.1 75.8 22.9C75.7 22.8 75.6 22.6 75.3 22.3C75.0 22.0 74.6 21.5 74.2 21.2C73.9 20.8 73.4 20.4 73.1 20.1C72.8 19.8 72.6 19.6 72.4 19.5C72.2 19.4 72.2 19.4 72.2 19.4C72.1 19.5 72.2 19.6 72.4 19.8C72.5 20.0 72.7 20.2 73.0 20.6C73.2 21.0 73.8 22.0 73.9 22.0Z"/><path fill="#f7bf86" d="M82.8 41.7C82.9 41.7 83.3 44.9 83.4 46.3C83.4 47.8 83.2 49.1 83.0 50.4C82.8 51.6 82.5 52.8 82.2 53.8C81.9 54.9 81.5 55.8 81.1 56.7C80.8 57.5 80.4 58.2 80.1 58.8C79.7 59.4 79.5 59.9 79.1 60.4C78.8 60.9 78.4 61.3 78.0 61.8C77.5 62.4 76.9 63.0 76.3 63.7C75.6 64.4 74.8 65.1 73.9 65.9C72.9 66.6 71.9 67.4 70.7 68.2C69.5 68.9 68.1 69.8 66.6 70.5C65.1 71.2 61.6 72.4 61.6 72.4C61.5 72.4 65.0 71.0 66.4 70.3C67.9 69.5 69.2 68.7 70.3 67.9C71.5 67.1 72.5 66.2 73.4 65.5C74.2 64.7 75.0 64.0 75.6 63.3C76.3 62.6 76.8 62.0 77.2 61.4C77.7 60.9 78.0 60.5 78.3 60.0C78.7 59.5 78.9 59.1 79.3 58.5C79.6 57.9 80.0 57.2 80.4 56.4C80.8 55.6 81.2 54.7 81.5 53.7C81.9 52.7 82.3 51.5 82.5 50.3C82.8 49.1 83.0 47.7 83.1 46.3C83.1 44.9 82.8 41.7 82.8 41.7Z"/></g>' + '</svg>';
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
  // The sparks, moved by a little physics so each one has real momentum: it leaves the flame's heart
  // fast in its own direction, air drag bleeds that speed off, and the rising heat lifts it, so it
  // curves from shooting out into floating up and off the card in one smooth motion. Each has its
  // own speed, drag, lift, flutter and life; fast ones stretch along their path like streaks.
  var SPK = (function () {
    var seed = 20261230, rnd = function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    var out = [];
    for (var i = 0; i < 22; i++) {
      var fleck = i >= 12;
      // aim all round, but fewer straight down
      var n = fleck ? 10 : 12, j = fleck ? i - 12 : i;
      var a = (j + (fleck ? 0.5 : 0) + (rnd() - 0.5) * 0.8) / n * Math.PI * 2 - Math.PI / 2;
      if (Math.sin(a) > 0.6) a = -a + (rnd() - 0.5) * 0.4;
      var v = (fleck ? 270 : 210) + rnd() * (fleck ? 170 : 130);
      out.push({ vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, k: 6 + rnd() * 3, lift: 240 + rnd() * 300,
        dl: 0.2 + rnd() * 0.07, life: (fleck ? 0.75 : 1.05) + rnd() * 0.5,
        wa: 1.2 + rnd() * 2.6, ww: 7 + rnd() * 8, wp: rnd() * 6.28 });
    }
    return out;
  })();
  function sparksAt(hero, t) {
    var els = hero.querySelectorAll('.spark');
    for (var i = 0; i < els.length && i < SPK.length; i++) {
      var p = SPK[i], u = t - p.dl, el = els[i];
      if (u <= 0 || u >= p.life) { el.style.opacity = '0'; continue; }
      var e = Math.exp(-p.k * u), f = (1 - e) / p.k, term = p.lift / p.k;
      // velocity decays towards a steady upward drift; position is its integral
      var x = p.vx * f, y = p.vy * f - term * (u - f);
      var vx = p.vx * e, vy = p.vy * e - term * (1 - e);
      x += p.wa * Math.sin(p.ww * u + p.wp) * Math.min(1, u / 0.25);
      var sp = Math.sqrt(vx * vx + vy * vy), ang = Math.atan2(vy, vx) * 180 / Math.PI;
      var q = u / p.life, op = u < 0.04 ? u / 0.04 : q > 0.55 ? Math.max(0, 1 - (q - 0.55) / 0.45) : 1;
      var sc = 1.25 - 0.85 * q, st = 1 + Math.min(1.6, sp / 140);
      el.style.opacity = op.toFixed(3);
      el.style.transform = 'translate(-50%,-50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) rotate(' + ang.toFixed(0) + 'deg) scale(' + (st * sc).toFixed(2) + ',' + sc.toFixed(2) + ')';
    }
  }
  function startFlameBurst(root) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    (root || app).querySelectorAll('.hero.celebrate').forEach(function (hero) {
      var t0 = performance.now();
      (function step() {
        var t = (performance.now() - t0) / 1000;
        heatAt(hero, t); sparksAt(hero, t);
        if (t < 1.9) requestAnimationFrame(step); else hero.style.filter = '';
      })();
    });
  }

  // Shield unlock and force field (drawn by famdash-flame/shield/gen.py): 7 cel frames of the field
  // snapping out from 0.2s, the idle field behind and in front of the flame, and the emblem.
  var FF_FRAMES = "<g class=\"ff\" style=\"--d:0.20s\"><polygon points=\"47.0,10.5 55.5,35.8 81.6,30.5 64.0,50.5 81.6,70.5 55.5,65.2 47.0,90.5 38.5,65.2 12.4,70.5 30.0,50.5 12.4,30.5 38.5,35.8\" fill=\"#bff3ff\"/><polygon points=\"61.5,25.4 58.3,44.0 76.0,50.5 58.3,57.0 61.5,75.6 47.0,63.5 32.5,75.6 35.7,57.0 18.0,50.5 35.7,44.0 32.5,25.4 47.0,37.5\" fill=\"#ffffff\"/><circle cx=\"47.0\" cy=\"50.5\" r=\"25.0\" fill=\"none\" stroke=\"#7db4ff\" stroke-width=\"6.0\"/></g><g class=\"ff\" style=\"--d:0.27s\"><circle cx=\"47.0\" cy=\"50.5\" r=\"33.0\" fill=\"#eaf4ff\"/><polygon points=\"29.1,38.1 27.3,41.2 23.8,41.2 22.0,38.1 23.8,35.1 27.3,35.1\" fill=\"#b3d5ff\"/><polygon points=\"29.1,46.4 27.3,49.4 23.8,49.4 22.0,46.4 23.8,43.3 27.3,43.3\" fill=\"#b3d5ff\"/><polygon points=\"29.1,54.6 27.3,57.7 23.8,57.7 22.0,54.6 23.8,51.6 27.3,51.6\" fill=\"#b3d5ff\"/><polygon points=\"29.1,62.9 27.3,65.9 23.8,65.9 22.0,62.9 23.8,59.8 27.3,59.8\" fill=\"#b3d5ff\"/><polygon points=\"36.2,34.0 34.5,37.0 30.9,37.0 29.2,34.0 30.9,30.9 34.5,30.9\" fill=\"#b3d5ff\"/><polygon points=\"36.2,42.2 34.5,45.3 30.9,45.3 29.2,42.2 30.9,39.2 34.5,39.2\" fill=\"#b3d5ff\"/><polygon points=\"36.2,50.5 34.5,53.6 30.9,53.6 29.2,50.5 30.9,47.4 34.5,47.4\" fill=\"#b3d5ff\"/><polygon points=\"36.2,58.8 34.5,61.8 30.9,61.8 29.2,58.8 30.9,55.7 34.5,55.7\" fill=\"#b3d5ff\"/><polygon points=\"36.2,67.0 34.5,70.1 30.9,70.1 29.2,67.0 30.9,64.0 34.5,64.0\" fill=\"#b3d5ff\"/><polygon points=\"43.4,29.9 41.6,32.9 38.1,32.9 36.3,29.9 38.1,26.8 41.6,26.8\" fill=\"#b3d5ff\"/><polygon points=\"43.4,38.1 41.6,41.2 38.1,41.2 36.3,38.1 38.1,35.1 41.6,35.1\" fill=\"#b3d5ff\"/><polygon points=\"43.4,46.4 41.6,49.4 38.1,49.4 36.3,46.4 38.1,43.3 41.6,43.3\" fill=\"#b3d5ff\"/><polygon points=\"43.4,54.6 41.6,57.7 38.1,57.7 36.3,54.6 38.1,51.6 41.6,51.6\" fill=\"#b3d5ff\"/><polygon points=\"43.4,62.9 41.6,65.9 38.1,65.9 36.3,62.9 38.1,59.8 41.6,59.8\" fill=\"#b3d5ff\"/><polygon points=\"43.4,71.1 41.6,74.2 38.1,74.2 36.3,71.1 38.1,68.1 41.6,68.1\" fill=\"#b3d5ff\"/><polygon points=\"50.5,25.7 48.8,28.8 45.2,28.8 43.5,25.7 45.2,22.7 48.8,22.7\" fill=\"#b3d5ff\"/><polygon points=\"50.5,34.0 48.8,37.0 45.2,37.0 43.5,34.0 45.2,30.9 48.8,30.9\" fill=\"#b3d5ff\"/><polygon points=\"50.5,42.2 48.8,45.3 45.2,45.3 43.5,42.2 45.2,39.2 48.8,39.2\" fill=\"#b3d5ff\"/><polygon points=\"50.5,58.8 48.8,61.8 45.2,61.8 43.5,58.8 45.2,55.7 48.8,55.7\" fill=\"#b3d5ff\"/><polygon points=\"50.5,67.0 48.8,70.1 45.2,70.1 43.5,67.0 45.2,64.0 48.8,64.0\" fill=\"#b3d5ff\"/><polygon points=\"50.5,75.3 48.8,78.3 45.2,78.3 43.5,75.3 45.2,72.2 48.8,72.2\" fill=\"#b3d5ff\"/><polygon points=\"57.7,29.9 55.9,32.9 52.4,32.9 50.6,29.9 52.4,26.8 55.9,26.8\" fill=\"#b3d5ff\"/><polygon points=\"57.7,38.1 55.9,41.2 52.4,41.2 50.6,38.1 52.4,35.1 55.9,35.1\" fill=\"#b3d5ff\"/><polygon points=\"57.7,46.4 55.9,49.4 52.4,49.4 50.6,46.4 52.4,43.3 55.9,43.3\" fill=\"#b3d5ff\"/><polygon points=\"57.7,54.6 55.9,57.7 52.4,57.7 50.6,54.6 52.4,51.6 55.9,51.6\" fill=\"#b3d5ff\"/><polygon points=\"57.7,62.9 55.9,65.9 52.4,65.9 50.6,62.9 52.4,59.8 55.9,59.8\" fill=\"#b3d5ff\"/><polygon points=\"57.7,71.1 55.9,74.2 52.4,74.2 50.6,71.1 52.4,68.1 55.9,68.1\" fill=\"#b3d5ff\"/><polygon points=\"64.8,34.0 63.1,37.0 59.5,37.0 57.8,34.0 59.5,30.9 63.1,30.9\" fill=\"#b3d5ff\"/><polygon points=\"64.8,42.2 63.1,45.3 59.5,45.3 57.8,42.2 59.5,39.2 63.1,39.2\" fill=\"#b3d5ff\"/><polygon points=\"64.8,50.5 63.1,53.6 59.5,53.6 57.8,50.5 59.5,47.4 63.1,47.4\" fill=\"#b3d5ff\"/><polygon points=\"64.8,58.8 63.1,61.8 59.5,61.8 57.8,58.8 59.5,55.7 63.1,55.7\" fill=\"#b3d5ff\"/><polygon points=\"64.8,67.0 63.1,70.1 59.5,70.1 57.8,67.0 59.5,64.0 63.1,64.0\" fill=\"#b3d5ff\"/><polygon points=\"72.0,38.1 70.2,41.2 66.7,41.2 64.9,38.1 66.7,35.1 70.2,35.1\" fill=\"#b3d5ff\"/><polygon points=\"72.0,46.4 70.2,49.4 66.7,49.4 64.9,46.4 66.7,43.3 70.2,43.3\" fill=\"#b3d5ff\"/><polygon points=\"72.0,54.6 70.2,57.7 66.7,57.7 64.9,54.6 66.7,51.6 70.2,51.6\" fill=\"#b3d5ff\"/><polygon points=\"72.0,62.9 70.2,65.9 66.7,65.9 64.9,62.9 66.7,59.8 70.2,59.8\" fill=\"#b3d5ff\"/><circle cx=\"47.0\" cy=\"50.5\" r=\"31.2\" fill=\"none\" stroke=\"#7db4ff\" stroke-width=\"3.4\"/><circle cx=\"47.0\" cy=\"50.5\" r=\"33.0\" fill=\"none\" stroke=\"#2f6fe4\" stroke-width=\"3.4\"/><polygon points=\"69.0,50.5 54.8,55.0 58.0,69.6 47.0,59.5 36.0,69.6 39.2,55.0 25.0,50.5 39.2,46.0 36.0,31.4 47.0,41.5 58.0,31.4 54.8,46.0\" fill=\"#ffffff\" opacity=\"0.85\"/></g><g class=\"ff\" style=\"--d:0.34s\"><circle cx=\"47.0\" cy=\"50.5\" r=\"38.2\" fill=\"#eaf4ff\" opacity=\"0.90\"/><polygon points=\"18.0,50.5 15.9,54.0 11.9,54.0 9.8,50.5 11.9,47.0 15.9,47.0\" fill=\"#b3d5ff\"/><polygon points=\"26.3,36.2 24.2,39.7 20.1,39.7 18.1,36.2 20.1,32.6 24.2,32.6\" fill=\"#b3d5ff\"/><polygon points=\"26.3,45.7 24.2,49.3 20.1,49.3 18.1,45.7 20.1,42.2 24.2,42.2\" fill=\"#b3d5ff\"/><polygon points=\"26.3,55.3 24.2,58.8 20.1,58.8 18.1,55.3 20.1,51.7 24.2,51.7\" fill=\"#b3d5ff\"/><polygon points=\"26.3,64.8 24.2,68.4 20.1,68.4 18.1,64.8 20.1,61.3 24.2,61.3\" fill=\"#b3d5ff\"/><polygon points=\"34.5,21.8 32.5,25.4 28.4,25.4 26.4,21.8 28.4,18.3 32.5,18.3\" fill=\"#b3d5ff\"/><polygon points=\"34.5,31.4 32.5,34.9 28.4,34.9 26.4,31.4 28.4,27.8 32.5,27.8\" fill=\"#b3d5ff\"/><polygon points=\"34.5,40.9 32.5,44.5 28.4,44.5 26.4,40.9 28.4,37.4 32.5,37.4\" fill=\"#b3d5ff\"/><polygon points=\"34.5,50.5 32.5,54.0 28.4,54.0 26.4,50.5 28.4,47.0 32.5,47.0\" fill=\"#b3d5ff\"/><polygon points=\"34.5,60.1 32.5,63.6 28.4,63.6 26.4,60.1 28.4,56.5 32.5,56.5\" fill=\"#b3d5ff\"/><polygon points=\"34.5,69.6 32.5,73.2 28.4,73.2 26.4,69.6 28.4,66.1 32.5,66.1\" fill=\"#b3d5ff\"/><polygon points=\"34.5,79.2 32.5,82.7 28.4,82.7 26.4,79.2 28.4,75.6 32.5,75.6\" fill=\"#b3d5ff\"/><polygon points=\"42.8,26.6 40.8,30.1 36.7,30.1 34.6,26.6 36.7,23.1 40.8,23.1\" fill=\"#b3d5ff\"/><polygon points=\"42.8,36.2 40.8,39.7 36.7,39.7 34.6,36.2 36.7,32.6 40.8,32.6\" fill=\"#b3d5ff\"/><polygon points=\"42.8,45.7 40.8,49.3 36.7,49.3 34.6,45.7 36.7,42.2 40.8,42.2\" fill=\"#b3d5ff\"/><polygon points=\"42.8,55.3 40.8,58.8 36.7,58.8 34.6,55.3 36.7,51.7 40.8,51.7\" fill=\"#b3d5ff\"/><polygon points=\"42.8,64.8 40.8,68.4 36.7,68.4 34.6,64.8 36.7,61.3 40.8,61.3\" fill=\"#b3d5ff\"/><polygon points=\"42.8,74.4 40.8,77.9 36.7,77.9 34.6,74.4 36.7,70.9 40.8,70.9\" fill=\"#b3d5ff\"/><polygon points=\"51.1,21.8 49.0,25.4 45.0,25.4 42.9,21.8 45.0,18.3 49.0,18.3\" fill=\"#b3d5ff\"/><polygon points=\"51.1,31.4 49.0,34.9 45.0,34.9 42.9,31.4 45.0,27.8 49.0,27.8\" fill=\"#b3d5ff\"/><polygon points=\"51.1,40.9 49.0,44.5 45.0,44.5 42.9,40.9 45.0,37.4 49.0,37.4\" fill=\"#b3d5ff\"/><polygon points=\"51.1,60.1 49.0,63.6 45.0,63.6 42.9,60.1 45.0,56.5 49.0,56.5\" fill=\"#b3d5ff\"/><polygon points=\"51.1,69.6 49.0,73.2 45.0,73.2 42.9,69.6 45.0,66.1 49.0,66.1\" fill=\"#b3d5ff\"/><polygon points=\"51.1,79.2 49.0,82.7 45.0,82.7 42.9,79.2 45.0,75.6 49.0,75.6\" fill=\"#b3d5ff\"/><polygon points=\"59.4,26.6 57.3,30.1 53.2,30.1 51.2,26.6 53.2,23.1 57.3,23.1\" fill=\"#b3d5ff\"/><polygon points=\"59.4,36.2 57.3,39.7 53.2,39.7 51.2,36.2 53.2,32.6 57.3,32.6\" fill=\"#b3d5ff\"/><polygon points=\"59.4,45.7 57.3,49.3 53.2,49.3 51.2,45.7 53.2,42.2 57.3,42.2\" fill=\"#b3d5ff\"/><polygon points=\"59.4,55.3 57.3,58.8 53.2,58.8 51.2,55.3 53.2,51.7 57.3,51.7\" fill=\"#b3d5ff\"/><polygon points=\"59.4,64.8 57.3,68.4 53.2,68.4 51.2,64.8 53.2,61.3 57.3,61.3\" fill=\"#b3d5ff\"/><polygon points=\"59.4,74.4 57.3,77.9 53.2,77.9 51.2,74.4 53.2,70.9 57.3,70.9\" fill=\"#b3d5ff\"/><polygon points=\"67.6,21.8 65.6,25.4 61.5,25.4 59.5,21.8 61.5,18.3 65.6,18.3\" fill=\"#b3d5ff\"/><polygon points=\"67.6,31.4 65.6,34.9 61.5,34.9 59.5,31.4 61.5,27.8 65.6,27.8\" fill=\"#b3d5ff\"/><polygon points=\"67.6,40.9 65.6,44.5 61.5,44.5 59.5,40.9 61.5,37.4 65.6,37.4\" fill=\"#b3d5ff\"/><polygon points=\"67.6,50.5 65.6,54.0 61.5,54.0 59.5,50.5 61.5,47.0 65.6,47.0\" fill=\"#b3d5ff\"/><polygon points=\"67.6,60.1 65.6,63.6 61.5,63.6 59.5,60.1 61.5,56.5 65.6,56.5\" fill=\"#b3d5ff\"/><polygon points=\"67.6,69.6 65.6,73.2 61.5,73.2 59.5,69.6 61.5,66.1 65.6,66.1\" fill=\"#b3d5ff\"/><polygon points=\"67.6,79.2 65.6,82.7 61.5,82.7 59.5,79.2 61.5,75.6 65.6,75.6\" fill=\"#b3d5ff\"/><polygon points=\"75.9,36.2 73.9,39.7 69.8,39.7 67.7,36.2 69.8,32.6 73.9,32.6\" fill=\"#b3d5ff\"/><polygon points=\"75.9,45.7 73.9,49.3 69.8,49.3 67.7,45.7 69.8,42.2 73.9,42.2\" fill=\"#b3d5ff\"/><polygon points=\"75.9,55.3 73.9,58.8 69.8,58.8 67.7,55.3 69.8,51.7 73.9,51.7\" fill=\"#b3d5ff\"/><polygon points=\"75.9,64.8 73.9,68.4 69.8,68.4 67.7,64.8 69.8,61.3 73.9,61.3\" fill=\"#b3d5ff\"/><polygon points=\"84.2,50.5 82.1,54.0 78.1,54.0 76.0,50.5 78.1,47.0 82.1,47.0\" fill=\"#b3d5ff\"/><circle cx=\"47.0\" cy=\"50.5\" r=\"36.3\" fill=\"none\" stroke=\"#7db4ff\" stroke-width=\"2.6\"/><circle cx=\"47.0\" cy=\"50.5\" r=\"38.2\" fill=\"none\" stroke=\"#2f6fe4\" stroke-width=\"3.0\"/><polygon points=\"13.0,38.1 14.5,34.6 16.3,31.2 18.6,28.1 21.1,25.2 23.9,22.6 27.0,20.3 30.3,18.4 33.8,16.8 37.4,15.6 41.2,14.8 45.0,14.4 48.8,14.3 52.6,14.7 56.4,15.5 56.4,15.5 52.3,16.5 48.7,17.1 45.2,17.9 41.8,18.9 38.6,20.1 35.6,21.4 32.6,22.8 29.7,24.4 26.9,26.2 24.1,28.2 21.4,30.3 18.7,32.7 16.1,35.4 13.0,38.1\" fill=\"#ffffff\"/></g><g class=\"ff\" style=\"--d:0.41s\"><circle cx=\"47.0\" cy=\"50.5\" r=\"37.0\" fill=\"#eaf4ff\" opacity=\"0.70\"/><polygon points=\"18.9,50.5 16.9,53.9 13.0,53.9 11.0,50.5 13.0,47.1 16.9,47.1\" fill=\"#b3d5ff\"/><polygon points=\"26.9,36.6 24.9,40.0 21.0,40.0 19.0,36.6 21.0,33.2 24.9,33.2\" fill=\"#b3d5ff\"/><polygon points=\"26.9,45.9 24.9,49.3 21.0,49.3 19.0,45.9 21.0,42.4 24.9,42.4\" fill=\"#b3d5ff\"/><polygon points=\"26.9,55.1 24.9,58.6 21.0,58.6 19.0,55.1 21.0,51.7 24.9,51.7\" fill=\"#b3d5ff\"/><polygon points=\"26.9,64.4 24.9,67.8 21.0,67.8 19.0,64.4 21.0,61.0 24.9,61.0\" fill=\"#b3d5ff\"/><polygon points=\"34.9,22.7 32.9,26.2 29.0,26.2 27.0,22.7 29.0,19.3 32.9,19.3\" fill=\"#b3d5ff\"/><polygon points=\"34.9,32.0 32.9,35.4 29.0,35.4 27.0,32.0 29.0,28.6 32.9,28.6\" fill=\"#b3d5ff\"/><polygon points=\"34.9,59.8 32.9,63.2 29.0,63.2 27.0,59.8 29.0,56.3 32.9,56.3\" fill=\"#b3d5ff\"/><polygon points=\"34.9,69.0 32.9,72.4 29.0,72.4 27.0,69.0 29.0,65.6 32.9,65.6\" fill=\"#b3d5ff\"/><polygon points=\"34.9,78.3 32.9,81.7 29.0,81.7 27.0,78.3 29.0,74.8 32.9,74.8\" fill=\"#b3d5ff\"/><polygon points=\"42.9,27.4 41.0,30.8 37.0,30.8 35.0,27.4 37.0,23.9 41.0,23.9\" fill=\"#b3d5ff\"/><polygon points=\"42.9,73.6 41.0,77.1 37.0,77.1 35.0,73.6 37.0,70.2 41.0,70.2\" fill=\"#b3d5ff\"/><polygon points=\"51.0,22.7 49.0,26.2 45.0,26.2 43.0,22.7 45.0,19.3 49.0,19.3\" fill=\"#b3d5ff\"/><polygon points=\"51.0,78.3 49.0,81.7 45.0,81.7 43.0,78.3 45.0,74.8 49.0,74.8\" fill=\"#b3d5ff\"/><polygon points=\"59.0,27.4 57.0,30.8 53.0,30.8 51.1,27.4 53.0,23.9 57.0,23.9\" fill=\"#b3d5ff\"/><polygon points=\"59.0,73.6 57.0,77.1 53.0,77.1 51.1,73.6 53.0,70.2 57.0,70.2\" fill=\"#b3d5ff\"/><polygon points=\"67.0,22.7 65.0,26.2 61.1,26.2 59.1,22.7 61.1,19.3 65.0,19.3\" fill=\"#b3d5ff\"/><polygon points=\"67.0,32.0 65.0,35.4 61.1,35.4 59.1,32.0 61.1,28.6 65.0,28.6\" fill=\"#b3d5ff\"/><polygon points=\"67.0,59.8 65.0,63.2 61.1,63.2 59.1,59.8 61.1,56.3 65.0,56.3\" fill=\"#b3d5ff\"/><polygon points=\"67.0,69.0 65.0,72.4 61.1,72.4 59.1,69.0 61.1,65.6 65.0,65.6\" fill=\"#b3d5ff\"/><polygon points=\"67.0,78.3 65.0,81.7 61.1,81.7 59.1,78.3 61.1,74.8 65.0,74.8\" fill=\"#b3d5ff\"/><polygon points=\"75.0,36.6 73.0,40.0 69.1,40.0 67.1,36.6 69.1,33.2 73.0,33.2\" fill=\"#b3d5ff\"/><polygon points=\"75.0,45.9 73.0,49.3 69.1,49.3 67.1,45.9 69.1,42.4 73.0,42.4\" fill=\"#b3d5ff\"/><polygon points=\"75.0,55.1 73.0,58.6 69.1,58.6 67.1,55.1 69.1,51.7 73.0,51.7\" fill=\"#b3d5ff\"/><polygon points=\"75.0,64.4 73.0,67.8 69.1,67.8 67.1,64.4 69.1,61.0 73.0,61.0\" fill=\"#b3d5ff\"/><polygon points=\"83.0,50.5 81.0,53.9 77.1,53.9 75.1,50.5 77.1,47.1 81.0,47.1\" fill=\"#b3d5ff\"/><circle cx=\"47.0\" cy=\"50.5\" r=\"35.3\" fill=\"none\" stroke=\"#7db4ff\" stroke-width=\"1.9\"/><circle cx=\"47.0\" cy=\"50.5\" r=\"37.0\" fill=\"none\" stroke=\"#2f6fe4\" stroke-width=\"2.5\"/><polygon points=\"14.1,38.5 15.5,35.3 17.1,32.2 19.1,29.4 21.3,26.7 23.8,24.3 26.6,22.1 29.5,20.2 32.6,18.6 35.9,17.3 39.2,16.4 42.6,15.8 46.1,15.5 49.6,15.6 53.1,16.0 53.1,16.0 49.5,17.1 46.2,17.9 43.0,18.8 40.0,19.8 37.1,21.0 34.3,22.4 31.6,23.8 29.0,25.4 26.4,27.2 23.9,29.1 21.5,31.2 19.1,33.5 16.8,36.0 14.1,38.5\" fill=\"#ffffff\"/><polygon points=\"80.4,25.3 78.6,27.4 75.8,26.9 74.9,24.3 76.7,22.2 79.4,22.6\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/><polygon points=\"14.0,31.2 11.7,32.8 9.2,31.6 9.0,28.8 11.2,27.2 13.8,28.4\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/><polygon points=\"81.7,73.1 80.1,75.4 77.3,75.2 76.2,72.6 77.8,70.3 80.6,70.6\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/></g><g class=\"ff\" style=\"--d:0.48s\"><circle cx=\"47.0\" cy=\"50.5\" r=\"36.5\" fill=\"#eaf4ff\" opacity=\"0.50\"/><polygon points=\"19.3,50.5 17.3,53.9 13.4,53.9 11.5,50.5 13.4,47.1 17.3,47.1\" fill=\"#b3d5ff\"/><polygon points=\"27.2,36.8 25.2,40.2 21.3,40.2 19.4,36.8 21.3,33.4 25.2,33.4\" fill=\"#b3d5ff\"/><polygon points=\"27.2,55.1 25.2,58.4 21.3,58.4 19.4,55.1 21.3,51.7 25.2,51.7\" fill=\"#b3d5ff\"/><polygon points=\"27.2,64.2 25.2,67.6 21.3,67.6 19.4,64.2 21.3,60.8 25.2,60.8\" fill=\"#b3d5ff\"/><polygon points=\"35.1,23.1 33.1,26.5 29.2,26.5 27.3,23.1 29.2,19.7 33.1,19.7\" fill=\"#b3d5ff\"/><polygon points=\"35.1,32.2 33.1,35.6 29.2,35.6 27.3,32.2 29.2,28.9 33.1,28.9\" fill=\"#b3d5ff\"/><polygon points=\"35.1,68.8 33.1,72.1 29.2,72.1 27.3,68.8 29.2,65.4 33.1,65.4\" fill=\"#b3d5ff\"/><polygon points=\"35.1,77.9 33.1,81.3 29.2,81.3 27.3,77.9 29.2,74.5 33.1,74.5\" fill=\"#b3d5ff\"/><polygon points=\"43.0,27.7 41.0,31.0 37.1,31.0 35.2,27.7 37.1,24.3 41.0,24.3\" fill=\"#b3d5ff\"/><polygon points=\"43.0,73.3 41.0,76.7 37.1,76.7 35.2,73.3 37.1,70.0 41.0,70.0\" fill=\"#b3d5ff\"/><polygon points=\"50.9,23.1 49.0,26.5 45.0,26.5 43.1,23.1 45.0,19.7 49.0,19.7\" fill=\"#b3d5ff\"/><polygon points=\"50.9,77.9 49.0,81.3 45.0,81.3 43.1,77.9 45.0,74.5 49.0,74.5\" fill=\"#b3d5ff\"/><polygon points=\"58.8,27.7 56.9,31.0 53.0,31.0 51.0,27.7 53.0,24.3 56.9,24.3\" fill=\"#b3d5ff\"/><polygon points=\"58.8,73.3 56.9,76.7 53.0,76.7 51.0,73.3 53.0,70.0 56.9,70.0\" fill=\"#b3d5ff\"/><polygon points=\"66.7,23.1 64.8,26.5 60.9,26.5 58.9,23.1 60.9,19.7 64.8,19.7\" fill=\"#b3d5ff\"/><polygon points=\"66.7,77.9 64.8,81.3 60.9,81.3 58.9,77.9 60.9,74.5 64.8,74.5\" fill=\"#b3d5ff\"/><polygon points=\"74.6,36.8 72.7,40.2 68.8,40.2 66.8,36.8 68.8,33.4 72.7,33.4\" fill=\"#b3d5ff\"/><polygon points=\"74.6,55.1 72.7,58.4 68.8,58.4 66.8,55.1 68.8,51.7 72.7,51.7\" fill=\"#b3d5ff\"/><polygon points=\"74.6,64.2 72.7,67.6 68.8,67.6 66.8,64.2 68.8,60.8 72.7,60.8\" fill=\"#b3d5ff\"/><polygon points=\"82.5,50.5 80.6,53.9 76.7,53.9 74.7,50.5 76.7,47.1 80.6,47.1\" fill=\"#b3d5ff\"/><circle cx=\"47.0\" cy=\"50.5\" r=\"36.5\" fill=\"none\" stroke=\"#2f6fe4\" stroke-width=\"2.1\"/><polygon points=\"15.6,35.9 17.0,33.2 18.7,30.7 20.5,28.3 22.5,26.0 24.8,24.0 27.2,22.2 29.7,20.5 32.4,19.1 35.2,18.0 38.0,17.1 41.0,16.4 44.0,16.0 47.0,15.9 50.0,16.0 50.0,16.0 47.0,17.2 44.2,18.0 41.4,19.0 38.8,20.0 36.3,21.1 33.9,22.3 31.5,23.7 29.2,25.1 26.9,26.6 24.7,28.2 22.5,29.9 20.3,31.8 18.1,33.8 15.6,35.9\" fill=\"#ffffff\"/><polygon points=\"81.4,22.4 79.5,23.7 77.4,22.7 77.2,20.4 79.1,19.1 81.2,20.1\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/><polygon points=\"11.0,28.4 8.9,29.2 7.1,27.7 7.5,25.4 9.7,24.7 11.4,26.1\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/><polygon points=\"81.9,76.8 80.1,78.3 77.9,77.5 77.5,75.3 79.3,73.8 81.5,74.6\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/><polygon points=\"35.4,88.6 34.3,90.5 32.0,90.5 30.8,88.6 32.0,86.6 34.3,86.6\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/></g><g class=\"ff\" style=\"--d:0.55s\"><circle cx=\"47.0\" cy=\"50.5\" r=\"36.0\" fill=\"#eaf4ff\" opacity=\"0.38\"/><polygon points=\"19.6,50.5 17.7,53.8 13.9,53.8 12.0,50.5 13.9,47.2 17.7,47.2\" fill=\"#b3d5ff\"/><polygon points=\"27.4,37.0 25.5,40.3 21.7,40.3 19.8,37.0 21.7,33.7 25.5,33.7\" fill=\"#b3d5ff\"/><polygon points=\"27.4,64.0 25.5,67.3 21.7,67.3 19.8,64.0 21.7,60.7 25.5,60.7\" fill=\"#b3d5ff\"/><polygon points=\"35.2,23.5 33.3,26.8 29.5,26.8 27.6,23.5 29.5,20.1 33.3,20.1\" fill=\"#b3d5ff\"/><polygon points=\"35.2,77.5 33.3,80.9 29.5,80.9 27.6,77.5 29.5,74.2 33.3,74.2\" fill=\"#b3d5ff\"/><polygon points=\"50.8,23.5 48.9,26.8 45.1,26.8 43.2,23.5 45.1,20.1 48.9,20.1\" fill=\"#b3d5ff\"/><polygon points=\"50.8,77.5 48.9,80.9 45.1,80.9 43.2,77.5 45.1,74.2 48.9,74.2\" fill=\"#b3d5ff\"/><polygon points=\"66.4,23.5 64.5,26.8 60.7,26.8 58.8,23.5 60.7,20.1 64.5,20.1\" fill=\"#b3d5ff\"/><polygon points=\"66.4,77.5 64.5,80.9 60.7,80.9 58.8,77.5 60.7,74.2 64.5,74.2\" fill=\"#b3d5ff\"/><polygon points=\"74.2,37.0 72.3,40.3 68.5,40.3 66.6,37.0 68.5,33.7 72.3,33.7\" fill=\"#b3d5ff\"/><polygon points=\"74.2,64.0 72.3,67.3 68.5,67.3 66.6,64.0 68.5,60.7 72.3,60.7\" fill=\"#b3d5ff\"/><polygon points=\"82.0,50.5 80.1,53.8 76.3,53.8 74.4,50.5 76.3,47.2 80.1,47.2\" fill=\"#b3d5ff\"/><circle cx=\"47.0\" cy=\"50.5\" r=\"36.0\" fill=\"none\" stroke=\"#2f6fe4\" stroke-width=\"1.8\" opacity=\"0.90\"/><polygon points=\"16.8,34.4 18.2,32.1 19.7,29.8 21.5,27.7 23.4,25.8 25.4,24.0 27.6,22.3 29.9,20.9 32.3,19.6 34.8,18.5 37.4,17.7 40.1,17.0 42.7,16.6 45.5,16.3 48.2,16.3 48.2,16.3 45.5,17.4 43.0,18.3 40.5,19.2 38.1,20.2 35.8,21.2 33.6,22.4 31.4,23.6 29.3,24.8 27.2,26.2 25.2,27.7 23.1,29.2 21.1,30.9 19.1,32.7 16.8,34.4\" fill=\"#ffffff\"/><polygon points=\"82.0,18.9 80.5,19.4 79.3,18.4 79.6,16.8 81.1,16.3 82.3,17.3\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/><polygon points=\"8.1,25.0 6.5,25.1 5.6,23.8 6.3,22.3 7.9,22.2 8.8,23.5\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/><polygon points=\"82.0,79.7 80.6,80.4 79.3,79.5 79.4,77.9 80.8,77.2 82.2,78.1\" fill=\"#cfe6ff\" stroke=\"#2f6fe4\" stroke-width=\".8\"/></g><g class=\"ff\" style=\"--d:0.62s\"><circle cx=\"47.0\" cy=\"50.5\" r=\"36.0\" fill=\"#cfe6ff\" opacity=\"0.26\"/><g class=\"ffcells\"><polygon points=\"19.4,50.5 17.6,53.7 14.0,53.7 12.2,50.5 14.0,47.3 17.6,47.3\" fill=\"#b3d5ff\"/><polygon points=\"27.2,37.0 25.4,40.1 21.8,40.1 20.0,37.0 21.8,33.8 25.4,33.8\" fill=\"#b3d5ff\"/><polygon points=\"35.0,23.5 33.2,26.6 29.6,26.6 27.8,23.5 29.6,20.3 33.2,20.3\" fill=\"#b3d5ff\"/><polygon points=\"35.0,77.5 33.2,80.7 29.6,80.7 27.8,77.5 29.6,74.4 33.2,74.4\" fill=\"#b3d5ff\"/><polygon points=\"50.6,23.5 48.8,26.6 45.2,26.6 43.4,23.5 45.2,20.3 48.8,20.3\" fill=\"#b3d5ff\"/><polygon points=\"50.6,77.5 48.8,80.7 45.2,80.7 43.4,77.5 45.2,74.4 48.8,74.4\" fill=\"#b3d5ff\"/><polygon points=\"66.2,23.5 64.4,26.6 60.8,26.6 59.0,23.5 60.8,20.3 64.4,20.3\" fill=\"#b3d5ff\"/><polygon points=\"66.2,77.5 64.4,80.7 60.8,80.7 59.0,77.5 60.8,74.4 64.4,74.4\" fill=\"#b3d5ff\"/><polygon points=\"81.8,50.5 80.0,53.7 76.4,53.7 74.6,50.5 76.4,47.3 80.0,47.3\" fill=\"#b3d5ff\"/></g><circle cx=\"47.0\" cy=\"50.5\" r=\"36.0\" fill=\"none\" stroke=\"#2f6fe4\" stroke-width=\"1.6\" opacity=\"0.80\"/><polygon points=\"16.8,34.4 18.2,32.1 19.7,29.8 21.5,27.7 23.4,25.8 25.4,24.0 27.6,22.3 29.9,20.9 32.3,19.6 34.8,18.5 37.4,17.7 40.1,17.0 42.7,16.6 45.5,16.3 48.2,16.3 48.2,16.3 45.5,17.5 43.0,18.3 40.5,19.3 38.2,20.3 35.9,21.3 33.7,22.5 31.5,23.7 29.4,24.9 27.3,26.3 25.2,27.7 23.2,29.3 21.2,30.9 19.1,32.7 16.8,34.4\" fill=\"#ffffff\" opacity=\"0.95\"/></g>";
  var FF_BACK = "<circle cx=\"47.0\" cy=\"50.5\" r=\"36.0\" fill=\"#cfe6ff\" opacity=\"0.26\"/><g class=\"ffcells\"><polygon points=\"19.4,50.5 17.6,53.7 14.0,53.7 12.2,50.5 14.0,47.3 17.6,47.3\" fill=\"#b3d5ff\"/><polygon points=\"27.2,37.0 25.4,40.1 21.8,40.1 20.0,37.0 21.8,33.8 25.4,33.8\" fill=\"#b3d5ff\"/><polygon points=\"35.0,23.5 33.2,26.6 29.6,26.6 27.8,23.5 29.6,20.3 33.2,20.3\" fill=\"#b3d5ff\"/><polygon points=\"35.0,77.5 33.2,80.7 29.6,80.7 27.8,77.5 29.6,74.4 33.2,74.4\" fill=\"#b3d5ff\"/><polygon points=\"50.6,23.5 48.8,26.6 45.2,26.6 43.4,23.5 45.2,20.3 48.8,20.3\" fill=\"#b3d5ff\"/><polygon points=\"50.6,77.5 48.8,80.7 45.2,80.7 43.4,77.5 45.2,74.4 48.8,74.4\" fill=\"#b3d5ff\"/><polygon points=\"66.2,23.5 64.4,26.6 60.8,26.6 59.0,23.5 60.8,20.3 64.4,20.3\" fill=\"#b3d5ff\"/><polygon points=\"66.2,77.5 64.4,80.7 60.8,80.7 59.0,77.5 60.8,74.4 64.4,74.4\" fill=\"#b3d5ff\"/><polygon points=\"81.8,50.5 80.0,53.7 76.4,53.7 74.6,50.5 76.4,47.3 80.0,47.3\" fill=\"#b3d5ff\"/></g>";
  var FF_FRONT = "<circle cx=\"47.0\" cy=\"50.5\" r=\"36.0\" fill=\"none\" stroke=\"#2f6fe4\" stroke-width=\"1.6\" opacity=\"0.80\"/><polygon points=\"16.8,34.4 18.2,32.1 19.7,29.8 21.5,27.7 23.4,25.8 25.4,24.0 27.6,22.3 29.9,20.9 32.3,19.6 34.8,18.5 37.4,17.7 40.1,17.0 42.7,16.6 45.5,16.3 48.2,16.3 48.2,16.3 45.5,17.5 43.0,18.3 40.5,19.3 38.2,20.3 35.9,21.3 33.7,22.5 31.5,23.7 29.4,24.9 27.3,26.3 25.2,27.7 23.2,29.3 21.2,30.9 19.1,32.7 16.8,34.4\" fill=\"#ffffff\" opacity=\"0.95\"/><g class=\"ffglint\"><circle cx=\"47.0\" cy=\"50.5\" r=\"36\" fill=\"none\" stroke=\"#ffffff\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-dasharray=\"14 220\"/></g>";
  var FF_EMBLEM = "<svg class=\"emb\" viewBox=\"24 32 208 216\" aria-hidden=\"true\"><path fill=\"#2f6fe4\" d=\"M224,56v56c0,52.72-25.52,84.67-46.93,102.19-23.06,18.86-46,25.27-47,25.53a8,8,0,0,1-4.2,0c-1-.26-23.91-6.67-47-25.53C57.52,196.67,32,164.72,32,112V56A16,16,0,0,1,48,40H208A16,16,0,0,1,224,56Z\"/><path fill=\"#7db4ff\" transform=\"translate(128 140) scale(.74) translate(-128 -140)\" d=\"M224,56v56c0,52.72-25.52,84.67-46.93,102.19-23.06,18.86-46,25.27-47,25.53a8,8,0,0,1-4.2,0c-1-.26-23.91-6.67-47-25.53C57.52,196.67,32,164.72,32,112V56A16,16,0,0,1,48,40H208A16,16,0,0,1,224,56Z\"/><path fill=\"#ffffff\" d=\"M70 66H112L70 140Z\"/></svg>";
  // The field around the flame while someone holds a shield: a soft bubble behind the flame and its
  // rim, highlight and a slow glint in front. On the unlock (up) the drawn burst comes with it.
  function fieldHtml(up) {
    var vb = ' viewBox="0 0 94 101" aria-hidden="true"';
    return '<svg class="ffield"' + vb + '>' + FF_BACK + '</svg>' +
      (up ? '<svg class="ffx"' + vb + '>' + FF_FRAMES + '</svg><i class="shock"></i>' : '') +
      '<svg class="ffront"' + vb + '>' + FF_FRONT + '</svg>' +
      (up ? FF_EMBLEM + '<i class="lk l1"></i><i class="lk l2"></i><i class="lk l3"></i><i class="lk l4"></i>' + SHD.map(function (d) { return '<i class="shard' + (d.sz ? '' : ' g') + '"></i>'; }).join('') : '');
  }
  function shieldUp(pid) { return !!(state.celebrate && state.celebrate.shield && state.celebrate.pid === pid); }
  // Shards of the field and bright glints thrown off at the impact: like the fire's sparks they leave
  // fast, drag bleeds the speed off and they float a little as they fade. They travel less towards
  // the card's near edges (left and top), so nothing leaves the card.
  var SHD = (function () {
    var seed = 77031, rnd = function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    var out = [];
    for (var i = 0; i < 18; i++) {
      var glint = i >= 10, n = glint ? 8 : 10, j = glint ? i - 10 : i;
      var a = (j + (glint ? 0.5 : 0) + (rnd() - 0.5) * 0.7) / n * Math.PI * 2 - Math.PI / 2;
      var c = Math.cos(a), s = Math.sin(a), k = 7 + rnd() * 3;
      var r0 = 20 + rnd() * 4, reach = r0 + (glint ? 26 : 18) + rnd() * (glint ? 22 : 16);
      // the card edge is about 43px left of the flame's centre, 46px above and 42px below
      if (c < 0) reach = Math.min(reach, 35 / -c);
      if (s > 0) reach = Math.min(reach, 33 / s);
      if (s < 0) reach = Math.min(reach, 32 / -s);
      var dist = Math.max(4, reach - r0);
      out.push({ r0: r0, c: c, s: s, v: dist * k, k: k, lift: 30 + rnd() * 70,
        dl: 0.2 + rnd() * 0.05, life: (glint ? 0.42 : 0.55) + rnd() * 0.3,
        rot: rnd() * 60, spin: (rnd() < 0.5 ? -1 : 1) * (300 + rnd() * 500), sz: glint ? 0 : 4 + rnd() * 3 });
    }
    return out;
  })();
  function shardsAt(hero, t) {
    var els = hero.querySelectorAll('.shard');
    for (var i = 0; i < els.length && i < SHD.length; i++) {
      var p = SHD[i], u = t - p.dl, el = els[i];
      if (u <= 0 || u >= p.life) { el.style.opacity = '0'; continue; }
      var e = Math.exp(-p.k * u), f = (1 - e) / p.k, term = p.lift / p.k;
      var x = p.c * (p.r0 + p.v * f), y = p.s * (p.r0 + p.v * f) - term * (u - f);
      var q = u / p.life, op = u < 0.03 ? u / 0.03 : q > 0.5 ? Math.max(0, 1 - (q - 0.5) / 0.5) : 1;
      var sc = (1.15 - 0.6 * q) * (p.sz ? p.sz / 5 : 1), ang = p.rot + p.spin * f;
      el.style.opacity = op.toFixed(3);
      el.style.transform = 'translate(-50%,-50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) rotate(' + ang.toFixed(0) + 'deg) scale(' + sc.toFixed(2) + ')';
    }
  }
  function startShieldBurst(root) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var c = state.celebrate;
    if (c && c.shield && !c.buzzed && (root || app).querySelector('.shieldup')) { c.buzzed = true; haptic.finish(); }
    (root || app).querySelectorAll('.hero.shieldup').forEach(function (hero) {
      // the bonus job is often further down the page: bring the card into view for its moment
      var r = hero.getBoundingClientRect();
      if (!root && (r.top < 0 || r.bottom > innerHeight)) hero.scrollIntoView({ block: 'center' });
      var t0 = performance.now();
      (function step() {
        var t = (performance.now() - t0) / 1000;
        shardsAt(hero, t);
        if (t < 1.2) requestAnimationFrame(step);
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
    // The trip's own line already counts the days down, so this one only says what to do.
    return 'Start laundry and packing';
  }
  function tripChip() {
    var t = state.data.trip;
    if (!t) return '';
    return '<div class="trip' + (t.phase === 'pack' ? ' pack' : '') + (t.phase === 'during' ? ' during' : '') + '">' + SUITCASE + '<span><b>' + esc(tripText(t)) + '</b>' +
      (t.phase === 'pack' ? '<small>' + esc(packText(t)) + '</small>' : '') + '</span></div>';
  }
  var SHIELD = '<svg viewBox="0 0 256 256" aria-hidden="true" fill="currentColor"><path d="M224,56v56c0,52.72-25.52,84.67-46.93,102.19-23.06,18.86-46,25.27-47,25.53a8,8,0,0,1-4.2,0c-1-.26-23.91-6.67-47-25.53C57.52,196.67,32,164.72,32,112V56A16,16,0,0,1,48,40H208A16,16,0,0,1,224,56Z"/></svg>'; // Phosphor shield-fill, MIT
  var CROWN = '<svg viewBox="0 0 256 256" aria-hidden="true" fill="currentColor"><path d="M239.75,90.81c0,.11,0,.21-.07.32L217,195a16,16,0,0,1-15.72,13H54.71A16,16,0,0,1,39,195L16.32,91.13c0-.11-.05-.21-.07-.32A16,16,0,0,1,44,77.39l33.67,36.29,35.8-80.29a1,1,0,0,0,0-.1,16,16,0,0,1,29.06,0,1,1,0,0,0,0,.1l35.8,80.29L212,77.39a16,16,0,0,1,27.71,13.42Z"/></svg>'; // Phosphor crown-simple-fill, MIT
  function shieldsHtml(n, big, fresh) {
    if (!n) return '';
    var out = '';
    for (var i = 0; i < n; i++) out += '<i class="shield' + (big ? ' big' : '') + (fresh && i === n - 1 ? ' new' : '') + '">' + SHIELD + '</i>';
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
    var up = shieldUp(pid);
    var cel = up ? ' shieldup' : state.celebrate && state.celebrate.pid === pid ? ' celebrate' : '';
    return '<span class="streak' + (k.lit ? ' on' : '') + cel + '" title="' + k.count + ' day streak">' + flameSvg(size || 18, k.lit) + '<b>' + k.count + '</b>' + shieldsHtml(k.shields, false, up) + '</span>';
  }
  function streakHero(p) {
    var k = streakOf(p.id);
    var up = shieldUp(p.id);
    var cel = !up && state.celebrate && state.celebrate.pid === p.id ? ' celebrate' : '';
    var left = k.due - k.done;
    var msg = up ? 'Shield earned!'
      : k.paused ? pausedShort()
      : k.due === 0 ? 'No chores today'
      : k.finished ? 'All done today. Nice work!'
      : (left === 1 ? '1 chore left today' : left + ' chores left today');
    var s = (state.data.streaks || {})[p.id] || {};
    return '<div class="panel hero pc-' + esc(p.color) + (k.lit ? ' on' : '') + cel + (up ? ' shieldup' : '') + '"><div class="hero-top"><div class="hero-flame' + (k.shields || up ? ' shielded' : '') + '">' + flameSvg(54, k.lit, !!cel) + (cel ? burstFx() : '') + sparks() + (k.shields || up ? fieldHtml(up) : '') + '</div>' + (cel ? HEAT : '') +
      '<div class="hero-txt"><div class="hero-n">' + streakNum(k.count, cel) + ' day streak' + shieldsHtml(k.shields, true, up) + '</div><div class="hero-msg">' + esc(msg) + '</div>' +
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
        if (DEMO) { // demo: play the unlock on the page only
          var ds = state.data.streaks[pid] = state.data.streaks[pid] || { base: 0, best: 0, shields: 0 };
          ds.shields = Math.min(state.data.maxShields || 3, (ds.shields || 0) + 1);
          state.celebrate = { pid: pid, shield: true }; setTimeout(function () { state.celebrate = null; }, 2200);
          renderDashboard();
          return;
        }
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
    // Sample events in place of the real calendars, so screenshots of the page show nothing private.
    var calFor = function (pid) { var c = d.calendars.filter(function (x) { return (x.people || []).indexOf(pid) >= 0; })[0]; return c && c.id; };
    var fam = calFor('all') || (d.calendars[0] || {}).id;
    var who = [fam].concat(ps.map(function (x) { return calFor(x.id) || fam; }));
    var at = function (day, h, m) { return day + 'T' + (h < 10 ? '0' : '') + h + ':' + (m || '00') + ':00-08:00'; };
    var plan = [[0, 0, 'Family dinner', 18, 19], [0, 1, 'Team planning', 9, 10], [0, 3, 'Basketball practice', 16, 17], [0, 4, 'Library visit', 15, 16],
      [1, 2, 'Book club', 19, 21], [1, 3, 'Science fair prep', 15, 16], [2, 0, 'Pizza night', 18, 19], [2, 1, 'Client call', 13, 14],
      [3, 4, 'Swim lesson', 16, 17], [3, 2, 'Yoga', 8, 9], [4, 0, 'Movie night', 19, 21], [5, 3, 'Game at Lincoln Park', 10, 12],
      [5, 0, 'Farmers market', 9, 10], [6, 4, 'Birthday party', 13, 15]];
    d.events = plan.map(function (x, i) { var day = addDays(t, x[0]); return { id: 'demo-ev' + i, title: x[2], start: at(day, x[3]), end: at(day, x[4]), startDate: day, endDate: day, calendarId: who[x[1]] }; });
    d.events.push({ id: 'demo-evA', title: 'No school', allDay: true, startDate: addDays(t, 4), endDate: addDays(t, 4), calendarId: fam });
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
    // Each person's list starts folded to one row with a count; a tap opens it. What's open
    // stays open while editing, and arriving to add a chore for someone opens theirs.
    var open = state.openFolds || (state.openFolds = {});
    if (params.get('add') === '1' && params.get('p')) open[params.get('p')] = true;
    var fold = function (key, head, n, body) {
      return '<details class="fold" data-fold="' + esc(key) + '"' + (open[key] ? ' open' : '') + '><summary>' + head +
        '<span class="fcount">' + n + (n === 1 ? ' chore' : ' chores') + '</span>' + CHEV_R + '</summary><div class="fbody">' + body + '</div></details>';
    };
    people.forEach(function (p) {
      var mine = chores.filter(function (c) { return c.freq !== 'bonus' && c.people.indexOf(p.id) >= 0; });
      var rows = mine.length ? '' : '<div class="none">No chores yet</div>';
      mine.forEach(function (c) {
        rows += '<div class="row pc-' + esc(p.color) + '"><span class="ci big">' + iconSvg(c.icon || autoIcon(c), CHORE_ICONS) + '</span><div class="grow"><b>' + esc(c.title) + '</b><small>' + esc(whenText(c)) + (c.people.length > 1 && c.freq !== 'bonus' ? (c.each ? ' · each their own' : ' · shared') : '') + '</small></div>' +
          '<button class="btn ghost" data-edit="' + esc(c.id) + '">Edit</button></div>';
      });
      html += fold(p.id, '<span class="who">' + avatar(p) + esc(p.name) + '</span>', mine.length, rows);
    });
    var brows = bonus.length ? '' : '<div class="none">None yet. Add a chore and pick Bonus job.</div>';
    bonus.forEach(function (c) {
      var by = c.claimed ? people.filter(function (x) { return x.id === c.claimed.pid; })[0] : null;
      brows += '<div class="row' + (c.claimed ? ' claimed' : '') + '"><span class="ci big">' + iconSvg(c.icon || c.iconName || 'sparkle', CHORE_ICONS) + '</span><div class="grow"><b>' + esc(c.title) + '</b><small>' + (c.claimed ? 'Done by ' + esc(by ? by.name : 'someone') + ' on ' + esc(new Date(c.claimed.date + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })) + ' · ' : '') + esc(whenText(c)) + (c.people.length ? ' · ' + c.people.map(function (id) { var p = people.filter(function (x) { return x.id === id; })[0]; return p ? esc(p.name) : ''; }).join(', ') : ' · anyone') + '</small></div>' +
        '<button class="btn ghost" data-edit="' + esc(c.id) + '">Edit</button></div>';
    });
    html += fold('bonus', '<span class="who"><span class="ci fbonus">' + SHIELD + '</span>Bonus jobs</span>', bonus.length, brows).replace(' chores</span>', ' jobs</span>').replace(' chore</span>', ' job</span>');
    html += '</div>';
    app.className = '';
    app.innerHTML = html;
    playIntro();
    app.querySelectorAll('details[data-fold]').forEach(function (d) {
      d.addEventListener('toggle', function () { open[d.getAttribute('data-fold')] = d.open; });
    });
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
    if (ms < 0) { var t0 = performance.now(); (function step() { var t = (performance.now() - t0) / 1000; heatAt(hero, t); sparksAt(hero, t); if (t < 1.9) requestAnimationFrame(step); })(); setTimeout(function () { fxPreview(ms); }, 2200); return; } // ?fx=-1 replays it
    // Hold every animation at that moment, catching any that start a frame or two late.
    var n = 0, hold = setInterval(function () {
      heatAt(hero, ms / 1000); sparksAt(hero, ms / 1000);
      (document.getAnimations ? document.getAnimations() : []).forEach(function (a) { a.pause(); a.currentTime = ms; });
      if (++n > 40) clearInterval(hold);
    }, 16);
  }

  // ?sfx=<ms>: the shield unlock on its own, frozen at that moment (-1 replays it, ?sfx=idle shows the
  // field at rest, &lit=0 with an unlit flame). Shows no family data.
  function sfxPreview(v) {
    app.className = '';
    try {
      Array.prototype.forEach.call(document.styleSheets, function (sh) {
        for (var i = sh.cssRules.length - 1; i >= 0; i--) {
          var r = sh.cssRules[i];
          if (r.media && /reduced-motion/.test(r.media.mediaText)) sh.deleteRule(i);
        }
      });
    } catch (e) {}
    var idle = v === 'idle', ms = Number(v) || 0, lit = params.get('lit') !== '0', n = Number(params.get('n')) || 1;
    app.innerHTML = '<div style="padding:40px;max-width:420px;zoom:' + (Number(params.get('fxz')) || 1) + '"><div class="panel hero pc-blue' + (lit ? ' on' : '') + (idle ? '' : ' shieldup') + '"><div class="hero-top"><div class="hero-flame shielded">' +
      flameSvg(54, lit, false) + sparks() + fieldHtml(!idle) + '</div><div class="hero-txt"><div class="hero-n"><b>5</b> day streak' + shieldsHtml(n, true, !idle) + '</div><div class="hero-msg">' +
      (idle ? '2 chores left today' : 'Shield earned!') + '</div></div></div></div></div>';
    if (idle) return;
    var hero = app.querySelector('.hero');
    if (ms < 0) { var t0 = performance.now(); (function step() { var t = (performance.now() - t0) / 1000; shardsAt(hero, t); if (t < 1.2) requestAnimationFrame(step); })(); setTimeout(function () { sfxPreview(v); }, 2400); return; }
    var k = 0, hold = setInterval(function () {
      shardsAt(hero, ms / 1000);
      (document.getAnimations ? document.getAnimations() : []).forEach(function (a) { a.pause(); a.currentTime = ms; });
      if (++k > 40) clearInterval(hold);
    }, 16);
  }

  /* ---------- start ---------- */
  if (params.get('fx') !== null) fxPreview(Number(params.get('fx')) || 0);
  else if (params.get('sfx') !== null) sfxPreview(params.get('sfx'));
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
