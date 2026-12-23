#!/usr/bin/env python3
"""
Daily check: reads docs/events.json and docs/featured.json and lists anything that looks wrong,
in plain words. It changes nothing on the website. The workflow puts the list in one GitHub issue.

Only the Python standard library is used.   python check_events.py [--no-links]
"""
import json, os, re, subprocess, sys, time, urllib.error, urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.join(HERE, "docs")
UA = "Mozilla/5.0 (compatible; IcelandEventsHub/1.0; +https://www.icelandeventshub.com)"
DAYS, MAX_LINKS = 21, 200                      # how far ahead to look, and how many pages to open
EVENING = {"Music", "Comedy", "Arts & Theatre", "Festivals", "Music & Arts", "Christmas"}
DAYTIME = re.compile(r"ráðstefn|conference|dagurinn|messan|school|workshop|námskeið|yoga|toddler|foreldra|börn|tour|sýning|exhibition", re.I)
# venues the homepage already knows the area of, although the listing leaves it out (HOME_OF in homepage.js)
KNOWN = re.compile(r"sjallinn|akureyr|sviðið|selfoss|hvíta húsið|fantasía|exit nightclub|smáratorg|guðríðarkirkj|reykjav|kópavog|hafnarf|garðab", re.I)


def load(name):
    with open(os.path.join(DOCS, name), encoding="utf-8") as f:
        return json.load(f)


def days_of(e):
    return [d for d in (e.get("dates") or [e.get("start") or ""]) if d]


def nice(d):
    t = d[11:16]
    return datetime.fromisoformat(d[:10]).strftime("%a %-d %b") + (f", {t}" if t and t != "00:00" else "")


def row(e, d, why):
    title = re.sub(r"[\[\]|<>@`*]", " ", e.get("title") or "(no title)").strip()
    url = e.get("url") or ""
    return f"- **{nice(d)}** – " + (f"[{title}]({url})" if url.startswith("http") else title) + (f", {e['venue']}" if e.get("venue") else "") + f". {why}"


def odd_time(e, d):
    """A time that is probably wrong. None if it looks fine."""
    h = int(d[11:13] or 0) if len(d) > 12 else 0
    text = " ".join(str(e.get(k) or "") for k in ("title", "subtitle", "about"))
    said = re.findall(r"\b(\d{1,2})(?:[:.]\d\d)?\s*(?:pm|p\.m\.)", text, re.I)
    if 1 <= h <= 11 and len(said) == 1 and int(said[0]) == h:
        return f"Listed at {d[11:16]}, but its own text says {said[0]} PM. The homepage already shows {h + 12}:{d[14:16]}."
    if 3 <= h < 10 and e.get("category") in EVENING and not DAYTIME.search(text):
        return f"{d[11:16]} is early for this kind of event. Is it really in the morning?"
    return None


def find_problems(events, now, free=()):
    today, end = now.date().isoformat(), (now + timedelta(days=DAYS)).date().isoformat()
    out = {"time": [], "place": [], "free": [], "twice": []}
    seen = {}
    for e in events:
        soon = [d for d in days_of(e) if today <= d[:10] <= end]
        if not soon or e.get("sport"):
            continue
        d = soon[0]
        w = odd_time(e, d)
        if w:
            out["time"].append(row(e, d, w))
        if not (e.get("venue") or "").strip():
            out["place"].append(row(e, d, "No venue, so people won't know where to go."))
        elif not e.get("region") and not KNOWN.search((e.get("venue") or "") + " " + (e.get("title") or "")):
            out["place"].append(row(e, d, "No area, so it's missing from the town filters."))
        if e.get("id") in free and "tix.is" in (e.get("url") or "") and not re.search(r"free|frítt|ókeypis|aðgangur er opinn", str(e.get("about")), re.I):
            out["free"].append(row(e, d, "Marked free, but it is sold through Tix and its text never says free."))
        key = (re.sub(r"\W+", "", (e.get("title") or "").lower()), d[:16])
        if key[0] and key in seen and seen[key].get("url") != e.get("url") and (seen[key].get("venue") or "")[:5].lower() == (e.get("venue") or "")[:5].lower():
            out["twice"].append(row(e, d, f"Also listed by {seen[key].get('source')}. Is it on the site twice?"))
        seen.setdefault(key, e)
    return out


