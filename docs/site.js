/* Iceland Events Hub: small helpers for the Weekly Events, Happy Hour, Contact and About pages.
   Loaded once from the footer Code Block. The looks are in Custom CSS; the lists you edit by hand stay as they are. */
(function () {
  if (window.IEH_SITE) return; window.IEH_SITE = true;
  function isIs() { try { var v = localStorage.getItem("ieh-lang"); if (v) return v === "is"; } catch (e) {} return /^is\b/i.test(navigator.language || ""); }
  function watch(el, f) { f(); if (el && window.MutationObserver) new MutationObserver(f).observe(el, { childList: true }); }

  /* ---- Weekly Events: the list typed in by hand, plus everything in the events feed that repeats every week ---- */
  var FEED = window.IEH_WEEKLY_FEED || (window.IEH_BASE || "https://icelandeventshub-create.github.io/iceland-events/") + "events.json";
  var DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  var DAY_NO = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6, "mán": 0, "þri": 1, "mið": 2, fim: 3, "fös": 4, lau: 5 };
  var EVERY = /\bevery (?:mon|tues|wednes|thurs|fri|satur|sun)day|\bevery week\b|\bweekly\b|\b(?:alla|öll) (?:mánudaga|þriðjudaga|miðvikudaga|fimmtudaga|föstudaga|laugardaga|sunnudaga)|\bvikuleg/i;
  var MS = 864e5;
  function plain(t) { return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9þðæ]+/g, " ").trim(); }
  function safe(u) { return /^(https?:\/\/|\/|mailto:)/i.test(u) ? u : /^[\w-]+\.[\w.-]+/.test(u) ? "https://" + u : ""; }
  function escape_(t) { return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function typed(src) {                 /* the lines between "EDIT THIS WEEK'S EVENTS" and "STOP EDITING" */
    var out = [];
    src.textContent.split(/\r?\n/).forEach(function (line) {
      line = line.trim(); if (!line || line.charAt(0) === "#") return;
      var p = line.split("|").map(function (x) { return x.trim(); }), d = DAY_NO[(p[0] || "").toLowerCase().slice(0, 3)];
      if (d != null && p[2]) out.push({ day: d, time: p[1] || "", name: p[2], cat: p[3] || "Other", place: p[4] || "", link: p[5] || "" });
    });
    return out;
  }
  function kind(e) {
    var t = (e.title + " " + (e.subtitle || "")).toLowerCase();
    if (/handicraft|craft|knit|yarn|wool|sewing|hannyrð|prjón|handavinn|viðgerðakaffi/.test(t)) return "Crafts";
    if (/toddler|parents|children|kids|story ?time|foreldramor|krílastund|barna|family/.test(t) || e.category === "Family") return "Family & Kids";
    if (/quiz|spurningakeppni/.test(t)) return "Pub Quiz"; if (/karaoke|karókí/.test(t)) return "Karaoke";
    if (/^music/i.test(e.category || "")) return "Music"; if (e.category === "Comedy") return "Comedy"; if (/^outdoor/i.test(e.category || "")) return "Outdoors";
    return "Talks & Learning";
  }
  function repeating(list) {            /* same event, same weekday, a week apart: at least three times, or twice when its text says it's weekly */
    var by = {}, out = [], today = Math.floor(Date.now() / MS);
    list.forEach(function (e) {
      if (!e || !e.title || !e.start || e.sport || e.date_from) return;
      var k = plain(e.title) + "|" + plain(e.venue), g = by[k] = by[k] || { e: e, at: {} };
      (e.dates && e.dates.length ? e.dates : [e.start]).forEach(function (d) { var hm = String(d).slice(11, 16); if (hm && hm !== "00:00") g.at[String(d).slice(0, 10)] = g.at[String(d).slice(0, 10)] || hm; });
    });
    Object.keys(by).forEach(function (k) {
      var g = by[k], week = [[], [], [], [], [], [], []]; Object.keys(g.at).sort().forEach(function (d) { var n = Math.floor(Date.parse(d) / MS); week[(n + 3) % 7].push(n); });
      if (week.filter(function (w) { return w.length; }).length > 3) return;                         /* open every day: an exhibition, not a weekly night */
      var says = EVERY.test([g.e.title, g.e.subtitle, g.e.about].join(" "));
      week.forEach(function (w, day) {
        var pairs = 0; for (var i = 1; i < w.length; i++) if (w[i] - w[i - 1] === 7) pairs++;
        var next = w.filter(function (n) { return n >= today && n < today + 7; })[0];
        if (next == null || pairs < (says ? 1 : 2)) return;
        out.push({ day: day, time: g.at[new Date(next * MS).toISOString().slice(0, 10)], name: g.e.title.replace(/[.,:]?\s*[-|]?\s*every (?:mon|tues|wednes|thurs|fri|satur|sun)day\b.*$/i, "").trim() || g.e.title, cat: kind(g.e), place: String(g.e.venue || "").split(/[,|]/)[0].trim(), link: g.e.url || "", auto: 1 });
      });
    });
    return out;
  }
  /* ---- the filters on Weekly Events and Happy Hour: the days in one row, the rest as dropdowns ---- */
  var FILTER_CSS = "#ihh-manual .ihh-ev{display:grid;color:#0B3D24;text-decoration:none}#ihh-manual .ihh-offer{display:block;margin:0 0 1px;color:#0B3D24;font-size:16px;font-weight:600}#ihh-manual .ihh-offer i{display:inline-block;margin-right:5px;font-style:normal}#ihh-manual .ihh-offer i:not(:last-child)::after{content:','}#ihh-manual .ihh-none{color:#4F6B5C;font-weight:500}#ihh-manual .ihh-picks{display:flex;gap:12px 28px;margin:0 0 18px}#ihh-manual .ihh-pick{display:flex;align-items:center;gap:12px}#page #ihh-manual .ihh-pick .ihh-label{padding-top:0}#ihh-manual .ihh-ev>div{min-width:0;overflow-wrap:anywhere}#ihh-manual .ihh-time{overflow-wrap:normal!important}#ihh-manual .ihh-sel{-webkit-appearance:none;appearance:none;width:230px;min-width:0;height:44px;margin:0;padding:0 38px 0 16px;border:3px solid #0B3D24;border-radius:22px;background:#fff url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.5 6 8l3.5-3.5' stroke='%230B3D24' stroke-width='1.8' fill='none'/%3E%3C/svg%3E\") no-repeat right 14px center/14px;color:#0B3D24;font:700 16px Figtree,sans-serif;text-overflow:ellipsis;cursor:pointer}#ihh-manual .ihh-sel.is-on{background-color:#E4EFD9}#ihh-manual .ihh-sel:focus-visible{outline:4px solid #2456D6;outline-offset:3px}@media(max-width:620px){#ihh-manual .ihh-picks{gap:12px}#ihh-manual .ihh-pick{flex:1 1 0;min-width:0;display:block}#ihh-manual .ihh-pick .ihh-label{display:block;margin-bottom:6px}#ihh-manual .ihh-sel{width:100%}#page #ihh-manual .ihh-days{display:flex;flex-wrap:nowrap;gap:0;width:100%;margin:0;padding:0;overflow:hidden;border:3px solid #0B3D24;border-radius:22px;background:#fff}#page #ihh-manual .ihh-days .ihh-chip{flex:1 1 auto;min-width:0;min-height:42px;margin:0;padding:0 2px;border:0;border-radius:0;font-size:13px;white-space:nowrap;text-align:center;justify-content:center}#page #ihh-manual .ihh-days .ihh-chip+.ihh-chip{border-left:2px solid #0B3D24}#page #ihh-manual .ihh-days .ihh-chip.is-today:not([aria-pressed=true]){color:#B3261E}#page #ihh-manual .ihh-days .ihh-chip:focus-visible{outline-offset:-4px}}@media(max-width:350px){#page #ihh-manual .ihh-days .ihh-chip{font-size:11.5px}}#ihh-manual .ihh-holiday{margin:0 0 14px;padding:12px 16px;border-radius:12px;background:#E4EFD9;color:#0B3D24;font-size:16px;font-weight:700}#ihh-manual .ihh-foot{margin:4px 0 0;font-size:15px;color:#2C5440}";
  function filterLook(p) { var css = document.createElement("style"); css.textContent = p === "ihh" ? FILTER_CSS : FILTER_CSS.replace(/ihh-manual/g, "iew-manual").replace(/ihh-/g, p + "-"); document.head.appendChild(css); }
  function pick(sel, value, options) {                         /* only redrawn when something changed, so an open menu isn't closed */
    var h = options.map(function (o) { return '<option value="' + escape_(o[0]) + '"' + (o[2] === 0 && o[0] !== value ? " disabled" : "") + ">" + escape_(o[1]) + (o[2] == null ? "" : " (" + o[2] + ")") + "</option>"; }).join("");
    if (sel.iehOptions !== h) { sel.innerHTML = h; sel.iehOptions = h; } sel.value = value; sel.classList.toggle("is-on", !!value);
  }
  /* the dot beside each type of event: the same colours as the homepage list. Quizzes, karaoke and night life share one there too */
  var DOT = { music: "#2456D6", nightlife: "#7B3FC4", karaoke: "#7B3FC4", pubquiz: "#7B3FC4", quiz: "#7B3FC4", games: "#7B3FC4", familykids: "#FFCB2E", family: "#FFCB2E", kids: "#FFCB2E", comedy: "#FF8A1F", festivals: "#FF8A1F",
    crafts: "#BFE0F7", workshops: "#BFE0F7", outdoors: "#BFE0F7", talkslearning: "#FFC4D3", art: "#FFC4D3", food: "#8FD16F", theatre: "#7B3FC4", dance: "#7B3FC4", christmas: "#E23D28", film: "#0B3D24" };
  function weekly() {
    var root = document.getElementById("iew-manual"), src = document.getElementById("iew-data"); if (!root) return;
    var $ = function (q) { return root.querySelector(q); }, title = $(".iwm-title");
    function name() { if (title && !title.textContent.trim()) title.textContent = "Weekly Events"; if (title) title.setAttribute("aria-level", "1"); }
    name(); if (!src || !window.fetch) { watch($(".iwm-list"), name); return; }
    fetch(FEED, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) { draw(d.events || []); }).catch(function () { watch($(".iwm-list"), name); });   /* no feed: the page works as before */

    function draw(feed) {
      var hand = typed(src); if (!hand.length && $(".iwm-ev")) { watch($(".iwm-list"), name); return; }        /* cannot read the typed list: leave the page alone */
      var all = hand, have = {}, cats = [], spell = {}, cat = "", day = "", today = (new Date().getUTCDay() + 6) % 7;
      all.forEach(function (e) { have[e.day + "|" + plain(e.name)] = 1; });
      repeating(feed).forEach(function (e) { if (!have[e.day + "|" + plain(e.name)]) all.push(e); });
      all.forEach(function (e) { var k = plain(e.cat).replace(/ /g, ""); e.cat = spell[k] = spell[k] || e.cat; if (cats.indexOf(e.cat) < 0) cats.push(e.cat); });      /* "Night Life" and "Nightlife" are one button */
      all.sort(function (a, b) { return a.day - b.day || a.time.padStart(5, "0").localeCompare(b.time.padStart(5, "0")); });
      function chip(v, t, on, extra, off) { return '<button type="button" class="iwm-chip' + (extra || "") + '" data-v="' + escape_(v) + '" aria-pressed="' + on + '"' + (off ? " disabled" : "") + ">" + escape_(t) + "</button>"; }
      function paint() {
        var inDay = function (e) { return day === "" || e.day === +day; }, inCat = function (e) { return !cat || e.cat === cat; }, shown = all.filter(function (e) { return inDay(e) && inCat(e); });
        $('[data-filter="day"]').innerHTML = chip("", "All week", day === "") + DAYS.map(function (d, i) { var n = all.some(function (e) { return e.day === i && inCat(e); }); return chip(String(i), i === today ? "Today" : d.slice(0, 3), day === String(i), i === today ? " is-today" : "", !n && day !== String(i)); }).join("");
        pick($('[data-filter="cat"]'), cat, [["", "All events"]].concat(cats.map(function (c) { return [c, c, all.filter(function (e) { return e.cat === c && inDay(e); }).length]; })));
        $(".iwm-summary").textContent = shown.length + (shown.length === 1 ? " event" : " events") + (cat ? " · " + cat : "") + (day !== "" ? " · " + (day === String(today) ? "Today" : DAYS[day]) : "");
        $(".iwm-list").innerHTML = !shown.length ? '<p class="iwm-empty">Nothing matches this filter. Try another day or category.</p>' : [0, 1, 2, 3, 4, 5, 6].map(function (x) {       /* the list starts today and goes round the week */
          var i = (today + x) % 7, d = DAYS[i], l = shown.filter(function (e) { return e.day === i; }); if (!l.length) return "";
          return '<section class="iwm-day"><h3 class="iwm-dayname">' + d + (i === today ? '<span class="iwm-today">Today</span>' : "") + "</h3>" + l.map(function (e) {
            var u = safe(e.link), tag = u ? "a" : "div";
            return "<" + tag + ' class="iwm-ev"' + (u ? ' href="' + escape_(u) + '" target="_blank" rel="noopener"' : "") + '><div class="iwm-time">' + (e.time ? escape_(e.time) : "&ndash;") + '</div><div><p class="iwm-name">' + escape_(e.name) + '</p><div class="iwm-meta"><span class="iwm-cat" style="--dot:' + (DOT[plain(e.cat).replace(/ /g, "")] || "#B9CDB4") + '">' + escape_(e.cat) + "</span>" + (e.place ? '<span class="iwm-place">' + escape_(e.place) + "</span>" : "") + "</div></div></" + tag + ">";
          }).join("") + "</section>";
        }).join("");
        name();
      }
      filterLook("iwm");
      var css = document.createElement("style"); css.textContent = "#iew-manual .iwm-cat::before{content:'';display:inline-block;box-sizing:border-box;width:12px;height:12px;margin-right:7px;border:1.5px solid #0B3D24;border-radius:50%;background:var(--dot);vertical-align:-1px}"; document.head.appendChild(css);
      var soon = [0, 1, 2, 3, 4, 5, 6].some(function (x) { return /-(12-2[456]|12-31|01-01)$/.test(new Date(Date.now() + x * 864e5).toISOString().slice(0, 10)); });
      if (soon) $(".iwm-summary").insertAdjacentHTML("afterend", '<p class="ihh-holiday iwm-holiday">There are holidays this week, so check that it\'s on before you go.</p>');
      $(".iwm-filters").innerHTML = '<div class="iwm-row"><span class="iwm-label">When</span><div class="iwm-chips iwm-days" data-filter="day"></div></div><div class="iwm-picks"><label class="iwm-pick"><span class="iwm-label">What</span><select class="iwm-sel" data-filter="cat"></select></label></div>';
      root.addEventListener("click", function (ev) {       /* takes over from the page's own buttons, so both lists filter together */
        var b = ev.target.closest(".iwm-chip"); if (!b) return; ev.stopImmediatePropagation(); if (b.disabled) return;
        var v = day = b.getAttribute("data-v"); paint();
        var again = [].filter.call(root.querySelectorAll(".iwm-days .iwm-chip"), function (x) { return x.getAttribute("data-v") === v; })[0]; if (again) again.focus({ preventScroll: true });
      }, true);
      root.addEventListener("change", function (ev) { if (ev.target.matches(".iwm-sel")) { cat = ev.target.value; paint(); } });
      paint();
    }
  }

  /* ---- Happy Hour: what's on now first, then later today, and the ones that have ended last ---- */
  function icelandMinutes() { var d = new Date(); return d.getUTCHours() * 60 + d.getUTCMinutes(); }      /* Iceland is on UTC all year */
  function happy() {
    var root = document.getElementById("ihh-manual"), list = root && root.querySelector(".ihh-list"); if (!list) return;
    var title = root.querySelector(".ihh-title"); if (title) title.setAttribute("aria-level", "1");
    var url = window.IEH_HAPPY_FEED || (window.IEH_BASE || "https://icelandeventshub-create.github.io/iceland-events/") + "happyhour.json";
    var kick = root.querySelector(".ihh-kicker"); if (kick) kick.textContent = "Bars around town";
    if (!window.fetch) { plainHappy(root, list); return; }
    fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) { if (!d.bars || !d.bars.length) throw new Error("empty"); fullHappy(root, list, d.bars); }).catch(function (e) { if (!root.iehFull) plainHappy(root, list); });
  }
  var ICE = ["Beer", "Wine", "Cocktails"], DRINK = { Beer: /beer|bjór/i, Wine: /wine|prosecco|champagne|vín/i, Cocktails: /cocktail|gin|kokteil|spritz/i };      /* only for the filter: the drinks and prices themselves are never shown */
  function span(e) {                                             /* minutes from midnight; past midnight counts on */
    var a = +e.from.slice(0, 2) * 60 + +e.from.slice(3), b = +e.to.slice(0, 2) * 60 + +e.to.slice(3); return [a, b <= a ? b + 1440 : b];
  }
  function barKey(n) { return plain(n).replace(/^the /, "").replace(/\b(bar|lounge|cocktail|reykjavik|kitchen|hostel|drinkery|og|and)\b/g, "").replace(/ /g, "").replace(/y$/, ""); }
  function typedHappy(root, list) {                              /* the bars typed in on the page itself, read from its own "All week" view */
    var all = root.querySelector(".ihh-chip"), out = {}; if (all) all.click();
    list.querySelectorAll(".ihh-day").forEach(function (sec) {
      var head = sec.querySelector(".ihh-dayname"), d = head && DAY_NO[head.textContent.trim().toLowerCase().slice(0, 3)]; if (d == null) return;
      sec.querySelectorAll(".ihh-ev").forEach(function (row) {
        var n = row.querySelector(".ihh-name"), t = (row.querySelector(".ihh-time") || {}).textContent || "", m = t.match(/\d{1,2}:\d{2}/g), q = function (c) { var x = row.querySelector(c); return x ? x.textContent.trim() : ""; };
        n = n && n.firstChild ? n.firstChild.textContent.trim() : ""; if (!n || !m || m.length < 2) return;
        var k = n + "|" + m.join("-"), o = out[k] = out[k] || { days: [], from: m[0].padStart(5, "0"), to: m[1].padStart(5, "0"), name: n, town: q(".ihh-place") || "Reykjavík", url: row.getAttribute("href") || "" };
        if (o.days.indexOf(d) < 0) o.days.push(d);
      });
    });
    return Object.keys(out).map(function (k) { return out[k]; });
  }
  function fullHappy(root, list, bars) {
    var rows = bars.slice(), known = {}; bars.forEach(function (b) { known[barKey(b.name)] = 1; });
    typedHappy(root, list).forEach(function (b) { if (!known[barKey(b.name)]) rows.push(b); });
    var today = (new Date().getUTCDay() + 6) % 7, day = String(today), drink = "", town = "", towns = []; root.iehFull = true;
    rows.forEach(function (b) { if (towns.indexOf(b.town) < 0) towns.push(b.town); });
    towns.sort(function (a, b) { var n = function (t) { return rows.filter(function (r) { return r.town === t; }).length; }; return n(b) - n(a); });
    filterLook("ihh");
    root.querySelector(".ihh-filters").innerHTML = '<div class="ihh-row"><span class="ihh-label">When</span><div class="ihh-chips ihh-days" data-hh="0"></div></div><div class="ihh-picks"><label class="ihh-pick"><span class="ihh-label">What</span><select class="ihh-sel" data-hh="1"></select></label><label class="ihh-pick"><span class="ihh-label">Where</span><select class="ihh-sel" data-hh="2"></select></label></div>';
    root.querySelector(".ihh-summary").insertAdjacentHTML("afterend", '<p class="ihh-tip">Tap a bar to see its happy hour on its own page.</p><p class="ihh-holiday" hidden>It\'s a holiday, so many bars are closed or keep other hours. Check before you go.</p>');
    function esc(t) { return escape_(t); }
    function chip(v, t, on, n, extra) { return '<button type="button" class="ihh-chip' + (extra || "") + '" data-v="' + esc(v) + '" aria-pressed="' + on + '"' + (n === 0 && !on ? " disabled" : "") + ">" + esc(t) + "</button>"; }
    function has(b, k) { return (b.offer || []).some(function (o) { return DRINK[k].test(o); }); }
    function fits(b, d, k, t) { return (d === "" || b.days.indexOf(+d) >= 0) && (!k || has(b, k)) && (!t || b.town === t); }
    function count(d, k, t) { return rows.filter(function (b) { return fits(b, d, k, t); }).length; }
    function dayText(ds) { var s = ds.slice().sort(function (a, b) { return a - b; }); if (s.length === 7) return ["Every day"]; var st = s.filter(function (x) { return s.indexOf((x + 6) % 7) < 0; }), en = s.filter(function (x) { return s.indexOf((x + 1) % 7) < 0; }), sh = function (x) { return DAYS[x].slice(0, 3); }; return st.length === 1 && en.length === 1 && st[0] !== en[0] ? [sh(st[0]), "–", sh(en[0])] : s.map(function (x, i) { return (i ? ", " : "") + sh(x); }); }
    function row(b, state) {
      var u = safe(b.url), tag = u ? "a" : "div";
      return "<" + tag + ' class="ihh-ev' + (state === 2 ? " is-ended" : "") + '"' + (u ? ' href="' + esc(u) + '" target="_blank" rel="noopener"' : "") + '><div class="ihh-time">' + b.from + "–" + b.to + '</div><div><p class="ihh-name">' + esc(b.name) + (state === 0 ? '<span class="ihh-badge">On now</span>' : state === 2 ? '<span class="ihh-ended">Ended today</span>' : "") + '</p><div class="ihh-meta">' + (day === "" ? "<span>" + dayText(b.days).map(function (x) { return "<span>" + x + "</span>"; }).join("") + "</span>" : "") + '<span class="ihh-place">' + esc(b.town) + "</span></div></div></" + tag + ">";
    }
    function paint() {
      var box = function (i) { return root.querySelector('[data-hh="' + i + '"]'); }, now = icelandMinutes(), shown = rows.filter(function (b) { return fits(b, day, drink, town); }), isToday = day === String(today);
      box(0).innerHTML = chip("", "All week", day === "") + DAYS.map(function (d, i) { return chip(String(i), i === today ? "Today" : d.slice(0, 3), day === String(i), count(String(i), drink, town), i === today ? " is-today" : ""); }).join("");
      pick(box(1), drink, [["", "All drinks"]].concat(ICE.map(function (k) { return [k, k, count(day, k, town)]; })));
      pick(box(2), town, [["", "Everywhere"]].concat(towns.map(function (t) { return [t, t, count(day, drink, t)]; })));
      var holiday = isToday && /-(12-2[45]|12-31|01-01)$/.test(new Date().toISOString().slice(0, 10)), st = function (b) { var s = span(b); return !isToday || holiday ? 1 : now >= s[1] ? 2 : now >= s[0] ? 0 : 1; }, on = isToday ? shown.filter(function (b) { return st(b) === 0; }).length : 0;
      root.querySelector(".ihh-summary").textContent = shown.length + (shown.length === 1 ? " happy hour" : " happy hours") + (day === "" ? "" : " · " + (isToday ? "Today" : DAYS[day])) + (on ? " · " + on + " on right now" : "");
      root.querySelector(".ihh-holiday").hidden = !holiday;
      root.querySelector(".ihh-tip").textContent = drink ? "Only bars that say what they serve at happy hour. Tap one to see its own page." : "Tap a bar to see its happy hour on its own page.";
      var order = function (a, b) { return st(a) - st(b) || (a.from + a.to).localeCompare(b.from + b.to) || a.name.localeCompare(b.name); }, group = function (h, l) { return l.length ? '<section class="ihh-day"><h3 class="ihh-dayname">' + h + "</h3>" + l.sort(order).map(function (b) { return row(b, st(b)); }).join("") + "</section>" : ""; };
      list.innerHTML = !shown.length ? '<p class="ihh-empty">Nothing matches this filter. Try another day or place.</p>' : (day === "" ? towns.map(function (t) { return group(esc(t), shown.filter(function (b) { return b.town === t; })); }).join("") : group(DAYS[day] + (isToday ? '<span class="ihh-badge">Today</span>' : ""), shown)) + '<p class="ihh-foot">Times can change, so check with the bar before you go. You must be 20 to buy alcohol in Iceland.</p>';
    }
    root.addEventListener("click", function (ev) {
      var b = ev.target.closest(".ihh-chip"); if (!b) return; ev.stopImmediatePropagation(); if (b.disabled) return;
      var w = b.parentNode.getAttribute("data-hh"), v = b.getAttribute("data-v"); day = v; paint();
      var again = [].filter.call(root.querySelectorAll('[data-hh="' + w + '"] .ihh-chip'), function (x) { return x.getAttribute("data-v") === v; })[0]; if (again) again.focus({ preventScroll: true });
    }, true);
    root.addEventListener("change", function (ev) { var w = ev.target.getAttribute("data-hh"); if (w === "1") drink = ev.target.value; else if (w === "2") town = ev.target.value; else return; paint(); });
    paint(); setInterval(function () { if (day === String(today)) paint(); }, 60000);
  }
  function plainHappy(root, list) {                              /* happyhour.json couldn't be read: keep the page's own list, in a better order */
    function sort() {
      list.querySelectorAll(".ihh-deal").forEach(function (d) { d.hidden = true; });       /* no drinks or prices on our page */
      list.querySelectorAll(".ihh-day").forEach(function (day) {
        var badge = day.querySelector(".ihh-dayname .ihh-badge"); if (!badge) return;                 /* only today */
        var now = icelandMinutes(), rows = [].slice.call(day.querySelectorAll(".ihh-ev"));
        rows.map(function (row, i) {
          var m = /(\d{2}):(\d{2})(?:\D+(\d{2}):(\d{2}))?/.exec(row.querySelector(".ihh-time").textContent), rank = 1, a, b;
          if (m) { a = +m[1] * 60 + +m[2]; b = m[3] ? +m[3] * 60 + +m[4] : 1440; if (b <= a) b += 1440; rank = now >= b ? 2 : now >= a ? 0 : 1; }
          if (row.querySelector(".ihh-name .ihh-badge")) rank = 0;
          var ended = rank === 2; row.classList.toggle("is-ended", ended);
          if (ended && !row.querySelector(".ihh-ended")) { var s = document.createElement("span"); s.className = "ihh-ended"; s.textContent = "Ended today"; row.querySelector(".ihh-name").appendChild(s); }
          return { row: row, rank: rank, i: i };
        }).sort(function (x, y) { return x.rank - y.rank || x.i - y.i; }).forEach(function (x) { day.appendChild(x.row); });
      });
    }
    watch(list, sort); setInterval(sort, 60000);
  }

  /* ---- Contact: once the form has its own boxes for the venue and date, the "Helpful to include" tips aren't needed ---- */
  function contact() {
    var tips = document.querySelector("#iec-contact .iec-tips"); if (!tips) return;
    function check() { var t = [].map.call(document.querySelectorAll("main form .form-item"), function (f) { return f.textContent; }).join(" "); if (/venue|staður/i.test(t) && /date|dagur/i.test(t)) tips.hidden = true; }
    check(); [600, 1500, 3000].forEach(function (ms) { setTimeout(check, ms); });
  }
  /* ---- Icelandic for Weekly Events, Happy Hour, Contact and About ----
     English on the left exactly as it's written on the page, Icelandic on the right. If you change the English on a page,
     change it here too; anything without a match simply stays in English. Event names and venues are never translated. */
  var IS = {
    "What's on this week": "Á dagskrá í vikunni", "Weekly Events": "Vikulegir viðburðir", "What": "Hvað", "When": "Hvenær", "Where": "Hvar", "All": "Allt", "All week": "Öll vikan", "Everywhere": "Alls staðar", "Today": "Í dag",
    "Mon": "Mán", "Tue": "Þri", "Wed": "Mið", "Thu": "Fim", "Fri": "Fös", "Sat": "Lau", "Sun": "Sun",
    "Monday": "Mánudagur", "Tuesday": "Þriðjudagur", "Wednesday": "Miðvikudagur", "Thursday": "Fimmtudagur", "Friday": "Föstudagur", "Saturday": "Laugardagur", "Sunday": "Sunnudagur",
    "Music": "Tónlist", "Night Life": "Næturlíf", "Nightlife": "Næturlíf", "Karaoke": "Karókí", "Pub Quiz": "Pöbbkviss", "Comedy": "Uppistand", "Crafts": "Handavinna", "Family & Kids": "Fjölskyldan og börn", "Outdoors": "Útivist", "Talks & Learning": "Fræðsla og spjall", "Food": "Matur", "Other": "Annað",
    "No events listed yet this week.": "Engir viðburðir skráðir í þessari viku enn.", "Nothing matches this filter. Try another day or category.": "Ekkert passar við þessa síu. Prófaðu annan dag eða flokk.",
    "Bars around town": "Barir um bæinn", "All drinks": "Allir drykkir", "Beer": "Bjór", "Wine": "Vín", "Cocktails": "Kokteilar", "Only bars that say what they serve at happy hour. Tap one to see its own page.": "Aðeins barir sem segja frá því hvað er í boði á gleðistund. Ýttu á bar til að sjá síðuna hans.", "Tap a bar to see its happy hour on its own page.": "Ýttu á bar til að sjá gleðistundina á hans eigin síðu.", "On now": "Í gangi núna", "Ended today": "Lokið í dag", "Every day": "Alla daga", "All events": "Allir viðburðir", "There are holidays this week, so check that it's on before you go.": "Það eru hátíðisdagar í vikunni, svo athugaðu hvort viðburðurinn sé á dagskrá áður en þú ferð.", "It's a holiday, so many bars are closed or keep other hours. Check before you go.": "Það er hátíðisdagur og margir barir lokaðir eða með annan opnunartíma. Athugaðu málið áður en þú ferð.", "Five things to do, every Thursday": "Fimm hugmyndir að helginni, alla fimmtudaga", "Our picks for the weekend, by email. It's free, and you can stop whenever you like.": "Það sem við mælum með um helgina, í tölvupósti. Það er ókeypis og þú getur hætt hvenær sem er.", "Sign me up": "Skrá mig", "Email Address": "Netfang", "Times can change, so check with the bar before you go. You must be 20 to buy alcohol in Iceland.": "Tímar geta breyst, svo athugaðu hjá barnum áður en þú ferð. Áfengiskaupaaldur á Íslandi er 20 ár.", "No happy hours listed yet.": "Engar gleðistundir skráðar enn.", "Nothing matches this filter. Try another day or place.": "Ekkert passar við þessa síu. Prófaðu annan dag eða stað.",
    "Contact": "Hafa samband", "Have an Event We Should Add?": "Veistu um viðburð sem vantar?", "Submit your message below, and allow us 48 hours to get back to you.": "Sendu okkur skilaboð hér fyrir neðan og gefðu okkur 48 klukkustundir til að svara.",
    "Helpful to include": "Gott að taka fram", "Event name": "Heiti viðburðar", "Date & time": "Dagur og tími", "Date and time": "Dagur og tími", "Venue & town": "Staður og bær", "Venue and town": "Staður og bær", "Ticket or info link": "Hlekkur á miða eða upplýsingar", "You can also reach us on": "Þú getur líka náð í okkur á",
    "Name": "Nafn", "First Name": "Fornafn", "Last Name": "Eftirnafn", "Email": "Netfang", "Subject": "Efni", "Message": "Skilaboð", "(required)": "(nauðsynlegt)", "Submit": "Senda", "Sign up for news and updates": "Skrá mig fyrir fréttum og tilkynningum",
    "Established July 2026": "Stofnað í júlí 2026", "About Us": "Um okkur",
    "Iceland Events Hub is here to keep you in the know on everything happening around Iceland.": "Iceland Events Hub hjálpar þér að fylgjast með öllu sem er að gerast á Íslandi.",
    "Whether you’re a tourist or someone living in Iceland, it can be difficult to find out what’s happening in your area unless you’re following a million Instagram and Facebook accounts, so we’ve done the work for you.": "Hvort sem þú ert á ferðalagi eða býrð á Íslandi getur verið erfitt að vita hvað er um að vera í kringum þig nema þú fylgir milljón síðum á Instagram og Facebook. Þess vegna höfum við unnið vinnuna fyrir þig.",
    "We’ve put it all in one place on Iceland Events Hub, whether it’s music, sports, comedy, theatre, a museum exhibit or festival — we’ve got you.": "Á Iceland Events Hub er allt á einum stað: tónlist, íþróttir, uppistand, leikhús, sýningar og hátíðir.",
    "Stay up to date": "Fylgstu með", "Follow us on Instagram": "Fylgdu okkur á Instagram", "Facebook group · coming soon": "Facebook-hópur · væntanlegur", "Stay tuned as we continue to grow this project over the coming months.": "Fylgstu með okkur stækka verkefnið á næstu mánuðum.",
    "Who we are": "Hver við erum", "Iceland Events Hub is a project by Unnur Ósk Sigurgeirsdóttir and Matty Murphy (fka Madi Murphy).": "Iceland Events Hub er verkefni Unnar Óskar Sigurgeirsdóttur og Matty Murphy (áður Madi Murphy).", "she/her": "hún", "he/him": "hann",
    "Unnur was born in Iceland and lived in New York City for 20 years. She has experience in music management and knows the events industry well. Unnur spent her free time at jazz clubs, drag shows, the Comedy Cellar, concerts, and sports events.": "Unnur fæddist á Íslandi og bjó í New York í 20 ár. Hún hefur reynslu af umboðsmennsku í tónlist og þekkir viðburðabransann vel. Frítímanum varði hún á djassklúbbum, dragsýningum, í Comedy Cellar, á tónleikum og íþróttaviðburðum.",
    "After moving back to Iceland, Unnur quickly recognized how challenging it was to discover upcoming events in one central place. This inspired her to create Iceland Events Hub — a platform designed to make it easier for both locals and visitors to find and explore everything Iceland has to offer.": "Eftir að Unnur flutti aftur til Íslands sá hún fljótt hversu erfitt var að finna viðburði á einum stað. Það varð kveikjan að Iceland Events Hub, vef sem auðveldar bæði heimafólki og gestum að finna allt sem Ísland hefur upp á að bjóða.",
    "Matty is from the US, and has been working in the music industry for over a decade. He spent the last 8 years in NYC working at nightclubs and concert venues as well as attending a wide variety of events. He has been coming to Iceland since 2014, and spent half of 2016 and part of 2017": "Matty er frá Bandaríkjunum og hefur unnið í tónlistarbransanum í meira en áratug. Síðustu 8 ár vann hann á næturklúbbum og tónleikastöðum í New York og sótti alls konar viðburði. Hann hefur komið reglulega til Íslands frá 2014 og hálft árið 2016 og hluta ársins 2017",
    "working in the music scene in Iceland": "vann hann í íslensku tónlistarlífi",
    "He has taken his experience living in Iceland and visiting as a tourist in combination with his time starting and running": "Reynslan af því að búa á Íslandi og heimsækja landið sem ferðamaður, ásamt því að hafa stofnað og rekið",
    "(2012–2015) to help shape Iceland Events Hub to be as helpful as it can be.": "(2012–2015), nýtist honum til að gera Iceland Events Hub eins gagnlegan og hægt er.",
    "Some of the Icelandic artists and organizations Matty has worked with in the past as an intern and beyond include: Iceland Music Export, Bedroom Community, Of Monsters and Men, Berndsen, Vök, and more.": "Matty hefur meðal annars unnið með þessu íslenska tónlistarfólki og samtökum, sem starfsnemi og síðar: Iceland Music Export, Bedroom Community, Of Monsters and Men, Berndsen, Vök og fleirum."
  };
  function many(n) { return n % 10 === 1 && n % 100 !== 11; }
  function icelandic(t) {
    if (IS[t]) return IS[t]; var m;
    if (/ · /.test(t)) return t.split(" · ").map(icelandic).join(" · ");                        /* "21 events · Music · Monday" */
    if ((m = /^(\d+) events?$/.exec(t))) return m[1] + (many(+m[1]) ? " viðburður" : " viðburðir");
    if ((m = /^(\d+) happy hours?$/.exec(t))) return m[1] + (/1$/.test(m[1]) && !/11$/.test(m[1]) ? " gleðistund" : " gleðistundir");
    if ((m = /^(.+) (\(\d+\))$/.exec(t)) && IS[m[1]]) return IS[m[1]] + " " + m[2];                      /* "Beer (20)" */
    if ((m = /^(, )(\w{3})$/.exec(t)) && IS[m[2]]) return m[1] + IS[m[2]];
    if ((m = /^(\d+) on right now$/.exec(t))) return m[1] + " í gangi núna";
    return t;
  }
  var SKIP = ".iwm-place,.ihh-place,input,textarea,script,style", NAMES = ".iwm-name,.ihh-name";
  function translate(box) {
    var on = isIs(), w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), n;
    while ((n = w.nextNode())) {
      var p = n.parentElement; if (!p || p.closest(SKIP) || p.matches(NAMES)) continue;              /* badges inside a name are fine, the name itself isn't touched */
      if (n.iehIs !== undefined && n.data === n.iehIs) { if (!on) n.data = n.iehEn; continue; }
      if (!on) continue;
      var t = n.data.replace(/\s+/g, " ").trim(), x = t && icelandic(t); if (!t || x === t) continue;
      n.iehEn = n.data; n.data = n.iehIs = (/^\s/.test(n.data) ? " " : "") + x + (/\s$/.test(n.data) ? " " : "");
    }
    box.lang = on ? "is" : "en";
  }
  function language() {
    var boxes = [].slice.call(document.querySelectorAll("#iew-manual,#ihh-manual,#iec-contact,#iea-about,.sqs-block-newsletter"));
    if (document.getElementById("iec-contact")) boxes = boxes.concat([].slice.call(document.querySelectorAll("main .form-block, main .form-wrapper")));
    function all() { boxes.forEach(translate); } all();
    boxes.forEach(function (b) { if (window.MutationObserver) new MutationObserver(function () { translate(b); }).observe(b, { childList: true, subtree: true }); });
    window.addEventListener("ieh:lang", all);
  }
  /* ---- the email sign-up (Squarespace's own Newsletter block, wherever it's placed) ---- */
  function newsletter() {
    if (!document.querySelector(".sqs-block-newsletter,.newsletter-form-wrapper")) return;
    var n = ".sqs-block-newsletter ", css = document.createElement("style");
    css.textContent = n + ".newsletter-form-wrapper{box-sizing:border-box;max-width:1152px;margin:0 auto!important;padding:24px 28px!important;border-radius:18px;background:#E4EFD9!important;color:#0B3D24!important;text-align:left!important}" + n + ".newsletter-form-header-title{margin:0 0 4px!important;color:#0B3D24!important;font:800 28px/1.15 'Schibsted Grotesk',Arial,sans-serif!important;letter-spacing:-.02em!important;text-transform:none!important}" + n + ".newsletter-form-header-description," + n + ".newsletter-form-header-description p{margin:0 0 12px!important;color:#0B3D24!important;font:500 17px/1.45 Figtree,sans-serif!important}" + n + "input.newsletter-form-field-element{box-sizing:border-box;min-height:50px;padding:0 18px!important;border:3px solid #0B3D24!important;border-radius:25px!important;background:#fff!important;color:#0B3D24!important;font:600 16px Figtree,sans-serif!important}" + n + "button.newsletter-form-button{min-height:50px;padding:0 24px!important;border:0!important;border-radius:25px!important;background:#0B3D24!important;color:#FFF9E9!important;font:800 16px Figtree,sans-serif!important;letter-spacing:0!important;text-transform:none!important}" + n + ".newsletter-form-footnote," + n + ".newsletter-form-footnote p{color:#0B3D24!important;font:500 15px/1.4 Figtree,sans-serif!important}@media(max-width:620px){" + n + ".newsletter-form-wrapper{padding:18px!important}" + n + ".newsletter-form-header-title{font-size:23px!important}}";
    var b = "html body .sqs-block-newsletter .newsletter-form-wrapper button.newsletter-form-button";       /* Squarespace's own button style is strict, so ours has to be too */
    css.textContent += b + "," + b + ".sqs-system-button.sqs-button-element--primary{display:inline-flex!important;align-items:center;justify-content:center;min-height:50px;padding:0 26px!important;border:0!important;border-radius:25px!important;background:#0B3D24!important;color:#FFF9E9!important}" + b + " .newsletter-form-button-label{color:#FFF9E9!important;font:800 16px Figtree,sans-serif!important;letter-spacing:0!important}";
    document.head.appendChild(css);
  }
  /* ---- one calm set of colours on every page, the same as the homepage ---- */
  (function () { var css = document.createElement("style"); css.textContent = "html body #page #iew-manual .iwm-head,html body #page #ihh-manual .ihh-head,html body #page #iec-contact .iec-head,html body #page #iea-about .iea-head{border-radius:18px;background-color:#E4EFD9}html body #page #iew-manual .iwm-cat,html body #page #ihh-manual .ihh-deal{color:#0B3D24}html body #page #iew-manual .iwm-chip:hover:not(:disabled):not([aria-pressed=true]),html body #page #ihh-manual .ihh-chip:hover:not(:disabled):not([aria-pressed=true]),html body #page #iec-contact .iec-chip{background:#E4EFD9}html body #page #ihh-manual .ihh-name .ihh-badge{background:#0B3D24;color:#FFF9E9}html body #page #iea-about a.iea-btn{border-color:#0B3D24;background:#0B3D24;color:#FFF9E9}html body #page #iea-about a.iea-btn:hover{border-color:#1C4D33;background:#1C4D33}html body #page #iea-about .iea-person,html body #page #iea-about .iea-person:first-child{border-radius:18px;background:#fff}html body #page .form-wrapper .form-submit-button{border-radius:26px!important;background:#0B3D24!important;color:#FFF9E9!important}"; document.head.appendChild(css); })();
  /* phones get the same see-through logo as computers */
  function logo() {
    var a = document.querySelector(".header-title-logo img"); if (!a || !a.src) return;
    document.querySelectorAll(".header-mobile-logo img").forEach(function (m) { var p = m.closest("picture"); if (p) p.querySelectorAll("source").forEach(function (x) { x.remove(); }); m.removeAttribute("srcset"); m.src = a.src; });
  }
  (function () { var css = document.createElement("style"); css.textContent = "html body #page #iew-manual a.iwm-ev .iwm-name::after,html body #page #ihh-manual a.ihh-ev .ihh-name::after{content:'\\00a0\\2197'}"; document.head.appendChild(css); })();       /* the arrow never drops to a line of its own */
  (function () { var css = document.createElement("style"); css.textContent = "html body #page #ihh-manual .ihh-head{background-image:url(\"data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22240%22 height=%22130%22 viewBox=%220 0 240 130%22%3E%3Cpath d=%22M0 108Q60 78 120 92T240 86V130H0Z%22 fill=%22%232FAE4E%22/%3E%3Cg transform=%22translate%2898 72%29 scale%281.35%29%22%3E%3Cpath d=%22M-14 14v15M-5 16v14M8 16v14M16 14v15%22 stroke=%22%230B3D24%22 stroke-width=%224.5%22 stroke-linecap=%22round%22/%3E%3Cpath d=%22M-22 8a11 11 0 0 1-3-17a11 11 0 0 1 12-12a13 13 0 0 1 20-2a12 12 0 0 1 17 9a11 11 0 0 1 1 18a11 11 0 0 1-15 11a13 13 0 0 1-18 1a11 11 0 0 1-14-8z%22 fill=%22%23FFFFFF%22/%3E%3Cpath d=%22M-12-6q4-5 8 0M3-10q4-5 8 0M-5 6q4-5 8 0%22 fill=%22none%22 stroke=%22%23C9DCCB%22 stroke-width=%222.5%22 stroke-linecap=%22round%22/%3E%3Cpath d=%22M24-14q-9-3-10 5%22 fill=%22none%22 stroke=%22%23FFCB2E%22 stroke-width=%225%22 stroke-linecap=%22round%22/%3E%3Cpath d=%22M20-12q9-6 16 1q4 9 1 15q-6 6-12 1q-6-7-5-17z%22 fill=%22%230B3D24%22/%3E%3Ccircle cx=%2229%22 cy=%22-5%22 r=%222.2%22 fill=%22%23fff%22/%3E%3C/g%3E%3Cpath d=%22M206 104V12%22 stroke=%22%230B3D24%22 stroke-width=%225%22 stroke-linecap=%22round%22/%3E%3Crect x=%22176%22 y=%2216%22 width=%2260%22 height=%2234%22 rx=%226%22 fill=%22%230B3D24%22/%3E%3Crect x=%22180%22 y=%2220%22 width=%2252%22 height=%2226%22 rx=%223%22 fill=%22none%22 stroke=%22%23FFCB2E%22 stroke-width=%221.6%22/%3E%3Cpath d=%22M187 26V40H191.5A3.7 3.7 0 0 0 191.5 32.7H187M191 32.7A3.3 3.3 0 0 0 191 26H187M200 40L205.5 26L211 40M202 35.5H209M217 40V26H221.5A4 4 0 0 1 221.5 34H217M221.5 34L225.5 40%22 fill=%22none%22 stroke=%22%23FFF9E9%22 stroke-width=%222.7%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22/%3E%3Cg transform=%22translate%28158 68%29%22%3E%3Cpath d=%22M17-13L10 30%22 stroke=%22%23E23D28%22 stroke-width=%223.5%22 stroke-linecap=%22round%22/%3E%3Cpath d=%22M0 2H25L22 40H3Z%22 fill=%22%23FFF9E9%22 stroke=%22%230B3D24%22 stroke-width=%223%22 stroke-linejoin=%22round%22/%3E%3Cpath d=%22M2 12H23L21 38H4Z%22 fill=%22%23BFE3EE%22/%3E%3Crect x=%225%22 y=%2213%22 width=%228%22 height=%228%22 rx=%221.5%22 transform=%22rotate%28-10 9 17%29%22 fill=%22%23FFFFFF%22 stroke=%22%230B3D24%22 stroke-width=%221.3%22/%3E%3Crect x=%2213%22 y=%2219%22 width=%228%22 height=%228%22 rx=%221.5%22 transform=%22rotate%2814 17 23%29%22 fill=%22%23FFFFFF%22 stroke=%22%230B3D24%22 stroke-width=%221.3%22/%3E%3Cpath d=%22M8 27v.01M12 32v.01M17 33v.01%22 stroke=%22%23fff%22 stroke-width=%222.6%22 stroke-linecap=%22round%22/%3E%3Ccircle cx=%2225%22 cy=%222%22 r=%228%22 fill=%22%23FFCB2E%22 stroke=%22%230B3D24%22 stroke-width=%222.4%22/%3E%3Cpath d=%22M25-3V7M20.7-.5L29.3 4.5M29.3-.5L20.7 4.5%22 stroke=%22%23FFF9E9%22 stroke-width=%221.5%22/%3E%3C/g%3E%3C/svg%3E\")}#ihh-manual .ihh-tip{margin:0 0 14px;color:#0B3D24;font-size:16px;font-weight:600}#ihh-manual .ihh-deal{display:none!important}"; document.head.appendChild(css); })();       /* a bar sign and a soft-looking drink */
  function start() { logo(); newsletter(); weekly(); happy(); contact(); language(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
