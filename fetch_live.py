#!/usr/bin/env python3
"""
The things on the homepage that change during the day. Runs every two hours and
writes docs/live.json, which the website reads next to docs/events.json:

  tickets  "Sold out" / "Few left" for shows on Tix.is
  free     events whose own listing says that admission is free
  main     the main event of each day, for the line under the heading

It only READS docs/events.json and docs/featured.json. The daily events update is
not changed by it, and deleting this file and its workflow removes it completely.

How to read docs/live.json on the website:
  tickets["tix-21580"].times["2026-12-22T19:00"]  -> "sold" or "few" for that performance
  tickets["tix-21580"].days["2026-12-22"]         -> the same for the whole day: "sold" only
                                                     when every performance that day is sold out
  free                                            -> list of event ids
  main["2026-12-22"]                              -> title, venue, start, url (missing on quiet days)
Anything that isn't listed simply gets no sticker.
"""
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from bs4 import BeautifulSoup

# Reused from the daily update, so the good manners (robots.txt, one request a
# second) and the list of blocked performers are always the same in both.
from scrape_events import BLOCKED_PEOPLE, SPORTS, get

# ----------------------------------------------------------------- settings
EVENTS_FILE = Path("docs/events.json")
FEATURED_FILE = Path("docs/featured.json")
OUTPUT_FILE = Path("docs/live.json")
TICKET_DAYS = 14          # check tickets for shows in the next two weeks (and your picks)
MAIN_DAYS = 7             # choose main events this many days ahead
MAIN_MIN_POINTS = 30      # quieter days (Christmas Eve, say) get no main event, just the number of events
KEEP_HOURS = 24           # if a Tix page can't be read, keep its last known stickers this long

# The labels Tix shows on a performance. Anything else means tickets are available.
LABELS = {"sold out": "sold", "uppselt": "sold", "few left": "few", "örfá sæti": "few", "fáir miðar": "few"}

# Bigger houses, used to choose the main event of the day.
BIG_VENUES = re.compile(
    r"harpa|eldborg|háskólabíó|borgarleikhús|þjóðleikhús|laugardalshöll|hof\b|gamla bíó"
    r"|egilshöll|kórinn|hlíðarendi|city theatre|national theatre", re.I)

# Admission is free only when the listing says so. A price of 0 is NOT enough: Tix
# gives 0 for shows whose price is just missing (Improv Ísland, for example).
FREE_WORDS = re.compile(
    r"(?:admission|entry|entrance)(?:\s+is)?\s*[:–-]?\s*free\b"
    r"|\bfree\s+(?:admission|entry|entrance)\b"
    r"|\bfree of charge\b"
    r"|\bókeypis\s+(?:aðgangur|inn)\b"
    r"|\baðgangur(?:\s+er)?\s*:?\s*(?:ókeypis|frír)\b"
    r"|\bfrír\s+aðgangur\b|\bfrítt\s+inn\b"
    r"|\benginn aðgangseyrir\b", re.I)
# ...but not when it is only free for some people ("free admission for children under 12").
ONLY_SOME = re.compile(
    r"^\W{0,3}(?:(?:for|to|fyrir)\s+(?!all\b|everyone|alla\b|öll\b)\S+|with\b|með\b|under\b|undir\b|ef\b|if\b)", re.I)

MONTHS = {m: i for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], 1)}


