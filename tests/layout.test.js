'use strict';

const assert = require('node:assert');
const test = require('node:test');
const { layout, CARD_WIDTH } = require('../resources/js/layout.js');

/** Invented tree with cousins, second marriages, marriages between branches and unlinked people. */
function randomTree(size, outsiders = 0.6) {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const people = [];
    const families = [];
    let generation = Array.from({ length: 8 }, () => people.push({ birth: 1700 }) - 1);

    while (people.length < size) {
        const next = [];
        const singles = generation.slice();

        while (singles.length > 1 && people.length < size) {
            const first = singles.splice(Math.floor(random() * singles.length), 1)[0];
            const partner = random() < outsiders ? people.push({ birth: people[first].birth }) - 1 : singles.splice(Math.floor(random() * singles.length), 1)[0];
            const children = Array.from({ length: Math.floor(random() * 5) }, () => people.push({ birth: people[first].birth + 28 }) - 1);
            families.push({ partners: [first, partner], children });
            next.push(...children);

            if (random() < 0.1) {
                families.push({ partners: [first, people.push({ birth: 0 }) - 1], children: [] });
            }
        }

        generation = next.length > 1 ? next : Array.from({ length: 6 }, () => people.push({ birth: 1700 }) - 1);
    }

    people.push({ birth: 0 }, { birth: 1850 });

    return { people, families };
}

function checkTree(people, families) {
    const result = layout(people, families, 0);
    result.positions.forEach((position) => ['x', 'y', 'cx', 'cy'].forEach((key) => assert.ok(Number.isFinite(position[key]))));
    assert.strictEqual(result.rows.reduce((sum, row) => sum + row.members.length, 0), people.length, 'everybody is placed');
    result.rows.forEach((row) => row.members.forEach((id, index) => {
        if (index) {
            const previous = result.positions[row.members[index - 1]];
            assert.ok(result.positions[id].x - previous.x > CARD_WIDTH, 'cards do not overlap');
            assert.ok((result.positions[id].angle - previous.angle) * row.radius > 149, 'circle cells do not overlap');
        }
    }));

    return result;
}

test('a simple family', () => {
    const { positions } = checkTree([{ birth: 1900 }, { birth: 1902 }, { birth: 1930 }, { birth: 1933 }], [{ partners: [0, 1], children: [2, 3] }]);
    assert.strictEqual(positions[0].y, positions[1].y);
    assert.ok(positions[2].y > positions[0].y);
    assert.ok(Math.abs((positions[0].x + positions[1].x) - (positions[2].x + positions[3].x)) < 2, 'parents are centered');
});

test('brothers and sisters stand together, with their partners', () => {
    // The close relatives of the first person may stand between the others.
    const between = (result, children, allowed) => {
        const row = result.rows[result.positions[children[0]].level].members;
        const places = children.map((id) => row.indexOf(id));

        return row.slice(Math.min(...places), Math.max(...places) + 1).every((id) => allowed.has(id) || result.positions[id].near);
    };

    // Two sets of three siblings, joined by a couple: 5 and 6 marry.
    const joined = checkTree(Array.from({ length: 10 }, (_, id) => ({ birth: id < 4 ? 1900 : 1930 + id })), [
        { partners: [0, 1], children: [4, 5, 7] }, { partners: [2, 3], children: [6, 8, 9] }, { partners: [5, 6], children: [] },
    ]);
    assert.ok(between(joined, [4, 5, 7], new Set([4, 5, 7])));
    assert.ok(between(joined, [6, 8, 9], new Set([6, 8, 9])));

    const { people, families } = randomTree(2000, 1);
    const result = checkTree(people, families);
    families.filter((family) => family.children.length > 1).forEach((family) => {
        const partners = families.filter((other) => other.partners.some((id) => family.children.includes(id))).flatMap((other) => other.partners);
        assert.ok(between(result, family.children, new Set([...family.children, ...partners])));
    });
});

test('the close relatives of the chosen person are gathered', () => {
    const { people, families } = randomTree(2000, 0.9);

    [0, 40, 700, 1500].forEach((focus) => {
        const { positions, rows } = layout(people, families, focus);
        const parents = families.filter((family) => family.children.includes(focus)).flatMap((family) => family.partners);
        const children = families.filter((family) => family.partners.includes(focus)).flatMap((family) => family.children);
        [focus, ...parents, ...children].forEach((id) => assert.ok(positions[id].near));
        rows.forEach(({ members }) => {
            const near = members.map((id, index) => (positions[id].near ? index : -1)).filter((index) => index >= 0);
            assert.ok(!near.length || near[near.length - 1] - near[0] === near.length - 1, 'nobody else stands between them');
        });
    });
});

