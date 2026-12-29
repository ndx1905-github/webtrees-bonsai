# Status

Work log, updated with every commit, so that anybody can resume the work from here.
Never write personal data, site addresses or credentials in this file.

## Done

- Module skeleton: routes, views, menu, French translation, self-hosted fonts.
- Person page: portrait, relatives, story, photos, life events, places, sources and reliability.
- Three styles (photo album, museum, magazine), chosen by each user.
- `tests/setup.sh`: disposable webtrees site with an invented family.

## In progress

- `tests/integration.py`: checks access rules for each webtrees role. Signing in from the test does not work yet.

## Next

1. Continuous integration on GitHub Actions.
2. Installable release (zip).
3. Interactive tree (tree and circle views) with layers.
4. Photos: batch import, faces, back of the photo, places and events, duplicates.
5. Timelines, then map, then military journeys.

## Decisions

- webtrees is the only source of family data; accounts, roles and pending changes are those of webtrees.
- Members only: Bonsai shows nothing to visitors.
- Everything in this repository is in English. Interface texts are translated, French first.
- Tests and screenshots only use the invented family of `tests/fixtures`.
- Regions for historical events will be a setting of each site, with no built-in default.
