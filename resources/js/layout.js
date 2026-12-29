/**
 * Places every person of a family tree, whatever its shape: several partners, cousins, missing parents,
 * marriages between relatives, unconnected branches.
 *
 * One row per generation. Partners stand side by side, and so do brothers and sisters. Within a row, families
 * are ordered to stay close to their parents and children. The close relatives of one person, the focus, are
 * gathered around them, and the rest of the family is arranged around that core. No dependency on the page: this file can run in Node for the tests.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BonsaiLayout = factory();
    }
}(typeof self === 'undefined' ? this : self, function () {
    'use strict';

    const PITCH = 150;      // Distance between two partners.
    const GAP = 22;         // Extra distance between two blocks.
    const CARD_WIDTH = 124;
    const CARD_HEIGHT = 154;
    const RING = 620;       // Circle view: distance between two generations.
    const CELL = 470;
    const SLOT = 150;

    /**
     * Children of one known parent who also had other unions: their line leaves from the side of the card, away from
     * the partner, so that they are not taken for the children of the couple. Returns the distance from the middle.
     */
    function aside(people, families, family) {
        if (family.partners.length !== 1 || !family.children.length) {
            return 0;
        }

        const parent = people[family.partners[0]];
        const { members } = parent.block;
        const alone = parent.parentsOf.filter((f) => families[f].partners.length === 1);

        if (alone.length === parent.parentsOf.length) {
            return 0;
        }

        const rank = alone.findIndex((f) => families[f].children[0] === family.children[0]);

        return (members.indexOf(family.partners[0]) === 0 && members.length > 1 ? -1 : 1) * (CARD_WIDTH / 2 - 6 - Math.max(0, rank) * 12);
    }

    /** Whoever is separated from their partner by somebody else, or null when the partners stand side by side. */
    function apart(people, family) {
        const [a, b] = family.partners;

        if (family.partners.length !== 2 || people[a].level !== people[b].level || Math.abs(people[a].x - people[b].x) < PITCH * 1.3) {
            return null;
        }

        return people[a].parentsOf.length > people[b].parentsOf.length ? b : a;
    }

    const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;

    const median = (list) => {
        const sorted = list.slice().sort((a, b) => a - b);

        return sorted.length ? sorted[sorted.length >> 1] : 0;
    };

    /** Closest non-decreasing sequence to the given one (pool adjacent violators). */
    function isotonic(values) {
        const pools = [];

        values.forEach((value) => {
            pools.push({ sum: value, count: 1 });

            while (pools.length > 1) {
                const last = pools[pools.length - 1];
                const previous = pools[pools.length - 2];

                if (previous.sum / previous.count <= last.sum / last.count) {
                    break;
                }

                previous.sum += last.sum;
                previous.count += last.count;
                pools.pop();
            }
        });

        return pools.flatMap((pool) => new Array(pool.count).fill(pool.sum / pool.count));
    }

    /** Generation of each person, relative to the first person of their group of relatives. */
    function generations(people, families, focus) {
        const start = people[focus] ? focus : 0;
        const order = [start, ...people.keys()].filter((id, index) => index === 0 || id !== start);
        const groups = [];

        order.forEach((first) => {
            if (people[first].row !== undefined) {
                return;
            }

            const group = [first];
            people[first].row = 0;

            for (let i = 0; i < group.length; i++) {
                const person = people[group[i]];
                const visit = (id, row) => {
                    if (people[id].row === undefined) {
                        people[id].row = row;
                        group.push(id);
                    }
                };

                person.parentsOf.forEach((f) => {
                    families[f].partners.forEach((id) => visit(id, person.row));
                    families[f].children.forEach((id) => visit(id, person.row + 1));
                });
                person.childOf.forEach((f) => {
                    families[f].partners.forEach((id) => visit(id, person.row - 1));
                    families[f].children.forEach((id) => visit(id, person.row));
                });
            }

            groups.push(group);
        });

        return groups;
    }

    const firstBirth = (people, family) => Math.min(...family.children.map((id) => people[id].birth || Infinity));

    /** Year of the wedding or, without it, of the first child. Unknown years come last. */
    const beginning = (people, family) => Math.min(family.start || firstBirth(people, family), 9999);

    /**
     * The partner whose marriages are counted on the label of a union; the label goes below the other one.
     * When both married several times: the selected person, otherwise the one who married the most.
     */
    function countedPartner(link, unions, selected) {
        if (link.far !== null && link.far !== undefined) {
            return link.partners.find((id) => id !== link.far);
        }

        const [a, b] = link.partners;

        if (unions[a].length > 1 && unions[b].length > 1 && link.partners.includes(selected)) {
            return selected;
        }

        return unions[a].length >= unions[b].length ? a : b;
    }

    /**
     * The unions of each person, from the first to the last, as indexes of families.
     *
     * Dates decide (wedding, or birth of the first child). A union without any date stays after the one that comes
     * before it in webtrees, where the order can be changed by hand: "families" of a person.
     */
    function orderUnions(people, families) {
        const unions = people.map(() => []);
        families.forEach((family, f) => family.partners.forEach((id) => unions[id].push(f)));

        return unions.map((list, id) => {
            const given = people[id].families || [];
            const place = (f) => (given.includes(families[f].id) ? given.indexOf(families[f].id) : given.length + f);
            let last = 0;

            return list.sort((a, b) => place(a) - place(b))
                .map((f, index) => {
                    const time = beginning(people, families[f]);
                    last = time < 9999 ? time : last;

                    return [last, index, f];
                })
                .sort((a, b) => a[0] - b[0] || a[1] - b[1])
                .map(([, , f]) => f);
        });
    }

    /** The first person of the group and all their ancestors. */
    function directLine(people, families, start) {
        const direct = new Set();
        const pending = [start];

        while (pending.length) {
            const id = pending.pop();

            if (!direct.has(id)) {
                direct.add(id);
                people[id].childOf.forEach((f) => pending.push(...families[f].partners));
            }
        }

        return direct;
    }

    /**
     * Partners of the same generation form one block: the partners of somebody who married several times stand from
     * the first to the last, from left to right.
     */
    function makeBlocks(people, families, group, direct) {
        const blocks = [];

        group.forEach((first) => {
            if (people[first].block) {
                return;
            }

            const members = [first];
            const block = { row: people[first].row, x: 0 };
            people[first].block = block;

            for (let i = 0; i < members.length; i++) {
                people[members[i]].parentsOf.forEach((f) => families[f].partners.forEach((id) => {
                    if (!people[id].block && people[id].row === block.row) {
                        people[id].block = block;
                        members.push(id);
                    }
                }));
            }

            const weight = (id) => people[id].parentsOf.length * 2 + (direct.has(id) ? 1 : 0);
            const main = members.reduce((best, id) => (weight(id) > weight(best) ? id : best));
            const left = new Set(members);
            const branch = (id) => {
                left.delete(id);
                const time = (other) => people[id].unions.findIndex((f) => families[f].partners.includes(other));
                const partners = [...new Set(people[id].parentsOf.flatMap((f) => families[f].partners))].filter((other) => left.has(other));
                partners.forEach((other) => left.delete(other));

                return partners.map((other, index) => [time(other), index, other]).sort((x, y) => (x[0] === y[0] ? x[1] - y[1] : x[0] - y[0]))
                    .map(([, , other]) => [other, ...branch(other).flat()]);
            };
            const partners = branch(main);
            // Between the first two, or next to the other parent of the direct line.
            const place = Math.min(partners.length, Math.max(1, partners.findIndex(([id]) => direct.has(main) && direct.has(id))));
            block.members = [...partners.slice(0, place).flatMap((list) => list.slice().reverse()), main, ...partners.slice(place).flat()];
            block.width = members.length * PITCH + GAP;
            blocks.push(block);
        });

        return blocks;
    }

    /**
     * Brothers and sisters always stand together, with their partners.
     *
     * A couple may join two sets of siblings: it then stands between them. Each set has two ends, so the sets
     * form chains. When somebody would need a third end, the couple stays with one of the two sets.
     */
    function makeChains(people, families, blocks) {
        const sets = new Map();

        blocks.forEach((block) => {
            block.sets = [];
            block.members.forEach((id) => {
                const f = people[id].childOf[0];

                if (f === undefined) {
                    return;
                }

                // Half-siblings belong to the same set: their parents are in the same block.
                const parent = families[f].partners.length ? people[families[f].partners[0]].block : families[f];
                const key = sets.get(parent) || sets.set(parent, new Map()).get(parent);
                const set = key.get(block.row) || key.set(block.row, { blocks: [], joints: [], people: [] }).get(block.row);

                set.people.push(id);

                if (!block.sets.includes(set)) {
                    block.sets.push(set);
                    set.blocks.push(block);
                    set.family = f;
                }
            });
        });

        // Somebody without siblings is free to stand anywhere.
        blocks.forEach((block) => {
            block.sets = block.sets.filter((set) => set.blocks.length > 1);
        });

        const root = (set) => (set.root ? root(set.root) : set);

        blocks.filter((block) => block.sets.length > 1)
            .sort((a, b) => b.direct - a.direct || Math.min(...b.sets.map((set) => set.blocks.length)) - Math.min(...a.sets.map((set) => set.blocks.length)))
            .forEach((block) => {
                const open = block.sets.filter((set) => set.joints.length < 2);
                const first = open[0] || block.sets[0];
                const second = open.find((set) => root(set) !== root(first));
                const kept = open.length && second ? [first, second] : [first];
                block.sets.filter((set) => !kept.includes(set)).forEach((set) => {
                    set.blocks = set.blocks.filter((other) => other !== block);
                });
                block.sets = kept;

                if (kept.length > 1) {
                    root(second).root = root(first);
                    first.joints.push(block);
                    second.joints.push(block);
                }
            });

        const childIn = (block) => block.members.find((id) => people[id].childOf.length);
        const age = (block) => people[childIn(block)].birth;
        const chains = [];
        const done = new Set();
        const all = [...new Set(blocks.flatMap((block) => block.sets))];

        // Starts from an end of each chain.
        all.sort((a, b) => a.joints.length - b.joints.length).forEach((first) => {
            if (done.has(first)) {
                return;
            }

            const parts = [];
            let joint = null;

            for (let set = first; set;) {
                done.add(set);
                const next = set.joints.find((block) => block !== joint);
                // Always from the same order, whoever is the first person of the group.
                const known = set.blocks.filter((block) => !set.joints.includes(block)).sort((a, b) => childIn(a) - childIn(b));
                const free = known.filter(age).sort((a, b) => age(a) - age(b));
                // Unknown dates stay next to the person that comes before them in the family.
                known.forEach((block, index) => free.includes(block) || free.splice(index ? free.indexOf(known[index - 1]) + 1 : 0, 0, block));
                parts.push(free);
                next && parts.push([next]);
                joint = next;
                set = next && next.sets.find((other) => !done.has(other));
            }

            chains.push({ row: first.blocks[0].row, parts, turned: false });
        });

        const placed = new Set(chains.flatMap((chain) => chain.parts.flat()));
        blocks.filter((block) => !placed.has(block)).forEach((block) => chains.push({ row: block.row, parts: [[block]], turned: false }));
        chains.forEach((chain) => {
            chain.width = chain.parts.flat().reduce((sum, block) => sum + block.width, 0);
            chain.parts.flat().forEach((block) => {
                block.chain = chain;
            });
        });

        return chains;
    }

    /** The blocks of a chain, from left to right. Turning a chain does not change the order of the ages. */
    const blocksOf = (chain, turned = chain.turned) => (turned ? chain.parts.slice().reverse() : chain.parts).flat();

    /**
     * How close everybody is to one person:
     * 1. partners, parents, grandparents, brothers and sisters, children and grandchildren;
     * 2. older ancestors, uncles and aunts, nephews, great-grandchildren, parents of the partners;
     * 3. the others.
     *
     * The children of a partner count as children.
     */
    function closeness(people, families, start, direct) {
        const parents = (id) => people[id].childOf.flatMap((f) => families[f].partners);
        const children = (id) => people[id].parentsOf.flatMap((f) => families[f].children);
        const partners = people[start].parentsOf.flatMap((f) => families[f].partners);
        const descendants = [start, ...partners].flatMap(children);
        const younger = descendants.flatMap(children);
        const others = [start, ...partners].flatMap((id) => people[id].parentsOf.flatMap((f) => (families[f].others || []).map((link) => link.id)));
        const hosts = families.filter((family) => (family.others || []).some((link) => link.id === start)).flatMap((family) => family.partners);
        const siblings = (id) => people[id].childOf.flatMap((f) => families[f].children).concat(parents(id).flatMap(children));
        const brothers = siblings(start);
        const first = new Set([start, ...partners, ...parents(start), ...parents(start).flatMap(parents), ...brothers, ...descendants, ...younger]);
        const second = new Set([
            ...direct, ...others, ...hosts, ...partners.flatMap(parents), ...parents(start).flatMap(siblings), ...brothers.flatMap(children), ...younger.flatMap(children),
        ]);

        return (id) => (first.has(id) ? 1 : second.has(id) ? 2 : 3);
    }

    /** Families of a block of partners that have children, the oldest first. */
    const marriages = (people, families, block) => [...new Set(block.members.flatMap((id) => people[id].parentsOf))].sort((a, b) => a - b)
        .filter((f) => families[f].children.length)
        .map((f) => [beginning(people, families[f]), f])
        .sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]))
        .map(([, f]) => f);

    /** The same families, from left to right. */
    const fromLeft = (people, families, block) => {
        const place = (f) => mean(families[f].partners.filter((id) => block.members.includes(id)).map((id) => block.members.indexOf(id)));

        return marriages(people, families, block).sort((a, b) => place(a) - place(b));
    };

    /** When a parent had several marriages, the partners stand in the order of the children, from left to right. */
    function lockParents(people, families, start) {
        const own = people[start].childOf[0];
        const parents = own === undefined ? [] : families[own].partners;

        if (parents.length !== 2 || people[parents[0]].block !== people[parents[1]].block) {
            return;
        }

        const block = people[parents[0]].block;
        const order = marriages(people, families, block);

        if (order.length < 2) {
            return;
        }

        const [other, main] = parents.slice().sort((a, b) => people[a].parentsOf.length - people[b].parentsOf.length);
        // More than two partners already stand in the right order.
        const wanted = block.members.length > 2 ? block.members.indexOf(other) < block.members.indexOf(main) : order[order.length - 1] !== own;

        if ((block.members.indexOf(other) < block.members.indexOf(main)) !== wanted) {
            block.members.reverse();
        }

        block.locked = true;

        if (block.sets.length > 1) {
            const place = (id) => block.chain.parts.findIndex((part) => part.some((candidate) => candidate !== block && block.sets.some((set) => set.people.includes(id) && set.blocks.includes(candidate))));
            block.chain.locked = true;
            block.chain.turned = (place(other) < place(main)) !== wanted;
        }
    }

    /**
     * Brothers and sisters from the oldest to the youngest, one marriage of the parents after the other, each with
     * their partner on the right. The family of a partner moves to the nearest end, or to the given side for the
     * first person of the group.
     */
    function sortChildren(people, families, row, parents, start, side) {
        const children = [...new Set(parents.flatMap((f) => {
            const known = families[f].children.filter((id) => people[id].birth).sort((a, b) => people[a].birth - people[b].birth || a - b);
            families[f].children.forEach((id, index, all) => known.includes(id) || known.splice(index ? known.indexOf(all[index - 1]) + 1 : 0, 0, id));

            return known;
        }))].filter((id) => row.includes(people[id].block));
        const sorted = [...new Set(children.map((id) => people[id].block))];

        if (sorted.length < 2) {
            return row;
        }

        const set = sorted[0].sets.find((candidate) => sorted.filter((block) => candidate.blocks.includes(block)).length > 1);
        const left = [];
        const right = [];
        sorted.forEach((block, index) => {
            if (block.members.length === 2 && !children.includes(block.members[0])) {
                block.members.reverse();
            }

            const other = block.sets.find((candidate) => candidate !== set && !candidate.blocks.every((member) => sorted.includes(member)));

            if (other) {
                // Everybody on the other side of the couple: first the brothers and sisters of the partner.
                const order = blocksOf(block.chain);
                const here = order.indexOf(block);
                const first = order.findIndex((member) => member !== block && other.blocks.includes(member));
                const kin = (first < here ? order.slice(0, here) : order.slice(here + 1)).filter((member) => !sorted.includes(member));
                const near = kin.filter((member) => other.blocks.includes(member));
                const far = kin.filter((member) => !other.blocks.includes(member));
                const before = block === start.block ? side === 'left' : index < sorted.length / 2;
                (before ? left : right).push(...((first < here) === before ? kin : before ? [...far.reverse(), ...near] : [...near, ...far.reverse()]));
            }
        });
        const moved = new Set([...sorted, ...left, ...right]);
        const place = row.findIndex((block) => sorted.includes(block));
        const rest = (list) => list.filter((block) => !moved.has(block));

        return [...rest(row.slice(0, place)), ...new Set([...left, ...sorted, ...right]), ...rest(row.slice(place))];
    }

    /** Several partners, with children: turned so that the oldest children are on the left. */
    function turnMarriages(people, families, block) {
        const order = marriages(people, families, block);

        if (order.length < 2 || block.locked) {
            return;
        }

        if (block.members.length > 2) {
            block.locked = true;

            return;
        }

        const now = fromLeft(people, families, block);

        if (now.indexOf(order[0]) > now.indexOf(order[order.length - 1])) {
            block.members.reverse();
        }

        block.locked = true;
    }

    /** Joins the chains of these children into one, whose order is fixed. The other rows adapt to it. */
    function lockChildren(people, families, parents, level, start, side) {
        const blocks = [...new Set(parents.flatMap((f) => families[f].children).map((id) => people[id].block))].filter((block) => block.row === level);

        if (blocks.length < 2) {
            return;
        }

        const chains = [...new Set(blocks.map((block) => block.chain))];
        const list = sortChildren(people, families, chains.flatMap((chain) => blocksOf(chain)), parents, start, side);
        const chain = { row: level, parts: [list], turned: false, locked: true, width: list.reduce((sum, block) => sum + block.width, 0) };
        list.forEach((block) => {
            block.chain = chain;
        });
        blocks.forEach((block) => {
            block.locked = block.locked || block.members.length === 2;
        });
    }

    /** Tries the family of the partner of the first person on both sides, and keeps the shortest lines. */
    function layoutGroup(people, families, group) {
        const start = people[group[0]];
        const partners = start.parentsOf.flatMap((f) => families[f].partners).filter((id) => id !== group[0]);
        const choice = group.length < 4000 && partners.some((id) => people[id].childOf.some((f) => families[f].children.length > 1));
        let best = null;

        (choice ? ['left', 'right'] : ['left']).forEach((side) => {
            group.forEach((id) => {
                people[id].block = undefined;
            });
            const result = arrange(people, families, group, side);
            const center = (family) => mean((family.partners.length ? family.partners : family.children).map((id) => people[id].x));
            // The lines of the close relatives matter more.
            const cost = [...new Set(group.flatMap((id) => people[id].childOf))].reduce((sum, f) => {
                const x = center(families[f]);
                const weight = families[f].partners.some((id) => people[id].tier < 3) ? 5 : 1;

                return sum + weight * families[f].children.reduce((total, id) => total + Math.abs(people[id].x - x), 0);
            }, 0);

            if (!best || cost < best.cost) {
                best = { cost, result, places: group.map((id) => [people[id].x, people[id].level, people[id].tier]) };
            }
        });
        group.forEach((id, index) => {
            [people[id].x, people[id].level, people[id].tier] = best.places[index];
            people[id].near = people[id].tier < 3 && group === people.first;
        });

        return best.result;
    }

    function arrange(people, families, group, side) {
        const direct = directLine(people, families, group[0]);
        const blocks = makeBlocks(people, families, group, direct);

        blocks.forEach((block) => {
            block.direct = block.members.some((id) => direct.has(id)) ? 1 : 0;
        });
        makeChains(people, families, blocks);
        lockParents(people, families, group[0]);

        // The chosen person among their brothers and sisters, then their children.
        const start = people[group[0]];
        const above = start.childOf.length && families[start.childOf[0]].partners.length ? people[families[start.childOf[0]].partners[0]].block : null;
        lockChildren(people, families, above ? fromLeft(people, families, above) : start.childOf, start.row, start, side);
        turnMarriages(people, families, start.block);
        lockChildren(people, families, fromLeft(people, families, start.block), start.row + 1, start, side);
        const top = Math.min(...blocks.map((block) => block.row));
        const rows = [];

        blocks.forEach((block) => {
            block.level = block.row - top;
            rows[block.level] = rows[block.level] || [];
        });

        const offset = (id) => (people[id].block.members.indexOf(id) + 0.5) * PITCH + GAP / 2;
        const personX = (id) => people[id].block.x + offset(id);
        // Partners who do not stand side by side: the children are below the one with the fewest marriages.
        const familyX = (family) => {
            const [a, b] = family.partners;

            if (family.partners.length === 2 && people[a].block === people[b].block && Math.abs(people[a].block.members.indexOf(a) - people[b].block.members.indexOf(b)) > 1) {
                return personX(people[a].parentsOf.length > people[b].parentsOf.length ? b : a);
            }

            return meanX(family) + aside(people, families, family);
        };
        const meanX = (family) => mean((family.partners.length ? family.partners : family.children).map(personX));
        const groupFamilies = [...new Set(group.flatMap((id) => people[id].parentsOf.concat(people[id].childOf)))].map((f) => families[f]);

        // First order: walk up to the oldest ancestors, then down through their descendants.
        const seen = new Set();
        const pending = [people[group[0]].block];

        while (pending.length) {
            const block = pending[pending.length - 1];

            if (seen.has(block)) {
                pending.pop();
                continue;
            }

            const parents = block.members.flatMap((id) => people[id].childOf)
                .flatMap((f) => families[f].partners).map((id) => people[id].block)
                .find((parent) => !seen.has(parent) && !pending.includes(parent));

            if (parents) {
                pending.push(parents);
                continue;
            }

            seen.add(block);
            pending.pop();
            rows[block.level].includes(block.chain) || rows[block.level].push(block.chain);
            block.members.flatMap((id) => people[id].parentsOf).concat(block.members.flatMap((id) => people[id].childOf))
                .flatMap((f) => families[f].children).map((id) => people[id].block).reverse()
                .forEach((child) => seen.has(child) || pending.push(child));
        }

        blocks.filter((block) => !seen.has(block)).forEach((block) => rows[block.level].includes(block.chain) || rows[block.level].push(block.chain));

        const put = (row, start) => row.flatMap((chain) => blocksOf(chain)).reduce((x, block) => {
            block.x = x;

            return x + block.width;
        }, start);
        const pack = () => rows.forEach((row) => {
            put(row, -row.reduce((sum, chain) => sum + chain.width, 0) / 2);
        });

        /** Where the relatives of a block would like it to be. */
        const wish = (block, up, down, tier = 3) => {
            const wishes = [];

            block.members.forEach((id) => {
                if (up) {
                    people[id].childOf.forEach((f) => families[f].partners.length && families[f].partners.every((p) => people[p].block.tier <= tier || tier === 3) && wishes.push(familyX(families[f]) - offset(id)));
                }

                if (down) {
                    people[id].parentsOf.forEach((f) => {
                        const family = families[f];
                        const children = tier === 3 ? family.children : family.children.filter((child) => people[child].block.tier <= tier);

                        if (children.length) {
                            // Where the line of this family leaves from, if everybody is here.
                            const inside = family.partners.filter((p) => people[p].block === block);
                            const from = inside.length === family.partners.length ? familyX(family) - block.x : mean(inside.map(offset));
                            wishes.push(mean(children.map(personX)) - from);
                        }
                    });
                }
            });

            return wishes.length ? mean(wishes) : null;
        };

        const length = () => groupFamilies.reduce((sum, family) => {
            const x = familyX(family);

            return sum + family.children.reduce((total, id) => total + Math.abs(personX(id) - x), 0);
        }, 0);

        /** Turns the blocks: each partner on the side of their own brothers, sisters and parents. */
        const orientCouples = () => blocks.forEach((block) => {
            if (block.members.length < 2 || block.locked) {
                return;
            }

            if (block.sets.length > 1) {
                const order = blocksOf(block.chain);
                const index = order.indexOf(block);
                const place = (neighbor) => block.members.findIndex((id) => block.sets.some((set) => set.people.includes(id) && neighbor && set.blocks.includes(neighbor)));
                const before = place(order[index - 1]);
                const after = place(order[index + 1]);

                if (before >= 0 && after >= 0 && before > after) {
                    block.members.reverse();
                }

                return;
            }

            const distance = () => block.members.reduce((sum, id) => sum + people[id].childOf.slice(0, 1).reduce((total, f) => (
                families[f].partners.length ? Math.abs(familyX(families[f]) - personX(id)) : total), 0), 0);
            const straight = distance();
            block.members.reverse();

            if (distance() >= straight) {
                block.members.reverse();
            }
        });

        pack();
        let best = { cost: Infinity };
        const remember = () => {
            const cost = length();

            if (cost < best.cost) {
                best = { cost, rows: rows.map((row) => row.slice()), turned: new Map(rows.flat().map((chain) => [chain, chain.turned])), members: new Map(blocks.map((block) => [block, block.members.slice()])) };
            }
        };
        remember();

        for (let sweep = 0; sweep < 14; sweep++) {
            const down = sweep % 2 === 0;
            const levels = [...rows.keys()];
            (down ? levels : levels.reverse()).forEach((level) => {
                const start = Math.min(...rows[level].map((chain) => blocksOf(chain)[0].x));
                rows[level].forEach((chain) => {
                    const wishes = new Map(blocksOf(chain).map((block) => [block, wish(block, down, !down)]));
                    const compare = (turned) => {
                        const gaps = [];
                        blocksOf(chain, turned).reduce((x, block) => {
                            wishes.get(block) !== null && gaps.push(wishes.get(block) - x);

                            return x + block.width;
                        }, 0);
                        const key = gaps.length ? mean(gaps) : null;

                        return { key, cost: gaps.reduce((sum, gap) => sum + Math.abs(gap - key), 0) };
                    };
                    const straight = compare(false);
                    const turned = compare(true);

                    if (!chain.locked && Math.abs(straight.cost - turned.cost) > 1) {
                        chain.turned = turned.cost < straight.cost;
                    }

                    chain.key = straight.key === null ? blocksOf(chain)[0].x + chain.width / 2 : (chain.turned ? turned : straight).key + chain.width / 2;
                });
                rows[level].sort((a, b) => a.key - b.key);
                put(rows[level], start);
            });
            orientCouples();
            pack();
            remember();
        }

        best.rows.forEach((row, level) => {
            rows[level] = row;
        });
        best.turned.forEach((turned, chain) => {
            chain.turned = turned;
        });
        best.members.forEach((members, block) => {
            block.members = members;
        });
        // From the row of the first person outwards, neighbors change places when their lines cross less.
        const own = people[group[0]].block.level;
        const uncross = (level, towards) => {
            const place = new Map(rows[towards].flatMap((chain) => blocksOf(chain)).map((block, index) => [block, index]));
            const ends = new Map(rows[level].map((chain) => [chain, blocksOf(chain).flatMap((block) => block.members.flatMap((id) => (towards > level
                ? people[id].parentsOf.filter((f) => families[f].partners.find((other) => people[other].block === block) === id).flatMap((f) => families[f].children)
                : people[id].childOf.flatMap((f) => families[f].partners.slice(0, 1))))).map((id) => place.get(people[id].block)).filter((index) => index !== undefined).sort((a, b) => a - b)]));
            const crossings = (left, right) => {
                let count = 0;
                let index = 0;
                ends.get(left).forEach((end) => {
                    while (index < ends.get(right).length && ends.get(right)[index] < end) {
                        index++;
                    }

                    count += index;
                });

                return count;
            };
            const row = rows[level];

            for (let pass = 0, changed = true; changed && pass < 30; pass++) {
                changed = false;

                for (let i = 1; i < row.length; i++) {
                    if (crossings(row[i], row[i - 1]) < crossings(row[i - 1], row[i])) {
                        [row[i - 1], row[i]] = [row[i], row[i - 1]];
                        changed = true;
                    }
                }
            }
        };

        for (let level = own - 1; level >= 0; level--) {
            uncross(level, level + 1);
        }

        for (let level = own + 1; level < rows.length; level++) {
            uncross(level, level - 1);
        }

        pack();
        rows.forEach((row, level) => {
            rows[level] = row.flatMap((chain) => blocksOf(chain));
        });

        // The closest relatives of the first person come first: side by side in the middle of their row, and placed
        // without looking at the others. Each following circle takes the room that is left on both sides.
        const close = closeness(people, families, group[0], direct);
        blocks.forEach((block) => {
            block.tier = Math.min(...block.members.map(close));
        });

        const settle = (row, low, high, mode, tier) => {
            let total = 0;
            const starts = row.map((block) => {
                const start = total;
                total += block.width;

                return start;
            });
            const wanted = row.map((block, index) => {
                const x = wish(block, mode !== 1, mode !== 0, tier);

                return (x === null ? block.x : x) - starts[index];
            });
            isotonic(wanted).forEach((x, index) => {
                row[index].x = Math.max(low, Math.min(high - total, x)) + starts[index];
            });
        };

        const placeAll = (sweeps = 62) => [1, 2, 3].forEach((tier) => {
            const zones = rows.map((row) => {
                const inner = row.filter((block) => block.tier < tier);
                const middle = inner.length ? row.indexOf(inner[inner.length >> 1]) : row.length;
                const mine = (wanted) => row.filter((block, index) => block.tier === tier && (index < middle) === wanted);

                return {
                    before: mine(true),
                    after: mine(false),
                    start: inner.length ? Math.min(...inner.map((block) => block.x)) - GAP * tier : Infinity,
                    end: inner.length ? Math.max(...inner.map((block) => block.x + block.width)) + GAP * tier : -Infinity,
                };
            });

            // Ends from the bottom to the top: everybody stands above the middle of their children.
            for (let sweep = 0; sweep < sweeps; sweep++) {
                const mode = sweep % 3;
                (mode === 1 ? zones.slice().reverse() : zones).forEach(({ before, after, start, end }) => {
                    settle(before, -Infinity, start, mode, tier);
                    settle(after, end, Infinity, mode, tier);
                });
            }
        });

        placeAll();

        /** On which side of the closest relatives a place in a row is: -1, 1, or 0 when none of them is there. */
        const sideOf = (level, x) => {
            const inner = rows[level].filter((block) => block.tier < 3);

            return inner.length ? Math.sign(x - (inner[0].x + inner[inner.length - 1].x + inner[inner.length - 1].width) / 2) : 0;
        };

        /**
         * The rows were put in order as a whole. Now that the closest relatives hold the middle, some brothers and
         * sisters stand on the wrong side of them, far from their own parents or children. They move, with their
         * descendants, when it makes the lines shorter.
         */
        const cost = () => groupFamilies.reduce((sum, family) => {
            const x = familyX(family);
            const weight = family.partners.some((id) => people[id].block.tier < 3) ? 5 : 1;
            const level = family.children.length && people[family.children[0]].block.level;
            // Children on the other side of the closest relatives than their parents: worth a much longer line elsewhere.
            const wrong = family.children.length && sideOf(level, x) * sideOf(level, mean(family.children.map(personX))) < 0;

            return sum + (wrong ? 60 * PITCH : 0) + weight * family.children.reduce((total, id) => total + Math.abs(personX(id) - x), 0);
        }, 0);
        const middleOf = (chain) => {
            const list = blocksOf(chain);

            return (list[0].x + list[list.length - 1].x + list[list.length - 1].width) / 2;
        };
        const aim = (chain, up, down) => {
            const gaps = blocksOf(chain).map((block) => [block, wish(block, up, down)]).filter(([, x]) => x !== null).map(([block, x]) => x - block.x);

            return gaps.length ? mean(gaps) : 0;
        };
        const free = [...new Set(blocks.map((block) => block.chain))].filter((chain) => blocksOf(chain).every((block) => block.tier === 3));
        const isFree = new Set(free);
        const move = (chain, x, moved) => {
            moved.add(chain);
            const level = blocksOf(chain)[0].level;
            const row = [...new Set(rows[level].map((block) => block.chain))].filter((other) => other !== chain);
            const next = row.findIndex((other) => middleOf(other) > x);
            const inner = row.map((other, index) => (blocksOf(other).some((block) => block.tier < 3) ? index : -1)).filter((index) => index >= 0);
            const wanted = next < 0 ? row.length : next;
            // Never among the closest relatives: at their edge, on the wanted side.
            const place = !inner.length ? wanted : sideOf(level, x) < 0 ? Math.min(wanted, inner[0]) : Math.max(wanted, inner[inner.length - 1] + 1);
            row.splice(place, 0, chain);
            rows[level] = row.flatMap((other) => blocksOf(other));
            const shift = x - middleOf(chain);
            blocksOf(chain).forEach((block) => {
                block.x += shift;
            });
            blocksOf(chain).flatMap((block) => block.members).flatMap((id) => people[id].parentsOf).flatMap((f) => families[f].children)
                .map((id) => people[id].block.chain)
                .filter((below) => isFree.has(below) && !moved.has(below))
                .forEach((below) => moved.has(below) || move(below, middleOf(below) + aim(below, true, false), moved));
        };
        // Another move may have made room: each set of siblings has a second chance.
        const tried = new Map();
        let now = cost();

        for (let trials = 0; trials < 80; trials++) {
            const wrong = free.filter((chain) => (tried.get(chain) || 0) < 2)
                .flatMap((chain) => [aim(chain, true, false), aim(chain, false, true)].map((gap) => ({ chain, gap })))
                .filter(({ chain, gap }) => Math.abs(gap) > 2 * PITCH && sideOf(blocksOf(chain)[0].level, middleOf(chain)) * sideOf(blocksOf(chain)[0].level, middleOf(chain) + gap) < 0)
                .sort((first, second) => Math.abs(second.gap) - Math.abs(first.gap))[0];

            if (!wrong) {
                break;
            }

            const before = { rows: rows.slice(), x: blocks.map((block) => block.x) };
            move(wrong.chain, middleOf(wrong.chain) + wrong.gap, new Set());
            placeAll(12);
            const then = cost();
            tried.set(wrong.chain, (tried.get(wrong.chain) || 0) + 1);

            if (then < now) {
                now = then;
            } else {
                before.rows.forEach((row, level) => {
                    rows[level] = row;
                });
                blocks.forEach((block, index) => {
                    block.x = before.x[index];
                });
            }
        }

        placeAll();

        const left = Math.min(...blocks.map((block) => block.x));
        const right = Math.max(...blocks.map((block) => block.x + block.width));
        group.forEach((id) => {
            people[id].x = personX(id) - left;
            people[id].level = people[id].block.level;
            people[id].tier = people[id].block.tier;
        });

        return { group, width: right - left, height: rows.length };
    }

    /**
     * @param {Array<{birth:number}>} source People. The position in the list identifies the person.
     * @param {Array<{partners:number[],children:number[]}>} links Families.
     * @param {number} focus The person to start from.
     */
    function layout(source, links, focus) {
        const people = source.map((person) => ({ birth: person.birth || 0, parentsOf: [], childOf: [] }));
        const families = links.map((family) => ({ ...family, partners: family.partners.slice(), children: family.children.slice() }));

        if (!people.length) {
            return { positions: [], rows: [], links: [], bounds: { x0: 0, x1: 1, y0: 0, y1: 1 }, radius: 1 };
        }

        families.forEach((family, f) => {
            family.partners.forEach((id) => people[id].parentsOf.push(f));
            family.children.forEach((id) => people[id].childOf.push(f));
        });

        orderUnions(source, families).forEach((unions, id) => {
            people[id].unions = unions;
        });

        const related = generations(people, families, focus);
        people.first = related[0];
        const groups = related.map((group) => layoutGroup(people, families, group));

        // Unconnected groups stand side by side, on the row that matches their years of birth.
        const yearOf = [];
        const learn = (group, shift) => group.group.forEach((id) => {
            if (people[id].birth) {
                (yearOf[people[id].level + shift] = yearOf[people[id].level + shift] || []).push(people[id].birth);
            }
        });
        learn(groups[0], 0);
        const known = Object.keys(yearOf);
        const reference = known.length ? { level: +known[0], year: median(yearOf[known[0]]) } : null;
        let x = 0;
        let lowest = 0;
        groups.forEach((group, index) => {
            let shift = 0;

            if (index && reference) {
                const shifts = group.group.filter((id) => people[id].birth)
                    .map((id) => Math.round((people[id].birth - reference.year) / 28) + reference.level - people[id].level);
                shift = shifts.length ? median(shifts) : 0;
            }

            group.group.forEach((id) => {
                people[id].x += x;
                people[id].level += shift;
            });
            lowest = Math.min(lowest, shift);
            x += group.width + PITCH;
        });
        people.forEach((person) => {
            person.level -= lowest;
        });

        // Horizontal lines of different families never share the same height.
        const count = Math.max(...people.map((person) => person.level)) + 1;
        const lanes = Array.from({ length: count }, () => []);
        const reserved = [];
        const lines = families.filter((family) => family.children.length || family.partners.length > 1 || (family.others || []).length).map((family) => {
            const anchor = family.partners.length ? family.partners : family.children;
            const far = apart(people, family);
            const shift = aside(people, families, family);
            const exact = far === null ? mean(anchor.map((id) => people[id].x)) + shift : people[far].x;
            // No tiny step in the line of an only child.
            const straight = family.partners.length && family.children.length === 1 && Math.abs(people[family.children[0]].x - exact) < 20;
            const center = straight ? people[family.children[0]].x : exact;
            const level = family.partners.length ? Math.max(...family.partners.map((id) => people[id].level)) : Math.max(0, people[family.children[0]].level - 1);
            const xs = family.children.map((id) => people[id].x).concat(center);

            const near = family.partners.some((id) => people[id].near) && (!family.children.length || family.children.some((id) => people[id].near));

            return { ...family, near, far, aside: shift !== 0, center, level, from: Math.min(...xs), to: Math.max(...xs), lane: 0 };
        });
        // The close relatives come first: their lines are the nearest to the cards.
        lines.slice().sort((a, b) => b.near - a.near || a.from - b.from).forEach((line) => {
            if (!line.children.length || line.to - line.from < 1) {
                return;
            }

            const row = lanes[line.level];

            const first = line.near ? 0 : reserved[line.level] || 0;
            let lane = row.findIndex((end, index) => index >= first && end + 12 < line.from);

            if (lane < 0) {
                lane = row.length;
            }

            reserved[line.level] = line.near ? Math.max(reserved[line.level] || 0, lane + 1) : first;

            row[lane] = line.to;
            line.lane = lane;
        });

        const tops = [0];

        for (let level = 1; level < count; level++) {
            tops[level] = tops[level - 1] + CARD_HEIGHT + 74 + Math.max(1, lanes[level - 1].length) * 12;
        }

        people.forEach((person) => {
            person.y = tops[person.level];
        });
        lines.forEach((line) => {
            line.y = tops[line.level];
            line.bus = line.y + CARD_HEIGHT / 2 + 54 + line.lane * 12;
        });

        const rows = tops.map((y, level) => {
            const members = [...people.keys()].filter((id) => people[id].level === level).sort((a, b) => people[a].x - people[b].x);

            return { y, members, year: median(members.map((id) => people[id].birth).filter(Boolean)) };
        });

        // Circle view: oldest generation in the center, same order, one ring per generation.
        const x0 = Math.min(...people.map((person) => person.x));
        const span = Math.max(1, Math.max(...people.map((person) => person.x)) - x0);
        let radius = 280;
        rows.forEach((row) => {
            radius = Math.max(radius + RING, row.members.length * SLOT / 5.95);
            row.radius = radius;
            const width = SLOT / radius;
            const room = Math.max(width, 6.1 - width);
            const limit = room - (row.members.length - 1) * width;
            isotonic(row.members.map((id, index) => (people[id].x - x0) / span * room - index * width)).forEach((value, index) => {
                const person = people[row.members[index]];
                person.angle = Math.max(0, Math.min(limit, value)) + index * width;
                person.radius = radius;
            });
        });

        return {
            positions: people.map((person) => ({
                x: person.x, y: person.y, near: Boolean(person.near), level: person.level, angle: person.angle, radius: person.radius,
                cx: Math.cos(person.angle + 1.66) * person.radius, cy: Math.sin(person.angle + 1.66) * person.radius,
            })),
            rows,
            links: lines,
            bounds: { x0: x0 - 100, x1: x0 + span + 100, y0: -CARD_HEIGHT / 2 - 20, y1: tops[count - 1] + CARD_HEIGHT / 2 + 20 },
            radius: radius + 300,
        };
    }

    return { layout, orderUnions, countedPartner, PITCH, CARD_WIDTH, CARD_HEIGHT, CELL, SLOT };
}));