test('parents stand next to each other, and their children side by side', () => {
    // 0 and 1 are the parents of the chosen person, 4. 0 also married 2 and 3. 1 and 0 both have brothers or sisters.
    const people = Array.from({ length: 24 }, (_, id) => ({ birth: id < 4 ? 1899 : 1920 + id }));
    const families = [
        { partners: [0, 2], children: [7] }, { partners: [0, 3], children: [] }, { partners: [0, 1], children: [4, 5, 6] },
        { partners: [8, 9], children: [0, 10, 11] }, { partners: [12, 13], children: [1, 14] },
        { partners: [5, 15], children: [16, 17, 18, 19] }, { partners: [4, 20], children: [21] }, { partners: [22, 23], children: [20] },
    ];
    const { positions, rows } = layout(people, families, 4);
    assert.strictEqual(Math.abs(positions[0].x - positions[1].x), 150);
    const row = rows[positions[4].level].members;
    row.slice(1).forEach((id, index) => assert.ok(positions[id].x - positions[row[index]].x < 200));
    assert.ok((positions[0].x - positions[1].x) * (positions[10].x - positions[14].x) > 0, 'each parent on the side of their siblings');

    // The oldest first with his wife, then the others, then the child of another marriage, below its mother.
    assert.deepStrictEqual(row.filter((id) => positions[id].near), [4, 20, 5, 15, 6, 7]);
    assert.ok(positions[1].x < positions[0].x && positions[0].x < positions[2].x);
});

test('the children of a partner stand below them', () => {
    // 1 is the chosen person, married to 0 without children, then to 2. 2 already had 3, whose children are 5, 6 and 7.
    const people = [0, 1949, 1945, 1965, 2015, 1986, 1989, 1997, 0, 0, 1946, 1990, 1991].map((birth) => ({ birth }));
    const families = [
        { partners: [0, 1], children: [] }, { partners: [1, 2], children: [4] }, { partners: [2], children: [3] }, { partners: [3], children: [5, 6, 7] },
        { partners: [8, 9], children: [1, 10] }, { partners: [10], children: [11, 12] },
    ];
    const { positions, rows } = checkTree(people, families) && layout(people, families, 1);
    assert.deepStrictEqual(rows[positions[3].level].members.filter((id) => [3, 4].includes(id)), [4, 3], 'in the order of the couples');
    assert.ok(positions[0].x < positions[1].x && positions[1].x < positions[2].x, 'the first partner on the left');
    assert.ok(Math.abs(positions[3].x - positions[2].x) < 160, 'below the mother');
    assert.ok(Math.abs(positions[6].x - positions[3].x) < 40, 'above the grandchildren');
    [3, 5, 6, 7].forEach((id) => assert.ok(positions[id].near));
});

test('the family of the partner stands on one side, below their parents', () => {
    // 0 is the chosen person and 1 the partner, whose brothers and sisters are 14, 16 and 17 and parents 12 and 13.
    const people = [1974, 1985, 1982, 1982, 1948, 1946, 1949, 1945, 1945, 1950, 1934, 1935, 1963, 1958, 1987, 0, 1989, 1992, 1922, 1923, 1909, 1914].map((birth) => ({ birth }));
    const families = [
        { partners: [0, 1], children: [] }, { partners: [2, 3], children: [] }, { partners: [4, 5], children: [0, 2] }, { partners: [12, 13], children: [1, 14, 16, 17] },
        { partners: [14, 15], children: [] }, { partners: [18, 19], children: [6, 9, 4] }, { partners: [20, 21], children: [5, 10] }, { partners: [6, 7], children: [] },
        { partners: [8, 9], children: [] }, { partners: [10, 11], children: [] },
    ];
    const { positions } = layout(people, families, 0);
    const side = (id, other) => Math.sign(positions[id].x - positions[other].x);
    [14, 16, 17].forEach((id) => assert.strictEqual(side(id, 0), side(12, 4)));
    assert.ok(positions[0].x < positions[1].x && positions[1].x < positions[2].x);
});

