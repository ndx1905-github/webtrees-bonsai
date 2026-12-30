# Status

Work log, updated with every commit, so that anybody can resume the work from here.
Never write personal data, site addresses or credentials in this file.

## Done

- Module skeleton: routes, views, menu, French translation, self-hosted fonts.
- Person page: portrait, relatives, story, photos, life events, places, sources and reliability.
- Three styles (photo album, museum, magazine), chosen by each user.
- `tests/setup.sh`: disposable webtrees site with an invented family.
- `tests/integration.py`: access rules for each role, escaping, photos, styles. All checks pass on webtrees 2.2.8 with PHP 8.3.
- `.github/workflows/tests.yml`: passes on GitHub with PHP 8.3 and 8.4.
- Interactive tree (0.2.0): tree and circle views, colors by branch or origin, markers for photos, stories and missing data, search, person panel. Tried with 541 invented people: ready in 0.7 s, under 2 ms per frame. The layout alone takes 0.7 s for 10,000 people.
- 0.2.1, after first use: no legend on the tree (the panel says what the color of the selected person means), discreet symbol for the sex, no dates line when none is known.
- 0.2.2: brothers and sisters always stand together, with their partners. Colors "by branch" are now "by grandparent", with the full name of the grandparent.
- Photos (0.3.0), the first part that writes to webtrees: import of many files with duplicates and backs recognised, library with filters, date and place for several photos at once, frames and names on the faces, date, place, event, back with its text. Portraits are centered on the framed face. Tried in a browser with invented images; `tests/integration.py` covers the rights, the pending changes and the files.
- 0.3.1: choosing somebody in the tree gathers their close relatives around them, with an animation. The lines of the others are dimmed, and the back button of the browser returns to the previous person. Colors follow the chosen person. The circle keeps its places.
- 0.3.2: the chosen person's parents always touch, even after several marriages, and brothers and sisters stay side by side whatever the number of their descendants. Relatives are placed in three circles, see `closeness` in `resources/js/layout.js`.
- 0.3.3: the chosen person's brothers and sisters, and their children, stand from the oldest to the youngest, each with their partner on the right, then the children of the other marriages. The family of a partner moves to the nearest end.
- 0.3.4: the children of a partner count as children and stand below their parent; ancestors in direct line stand above each other; the legend is back with the family names of the grandparents; no marker for a photo that is already on the card.
- 0.3.5: the family of a partner stands on the side that gives the shortest lines, below their parents, and rows change order when lines cross less. The years on the left are those of the people on the screen, close relatives first. Distant lines without anybody on the screen are not drawn.
- 0.3.6: a photo without a title is named after its event, its people or its place. Nothing is written: the name follows the changes. File names are never changed.
- 0.4.0: page for the duplicates that are already in webtrees. Photos that look the same are grouped, compared side by side with a slider and measured at the same size (sharpness, contrast). One version is kept with the people, events, dates and backs of all; the other files stay on its record. Two photos can also be compared from the library. During the import, a similar photo is measured too, and may replace the old one without touching its people and events. Rotation, for one photo or several: the original is kept as another version, and the frames of the faces follow. Photos can be deleted, one or several: the files stay on the disk until a manager deletes the unused files in the control panel of webtrees.
- 0.4.1: colors follow the family names (`resources/js/names.js`): the name of the chosen person always has one, then the names on the screen; the legend shows only those. The colors by origin are replaced by the married name: the one recorded in webtrees, or that of the last husband. Places written on photos are suggested too, and a new place is pointed out, with the known one that looks like it. The photos of a person are cut around their face, and any photo can become the main one, in the tree too (it moves to the first place in the record, like webtrees does).
- 0.4.2: thicker lines around the chosen person.
- 0.5.0: marriages. The partners of somebody stand in the order of the weddings, each couple has its number (when there are several), its years and its end (divorce or death). Partners who are not side by side are joined below the cards. The panel and the page of a person list the unions. Names are read as webtrees displays them, not from the field made for sorting.
- 0.5.1: adopted and fostered children, from the "relationship to parents" of webtrees. A child keeps one place in the tree, with the parents by birth; a dashed line with a label joins the other family. The page of a person separates foster families, adoptive parents and the children of the partner.
- 0.5.2: one order for the unions everywhere (`orderUnions`): dates, then the order of the families in webtrees. The label of a marriage is below the partner that it is about.
- 0.5.3: two rings on the unions: linked (marriage), crossed out (divorce), apart (no wedding known).
- 0.5.4: the children that somebody had with an unknown person, beside other unions, have their own line from the side of the card, marked "?".
- 0.6.0: map of the places of life: the whole family, one person, their ancestors or descendants; filters; journeys with thin animated arrows (up to 40 people); year by year with a slider; places to locate (search on OpenStreetMap on request, or a click); a form for a new residence.
- 0.6.1: when both partners married several times, the label of a marriage is below the partner of the selected person.
- 0.6.2: a marriage no longer lasts until the death of somebody who married again: it ended before the next marriage.
- 0.6.3: brothers and sisters who stood on the other side of the close relatives than their parents move below them.
- 0.7.0: writing from the page of a person: biographical notes, events (also marriages and divorces), photos linked to the person. What an editor writes waits for a moderator, as set in webtrees; both see it. `PersonEditor` is the only class that writes about people.
- 0.7.1: children without a partner no longer stand on the other side of the close relatives than their parents, also in trees of several hundred people. Married children may, when the family of their partner is on that side.
- 0.8.0: timeline: the whole family, one person, their close family, ancestors or descendants; dated photos; events; history by country, by default only for the countries and the years where the people shown lived; everybody alive in a given year, with their age.
- 0.9.0: war journeys: the steps of the people who served, on a map with thin animated arrows (solid when proven, dashed when deduced from the unit, dotted when to be confirmed), and month by month. A step can be added with only a year and a rough place. The two maps share `resources/js/atlas.js`.
- 0.9.1: timeline: an icon for each kind of moment (also a filter), photos on the lives of the people in them, the names below each photo, piles of photos that open side by side.
- 0.9.2: timeline: husbands and wives always side by side and linked at the date of the marriage; lives by generation, then by family or by country (or by birth only); bars in the colors of the family names.

