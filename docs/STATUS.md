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

## Good to know

- Only marriages inside the family (between two sets of siblings already joined another way) can place one person away from their siblings. In an invented tree of 470 people, no set of siblings is split (39 of 100 before).
- The disposable test site answers 500 on the webtrees home and "my page": its command-line setup creates no default blocks. Unrelated to Bonsai.
- webtrees hides a family event when any member of the family is confidential. Bonsai follows this rule.
- webtrees may show the name of a private person to members (setting "Show names of private individuals"). Bonsai then shows the name without a link or dates.
- `tests/large_tree.py` writes an invented family of any size, to try the tree at scale.
- `resources/js/layout.js` places people without any dependency on the page.

## Next

1. Photos: batch import, faces, back of the photo, places and events, duplicates. First feature that writes to webtrees.
2. Timelines, then map, then military journeys.
3. Installable release (zip).

## Decisions

- webtrees is the only source of family data; accounts, roles and pending changes are those of webtrees.
- Members only: Bonsai shows nothing to visitors.
- Everything in this repository is in English. Interface texts are translated, French first.
- Tests and screenshots only use the invented family of `tests/fixtures`.
- Regions for historical events will be a setting of each site, with no built-in default.
