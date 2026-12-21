#!/usr/bin/env python3
"""
Weather for the site, from Veðurstofa Íslands (vedur.is).

Reads the station forecasts ("staðaspár") for towns around Iceland from vedur.is's XML
service, and its northern lights forecast (activity 0-9 per evening, with the hours of
darkness), and writes them to docs/weather.json. It also works out which town's forecast fits
each event in docs/events.json (from the venue or town in the listing, otherwise the event's
area), so the site can show the weather next to every event.

Only the Python standard library is used, so nothing needs installing.
Runs every 3 hours via .github/workflows/update-weather.yml (vedur.is updates its forecasts
a few times a day; asking more often would only add load to their service).

Run locally:   python fetch_weather.py
"""
import json
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

OUT = Path("docs/weather.json")
EVENTS = Path("docs/events.json")
XML_URL = "https://xmlweather.vedur.is/?op_w=xml&type=forec&lang=en&view=xml&params=F;D;T;W;N&ids={ids}"
AURORA_URL = "https://xmlweather.vedur.is/aurora?op=xml&lang=en&type=index"   # northern lights forecast
USER_AGENT = "IcelandEventsHub/1.0 (+https://www.icelandeventshub.com)"
BATCH = 8                  # stations per request
PAUSE = 2                  # seconds between requests (be polite)

# Towns: name, word stems found in a venue or title (lower case; stems because Icelandic
# endings change: Ísafjörður / Ísafirði), and vedur.is station numbers to try in order
# (the first one that has a forecast is used). Specific places come before general ones.
# Station numbers are listed at https://www.vedur.is/vedur/stodvar
TOWNS = [
    ("Grindavík",           ["grindav"], [1361, 990]),
    ("Keflavík",            ["keflav", "njarðv", "reykjanesb", "sandgerð", "suðurnesjab", "hljómahöll", "duus", "vogum"], [990]),
    ("Kópavogur",           ["kópavog", "salurinn", "gerðarsafn", "smárabí"], [1472, 1]),
    ("Garðabær",            ["garðab", "hafnarfj", "hafnarfirð", "álftanes", "hafnarborg", "bæjarbí"], [1474, 1]),
    ("Þingvellir",          ["þingvell"], [1596]),
    ("Stykkishólmur",       ["stykkish", "búðardal"], [178]),
    ("Ólafsvík",            ["ólafsvík", "snæfellsb", "hellissand", "snæfellsnes"], [1924, 178]),
    ("Grundarfjörður",      ["grundarfj", "grundarfirð"], [1938, 178]),
    ("Bolungarvík",         ["bolungarv"], [2738, 2642, 2644]),
    ("Ísafjörður",          ["ísafj", "ísafirð", "edinborgarhús", "flateyr", "þingeyr", "suðureyr", "súðav"], [2642, 2644]),
    ("Patreksfjörður",      ["patreksfj", "patreksfirð", "tálknafj", "tálknafirð", "bíldudal"], [2319]),
    ("Hólmavík",            ["hólmav", "strandir"], [2481]),
    ("Siglufjörður",        ["siglufj", "siglufirð"], [3752]),
    ("Ólafsfjörður",        ["ólafsfj", "ólafsfirð", "dalvík"], [3658]),
    ("Húsavík",             ["húsav"], [3696]),
    ("Mývatn",              ["mývatn", "jarðböð", "dimmubor", "reykjahlíð"], [4300]),
    ("Sauðárkrókur",        ["sauðárkr", "skagafj", "skagafirð", "varmahl"], [3433]),
    ("Blönduós",            ["blönduós", "skagastr", "hvammstang"], [3317]),
    ("Akureyri",            ["akureyr", "menningarhúsið hof", "græni hatt", "hrísey", "eyjafj", "eyjafirð", "freyvang", "grenivík"], [3471, 422]),
    ("Seyðisfjörður",       ["seyðisfj", "seyðisfirð", "skaftfell"], [4182]),
    ("Neskaupstaður",       ["neskaupst", "norðfj", "norðfirð"], [5990]),
    ("Eskifjörður",         ["eskifj", "eskifirð", "reyðarfj", "reyðarfirð", "fáskrúðsfj", "fáskrúðsfirð"], [5981]),
    ("Egilsstaðir",         ["egilsst", "fellabæ", "hallormsst"], [571]),
    ("Höfn",                ["höfn í", "hornafj", "hornafirð"], [5544]),
    ("Kirkjubæjarklaustur", ["kirkjubæjarkl"], [6272]),
    ("Vestmannaeyjar",      ["vestmannaey", "heimaey"], [6015, 6017]),
    ("Hella",               ["hella", "hellu", "hvolsv", "rangárþing"], [6315]),
    ("Selfoss",             ["selfoss", "árborg", "eyrarbakk", "stokkseyr", "hveragerð", "þorláksh", "flúð"], [6300]),
    ("Reykjavík",           ["reykjav"], [1]),
]
# Events with no town in their listing: the town for their area
REGION_TOWN = {"Reykjavík area": "Reykjavík", "Reykjanes": "Keflavík", "West & Westfjords": "Stykkishólmur",
               "North": "Akureyri", "East": "Egilsstaðir", "South": "Selfoss"}
# Towns offered in the header's weather card, in this order (only those with a forecast)
PICKER = ["Reykjavík", "Keflavík", "Akureyri", "Ísafjörður", "Egilsstaðir", "Selfoss", "Vestmannaeyjar", "Höfn"]


