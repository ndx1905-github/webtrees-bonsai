/* Calculations for the timeline. No access to the page: also runs in Node.js for the tests. */
(function (root) {
    'use strict';

    /** Julian day number to a year with a fraction: 1914.5 is the middle of 1914. */
    const toYear = (day) => 2000 + (day - 2451544.5) / 365.2425;

    /** "1914-07" to a year with a fraction. */
    const readMonth = (text) => Number(text.slice(0, 4)) + (Number(text.slice(5, 7)) - 0.5) / 12;

    const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

    /**
     * Beginning and end of a life. "sure" says whether each end is known, or only guessed from the other events.
     * Null when nothing is dated.
     *
     * @param {Array} events Events of the person, with "from" and "to" in years
     */
    function lifeOf(person, events, now) {
        const births = events.filter((event) => event.kind === 'birth');
        const deaths = events.filter((event) => event.kind === 'death');
        const ends = events.flatMap((event) => [event.from, event.to]);

        if (!ends.length) {
            return null;
        }

        const from = births.length ? Math.min(...births.map((event) => event.from)) : Math.min(...ends);
        const to = deaths.length ? Math.min(...deaths.map((event) => event.to)) : person.dead ? Math.max(...ends) : now;

        return { from, to: Math.max(from, to), sure: [births.length > 0, deaths.length > 0 || !person.dead] };
    }

    /** Distance between the years of the axis: about one label every "room" pixels. */
    const step = (scale, room = 80) => [1, 2, 5, 10, 20, 50, 100].find((years) => years * scale >= room) || 100;

    /** Groups what would overlap on the screen. The items are in order of time. */
    function group(items, scale, room) {
        const groups = [];

        items.forEach((item) => {
            const last = groups[groups.length - 1];

            if (last && (item.at - last.at) * scale < room) {
                last.items.push(item);
            } else {
                groups.push({ at: item.at, items: [item] });
            }
        });

        return groups;
    }

    /** Parents, brothers and sisters, partners and children of a person, with the person. */
    function closeFamily(people, start) {
        const index = new Map(people.map((person, id) => [person.id, id]));
        const me = people[start];
        const found = new Set([start]);
        [...me.parents, ...me.partners].forEach((id) => index.has(id) && found.add(index.get(id)));
        people.forEach((person, id) => {
            if (person.parents.includes(me.id) || person.parents.some((parent) => me.parents.includes(parent))) {
                found.add(id);
            }
        });

        return found;
    }

    /** Identifiers of the regions of a place: a country may also belong to a continent. */
    function regionsOf(place, regions) {
        const parts = place.split(',').map(plain);

        return regions.filter((region) => region.plain.has(parts[parts.length - 1]) || (parts.length > 1 && parts.slice(1).some((part) => region.plain.has(part)))).map((region) => region.id);
    }

    /**
     * When somebody lived in each region: from an event there to the next event elsewhere.
     *
     * @returns {Map<string,Array<[number,number]>>} Periods, by region
     */
    function stays(events, life, regions) {
        const periods = new Map();
        const dated = events.filter((event) => event.place).map((event) => ({ ...event, regions: regionsOf(event.place, regions) }))
            .filter((event) => event.regions.length).sort((a, b) => a.from - b.from);
        dated.forEach((event, index) => event.regions.forEach((region) => {
            const next = dated.slice(index + 1).find((other) => !other.regions.includes(region));
            const list = periods.get(region) || periods.set(region, []).get(region);
            list.push([event.from, Math.max(event.to, next ? next.from : life.to)]);
        }));

        return periods;
    }

    /** Whether an event of history falls in one of the periods, one year more or less. */
    const during = (periods, from, to) => periods.some(([start, end]) => from <= end + 1 && to >= start - 1);

    /** The two world wars, with the years before and after that belong to the same journeys. */
    const WARS = [{ id: 'first', from: 1912, to: 1921 }, { id: 'second', from: 1935, to: 1948.5 }];

    /**
     * Steps of one person during a war, in order. Those without a date come last, unless the person has dated steps
     * in another war only.
     *
     * @param {Object} person "steps", and "end": the death of the person
     * @param {string} war    "first", "second" or "other"
     */
    function stepsOf(person, war) {
        const warOf = (step) => (WARS.find(({ from, to }) => step.at >= from && step.at <= to) || { id: 'other' }).id;
        const dated = person.steps.filter((step) => step.at !== null);
        const steps = dated.filter((step) => warOf(step) === war).sort((a, b) => a.at - b.at || a.to - b.to);
        const undated = person.steps.filter((step) => step.at === null);

        if (!steps.length && (dated.length || !undated.length)) {
            return [];
        }

        // Who died during the war: the death that webtrees knows ends the journey.
        const end = person.end;

        if (end && war !== 'other' && warOf(end) === war && !person.steps.some((step) => step.kind === 'death')) {
            steps.push(end);
        }

        return [...steps, ...undated];
    }

    /**
     * Where somebody is at a moment: { from, to, part }, "part" being how much of the way from one step to the next is
     * done. Null before the first step. People stay, then travel shortly before the next step.
     */
    function positionAt(steps, at) {
        const dated = steps.filter((step) => step.at !== null);
        const index = dated.findLastIndex((step) => step.at <= at);

        if (index < 0) {
            return null;
        }

        const [from, to] = [dated[index], dated[index + 1]];

        if (!to) {
            return { from, to: from, part: 0 };
        }

        const travel = Math.min(0.12, (to.at - from.at) / 2);

        return { from, to, part: travel ? Math.max(0, 1 - (to.at - at) / travel) : 0 };
    }

    root.BonsaiTime = { WARS, stepsOf, positionAt, toYear, readMonth, lifeOf, step, group, closeFamily, regionsOf, stays, during, plain };
}(typeof window === 'undefined' ? module.exports : window));