def yesterday():
    """The list as it was about a day ago, from the project's own history."""
    try:
        old = subprocess.run(["git", "log", "-1", "--before=20 hours ago", "--format=%H", "--", "docs/events.json"], cwd=HERE, capture_output=True, text=True, check=True).stdout.strip()
        return json.loads(subprocess.run(["git", "show", old + ":docs/events.json"], cwd=HERE, capture_output=True, text=True, check=True).stdout)["events"] if old else []
    except Exception:
        return []


def lost_sources(events, before):
    a, b, out = Counter(e.get("source") for e in before), Counter(e.get("source") for e in events), []
    for s, n in a.items():
        if n >= 6 and b[s] < n * .4:
            out.append(f"- **{s}**: {n} events a day ago, {b[s]} now. Their website may have changed.")
    return out


def dead_links(events, now):
    today, end, todo = now.date().isoformat(), (now + timedelta(days=DAYS)).date().isoformat(), {}
    for e in sorted(events, key=lambda e: e.get("start") or ""):
        soon = [d for d in days_of(e) if today <= d[:10] <= end]
        u = (e.get("url") or "").split("#")[0]
        if soon and not e.get("sport") and u.startswith("http"):
            todo.setdefault(u, (e, soon[0]))
    hosts = {}
    for u in list(todo)[:MAX_LINKS]:
        hosts.setdefault(urlsplit(u).netloc, []).append(u)

    def visit(urls):                           # one page at a time per website
        bad = []
        for u in urls:
            for again in (True, False):
                try:
                    urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": UA}), timeout=20).close()
                except urllib.error.HTTPError as x:
                    if x.code in (404, 410):   # anything else (busy, blocked) isn't proof that the page is gone
                        if again:
                            time.sleep(3)
                            continue
                        bad.append(u)
                except Exception:
                    pass
                break
            time.sleep(.7)
        return bad
    with ThreadPoolExecutor(8) as pool:
        bad = [u for l in pool.map(visit, hosts.values()) for u in l]
    return [row(*todo[u], "The link leads to a page that no longer exists. Cancelled or moved?") for u in bad]


def picks_left(picks, events, now):
    by_url, left = {e.get("url"): e for e in events}, 0
    for p in picks:
        try:
            alive = datetime.fromisoformat(p["start"].replace("Z", "+00:00")) > now
        except Exception:
            alive = not p.get("start") and bool(p.get("date"))
        e = by_url.get(p.get("link"))
        left += bool(alive or e and any(d[:10] >= now.date().isoformat() for d in days_of(e)))
    return left


def report(now, links=True):
    data, picks = load("events.json"), load("featured.json").get("items", [])
    ev = data["events"]
    try:
        free = set(load("live.json").get("free", []))
    except Exception:
        free = set()
    p = find_problems(ev, now, free)
    parts = []
    def add(head, lines, tip, most=15):
        if lines:
            more = [f"- …and {len(lines) - most} more"] if len(lines) > most else []
            parts.append("\n".join([f"### {head}", *lines[:most], *more] + (["", f"_{tip}_"] if tip else [])))
    try:
        age = (now - datetime.fromisoformat(data["generated_at"])).total_seconds() / 3600
        if age > 30:
            add("The event list hasn't updated", [f"- The last update was {age / 24:.0f} day(s) ago."], "Open the Actions tab, choose 'Update Iceland events' and press Run workflow.")
    except Exception:
        pass
    add("A whole source has gone quiet", lost_sources(ev, yesterday()), "Tell Claude which one, so the script can be mended.")
    if links:
        add("Pages that are gone", dead_links(ev, now), "Usually cancelled or moved. It drops off the site when the source removes it.")
    add("Times that look wrong", p["time"], "Open the event's page to see the right time.")
    add("Missing a place", p["place"], "Open the event's page to see where it is.", 5)
    add("Is it really free?", p["free"], "Open the event's page to see if it costs anything.")
    add("Possibly listed twice", p["twice"], "")
    n = picks_left(picks, ev, now)
    if n < 3:
        add("Time for new picks", [f"- Only {n} of your picks {'is' if n == 1 else 'are'} still to come."], "Open featured.txt and add this week's picks.")
    return "\n\n".join(parts)


if __name__ == "__main__":
    text = report(datetime.now(timezone.utc), "--no-links" not in sys.argv)
    print(text or "Nothing looks wrong today.")
    with open(os.path.join(HERE, "check-report.md"), "w", encoding="utf-8") as f:
        f.write(text)