test('unusual data', () => {
    checkTree([{ birth: 0 }], []);
    checkTree([{}, {}, {}], [{ partners: [], children: [0, 1] }]);
    checkTree([{}, {}, {}], [{ partners: [0, 1], children: [2] }, { partners: [0, 2], children: [] }]);
    checkTree([{}, {}], [{ partners: [0], children: [1] }, { partners: [1], children: [0] }]);
    assert.deepStrictEqual(layout([], [], 0).positions, []);
});

test('photos that look the same', () => {
    const { fingerprint, closest, SIZE } = require('../resources/js/hash.js').BonsaiHash;
    const photo = (shape) => fingerprint(Uint8ClampedArray.from({ length: SIZE * SIZE * 4 }, (_, index) => shape((index >> 2) % SIZE / SIZE, Math.floor((index >> 2) / SIZE) / SIZE)));
    const wave = (x, y) => 120 + 80 * Math.sin(9 * x + 4 * y) * Math.cos(7 * y);
    const items = [{ print: photo((x, y) => 120 + 80 * Math.cos(5 * x - 8 * y)) }, { print: null }, { print: photo(wave) }];
    assert.strictEqual(closest(photo((x, y) => wave(x, y) * 0.7 + 60), items), items[2], 'brighter copy');
    assert.strictEqual(closest(photo((x, y) => 120 + 80 * Math.sin(14 * y)), items), null, 'another photo');

    const { groups, quality } = require('../resources/js/hash.js').BonsaiHash;
    const list = [photo(wave), photo((x, y) => 120 + 80 * Math.sin(14 * y)), photo((x, y) => wave(x, y) * 0.7 + 60)].map((print, id) => ({ id: String(id), print, different: [] }));
    assert.deepStrictEqual(groups(list).map((group) => group.map(({ id }) => id)), [['0', '2']]);
    list[2].different.push('0');
    assert.deepStrictEqual(groups(list), []);
    const image = (shape) => quality(Uint8ClampedArray.from({ length: 200 * 200 * 4 }, (_, index) => shape((index >> 2) % 200, Math.floor((index >> 2) / 200))), 200, 200);
    const bars = (width) => (x) => Math.max(0, Math.min(255, 128 + (Math.abs(x % 40 - 20) - 10) * 128 / width));
    assert.ok(image(bars(1)).sharpness > image(bars(8)).sharpness * 1.5, 'sharp edges');
});

test('several marriages, from the first to the last', () => {
    // 0 married 3 in 1920, 1 in 1930 and 2 in 1950. 6 is their brother and the chosen person.
    const people = [1899, 1905, 1920, 1900, 1921, 1951, 1895, 1870, 1872].map((birth) => ({ birth }));
    const families = [
        { partners: [0, 1], children: [], start: 1930 }, { partners: [0, 2], children: [5], start: 1950 }, { partners: [0, 3], children: [4] }, { partners: [7, 8], children: [6, 0] },
    ];
    const { positions, links } = layout(people, families, 6);
    const order = [0, 1, 2, 3].sort((a, b) => positions[a].x - positions[b].x);
    assert.ok([[3, 0, 1, 2], [2, 1, 0, 3]].some((expected) => expected.join() === order.join()), order.join());
    const last = links.find((link) => link.partners.includes(2));
    assert.strictEqual(last.far, 2, 'joined below the cards');
    assert.ok(Math.abs(positions[5].x - positions[2].x) < 40, 'the child stands below the mother');
    assert.strictEqual(links.find((link) => link.partners.includes(1)).far, null);
});

test('order of the unions without dates', () => {
    const { orderUnions } = require('../resources/js/layout.js');
    // 0 had a child in 2007 with 1, then married 2 and 3, without dates. The families are not in this order in the file.
    const people = [{ families: ['C', 'A', 'B'] }, {}, {}, {}, { birth: 2007 }];
    const families = [{ id: 'A', partners: [0, 2], children: [] }, { id: 'B', partners: [0, 3], children: [] }, { id: 'C', partners: [0, 1], children: [4] }];
    assert.deepStrictEqual(orderUnions(people, families)[0], [2, 0, 1]);
    const { positions } = layout(people, families, 0);
    assert.deepStrictEqual([0, 1, 2, 3].sort((a, b) => positions[a].x - positions[b].x), [1, 0, 2, 3]);
});

