/**
 * Places every person of a family tree, whatever its shape: several partners, cousins, missing parents,
 * marriages between relatives, unconnected branches.
 *
 * One row per generation. Partners stand side by side. Within a row, people are ordered to stay close
 * to their parents and children. No dependency on the page: this file can run in Node for the tests.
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

    /** Partners of the same generation form one block; whoever has the most partners stands in the middle. */
    function makeBlocks(people, families, group) {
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

            members.sort((a, b) => people[b].parentsOf.length - people[a].parentsOf.length);
            const line = [];
            members.forEach((id, index) => (index % 2 ? line.push(id) : line.unshift(id)));
            block.members = line;
            block.width = line.length * PITCH + GAP;
            blocks.push(block);
        });

        return blocks;
    }

    function layoutGroup(people, families, group) {
        const blocks = makeBlocks(people, families, group);
        const top = Math.min(...blocks.map((block) => block.row));
        const rows = [];

        blocks.forEach((block) => {
            block.level = block.row - top;
            rows[block.level] = rows[block.level] || [];
        });

        const offset = (id) => (people[id].block.members.indexOf(id) + 0.5) * PITCH + GAP / 2;
        const personX = (id) => people[id].block.x + offset(id);
        const familyX = (family) => mean((family.partners.length ? family.partners : family.children).map(personX));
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
            rows[block.level].push(block);
            block.members.flatMap((id) => people[id].parentsOf).concat(block.members.flatMap((id) => people[id].childOf))
                .flatMap((f) => families[f].children).map((id) => people[id].block).reverse()
                .forEach((child) => seen.has(child) || pending.push(child));
        }

        blocks.filter((block) => !seen.has(block)).forEach((block) => rows[block.level].push(block));

        const pack = () => rows.forEach((row) => {
            let x = -row.reduce((sum, block) => sum + block.width, 0) / 2;
            row.forEach((block) => {
                block.x = x;
                x += block.width;
            });
        });

        /** Where the relatives of a block would like it to be. */
        const wish = (block, up, down) => {
            const wishes = [];

            block.members.forEach((id) => {
                if (up) {
                    people[id].childOf.forEach((f) => families[f].partners.length && wishes.push(familyX(families[f]) - offset(id)));
                }

                if (down) {
                    people[id].parentsOf.forEach((f) => {
                        const family = families[f];

                        if (family.children.length) {
                            wishes.push(mean(family.children.map(personX)) - mean(family.partners.filter((p) => people[p].block === block).map(offset)));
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

        const orientCouples = () => blocks.forEach((block) => {
            if (block.members.length !== 2) {
                return;
            }

            const [left, right] = block.members.map((id) => {
                const known = people[id].childOf.map((f) => families[f]).filter((family) => family.partners.length);

                return known.length ? familyX(known[0]) : null;
            });

            if ((left !== null && right !== null && left > right) || (left === null && right !== null && right < block.x) || (right === null && left !== null && left > block.x + block.width)) {
                block.members.reverse();
            }
        });

        pack();
        let best = { cost: Infinity };
        const remember = () => {
            const cost = length();

            if (cost < best.cost) {
                best = { cost, rows: rows.map((row) => row.slice()), members: new Map(blocks.map((block) => [block, block.members.slice()])) };
            }
        };
        remember();

        for (let sweep = 0; sweep < 14; sweep++) {
            const down = sweep % 2 === 0;
            const levels = [...rows.keys()];
            (down ? levels : levels.reverse()).forEach((level) => {
                rows[level].forEach((block) => {
                    const x = wish(block, down, !down);
                    block.key = x === null ? block.x : x;
                });
                rows[level].sort((a, b) => a.key - b.key);
                let x = Math.min(...rows[level].map((block) => block.x));
                rows[level].forEach((block) => {
                    block.x = x;
                    x += block.width;
                });
            });
            orientCouples();
            pack();
            remember();
        }

        best.rows.forEach((row, level) => {
            rows[level] = row;
        });
        best.members.forEach((members, block) => {
            block.members = members;
        });
        pack();

        for (let sweep = 0; sweep < 60; sweep++) {
            const mode = sweep % 3;
            const levels = [...rows.keys()];
            (mode === 1 ? levels.reverse() : levels).forEach((level) => {
                const row = rows[level];
                let before = 0;
                const starts = row.map((block) => {
                    const start = before;
                    before += block.width;

                    return start;
                });
                const wanted = row.map((block, index) => {
                    const x = wish(block, mode !== 1, mode !== 0);

                    return (x === null ? block.x : x) - starts[index];
                });
                isotonic(wanted).forEach((x, index) => {
                    row[index].x = x + starts[index];
                });
            });
        }

        const left = Math.min(...blocks.map((block) => block.x));
        const right = Math.max(...blocks.map((block) => block.x + block.width));
        group.forEach((id) => {
            people[id].x = personX(id) - left;
            people[id].level = people[id].block.level;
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
        const families = links.map((family) => ({ partners: family.partners.slice(), children: family.children.slice() }));

        if (!people.length) {
            return { positions: [], rows: [], links: [], bounds: { x0: 0, x1: 1, y0: 0, y1: 1 }, radius: 1 };
        }

        families.forEach((family, f) => {
            family.partners.forEach((id) => people[id].parentsOf.push(f));
            family.children.forEach((id) => people[id].childOf.push(f));
        });

        const groups = generations(people, families, focus).map((group) => layoutGroup(people, families, group));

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
        const lines = families.filter((family) => family.children.length || family.partners.length > 1).map((family) => {
            const anchor = family.partners.length ? family.partners : family.children;
            const center = mean(anchor.map((id) => people[id].x));
            const level = family.partners.length ? Math.max(...family.partners.map((id) => people[id].level)) : Math.max(0, people[family.children[0]].level - 1);
            const xs = family.children.map((id) => people[id].x).concat(center);

            return { ...family, center, level, from: Math.min(...xs), to: Math.max(...xs), lane: 0 };
        });
        lines.slice().sort((a, b) => a.from - b.from).forEach((line) => {
            if (!line.children.length || line.to - line.from < 1) {
                return;
            }

            const row = lanes[line.level];
            let lane = row.findIndex((end) => end + 12 < line.from);

            if (lane < 0) {
                lane = row.length;
            }

            row[lane] = line.to;
            line.lane = lane;
        });

        const tops = [0];

        for (let level = 1; level < count; level++) {
            tops[level] = tops[level - 1] + CARD_HEIGHT + 44 + Math.max(1, lanes[level - 1].length) * 12;
        }

        people.forEach((person) => {
            person.y = tops[person.level];
        });
        lines.forEach((line) => {
            line.y = tops[line.level];
            line.bus = line.y + CARD_HEIGHT / 2 + 24 + line.lane * 12;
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
                x: person.x, y: person.y, level: person.level, angle: person.angle, radius: person.radius,
                cx: Math.cos(person.angle + 1.66) * person.radius, cy: Math.sin(person.angle + 1.66) * person.radius,
            })),
            rows,
            links: lines,
            bounds: { x0: x0 - 100, x1: x0 + span + 100, y0: -CARD_HEIGHT / 2 - 20, y1: tops[count - 1] + CARD_HEIGHT / 2 + 20 },
            radius: radius + 300,
        };
    }

    return { layout, PITCH, CARD_WIDTH, CARD_HEIGHT, CELL, SLOT };
}));