def kind(text):
    """vedur.is's words ('Light sleet', 'Partly cloudy'…) -> one of the site's weather icons."""
    w = (text or "").lower()
    for k, words in (("thunder", ["thunder"]), ("sleet", ["sleet"]), ("snow", ["snow", "drift", "blizzard"]),
                     ("rain", ["rain", "drizzle", "shower"]), ("fog", ["fog", "mist", "haze", "dust", "sand"]),
                     ("partly", ["partly"]), ("clear", ["clear", "fair"]), ("cloud", ["cloud", "overcast"])):
        if any(x in w for x in words):
            return k
    return "cloud"


def number(el, tag):
    v = "".join(ch for ch in (el.findtext(tag) or "") if ch.isdigit() or ch in "-.,")
    try:
        return round(float(v.replace(",", ".")))
    except ValueError:
        return None


def fetch(ids):
    """Station number -> {"name", "f": [[time, temperature, wind m/s, kind, cloud %], ...]} for those with a forecast.
    Cloud cover is None when vedur.is doesn't give it; the site then judges it from the weather words."""
    found = {}
    for i in range(0, len(ids), BATCH):
        part = ids[i:i + BATCH]
        url = XML_URL.format(ids=";".join(str(x) for x in part))
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=40) as r:
                root = ET.fromstring(r.read())
        except Exception as e:
            print(f"  failed: stations {part} ({e})")
            continue
        for st in root.iter("station"):
            sid = (st.get("id") or "").strip()
            rows = []
            for f in st.iter("forecast"):
                t = (f.findtext("ftime") or "").strip()
                temp, wind = number(f, "T"), number(f, "F")
                if len(t) >= 16 and temp is not None:
                    rows.append([t[:10] + "T" + t[11:16], temp, wind if wind is not None else 0, kind(f.findtext("W")), number(f, "N")])
            if st.get("valid", "1").strip() == "1" and rows:
                found[sid] = {"name": (st.findtext("name") or "").strip(), "f": rows}
        time.sleep(PAUSE)
    return found


def aurora():
    """The northern lights forecast: [{date, activity 0-9, darkness, dawn, moon}] for the coming evenings."""
    try:
        req = urllib.request.Request(AURORA_URL, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=40) as r:
            root = ET.fromstring(r.read())
    except Exception as e:
        print(f"  northern lights forecast failed ({e})")
        return []
    nights = []
    for n in root.iter("night_data"):
        d = (n.findtext("evening_date") or "").strip()
        if len(d) == 8:                                   # older format: 26-12-21
            d = "20" + d
        try:
            act = int((n.findtext("activity_forecast") or "").strip())
        except ValueError:
            continue
        sun = n.find("sun")
        moon = n.find("moon")
        nights.append({"date": d[:10], "activity": act,
                       "darkness": ((sun.findtext("darkness") if sun is not None else "") or "").strip()[:5],
                       "dawn": ((sun.findtext("dawn") if sun is not None else "") or "").strip()[:5],
                       "moon": (moon.findtext("age") if moon is not None else "") or ""})
    print(f"vedur.is: northern lights forecast for {len(nights)} evenings")
    return nights


def main():
    ids = []
    for _, _, nums in TOWNS:
        for n in nums:
            if n not in ids:
                ids.append(n)
    stations = fetch(ids)
    print(f"vedur.is: forecasts for {len(stations)} of {len(ids)} stations")
    if not stations:
        print("No forecasts this time; keeping the previous weather.json.")
        return 0

    # each town -> the first of its stations that has a forecast
    town_station, named = {}, {}
    for name, _, nums in TOWNS:
        sid = next((str(n) for n in nums if str(n) in stations), None)
        if sid:
            town_station[name] = sid
            rank = [str(n) for n in nums].index(sid)          # 0 = the town's own station
            if sid not in named or rank < named[sid][0]:
                named[sid] = (rank, name)
        else:
            print(f"  no forecast for {name} (stations {nums}); its events use their area's town")
    for sid, (_, name) in named.items():
        stations[sid]["name"] = name                          # show the town's name, not the weather station's
    default = town_station.get("Reykjavík") or next(iter(stations))
    regions = {r: town_station.get(t, default) for r, t in REGION_TOWN.items()}

    # each event -> its town's station, when the listing names a town that isn't its area's usual one
    event_station = {}
    try:
        events = json.loads(EVENTS.read_text(encoding="utf-8")).get("events", [])
    except Exception:
        events = []
    for e in events:
        text = " ".join(str(e.get(k) or "") for k in ("venue", "title", "subtitle")).lower()
        for name, words, _ in TOWNS:
            if name in town_station and any(w in text for w in words):
                sid = town_station[name]
                if sid != regions.get(e.get("region"), default):
                    event_station[e["id"]] = sid
                break

    keep = set(town_station.values())
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "Veðurstofa Íslands (vedur.is)",
        "stations": {k: v for k, v in stations.items() if k in keep},
        "default": default,
        "regions": regions,
        "picker": [[town_station[t], t] for t in PICKER if t in town_station],
        "events": event_station,
        "aurora": aurora(),
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT}: {len(keep)} towns, {len(event_station)} events matched to their own town")
    return 0


if __name__ == "__main__":
    sys.exit(main())