test('a child from another union, whose other parent is unknown', () => {
    // 0 and 1 are a couple without children. 2 is the daughter of 1 alone, 3 is the only child of 4 alone.
    const { positions, links } = checkTree(Array.from({ length: 5 }, () => ({})), [{ partners: [0, 1], children: [] }, { partners: [1], children: [2] }, { partners: [4], children: [3] }]);
    const line = links.find((link) => link.children.includes(2));
    const outside = Math.sign(positions[1].x - positions[0].x);
    assert.ok(line.aside && (line.center - positions[1].x) * outside > 40, 'away from the partner');
    assert.ok(Math.abs(positions[2].x - line.center) < 1, 'straight above the child');
    assert.ok(!links.find((link) => link.children.includes(3)).aside);
});

test('a child with two families', () => {
    const { placeChildren } = require('../resources/js/names.js').BonsaiNames;
    // 5 and 6 are the children of 4, and are fostered by 0 and 1. 7 was adopted and has no other family.
    const families = [{ partners: [0, 1], children: [5, 6, 7], kinds: { 5: 'foster', 6: 'foster', 7: 'adopted' } }, { partners: [1], children: [4] }, { partners: [4], children: [5, 6] }];
    placeChildren(families);
    assert.deepStrictEqual(families.map(({ children }) => children), [[7], [4], [5, 6]]);
    assert.deepStrictEqual(families[0].others, [{ id: 5, kind: 'foster' }, { id: 6, kind: 'foster' }]);
    const { positions, links } = checkTree(Array.from({ length: 8 }, () => ({})), families);
    assert.ok(positions[5].level === positions[4].level + 1 && positions[5].near);
    assert.strictEqual(links[0].others.length, 2);
});

test('the label of a marriage goes below the other partner', () => {
    const { countedPartner } = require('../resources/js/layout.js');
    // 0 = 1 = 2 = 3: both 1 and 2 married twice.
    const unions = [[0], [0, 1], [1, 2], [2]];
    const links = [[0, 1], [2, 1], [2, 3]].map((partners) => ({ partners, far: null }));
    const below = (selected) => links.map((link) => link.partners.find((id) => id !== countedPartner(link, unions, selected)));
    assert.deepStrictEqual(below(1), [0, 2, 3]);
    assert.deepStrictEqual(below(2), [0, 1, 3]);
    assert.strictEqual(countedPartner({ partners: [0, 1], far: null }, unions, 0), 1);
    assert.strictEqual(countedPartner({ partners: [1, 2], far: 1 }, unions, 1), 2);
});

test('children stay on the same side as their parents', () => {
    // 0 and 1 are the children of 2 (sister 4) and 3. The great-uncle 9 has a son 11 with children: 13 to 16.
    const people = [2026, 2021, 1989, 1989, 1986, 1983, 2009, 1960, 1961, 1935, 1938, 1984, 1986, 2009, 2012, 2015, 2017, 1930, 1932, 1900, 1902, 1957, 1940, 1985, 1991]
        .map((birth) => ({ birth }));
    const families = [[[2, 3], [1, 0]], [[4, 5], [6]], [[7, 8], [4, 2]], [[17, 18], [21, 8]], [[22, 21], [23, 24]], [[19, 20], [17, 9]], [[9, 10], [11]], [[11, 12], [13, 14, 15, 16]]]
        .map(([partners, children]) => ({ partners, children }));
    const { positions } = layout(people, families, 0);
    const side = (id, middle) => Math.sign(positions[id].x - middle);
    [13, 14, 15, 16].forEach((id) => assert.strictEqual(side(id, positions[2].x), side(11, positions[8].x)));
});

