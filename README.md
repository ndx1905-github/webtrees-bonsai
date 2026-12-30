# Bonsai for webtrees

A modern, photo-first interface for [webtrees](https://webtrees.net): family tree, photos, timeline and map.

**Early development.** Available today: the interactive tree (tree and circle views, layers, search), the person page, and the photos (batch import, names on the faces, text on the back, dates, places and events), the map of the places of life, the timeline, the war journeys, and the writing of notes and events, with the approval of changes of webtrees. See [the status](docs/STATUS.md).

## Principles

- webtrees remains the only place where family data is stored. Removing Bonsai loses nothing.
- Accounts, roles, privacy rules and pending changes are those of webtrees. Visitors who are not signed in see nothing.
- No third-party request: fonts are bundled, and nothing is sent to an external service.
- Each user chooses a style: photo album, museum or magazine.

## Requirements

- webtrees 2.2 (tested with 2.2.8)
- PHP 8.3 or later

## Installation

1. Back up your webtrees site. A module runs on the whole site, whatever the tree.
2. Copy this folder to `modules_v4/bonsai` in your webtrees folder.
3. Open a tree while signed in as a member: **Bonsai** appears in the menu.

To uninstall it, delete `modules_v4/bonsai`.

## Update

If you installed Bonsai with git, run `git pull` in `modules_v4/bonsai`.

## Development

```sh
node --test tests/layout.test.js                 # layout of the tree
tests/setup.sh /tmp/bonsai-test                  # disposable site with an invented family
python3 tests/integration.py /tmp/bonsai-test    # access rules and pages, for each role
```

Never commit personal data, site addresses or credentials: use the invented family of `tests/fixtures`.

## License

[GNU GPL v3](LICENSE). Bundled fonts: [SIL Open Font License](resources/fonts/LICENSE.md).