## Good to know

- A step of a war journey is a `_MILT` fact: its text, `TYPE` (kind), `DATE`, `PLAC`, `AGNC` (unit), `_CERT` (how sure) and `NOTE`. It also shows in the classic pages of webtrees. A death that webtrees knows, during the war, ends the journey.
- Map: `resources/data/world.json` is drawn at small scale, without any request to another site. Closer, the tiles of the map provider chosen in webtrees are used. Coordinates live in the `place_location` table of webtrees, shared by all its trees, so only an administrator can change them.
- `src/Photo.php` documents how a photo is stored: standard GEDCOM links and files, and the extra tags `_FACE`, `_BACK`, `_DATE`, `_PLACE`. Nothing is kept outside webtrees.
- Similar photos are found in the browser (`resources/js/hash.js`), from the thumbnails that webtrees keeps. Nothing is computed or stored on the server.
- `PhotoEditor` is the only class that writes. The title and the links wait for approval like any webtrees change; new files are accepted at once, as webtrees does.
- The texts of `resources/lang` replace those of webtrees on the whole site: never add one that webtrees already translates.
- Only marriages inside the family (between two sets of siblings already joined another way) can place one person away from their siblings. In an invented tree of 470 people, no set of siblings is split (39 of 100 before).
- The disposable test site answers 500 on the webtrees home and "my page": its command-line setup creates no default blocks. Unrelated to Bonsai.
- webtrees hides a family event when any member of the family is confidential. Bonsai follows this rule.
- webtrees may show the name of a private person to members (setting "Show names of private individuals"). Bonsai then shows the name without a link or dates.
- `tests/large_tree.py` writes an invented family of any size, to try the tree at scale.
- `resources/js/layout.js` places people without any dependency on the page.

## Next

1. Photos: create a person who is not in the tree yet from a photo. TIFF files.
2. Installable release (zip).

## Decisions

- webtrees is the only source of family data; accounts, roles and pending changes are those of webtrees.
- Members only: Bonsai shows nothing to visitors.
- Everything in this repository is in English. Interface texts are translated, French first.
- Tests and screenshots only use the invented family of `tests/fixtures`.
- History (`resources/data/history.json`) follows the places of the family found in webtrees. There is no built-in choice of countries.