test('map', () => {
    const { project, unproject, decode, cluster, journey, whereAt, lineage } = require('../resources/js/geo.js').BonsaiGeo;
    const [lng, lat] = unproject(...project(-8.61, 41.15));
    assert.ok(Math.abs(lng + 8.61) < 1e-9 && Math.abs(lat - 41.15) < 1e-9);
    assert.deepStrictEqual(project(0, 0), [0.5, 0.5]);
    assert.deepStrictEqual(decode([100, 200, 100, -200]), [project(1, 2), project(2, 0)]);
    const world = require('../resources/data/world.json');
    assert.ok(world.land.length > 1000 && world.land.every((rings) => decode(rings[0]).every(([x, y], i, all) => x > -1 && x < 2 && y >= 0 && y <= 1 && (!i || y === 1 || Math.abs(x - all[i - 1][0]) < 0.5))));

    const groups = cluster([{ x: 0.5, y: 0.5, weight: 1 }, { x: 0.501, y: 0.5, weight: 5 }, { x: 0.9, y: 0.5, weight: 1 }], 1000, 30);
    assert.deepStrictEqual(groups.map((group) => [group.x, group.weight, group.points.length]), [[0.501, 6, 2], [0.9, 1, 1]]);

    const events = [{ day: 300, year: 1920, end: 1920, place: 1 }, { day: 100, year: 1900, end: 1900, place: 0 }, { day: 0, year: 0, end: 0, place: 2 }, { day: 200, year: 1910, end: 1915, place: 3 }, { day: 400, year: 1930, end: 1930, place: 1 }];
    const known = (place) => place !== 3;
    assert.deepStrictEqual(journey(events, known), [{ from: 0, to: 1, year: 1920 }]);
    const person = { birth: 1900, death: 1950 };
    assert.deepStrictEqual([1899, 1905, 1925, 1951].map((year) => whereAt(person, events, year, known)), [null, 0, 1, null]);
    const people = [{ id: 'A', parents: ['B', 'X'] }, { id: 'B', parents: ['C'] }, { id: 'C', parents: [] }];
    assert.deepStrictEqual([[...lineage(people, 0, 'parents')], [...lineage(people, 1, 'children')]], [[0, 1, 2], [1, 0]]);
});

test('timeline', () => {
    const { toYear, readMonth, lifeOf, step, group, closeFamily, stays, during, plain } = require('../resources/js/time.js').BonsaiTime;
    assert.ok(Math.abs(toYear(2451544.5) - 2000) < 1e-9 && Math.floor(toYear(2415021)) === 1900);
    assert.ok(Math.abs(readMonth('1914-07') - 1914.54) < 0.01);

    const event = (kind, year, place = '') => ({ kind, from: year, to: year + 0.5, place });
    assert.deepStrictEqual(lifeOf({ dead: false }, [event('birth', 1950)], 2000), { from: 1950, to: 2000, sure: [true, true] });
    assert.deepStrictEqual(lifeOf({ dead: true }, [event('home', 1850), event('home', 1870)], 2000), { from: 1850, to: 1870.5, sure: [false, false] });
    assert.strictEqual(lifeOf({ dead: true }, [], 2000), null);
    assert.deepStrictEqual([0.5, 5, 90].map((scale) => step(scale)), [100, 20, 1]);
    assert.deepStrictEqual(group([{ at: 1 }, { at: 2 }, { at: 9 }], 10, 30).map(({ items }) => items.length), [2, 1]);

    const people = [['A', ['P'], ['W']], ['B', ['P'], []], ['P', [], []], ['W', [], ['A']], ['C', ['A', 'W'], []], ['X', [], []]].map(([id, parents, partners]) => ({ id, parents, partners }));
    assert.deepStrictEqual([...closeFamily(people, 0)].sort(), [0, 1, 2, 3, 4]);

    const history = require('../resources/data/history.json');
    history.forEach((region) => region.events.forEach(([from, to, words]) => {
        assert.match(from, /^\d{4}-(0[1-9]|1[0-2])$/);
        assert.ok(to === '' || to > from, words.en);
        assert.ok(words.en && words.fr);
    }));
    const regions = history.map((region) => ({ ...region, plain: new Set(region.places.map(plain)) }));
    // Born in Bergen, some years in Toronto, then back in Europe.
    const periods = stays([event('birth', 1900, 'Bergen, Norway'), event('home', 1925, 'Toronto, Canada'), event('home', 1931, 'Ghent, Belgium')], { from: 1900, to: 1970 }, regions);
    assert.deepStrictEqual([...periods.keys()].sort(), ['canada', 'europe']);
    assert.deepStrictEqual(periods.get('canada'), [[1925, 1931]]);
    assert.deepStrictEqual([during(periods.get('canada'), 1917.9, 1917.9), during(periods.get('canada'), 1926, 1926)], [false, true]);
});

