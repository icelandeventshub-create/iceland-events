#!/usr/bin/env python3
"""
Happy hours for the website. Reads happyhour.txt (the list you edit by hand), opens each bar's
own page to check it's still true, and writes docs/happyhour.json.

  Instagram or Facebook page       -> never opened by the robot; listed in the report for you to look at
  time still on the page           -> shown as it is
  page shows one other time        -> the website follows the page
  can't read it, or can't be sure  -> shown as typed, and listed in the report for you to check
  a price is gone from the page    -> the drink stays, the price goes

It never edits happyhour.txt and touches nothing else. Try it without the internet: python fetch_happyhour.py --offline
"""
import json, os, re, sys
from datetime import datetime, timezone
from pathlib import Path

LIST, OUT = Path("happyhour.txt"), Path("docs/happyhour.json")
NAMES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
HAPPY = re.compile(r"happy[\s-]*hours?|happy ?hour|gleðistund|gleðitím|drekkutím|cocktail hour|late[- ]happy|late night offers", re.I)
RANGE = re.compile(r"(?<![\d.,:])(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?\s*(?:-|–|—|\bto\b|\btil\b|\btill\b|\buntil\b|\bog\b|\band\b)\s*(?:kl\.?\s*)?(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?(?![\d%]|[.,:]\d|\s*(?:kr|isk|ára|manns)\b)", re.I)
SOCIAL = re.compile(r"//([\w-]+\.)*(instagram|facebook|fb)\.com", re.I)
PRICE = re.compile(r"\s*(?:from )?(\d{1,2}[.,]\d{3}|\d{3,4}) kr")


def days(text):
    t = text.lower().strip()
    if t.startswith("every"): return list(range(7))
    out = []
    for part in t.split(","):
        a = [NAMES.index(x.strip()[:3]) for x in re.split(r"[-–]", part)]
        d = a[0]; out.append(d)
        while d != a[-1]:
            d = (d + 1) % 7; out.append(d)
    return sorted(set(out))


def read_list(text):
    rows = []
    for n, line in enumerate(text.splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"): continue
        p = [x.strip() for x in line.split("|")]
        try:
            a, b = re.findall(r"\d{1,2}:\d{2}", p[1])
            row = {"days": days(p[0]), "from": a.zfill(5), "to": b.zfill(5), "name": p[2], "town": p[3], "offer": [x.strip() for x in p[4].split(";") if x.strip()], "url": (p[5].split() or [""])[0] if len(p) > 5 else "", "also": p[5].split()[1:] if len(p) > 5 else []}
            if not row["name"]: raise ValueError
            rows.append(row)
        except (ValueError, IndexError):
            print(f"  line {n} isn't written the right way, skipped: {line.strip()}")
    return rows


def visible(html):
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "noscript", "template"]): tag.decompose()
    return re.sub(r"\s+", " ", soup.get_text(" "))


def clock(h, m, half, other):
    h, half = int(h), (half or other or "").lower()[:1]
    if half == "p" and h < 12: h += 12
    if half == "a" and h == 12: h = 0
    return f"{h % 24:02d}:{m or '00'}" if h <= 24 and int(m or 0) < 60 else None


def times_near(text, anchors, reach=160):
    """Every from-to written close to one of the anchors, in order."""
    found = []
    for a in anchors:
        for r in RANGE.finditer(text[max(0, a.start() - reach):a.end() + reach]):
            h1, m1, p1, h2, m2, p2 = r.groups()
            t = (clock(h1, m1, p1, p2 if int(h1) <= int(h2) and int(h2) != 12 else None), clock(h2, m2, p2, None))
            if None not in t and t[0] != t[1] and t not in found: found.append(t)
    return found


def check(rows, page):
    """Compares the list with the pages. `page(url)` gives a page's text, or None."""
    notes = []
    for r in rows:
        r["checked"] = False
        same_bar = [x for x in rows if x["url"] == r["url"]]
        who = f"{r['name']} {r['from']}-{r['to']}"
        if SOCIAL.search(r["url"]): notes.append(f"Look yourself (Instagram and Facebook don't allow robots): {who} {r['url']}"); continue
        text = " ".join(filter(None, [page(u) for u in [r["url"]] + r["also"] if u])) or None
        if not text: notes.append(f"Couldn't open: {who} {r['url']}"); continue
        anchors = list(HAPPY.finditer(text))
        shared = len({x["name"] for x in same_bar}) > 1 or "ferdalag.is" in r["url"] or "visiticeland" in r["url"] or "east.is" in r["url"]      # a page about many places
        if shared and "dubliner" not in r["url"]:
            key = r["name"].split(" & ")[0].lower(); at = [m for m in re.finditer(re.escape(key), text, re.I)]
            near = "" if not at else " ".join(text[m.start():m.start() + 900] for m in at)
            anchors, scope = list(HAPPY.finditer(near)), near
        else: scope = text
        now, close = times_near(scope, anchors), times_near(scope, anchors, 50)
        close = [t for t in close if (int(t[1][:2]) - int(t[0][:2])) % 24 <= 9]      # longer than that is opening hours
        if (r["from"], r["to"]) in now: r["checked"] = True
        elif not shared and len(close) == 1 and len(same_bar) == 1:
            notes.append(f"New hours: {who} is now {close[0][0]}-{close[0][1]} on {r['url']}")
            r["from"], r["to"] = close[0]; r["checked"] = True
        else: notes.append(f"Please check: {who} isn't on {r['url']}" + (f" (it says {', '.join('-'.join(t) for t in now)})" if now else "")); continue
        digits = {re.sub(r"[.,\s]", "", x) for x in re.findall(r"\d{1,2}[.,]\d{3}|\d{3,4}", scope)}
        for i, o in enumerate(r["offer"]):
            p = PRICE.search(o)
            if p and re.sub(r"[.,]", "", p.group(1)) not in digits:
                r["offer"][i] = PRICE.sub("", o); notes.append(f"Price gone: {r['name']}, {o}. Type the new one in happyhour.txt")
    return notes


def online():
    from scrape_events import get
    seen, browser = {}, {}

    def page(url):
        if url in seen: return seen[url]
        html = get(url); text = visible(html) if html else ""
        if html and not HAPPY.search(text):            # some sites only write their text once a browser opens them
            try:
                if not browser:
                    from playwright.sync_api import sync_playwright
                    browser["p"] = sync_playwright().start(); browser["b"] = browser["p"].chromium.launch()
                tab = browser["b"].new_page(); tab.goto(url, timeout=45000); tab.wait_for_timeout(4000); text = visible(tab.content()); tab.close()
            except Exception as e: print(f"  browser couldn't open {url}: {str(e).splitlines()[0]}")
        seen[url] = text or None
        return seen[url]
    return page


def main():
    rows = read_list(LIST.read_text(encoding="utf-8"))
    if not rows: sys.exit("happyhour.txt has no happy hours in it, so nothing was changed.")
    if "--offline" in sys.argv: notes = []; [r.update(checked=False) for r in rows]
    else: notes = check(rows, online())
    for r in rows: r.pop("also")
    OUT.write_text(json.dumps({"updated": datetime.now(timezone.utc).strftime("%Y-%m-%d"), "bars": rows}, ensure_ascii=False, indent=1), encoding="utf-8")
    report = f"{len(rows)} happy hours, {sum(r['checked'] for r in rows)} confirmed on the bars' own pages.\n\n" + "\n".join("- " + n for n in notes)
    print(report)
    if os.environ.get("GITHUB_STEP_SUMMARY"): Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text("## Happy hours\n\n" + report + "\n", encoding="utf-8")


if __name__ == "__main__": main()
