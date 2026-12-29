# Status

Work log, updated with every commit, so that anybody can resume the work from here.
Never write personal data, site addresses or credentials in this file.

## Done

- Module skeleton: routes, views, menu, French translation, self-hosted fonts.
- Person page: portrait, relatives, story, photos, life events, places, sources and reliability.
- Three styles (photo album, museum, magazine), chosen by each user.
- `tests/setup.sh`: disposable webtrees site with an invented family.
- `tests/integration.py`: access rules for each role, escaping, photos, styles. All checks pass on webtrees 2.2.8 with PHP 8.3.
- `.github/workflows/tests.yml`: written, not yet run on GitHub.

## Good to know

- webtrees hides a family event when any member of the family is confidential. Bonsai follows this rule.
- webtrees may show the name of a private person to members (setting "Show names of private individuals"). Bonsai then shows the name without a link or dates.

## Next

1. First run of the tests on GitHub Actions.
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