# ----------------------------------------------------------------- helpers
def load(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def minute(value):
    """'2026-12-22T19:00:00+00:00' -> '2026-12-22T19:00' (Iceland is on UTC all year)."""
    return str(value or "")[:16]


def tix_number(url):
    m = re.search(r"tix\.is/.*?/event/(\d+)", url or "")
    return m.group(1) if m else None


# ----------------------------------------------------------------- tickets
def read_performances(html, now):
    """Every performance on a Tix event page: [(start, status, hall)].

    Each performance is one link to .../tickets/<event>/<performance>/ that holds its
    month, day, time and label. Most have no year, but they are listed in date order,
    so each one is the first such date on or after the one before it.
    """
    found = []
    earliest = (now - timedelta(days=1)).date()
    for a in BeautifulSoup(html, "html.parser").find_all("a", href=re.compile(r"/tickets/\d+/\d+")):
        parts = [t.strip() for t in a.stripped_strings]
        month = next((MONTHS[p] for p in parts if p in MONTHS), None)
        day = next((int(p) for p in parts if re.fullmatch(r"\d{1,2}", p)), None)
        clock = next((m for m in (re.fullmatch(r"(\d{1,2}):(\d{2})\s*([AP]M)", p) for p in parts) if m), None)
        if not (month and day and clock):
            continue
        hour = int(clock.group(1)) % 12 + (12 if clock.group(3) == "PM" else 0)
        start = None
        for year in (earliest.year, earliest.year + 1):
            try:
                d = datetime(year, month, day, hour, int(clock.group(2)), tzinfo=timezone.utc)
            except ValueError:                 # 29 February in an ordinary year
                continue
            if d.date() >= earliest:
                start = d
                break
        if not start:
            continue
        earliest = start.date()
        status = next((LABELS[p.lower()] for p in parts if p.lower() in LABELS), "open")
        found.append((start, status, " ".join(parts[-2:])))
    return found


def day_status(statuses):
    """One sticker for a whole day: sold out only when every performance is."""
    left = [s for s in statuses if s != "sold"]
    if not left:
        return "sold"
    return "few" if all(s == "few" for s in left) else None


def read_tickets(events, picks, previous, now):
    """Read the Tix pages. Returns (stickers per event, performances per event)."""
    until = minute((now + timedelta(days=TICKET_DAYS)).isoformat())
    today = now.date().isoformat()
    urls = {}
    for e in events:
        number = tix_number(e.get("url"))
        starts = [minute(d) for d in [e.get("start")] + (e.get("dates") or [])]
        if number and any(today <= s <= until for s in starts):
            urls[number] = e["url"]
    for item in picks:                          # your picks, however far ahead they are
        number = tix_number(item.get("link"))
        if number and minute(item.get("start")) >= today:
            urls.setdefault(number, item["link"])

    tickets, performances, failed = {}, {}, 0
    for number, url in urls.items():
        key = f"tix-{number}"
        old = previous.get(key) or {}
        html = get(url)
        found = read_performances(html, now) if html else []
        if not found:
            failed += 1
            if old.get("checked", "") >= minute((now - timedelta(hours=KEEP_HOURS)).isoformat()):
                tickets[key] = old              # page down just now: keep what we knew
            continue
        performances[key] = found
        times = {}
        for start, status, _ in found:          # two halls at the same time: the better one counts
            t = minute(start.isoformat())
            rank = ["open", "few", "sold"].index
            times[t] = min(times.get(t, status), status, key=rank)
        for t, status in (old.get("times") or {}).items():
            if today <= t < minute(now.isoformat()) and t not in times:
                times[t] = status               # Tix removes shows once they start; keep today's sticker
        days = {}
        for t, status in times.items():
            days.setdefault(t[:10], []).append(status)
        days = {d: day_status(s) for d, s in days.items()}
        stickers = {
            "checked": minute(now.isoformat()),
            "days": {d: s for d, s in sorted(days.items()) if s},
            "times": {t: s for t, s in sorted(times.items()) if s != "open"},
        }
        if stickers["times"]:
            tickets[key] = stickers
    print(f"Tickets: read {len(performances)} of {len(urls)} Tix pages; {len(tickets)} events have a sticker")
    return tickets, performances, len(urls), failed


# ----------------------------------------------------------------- free events
def is_free(e):
    if e.get("source") == "Nordic House" and e.get("price_from") == 0:
        return True                             # the daily update sets 0 only when the page says "ókeypis"
    if (e.get("price_from") or 0) > 0:
        return False
    text = " ".join(str(e.get(k) or "") for k in ("title", "subtitle", "about"))
    return any(not ONLY_SOME.match(text[m.end():]) for m in FREE_WORDS.finditer(text))


# ----------------------------------------------------------------- main event of the day
def occurrences(e, performances, tickets):
    """[(start, status, hall)] of an event, with ticket status where we know it."""
    if e["id"] in performances:
        return [(minute(s.isoformat()), status, hall) for s, status, hall in performances[e["id"]]]
    starts = {minute(d) for d in [e.get("start")] + (e.get("dates") or []) if d}
    known = (tickets.get(e["id"]) or {}).get("times") or {}     # last known labels, if the page was down
    return [(s, known.get(s, "open"), "") for s in sorted(starts)]


def score(e, start, status, hall, shows):
    """How much an event looks like the main event of the day. Change the numbers to taste."""
    points = 0
    points += 40 if e.get("source") == "Tix.is" else 0
    points += 25 if BIG_VENUES.search(f"{e.get('venue') or ''} {hall}") else 0
    points += min(e.get("price_from") or 0, 12000) / 12000 * 25
    points += 20 if shows <= 2 else 10 if shows <= 5 else 0          # one night only beats a long run
    points += 10 if start[11:] >= "19:00" else 0
    points += 10 if e.get("region") == "Reykjavík area" else 0
    points += 10 if e.get("category") in ("Music", "Comedy", "Arts & Theatre", "Festivals") else 0
    points -= 25 if status == "few" else 0                           # people should still be able to go
    return points


def main_events(events, performances, tickets, now):
    chosen = {}
    for ahead in range(MAIN_DAYS):
        day = (now + timedelta(days=ahead)).date().isoformat()
        options = []
        for e in events:
            text = " ".join(str(e.get(k) or "") for k in ("title", "subtitle", "venue", "about"))
            if e.get("category") in SPORTS or e.get("sport") or BLOCKED_PEOPLE.search(text):
                continue
            shows = occurrences(e, performances, tickets)
            for start, status, hall in shows:
                if start[:10] == day and start[11:] >= "12:00" and status != "sold":
                    options.append((score(e, start, status, hall, len(shows)), start, e))
        evening = [o for o in options if o[1][11:] >= "17:00"]
        if not (evening or options):
            continue
        points, start, e = max(evening or options, key=lambda o: (o[0], o[1], o[2]["id"]))
        if points < MAIN_MIN_POINTS:
            print(f"Main event {day}: none (nothing big enough)")
            continue
        chosen[day] = {"id": e["id"], "title": e["title"], "venue": e.get("venue") or "",
                       "start": start, "url": e.get("url") or ""}
        print(f"Main event {day}: {e['title']} ({start[11:]}, {points:.0f} points)")
    return chosen


# ----------------------------------------------------------------- run
def main(now=None):
    now = now or datetime.now(timezone.utc)
    events = load(EVENTS_FILE).get("events") or []
    if not events:
        print("No events in docs/events.json; leaving live.json untouched.")
        sys.exit(1)
    previous = load(OUTPUT_FILE)
    picks = load(FEATURED_FILE).get("items") or []

    tickets, performances, wanted, failed = read_tickets(events, picks, previous.get("tickets") or {}, now)
    if wanted >= 5 and failed == wanted:
        print("WARNING: no Tix page could be read. Tix may have changed its pages; "
              "read_performances() needs a look.")
    free = [e["id"] for e in events if is_free(e)]
    print(f"Free: {len(free)} events say that admission is free")

    OUTPUT_FILE.write_text(json.dumps({
        "updated": now.replace(microsecond=0).isoformat(),
        "main": main_events(events, performances, tickets, now),
        "free": free,
        "tickets": tickets,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Wrote {OUTPUT_FILE}")


if __name__ == "__main__":
    main()
