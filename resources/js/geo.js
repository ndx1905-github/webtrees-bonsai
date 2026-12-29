/* Calculations for the map. No access to the page: also runs in Node.js for the tests. */
(function (root) {
    'use strict';

    const LIMIT = 85.0511;

    /** Longitude and latitude to a square of side 1 (Web Mercator, like most maps on the web). */
    function project(lng, lat) {
        const sine = Math.sin(Math.max(-LIMIT, Math.min(LIMIT, lat)) * Math.PI / 180);

        return [lng / 360 + 0.5, 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)];
    }

    function unproject(x, y) {
        return [(x - 0.5) * 360, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI];
    }

    /**
     * Points of a line of world.json, projected. A line that crosses the edge of the world goes on beyond it,
     * instead of jumping to the other side.
     */
    function decode(line) {
        const points = [];
        let lng = 0;
        let lat = 0;

        for (let i = 0; i < line.length; i += 2) {
            const step = line[i];
            lng += i && Math.abs(step) > 18000 ? step - Math.sign(step) * 36000 : step;
            lat += line[i + 1];
            points.push(project(lng / 100, lat / 100));
        }

        // The outline of Antarctica goes around the world: closed by the south pole.
        if (points.length > 2 && Math.abs(points[0][0] - points[points.length - 1][0]) > 0.9) {
            points.push([points[points.length - 1][0], 1], [points[0][0], 1]);
        }

        return points;
    }

    /** Groups the points that would overlap on the screen, the heaviest ones first. */
    function cluster(points, scale, distance) {
        const groups = [];

        points.slice().sort((a, b) => b.weight - a.weight).forEach((point) => {
            const near = groups.find((group) => Math.hypot(group.x - point.x, group.y - point.y) * scale < distance);

            if (near) {
                near.points.push(point);
                near.weight += point.weight;
            } else {
                groups.push({ x: point.x, y: point.y, weight: point.weight, points: [point] });
            }
        });

        return groups;
    }

    /** Dated events first, in order; then those without a date, which cannot be part of a journey. */
    const inOrder = (events) => events.filter((event) => event.day).sort((a, b) => a.day - b.day);

    /**
     * Moves of one person, from place to place.
     *
     * @param {Function} known Whether a place has coordinates
     */
    function journey(events, known) {
        const moves = [];
        let from = null;

        inOrder(events).filter((event) => known(event.place)).forEach((event) => {
            if (from !== null && from.place !== event.place) {
                moves.push({ from: from.place, to: event.place, year: event.year });
            }

            from = event;
        });

        return moves;
    }

    /** Last known place of a person who was alive that year, or null. */
    function whereAt(person, events, year, known) {
        const dated = inOrder(events).filter((event) => known(event.place));
        const first = person.birth || (dated.length ? dated[0].year : 0);
        const last = person.death || (person.birth ? person.birth + 100 : (dated.length ? dated[dated.length - 1].end : 0));

        if (!first || year < first || year > last) {
            return null;
        }

        const past = dated.filter((event) => event.year <= year);

        return past.length ? past[past.length - 1].place : null;
    }

    /** The person and everybody above ("parents") or below ("children"). */
    function lineage(people, start, direction) {
        const index = new Map(people.map((person, id) => [person.id, id]));
        const next = people.map(() => []);
        people.forEach((person, id) => person.parents.forEach((parent) => {
            if (index.has(parent)) {
                direction === 'parents' ? next[id].push(index.get(parent)) : next[index.get(parent)].push(id);
            }
        }));
        const found = new Set([start]);
        const pending = [start];

        while (pending.length) {
            next[pending.pop()].filter((id) => !found.has(id)).forEach((id) => {
                found.add(id);
                pending.push(id);
            });
        }

        return found;
    }

    root.BonsaiGeo = { project, unproject, decode, cluster, journey, whereAt, lineage };
}(typeof window === 'undefined' ? module.exports : window));