test('order of the lives', () => {
    const { arrange, homeOf } = require('../resources/js/time.js').BonsaiTime;
    // 0 = 1 = 2: 1 married twice. 3 and 4 are brothers, born before and after the unrelated 5. 6 is born later.
    const list = [['A', 'Oak', 1902, ['B'], []], ['B', 'Elm', 1905, ['A', 'C'], []], ['C', 'Ash', 1912, ['B'], []], ['D', 'Fir', 1903, [], ['X', 'Y']],
        ['E', 'Fir', 1911, [], ['X', 'Y']], ['F', 'Fir', 1907, [], []], ['G', 'Oak', 1931, [], ['A', 'B']]];
    const people = list.map(([id, surname, birth, partners, parents]) => ({ id, surname, birth, partners, parents }));
    const order = (groupOf, eras) => arrange([...people.keys()], people, (id) => people[id].birth, groupOf, eras);
    const family = order((id) => people[id].surname, true);
    assert.deepStrictEqual(family.map(({ era, group }) => [era, group]), [[1890, 'Fir'], [1890, 'Oak'], [1920, '']]);
    assert.deepStrictEqual(family.map(({ ids }) => ids), [[3, 4, 5], [0, 1, 2], [6]]);
    assert.deepStrictEqual(order(null, true), [{ era: null, group: null, ids: [0, 1, 2, 3, 5, 4, 6] }]);
    assert.strictEqual(homeOf([{ from: 1900, place: 'x' }, { from: 1920, place: 'y' }, { from: 1960, place: 'x' }], { to: 1970 }, (place) => place), 'y');
});

test('war journeys', () => {
    const { stepsOf, positionAt } = require('../resources/js/time.js').BonsaiTime;
    const step = (at, kind = 'service') => ({ at, to: at, kind });
    const person = { steps: [step(1916), step(1914.6), step(null), step(1940)], end: step(1917.5, 'death') };
    assert.deepStrictEqual(stepsOf(person, 'first').map(({ at }) => at), [1914.6, 1916, 1917.5, null]);
    assert.deepStrictEqual(stepsOf(person, 'second').map(({ at }) => at), [1940, null]);
    assert.deepStrictEqual(stepsOf(person, 'other'), []);
    // A step written for the death replaces the one of webtrees; steps without any date are never lost.
    assert.strictEqual(stepsOf({ steps: [step(1917.4, 'death')], end: person.end }, 'first').length, 1);
    assert.deepStrictEqual(['first', 'second'].map((war) => stepsOf({ steps: [step(null)], end: null }, war).length), [1, 1]);

    const steps = [step(1914), step(1915), step(1916)];
    assert.strictEqual(positionAt(steps, 1913), null);
    assert.deepStrictEqual([positionAt(steps, 1914.5).part, positionAt(steps, 1914.94).part > 0.4, positionAt(steps, 1917).from.at], [0, true, 1916]);
});

test('one color for each family name', () => {
    const { rankNames, assignColors, usualSpelling } = require('../resources/js/names.js').BonsaiNames;
    const nameOf = (person) => person.surname;
    const people = ['Oak', 'Oak', 'Oak', 'Elm', 'ELM', 'Ash', '', 'Fir'].map((surname, id) => ({ surname, near: id === 7 }));
    assert.deepStrictEqual(rankNames(people[5], people, nameOf), ['ash', 'fir', 'oak', 'elm']);
    assert.deepStrictEqual(rankNames(people[6], [], nameOf), []);
    assert.deepStrictEqual([...usualSpelling(['Oak', 'OAK', 'OAK', 'Elm'])], [['oak', 'OAK'], ['elm', 'Elm']]);
    const colors = new Map();
    assert.ok(assignColors(colors, ['ash', 'oak', 'elm', 'fir'], ['red', 'green', 'blue']));
    assert.deepStrictEqual([...colors], [['ash', 'red'], ['oak', 'green'], ['elm', 'blue']]);
    assert.ok(!assignColors(colors, ['elm', 'ash'], ['red', 'green', 'blue']), 'nothing new');
    assignColors(colors, ['fir', 'elm', 'ash'], ['red', 'green', 'blue']);
    assert.strictEqual(colors.get('fir'), 'green', 'the name that is not needed leaves its color');
    assert.strictEqual(colors.get('ash'), 'red');
});

test('large trees', () => {
    [400, 10000].forEach((size) => {
        const { people, families } = randomTree(size);
        const start = Date.now();
        const { bounds } = checkTree(people, families);
        console.log(`${people.length} people: ${Date.now() - start} ms, ${Math.round(bounds.x1 - bounds.x0)} x ${Math.round(bounds.y1 - bounds.y0)}`);
    });
});
