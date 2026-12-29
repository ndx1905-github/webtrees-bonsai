#!/usr/bin/env python3
"""Checks Bonsai on a real webtrees site, once per role. Usage: tests/integration.py DIRECTORY [PORT]"""
import html
import http.cookiejar
import json
import pathlib
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

target = pathlib.Path(sys.argv[1])
port = sys.argv[2] if len(sys.argv) > 2 else "8088"
base = f"http://127.0.0.1:{port}/index.php?route="
password = (target / "password").read_text().strip()
failures = []


def check(name, passed):
    print(("ok    " if passed else "FAIL  ") + name)
    if not passed:
        failures.append(name)


class Browser:
    def __init__(self, user=None):
        jar = urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        self.opener = urllib.request.build_opener(jar)
        self.opener.addheaders = [("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0")]
        self.get("/tree/demo")  # webtrees first sets a cookie, to tell browsers from robots.
        if user:
            _, page, _ = self.get("/login/demo")
            self.request(base + "/login/demo", {"_csrf": self.token(page), "username": user, "password": password, "url": base})

    @staticmethod
    def token(page):
        match = re.search(r'name="_csrf" value="([^"]+)"', page) or re.search(r'name="csrf" content="([^"]+)"', page)
        return html.unescape(match.group(1))

    def request(self, url, data=None):
        body = urllib.parse.urlencode(data).encode() if data else None
        try:
            with self.opener.open(url, body, timeout=30) as response:
                return response.status, response.read().decode("utf-8", "replace"), response.url
        except urllib.error.HTTPError as error:
            return error.code, error.read().decode("utf-8", "replace"), error.url

    def get(self, route):
        return self.request(base + urllib.parse.quote(route, safe=""))

    def person(self, xref):
        return self.get(f"/tree/demo/bonsai/person/{xref}")


server = subprocess.Popen(["php", "-S", f"127.0.0.1:{port}", "-t", str(target / "webtrees")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(40):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=2)
            break
        except OSError:
            time.sleep(0.25)

    visitor = Browser()
    _, page, url = visitor.person("I1")
    check("visitor: sent to the sign-in page", "login" in urllib.parse.unquote(url) and "Bergen" not in page)
    _, page, _ = visitor.get("/tree/demo")
    check("visitor: no Bonsai menu", "menu-bonsai" not in page)

    status, page, _ = Browser("none").person("I1")
    check("signed in without a role: access denied", status == 403 and "Bergen" not in page)

    member = Browser("access")
    _, page, _ = member.get("/tree/demo")
    check("member: Bonsai menu", "menu-bonsai" in page)
    status, page, _ = member.person("I1")
    check("member: page opens", status == 200 and "Nora" in page)
    check("member: story, places, photos, sources", all(text in page for text in ("suitcase full of seeds", "Bergen", "Nora in her garden", "Wedding day", "Parish register")))
    check("member: reliability", "Documented" in page and "To be confirmed" in page and "No source" in page)
    check("member: periods keep both years", "1925–1960" in page)
    check("member: relatives", "Edmund" in page and "Otto" in page and "Iris" in page)
    check("member: confidential event is absent", "Secret mission" not in page and "1931" not in page)
    check("member: family with a confidential member is absent", "Reykjavik" not in page)
    classic = member.get("/tree/demo/individual/I1")[1]
    check("member: confidential person has no link, and a name only if webtrees shows it", "person%2FI3" not in page and ("Hidden" not in page or "Hidden" in classic))
    check("member: HTML in the data is escaped", "<script>alert" not in page and "<img src=x" not in page)
    check("member: no third-party request", not re.findall(r'(?:src|href)="https?://(?!127\.0\.0\.1)', page))
    status, page, _ = member.person("I3")
    check("member: confidential page is denied", status == 403 and "1930" not in page)
    status, _, _ = member.person("I999")
    check("member: unknown person is a 404", status == 404)

    status, page, _ = member.get("/tree/demo/bonsai")
    check("member: tree page opens", status == 200 and 'id="bonsai-tree"' in page)
    data = json.loads(member.get("/tree/demo/bonsai/data")[1])
    people = {person["id"]: person for person in data["people"]}
    check("member: tree data", people["I1"]["birth"] == 1901 and people["I1"]["origin"] == "Norway" and people["I1"]["sex"] == "F" and people["I1"]["photos"] == 1 and "photo" in people["I2"]["missing"])
    names = [[data["people"][i]["id"] for i in family["partners"] + family["children"]] for family in data["families"]]
    check("member: family links", ["I2", "I1", "I4"] in names and ["I5", "I1"] in names)
    check("member: confidential person only has a name in the tree", set(people.get("I3", {})) <= {"id", "name", "first", "private"})
    status, page, _ = member.get("/tree/demo/bonsai/panel/I1")
    check("member: panel", status == 200 and "suitcase" in page and "Secret mission" not in page and "<script>alert" not in page)
    check("member: confidential panel is denied", member.get("/tree/demo/bonsai/panel/I3")[0] == 403)
    check("visitor: no tree data", "Nora" not in visitor.get("/tree/demo/bonsai/data")[1] and "Nora" not in visitor.get("/tree/demo/bonsai/panel/I1")[1])
    check("no role: no tree data", Browser("none").get("/tree/demo/bonsai/data")[0] == 403)

    image = html.unescape(re.search(r'<img src="([^"]+)" width="480"', member.person("I1")[1]).group(1))
    with member.opener.open(image) as response:
        check("member: photo is served", response.headers["Content-Type"].startswith("image/") and len(response.read()) > 1000)

    page = member.person("I1")[1]
    member.request(base + "/tree/demo/bonsai/style", {"_csrf": member.token(page), "style": "museum", "url": base + "/tree/demo/bonsai/person/I1"})
    check("style: saved for this user", 'class="bonsai bonsai-museum"' in member.person("I1")[1])
    member.request(base + "/tree/demo/bonsai/style", {"_csrf": member.token(page), "style": '"><script>', "url": base + "/tree/demo/bonsai/person/I1"})
    check("style: unknown value falls back to the album", 'class="bonsai bonsai-album"' in member.person("I1")[1])
    status, _, url = member.request(base + "/tree/demo/bonsai/style", {"_csrf": member.token(page), "style": "museum", "url": "https://example.org/"})
    check("style: no redirect to another site", "example.org" not in url and status >= 400)

    manager = Browser("admin")
    check("style: does not change for others", 'class="bonsai bonsai-album"' in manager.person("I1")[1])
    page = manager.person("I1")[1]
    check("manager: sees the confidential event and person", "Secret mission" in page and "person%2FI3" in page and "Reykjavik" in page)
finally:
    server.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
