/*
 * One color for each family name.
 *
 * There are more names than colors: the names on the screen come first, and a name keeps its color as long as
 * possible, so that the tree does not change color at each step.
 */
(function (root) {
    'use strict';

    /** "APPLEGATE" and "Applegate" are the same name. */
    const keyOf = (name) => (name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

    /**
     * Names in order of importance: the one of the chosen person, then those of the most people.
     * The close relatives count more.
     *
     * @param {Function} nameOf Gives the name to use, at birth or after the wedding
     */
    function rankNames(chosen, people, nameOf) {
        const scores = new Map();
        const first = keyOf(nameOf(chosen));

        people.forEach((person) => {
            const key = keyOf(nameOf(person));

            if (key) {
                scores.set(key, (scores.get(key) || 0) + (person.near ? 3 : 1));
            }
        });

        if (first) {
            scores.set(first, Infinity);
        }

        return [...scores].sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : b[1] - a[1])).map(([key]) => key);
    }

    /**
     * @param {Map<string,string>} colors Current color of each name, changed in place
     * @param {string[]} wanted Names in order of importance
     * @param {string[]} palette
     * @returns {boolean} Whether something has changed
     */
    function assignColors(colors, wanted, palette) {
        const kept = wanted.slice(0, palette.length);
        let changed = false;

        kept.filter((key) => !colors.has(key)).forEach((key) => {
            const used = new Set(colors.values());
            let color = palette.find((candidate) => !used.has(candidate));

            if (!color) {
                // Takes the color of a name that is not needed any more.
                const old = [...colors.keys()].find((name) => !kept.includes(name));
                color = colors.get(old);
                colors.delete(old);
            }

            colors.set(key, color);
            changed = true;
        });

        return changed;
    }

    /** The most frequent way to write each name, by key. */
    function usualSpelling(names) {
        const counts = new Map();
        const usual = new Map();
        names.forEach((name) => counts.set(name, (counts.get(name) || 0) + 1));
        counts.forEach((count, name) => {
            const key = keyOf(name);

            if (!usual.has(key) || count > counts.get(usual.get(key))) {
                usual.set(key, name);
            }
        });

        return usual;
    }

    /**
     * Gives each child one place in the tree: with the parents by birth, or else the adoptive ones. The other
     * families keep the child in "others", with the kind of link.
     */
    function placeChildren(families) {
        const links = new Map();
        families.forEach((family) => family.children.forEach((id) => {
            const kind = (family.kinds || {})[id] || '';
            links.has(id) || links.set(id, []);
            links.get(id).push({ family, kind });
        }));
        families.forEach((family) => { family.others = []; });
        links.forEach((list, id) => {
            const main = list.find(({ kind }) => !kind) || list.find(({ kind }) => kind === 'adopted') || list[0];
            list.filter((link) => link !== main && link.kind).forEach(({ family, kind }) => {
                family.children = family.children.filter((child) => child !== id);
                family.others.push({ id, kind });
            });
        });
    }

    root.BonsaiNames = { placeChildren, usualSpelling, keyOf, rankNames, assignColors };
}(typeof window === 'undefined' ? module.exports : window));
