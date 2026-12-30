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

    def get(self, route, **values):
        return self.request(base + urllib.parse.quote(route, safe="") + "".join(f"&{name}={urllib.parse.quote(value)}" for name, value in values.items()))

    def post(self, route, values, file=None):
        """Sends a form like the pages do. The file is a (name, contents) pair."""
        fields = {"_csrf": self.token(self.get("/tree/demo")[1]), **values}
        parts = [f'--limit\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode() for name, value in fields.items()]
        if file:
            parts.append(f'--limit\r\nContent-Disposition: form-data; name="file"; filename="{file[0]}"\r\nContent-Type: image/jpeg\r\n\r\n'.encode() + file[1] + b"\r\n")
        request = urllib.request.Request(base + urllib.parse.quote(route, safe=""), b"".join(parts) + b"--limit--\r\n", {"Content-Type": "multipart/form-data; boundary=limit"})
        status, page, _ = self.request(request)
        try:
            return status, json.loads(page)
        except ValueError:
            return status, {}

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
    check("member: tree data", people["I1"]["birth"] == 1901 and people["I1"]["surname"] == "Applegate" and people["I1"]["married"] == "Lindqvist" and "married" not in people["I2"] and people["I1"]["sex"] == "F" and people["I1"]["photos"] == 1 and "photo" in people["I2"]["missing"])
    names = [[data["people"][i]["id"] for i in family["partners"] + family["children"]] for family in data["families"]]
    families = [family for family in json.loads(member.get("/tree/demo/bonsai/data")[1])["families"] if "how" in family]
    unions = [family for family in families if "start" in family]
    check("member: years of the marriages", [(union["start"], union["end"], union["how"], union["married"]) for union in unions][:1] == [(1926, 1970, "death", True)] and any(union["how"] == "before" and union["end"] == 1920 for union in families))
    check("member: marriages on the page and in the panel", all("married in 1926, until a death in 1970 · " in browser for browser in (member.person("I1")[1], member.get("/tree/demo/bonsai/panel/I1")[1])))
    check("member: family links", ["I2", "I1", "I4"] in names and ["I5", "I1"] in names)
    check("member: confidential person only has a name in the tree", set(people.get("I3", {})) <= {"id", "name", "first", "private"})
    status, page, _ = member.get("/tree/demo/bonsai/panel/I1")
    check("member: panel", status == 200 and "suitcase" in page and "Secret mission" not in page and "<script>alert" not in page)
    check("member: confidential panel is denied", member.get("/tree/demo/bonsai/panel/I3")[0] == 403)
    check("visitor: no tree data", "Nora" not in visitor.get("/tree/demo/bonsai/data")[1] and "Nora" not in visitor.get("/tree/demo/bonsai/panel/I1")[1])
    check("no role: no tree data", Browser("none").get("/tree/demo/bonsai/data")[0] == 403)

    image = html.unescape(re.search(r'<img src="([^"]+)" style="object-position', member.person("I1")[1]).group(1))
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

    # Photos. These checks write in the disposable site.
    image = (target / "webtrees/data/media/nora.jpg").read_bytes()
    other = image + b"another file"
    change = lambda browser, xref, **values: browser.post(f"/tree/demo/bonsai/photo/{xref}", values)
    editor = Browser("edit")
    status, page, _ = member.get("/tree/demo/bonsai/photos")
    check("photos: a member sees them, without import", status == 200 and "Wedding day" in page and "bonsai-files" not in page and "bonsai-together" not in page)
    status, page, _ = member.get("/tree/demo/bonsai/photo/M1")
    check("photo: a member sees it, without forms", status == 200 and "Nora in her garden" in page and "bonsai-details" not in page)
    check("photos: a visitor sees nothing", "Wedding" not in visitor.get("/tree/demo/bonsai/photos")[1] and "Nora" not in visitor.get("/tree/demo/bonsai/photo/M1")[1])
    check("photo: a member changes nothing", "faces" not in change(member, "M1", action="details", title="Hacked")[1] and "Hacked" not in manager.get("/tree/demo/bonsai/photos")[1])
    check("photo: a member imports nothing", "xref" not in member.post("/tree/demo/bonsai/photos", {}, ("x.jpg", other))[1])
    manager.request(base + "/tree/demo/bonsai/photo/M1", {"_csrf": "wrong", "action": "details", "title": "Hacked"})
    check("photo: no change without the token", "Hacked" not in manager.get("/tree/demo/bonsai/photo/M1")[1])

    check("import: an identical photo is found", manager.post("/tree/demo/bonsai/photos", {}, ("copy.jpg", image))[1].get("xref") == "M1")
    check("import: a disguised script is refused", manager.post("/tree/demo/bonsai/photos", {}, ("x.php", b"<?php echo 1;"))[0] == 422)
    status, answer = manager.post("/tree/demo/bonsai/photos", {}, ("../../evil name.php", other))
    photo = answer.get("xref", "")
    stored = sorted(path.name for path in (target / "webtrees/data/media/photos").glob("*"))
    check("import: stored under a safe name", status == 200 and photo != "" and "evil-name.jpg" in stored and not list((target / "webtrees").rglob("evil*.php")))
    check("import: the back joins the photo", manager.post("/tree/demo/bonsai/photos", {"front": photo}, ("back.jpg", image))[1].get("xref") == photo)
    check("import: only one back", manager.post("/tree/demo/bonsai/photos", {"front": photo}, ("back.jpg", image))[0] == 422)

    faces = change(manager, photo, action="face", box="10.00 20.00 12.00 16.00")[1]["faces"]
    check("face: kept without a name", len(faces) == 1 and faces[0]["name"] == "" and faces[0]["box"] == [10, 20, 12, 16])
    answer = change(manager, photo, action="face", old=faces[0]["id"], person="I4", box="10.00 20.00 12.00 16.00")[1]
    check("face: then named", [face["id"] for face in answer["faces"]] == ["I4"] and answer["faces"][0]["box"] == [10, 20, 12, 16])
    check("face: the photo is on the page of the person", f"photo%2F{photo}" in manager.person("I4")[1])
    check("face: the portrait is centered on it", 'bonsai-crop' in manager.person("I4")[1])
    check("face: moved", change(manager, photo, action="face", old="I4", person="I4", box="30.00 20.00 12.00 16.00")[1]["faces"][0]["box"][0] == 30)
    check("face: a frame outside the image is refused", change(manager, photo, action="face", person="I2", box="95.00 20.00 12.00 16.00")[0] == 400)
    answer = change(manager, photo, action="face", old="I4", person="I2", box="30.00 20.00 12.00 16.00")[1]
    check("face: another name replaces the first", [face["id"] for face in answer["faces"]] == ["I2"] and f"photo%2F{photo}" not in manager.person("I4")[1])
    check("face: an existing link keeps its place", [face["id"] for face in change(manager, "M1", action="face", old="", person="I1", box="35.00 20.00 25.00 32.00")[1]["faces"]] == ["I1"])

    text = "Otto <script>alert(3)</script>\nDublin 1926"
    check("back: text", change(manager, photo, action="transcript", transcript=text)[1]["transcript"] == text)
    check("details: a wrong date is refused", change(manager, photo, action="details", date="someday")[0] == 400)
    answer = change(manager, photo, action="details", date="JUN 1926", title='A "title" <b>', place="Dublin,Ireland")
    check("details: saved", answer[0] == 200)
    status, page, _ = member.get(f"/tree/demo/bonsai/photo/{photo}")
    check("details: a member reads them, escaped", status == 200 and "Dublin" in page and "1926" in page and "&lt;b&gt;" in page and "<script>alert" not in page and "Otto &lt;script" in page)
    change(manager, photo, action="details", place="Porto, Portugal")
    page = manager.get(f"/tree/demo/bonsai/photo/{photo}")[1]
    check("details: only the fields that are sent change", "Porto" in page and "&lt;b&gt;" in page and 'value="1926"' in page)
    events = change(manager, photo, action="transcript", transcript=text)[1]["events"]
    marriage = next(event for event in events if "Dublin" in event["place"])
    events = change(manager, photo, action="event", event=marriage["id"], linked="1")[1]["events"]
    linked = [event for event in events if event["linked"]]
    check("event: attached", len(linked) == 1 and "Dublin" in linked[0]["place"])
    check("event: the first photo of the event remains", "Wedding day" in manager.person("I1")[1])
    events = change(manager, photo, action="event", event=linked[0]["id"], linked="0")[1]["events"]
    check("event: detached", not [event for event in events if event["linked"]])
    check("event: a confidential person is not reachable for an editor", change(editor, photo, action="face", person="I3")[0] in (403, 404) or "person%2FI3" in editor.person("I1")[1])

    # Names of the photos without a title.
    check("label: the family", "<strong>Family of Edmund Applegate</strong>" in manager.get("/tree/demo/bonsai/photos")[1] and "<h1>Family of Edmund Applegate</h1>" in manager.get("/tree/demo/bonsai/photo/M3")[1])
    change(manager, photo, action="details", title="")
    label = lambda: re.search(rf'data-xref="{photo}".*?<strong>(.*?)</strong>', manager.get("/tree/demo/bonsai/photos")[1], re.S).group(1)
    check("label: the person", label() == "Otto Lindqvist")
    change(manager, photo, action="face", person="I4")
    check("label: two people", label() in ("Otto Lindqvist and Iris Lindqvist", "Iris Lindqvist and Otto Lindqvist"))
    check("label: also on the pages of the photo and of the person", "Otto Lindqvist" in manager.get(f"/tree/demo/bonsai/photo/{photo}")[1].split("<h1>")[1].split("</h1>")[0] and f"{label()}</figcaption>" in manager.person("I4")[1])
    events = change(manager, photo, action="transcript", transcript=text)[1]["events"]
    marriage = next(event for event in events if "Dublin" in event["place"])
    change(manager, photo, action="event", event=marriage["id"], linked="1")
    check("label: the event first", label().startswith("Marriage · "))
    code = manager.post("/tree/demo/bonsai/photos", {}, ("IMG_4048.jpg", other + b"1"))[1]["xref"]
    check("label: a name without meaning is not shown", re.search(rf'data-xref="{code}".*?<strong>Photo to describe</strong>', manager.get("/tree/demo/bonsai/photos")[1], re.S))

    # The main photo of a person who already has another one.
    change(manager, photo, action="face", person="I1", box="40.00 10.00 12.00 16.00")
    state = lambda: next(face for face in change(manager, photo, action="details")[1]["faces"] if face["id"] == "I1")
    check("portrait: a new photo is not the main one", state()["portrait"] is False)
    check("portrait: the photo of a person is cut around the face", 'object-position: 46.0% 18.0%' in manager.person("I1")[1])
    change(manager, photo, action="portrait", person="I1")
    check("portrait: chosen, and centered on the face", state()["portrait"] is True and "bonsai-crop" in manager.person("I1")[1] and "Nora in her garden" in manager.person("I1")[1])
    check("portrait: only for somebody on the photo", change(manager, "M3", action="portrait", person="I1")[0] == 400)

    # Places: those of the events, and those written on the photos.
    change(manager, photo, action="details", place="Riverside Mill, Porto, Portugal")
    places = lambda browser, **values: json.loads(browser.get("/tree/demo/bonsai/places", **values)[1] or "null")
    check("places: suggested from the events", any("Dublin" in place["value"] for place in places(manager, query="dub")))
    check("places: suggested from the photos", places(manager, query="riverside") == [{"value": "Riverside Mill, Porto, Portugal"}])
    check("places: known, new, or nearly the same", places(manager, query="Riverside Mill,Porto,Portugal", check="1") == {"known": True, "close": ""}
          and places(manager, query="Atlantis", check="1") == {"known": False, "close": ""}
          and places(manager, query="Riversíde Mil, Porto, Portugal", check="1") == {"known": False, "close": "Riverside Mill, Porto, Portugal"})
    check("places: not for a member without edit rights", member.get("/tree/demo/bonsai/places", query="dub")[0] == 403)

    # A marriage does not last until the death of somebody who married again.
    page = member.person("I30")[1]
    check("marriage: over before the next one", "married, ended before 1920, by divorce or death" in page and "married in 1920, until a death in 1955" in page)
    check("marriage: until the death of the first partner", "married in 1908, until a death in 1917" in member.person("I32")[1])

    # Map. A visitor and a user without role see nothing, a confidential person is never in the data.
    data = json.loads(member.get("/tree/demo/bonsai/map/data")[1])
    names = [person["name"] for person in data["people"]]
    check("map: people and events", "Nora Applegate" in names and any(event["kind"] == "birth" and data["places"][event["place"]]["name"] == "Bergen, Norway" for event in data["events"]))
    check("map: nothing confidential", not any("Hidden" in name for name in names) and not any("Reykjavik" in place["name"] for place in data["places"]))
    check("map: members only", Browser("none").get("/tree/demo/bonsai/map/data")[0] == 403 and "Nora" not in visitor.get("/tree/demo/bonsai/map/data")[1])
    act = lambda browser, **values: browser.post("/tree/demo/bonsai/map", values)
    where = lambda name: next(place for place in json.loads(member.get("/tree/demo/bonsai/map/data")[1])["places"] if place["name"] == name)
    check("map: a place without coordinates", where("Bergen, Norway")["lat"] is None)
    owner = Browser("owner")
    check("map: a manager of the tree cannot change the coordinates of the site", act(manager, action="locate", place="Bergen, Norway", lat="60.39", lng="5.32")[0] == 403 and where("Bergen, Norway")["lat"] is None)
    check("map: an administrator can", act(owner, action="locate", place="Bergen, Norway", lat="60.39299", lng="5.32415")[1].get("ok") is True and where("Bergen, Norway")["lat"] == 60.39299 and where("Bergen, Norway")["lng"] == 5.32415)
    check("map: impossible coordinates are refused", act(owner, action="locate", place="Bergen, Norway", lat="160", lng="5")[0] == 400)
    check("map: a new residence", act(manager, action="home", person="I1", place="Ghent, Belgium", start="1927", end="1930", note="Above\nthe bakery")[1].get("ok") is True and "Ghent" in member.person("I1")[1])
    check("map: a wrong year is refused", act(manager, action="home", person="I1", place="Ghent, Belgium", start="x1 OCCU")[0] == 400)
    check("map: a member adds nothing", "ok" not in act(member, action="home", person="I1", place="Oslo, Norway")[1] and "Oslo" not in manager.person("I1")[1])

    # Timeline.
    data = json.loads(member.get("/tree/demo/bonsai/timeline/data")[1])
    names = [person["name"] for person in data["people"]]
    nora = data["people"][names.index("Nora Applegate")]
    check("timeline: people, partners and dated events", nora["partners"] == ["I2"] and nora["dead"] is True and any(event["kind"] == event["icon"] == "marriage" and event["from"] == event["to"] for event in data["events"]))
    check("timeline: photos with their people", any("I1" in photo["people"] for photo in data["photos"]))
    check("timeline: nothing confidential", not any("Hidden" in name for name in names) and "Reykjavik" not in json.dumps(data))
    check("timeline: members only", Browser("none").get("/tree/demo/bonsai/timeline/data")[0] == 403 and "Nora" not in visitor.get("/tree/demo/bonsai/timeline/data")[1])

    # Writing about a person.
    write = lambda browser, xref="I1", **values: browser.post(f"/tree/demo/bonsai/person/{xref}", values)
    facts = lambda browser, kind, xref="I1": [json.loads(html.unescape(found)) for found in re.findall(f'data-{kind}="([^"]*)"', browser.person(xref)[1])]
    event = lambda browser, label, xref="I1": next((item for item in facts(browser, "event", xref) if item.get("label") == label), None)
    check("write: a member cannot", "ok" not in write(member, action="note", note="No")[1] and "data-note" not in member.person("I1")[1])
    check("write: a note", write(manager, action="note", note="First line\n\n<b>Third</b> line")[1].get("ok") is True and "First line" in member.person("I1")[1] and "<b>Third</b>" not in member.person("I1")[1])
    note = next(item for item in facts(manager, "note") if item.get("text", "").startswith("First line"))
    check("write: the note keeps its lines", note["text"] == "First line\n\n<b>Third</b> line")
    check("write: change a note", write(manager, action="note", fact=note["fact"], note="Second version")[1].get("ok") is True and "Second version" in member.person("I1")[1] and "First line" not in member.person("I1")[1])
    check("write: an old version is refused", write(manager, action="note", fact=note["fact"], note="Third version")[0] == 422)
    check("write: no link in a note", write(manager, action="note", note="@I3@")[0] == 422)
    check("write: an event", write(manager, action="event", tag="EVEN", title="Prize", value="Best garden", date="JUN 1934", place="Ghent, Belgium", note="One\nTwo")[1].get("ok") is True)
    prize = event(manager, "Prize")
    check("write: the event is complete", (prize["value"], prize["date"], prize["place"], prize["note"]) == ("Best garden", "JUN 1934", "Ghent, Belgium", "One\nTwo") and "Best garden" in member.person("I1")[1])
    check("write: change an event", write(manager, action="event", fact=prize["fact"], record="I1", tag="EVEN", title="Prize", value="", date="1935", place="Ghent, Belgium", note="")[1].get("ok") is True and event(manager, "Prize")["date"] == "1935" and event(manager, "Prize")["note"] == "")
    check("write: delete an event", write(manager, action="delete", fact=event(manager, "Prize")["fact"], record="I1")[1].get("ok") is True and event(manager, "Prize") is None)
    check("write: a wrong date is refused", write(manager, action="event", tag="OCCU", value="Baker", date="soon")[0] == 422)
    check("write: an empty event is refused", write(manager, action="event", tag="OCCU")[0] == 422 and write(manager, action="event", tag="EVEN", date="1935")[0] == 422)
    check("write: an unknown kind is refused", write(manager, action="event", tag="FAMC", value="x")[0] == 422)
    check("write: a marriage", write(manager, "I30", action="event", tag="DIV", record="F30", date="1915")[1].get("ok") is True and "divorced in 1915" in member.person("I30")[1])
    check("write: not the family of somebody else", write(manager, "I1", action="event", tag="DIV", record="F30", date="1915")[0] in (403, 404))

    # War journeys.
    step = dict(action="event", tag="_MILT", value="Joins the regiment", kind="service", cert="proven", unit="1st Invented Rifles", date="AUG 1914", place="Ghent, Belgium", note="Family letter")
    war = lambda browser: json.loads(browser.get("/tree/demo/bonsai/war/data")[1])
    check("war: a member cannot write", "ok" not in write(member, "I2", **step)[1])
    check("war: a step", write(manager, "I2", **step)[1].get("ok") is True)
    [soldier] = war(member)["people"]
    [found] = soldier["steps"]
    check("war: the step is complete", (soldier["id"], found["title"], found["kind"], found["cert"], found["unit"], found["raw"], found["note"], found["editable"]) == ("I2", "Joins the regiment", "service", "proven", "1st Invented Rifles", "AUG 1914", "Family letter", False))
    check("war: only editors get the list of everybody", war(member)["everyone"] == [] and len(war(manager)["everyone"]) > 3)
    check("war: change a step", write(manager, "I2", **{**step, "fact": found["fact"], "kind": "combat", "date": "FROM 1914 TO 1916"})[1].get("ok") is True and war(member)["people"][0]["steps"][0]["kind"] == "combat")
    check("war: an unknown kind is refused", write(manager, "I2", **{**step, "kind": "x"})[0] == 422 and write(manager, "I2", **{**step, "cert": "x"})[0] == 422)
    check("war: only for military service", write(manager, "I2", **{**step, "tag": "OCCU"})[0] == 422)
    milt = event(manager, "Military service", "I2")
    check("war: changed from the page of the person, the details stay", write(manager, "I2", action="event", fact=milt["fact"], tag="_MILT", value="Joined", date="1914", place="Ghent, Belgium")[1].get("ok") is True and war(member)["people"][0]["steps"][0]["unit"] == "1st Invented Rifles")
    check("war: the page opens", "bonsai-war" in member.get("/tree/demo/bonsai/war")[1] and "bonsai-step-title" not in member.get("/tree/demo/bonsai/war")[1])
    check("war: members only", Browser("none").get("/tree/demo/bonsai/war/data")[0] == 403)

    # Moderation: what an editor writes waits for a moderator.
    check("moderation: an editor writes", write(editor, action="note", note="Please approve me")[1].get("ok") is True)
    check("moderation: the editor sees that it waits", "Please approve me" in editor.person("I1")[1] and "Waiting for approval" in editor.person("I1")[1])
    check("moderation: a member sees nothing", "Please approve me" not in member.person("I1")[1])
    check("moderation: the moderator is told", "Changes to approve" in manager.person("I1")[1] and "Changes to approve" not in editor.person("I1")[1])

    approve = re.search(r'class="bonsai-moderate" href="([^"]+)"', manager.person("I1")[1])
    check("moderation: the page of webtrees opens", "Please approve me" in manager.request(html.unescape(approve.group(1)))[1])

    # Duplicates: two versions of one photo, each with something that the other does not know.
    first = manager.post("/tree/demo/bonsai/photos", {}, ("version-a.jpg", other + b"2"))[1]["xref"]
    second = manager.post("/tree/demo/bonsai/photos", {}, ("version-b.jpg", other + b"3"))[1]["xref"]
    manager.post("/tree/demo/bonsai/photos", {"front": second}, ("back-b.jpg", other + b"4"))
    change(manager, second, action="transcript", transcript="Written on the back")
    change(manager, first, action="face", person="I4", box="10.00 20.00 12.00 16.00")
    change(manager, second, action="face", person="I4")
    change(manager, second, action="face", person="I5", box="50.00 20.00 12.00 16.00")
    events = change(manager, second, action="details", date="1926", title="Second title")[1]["events"]
    change(manager, second, action="event", event=next(event for event in change(manager, second, action="face", person="I2")[1]["events"] if "Dublin" in event["place"])["id"], linked="1")
    merge = lambda browser, action, *photos: browser.post("/tree/demo/bonsai/duplicates", {"action": action, "photos": " ".join(photos)})
    check("duplicates: the page needs the right to edit", member.get("/tree/demo/bonsai/duplicates")[0] == 403 and manager.get("/tree/demo/bonsai/duplicates")[0] == 200)
    check("duplicates: a member merges nothing", "xref" not in merge(member, "merge", first, second)[1] and manager.get(f"/tree/demo/bonsai/photo/{second}")[0] == 200)
    check("duplicates: different photos are remembered", merge(manager, "different", first, second)[0] == 200 and f"&quot;different&quot;:[&quot;{second}&quot;]" in manager.get("/tree/demo/bonsai/duplicates")[1])
    check("duplicates: one photo is not enough", merge(manager, "merge", first, first)[0] == 400)
    check("duplicates: merged", merge(manager, "merge", first, second)[1].get("xref") == first)
    state = change(manager, first, action="details")[1]
    check("duplicates: everybody is on the kept photo, once", sorted(face["id"] for face in state["faces"]) == ["I2", "I4", "I5"] and {face["id"]: face["box"] for face in state["faces"]}["I5"] == [50, 20, 12, 16])
    check("duplicates: its frame is not replaced", {face["id"]: face["box"] for face in state["faces"]}["I4"] == [10, 20, 12, 16])
    check("duplicates: event, back, date and title follow", any(event["linked"] for event in state["events"]) and state["transcript"] == "Written on the back" and state["label"] == "Second title" and 'value="1926"' in manager.get(f"/tree/demo/bonsai/photo/{first}")[1])
    check("duplicates: the other record is gone, not its file", manager.get(f"/tree/demo/bonsai/photo/{second}")[0] == 404 and (target / "webtrees/data/media/photos/version-b.jpg").exists() and "photos/version-b.jpg" in manager.get(f"/tree/demo/bonsai/photo/{first}")[1])
    check("duplicates: the page of a person shows one version", manager.person("I5")[1].count(f"photo%2F{first}") == 1)
    shown = lambda: re.search(r'id="bonsai-surface"><img src="([^"]+)"', manager.get(f"/tree/demo/bonsai/photo/{first}")[1]).group(1)
    before = shown()
    change(manager, first, action="version", file="photos/version-b.jpg")
    page = manager.get(f"/tree/demo/bonsai/photo/{first}")[1]
    check("duplicates: another version can be shown", shown() != before and 'data-version="photos/version-a.jpg"' in page and "Second title" in page and "Written on the back" in page)
    check("duplicates: a file from elsewhere cannot", change(manager, first, action="version", file="nora.jpg")[0] == 400)

    # A better version, or a rotated one, replaces the image and nothing else.
    old = change(manager, first, action="details")[1]
    check("replace: accepted", manager.post("/tree/demo/bonsai/photos", {"replaces": first}, ("better.jpg", other + b"5"))[1].get("xref") == first)
    check("replace: people, events, back and title stay", change(manager, first, action="details")[1] == old and "photos/better.jpg" not in manager.get(f"/tree/demo/bonsai/photo/{first}")[1].split("bonsai-versions")[1])
    manager.post("/tree/demo/bonsai/photos", {"replaces": first, "turn": "90"}, ("turned.jpg", other + b"6"))
    boxes = {face["id"]: face["box"] for face in change(manager, first, action="details")[1]["faces"]}
    check("rotate: the frames follow", boxes["I4"] == [64, 10, 16, 12] and boxes["I5"] == [64, 50, 16, 12])
    check("replace: a member cannot", "xref" not in member.post("/tree/demo/bonsai/photos", {"replaces": first}, ("x.jpg", other + b"7"))[1])

    check("delete: a member cannot", "xref" not in change(member, first, action="delete")[1] and manager.get(f"/tree/demo/bonsai/photo/{first}")[0] == 200)
    check("delete: the photo and its links are gone", change(manager, first, action="delete")[1].get("xref") == first and manager.get(f"/tree/demo/bonsai/photo/{first}")[0] == 404 and f"photo%2F{first}" not in manager.person("I5")[1] + manager.person("I1")[1])
    check("delete: the people, their events and the file stay", "Dublin" in manager.person("I1")[1] and "Wedding day" in manager.person("I1")[1] and (target / "webtrees/data/media/photos/better.jpg").exists())

    # An editor whose changes wait for approval.
    status, answer = change(editor, "M2", action="face", person="I4", box="40.00 20.00 12.00 16.00")
    check("approval: the editor sees the change", status == 200 and [face["id"] for face in answer["faces"]] == ["I4"])
    check("approval: a member does not see it yet", "M2" not in member.person("I4")[1])
    page = editor.get("/tree/demo/bonsai/photos")[1]
    check("approval: counted for the editor", re.search(r'data-xref="M2" data-people="1"', page) is not None)
    manager.get("/tree/demo/bonsai/photos")
finally:
    server.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
