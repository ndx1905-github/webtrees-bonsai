/**
 * Interactive family tree. Only draws what is visible, with a level of detail that depends on the zoom.
 */
(function () {
    'use strict';

    const { layout, orderUnions, countedPartner, PITCH, CARD_WIDTH, CARD_HEIGHT, CELL, SLOT } = window.BonsaiLayout;
    const HALF_WIDTH = CARD_WIDTH / 2;
    const HALF_HEIGHT = CARD_HEIGHT / 2;
    const START = 1.66; // Circle view: angle of the first person.
    const NEAR = 0.46;  // Zoom from which cards are complete.
    const MIDDLE = 0.2; // Zoom from which first names are readable.

    const root = document.getElementById('bonsai-tree');
    const settings = JSON.parse(root.dataset.settings);
    const text = settings.text;
    const canvas = document.getElementById('bonsai-view');
    const map = document.getElementById('bonsai-map');
    const status = document.getElementById('bonsai-status');
    const panel = document.getElementById('bonsai-panel');
    const layers = document.getElementById('bonsai-layers');
    const search = document.getElementById('bonsai-search');
    const legend = document.getElementById('bonsai-legend');
    const results = document.getElementById('bonsai-results');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const css = getComputedStyle(document.body);
    const token = (name) => css.getPropertyValue(`--${name}`).trim();
    const fonts = { display: token('display'), text: token('text') };
    const album = settings.style === 'album';
    const magazine = settings.style === 'magazine';
    const colors = Object.fromEntries(['ground', 'line', 'select', 'select-ink', 'photo', 'photo-ink', 'missing', 'missing-ink', 'neutral', 'layer-ink', 'page-ink', 'card', 'ink', 'muted', 'silhouette', 'silhouette-bg'].map((name) => [name, token(name)]));
    const palette = token('palette').split(',').map((color) => color.trim());
    const { keyOf, rankNames, assignColors, usualSpelling, placeChildren } = window.BonsaiNames;
    const plain = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

    function start(data) {
        const { people, families } = data;

        if (!people.length) {
            status.textContent = text.none;

            return;
        }

        const focus = Math.max(0, people.findIndex((person) => person.id === settings.focus));
        placeChildren(families);

        families.forEach((family, key) => { family.key = key; });
        const unionsOf = orderUnions(people, families);
        const circlePlan = layout(people, families, focus);
        const rings = circlePlan.rows.map((row) => ({ ...row, people: row.members.map((id) => people[id]) }));
        let placed = circlePlan;
        let center = people[focus];
        people.forEach((person, id) => {
            Object.assign(person, placed.positions[id], { key: plain(person.name), missing: person.missing || [], photos: person.photos || 0 });
        });
        let rows = rings;
        let links = placed.links;

        // Layers.
        const nameColors = new Map();
        const names = {
            birth: (person) => person.surname || '',
            married: (person) => person.married || person.surname || '',
            none: () => '',
        };
        const nameOf = (person) => names[state.color](person);
        const paint = () => people.forEach((person) => {
            person.colors = {
                birth: nameColors.get(keyOf(person.surname)) || colors.neutral,
                married: nameColors.get(keyOf(person.married || person.surname)) || colors.neutral,
                none: colors.neutral,
            };
        });
        paint();

        const state = { view: 'tree', color: 'birth', photos: true, missing: false, selected: people[focus] };
        const view = { k: 0.8, x: 0, y: 0, vx: 0, vy: 0, target: 0.8, anchor: null, flight: null };
        const pointers = new Map();
        const images = new Map();
        const labels = new Map();
        let queue = [];
        let loading = 0;
        let width = 1;
        let height = 1;
        let ratio = 1;
        let frame = 0;
        let before = 0;
        let moved = 0;
        let last = 0;
        let miniature = null;
        let motion = null;
        let rest = 0;
        let pen = canvas.getContext('2d');

        const circle = () => state.view === 'circle';
        const bounds = () => (circle() ? { x0: -circlePlan.radius, x1: circlePlan.radius, y0: -circlePlan.radius, y1: circlePlan.radius } : placed.bounds);
        /** Far away, generations keep a readable height: only the width shrinks. */
        const vertical = () => (circle() ? view.k : Math.max(view.k, Math.min(0.2, (height - 90) / (placed.bounds.y1 - placed.bounds.y0))));
        const fitting = () => {
            const box = bounds();

            return circle() ? (Math.min(width, height) - 20) / (box.x1 - box.x0) : Math.min(0.9, (width - 40) / (box.x1 - box.x0), Math.max(0.2, (height - 90) / (box.y1 - box.y0)));
        };
        const limit = (k) => Math.max(fitting(), Math.min(circle() ? 0.6 : 2.2, k));
        const world = (x, y) => [view.x + (x - width / 2) / view.k, view.y + (y - height / 2) / vertical()];
        const spot = (person) => (circle() ? [person.cx, person.cy] : [person.x, person.y]);

        function wake() {
            if (!frame) {
                before = performance.now();
                frame = requestAnimationFrame(tick);
            }
        }

        /** Stops the current movement. Nobody may stay between two places. */
        function arrive() {
            view.flight = null;

            if (motion) {
                motion(1);
                motion = null;
                miniature = null;
            }
        }

        function zoom(factor, x = width / 2, y = height / 2) {
            arrive();
            view.vx = view.vy = 0;
            view.target = limit(view.target * factor);
            view.anchor = [x, y, ...world(x, y)];
            wake();
        }

        function travel(x, y, k, duration) {
            const zoomed = limit(k);
            view.flight && motion && arrive();
            view.anchor = null;
            view.vx = view.vy = 0;

            if (calm.matches || !duration) {
                Object.assign(view, { x, y, k: zoomed, target: zoomed, flight: null });
            } else {
                const distance = Math.hypot(x - view.x, y - view.y);
                const seen = limit(Math.min(view.k, zoomed, width * 0.7 / Math.max(1, distance)));
                view.flight = { t: 0, duration, from: [view.x, view.y, view.k], to: [x, y, zoomed], dip: duration > 300 ? Math.max(0, Math.log(Math.min(view.k, zoomed) / seen)) : 0 };
            }

            wake();
        }

        function reach(person, k) {
            const [x, y] = spot(person);
            const distance = Math.hypot(x - view.x, y - view.y) * view.k;
            travel(x, y, circle() ? 0.2 : k || Math.max(0.7, view.k), distance > width ? 1100 : 550);
        }

        /** Gathers the family around a person. Everybody walks to their new place, and the view follows the person. */
        function gather(person, k, animate) {
            const from = people.map(({ x, y }) => [x, y]);
            const lines = links;
            center = person;
            placed = layout(people, families, people.indexOf(person));
            rows = placed.rows.map((row) => ({ ...row, people: row.members.map((id) => people[id]) }));
            links = placed.links;
            miniature = null;
            const to = placed.positions;
            const move = (t) => {
                const between = (a, b) => a + (b - a) * t;
                people.forEach((other, id) => {
                    other.x = between(from[id][0], to[id].x);
                    other.y = between(from[id][1], to[id].y);
                });
                links = t === 1 ? placed.links : placed.links.map((link, index) => {
                    const old = lines[index];
                    const now = { ...link };
                    ['center', 'from', 'to', 'y', 'bus'].forEach((key) => { now[key] = between(old[key], link[key]); });

                    return now;
                });
            };
            const place = to[people.indexOf(person)];
            people.forEach((other, id) => { other.near = to[id].near; });

            if (animate && !calm.matches) {
                motion = move;
                move(0);
                travel(place.x, place.y, k, 800);
                view.flight.dip = 0;
            } else {
                motion = null;
                move(1);
                travel(place.x, place.y, k, 0);
            }
        }

        function seeAll() {
            const box = bounds();
            travel((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, fitting(), 900);
        }

        function tick(now) {
            const elapsed = Math.max(1, Math.min(50, now - before));
            const box = bounds();
            let more = false;
            frame = 0;

            if (view.flight) {
                const flight = view.flight;
                flight.t = Math.min(1, flight.t + elapsed / flight.duration);
                const eased = flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - (2 - 2 * flight.t) ** 3 / 2;
                motion && motion(eased);
                view.x = flight.from[0] + (flight.to[0] - flight.from[0]) * eased;
                view.y = flight.from[1] + (flight.to[1] - flight.from[1]) * eased;
                view.k = view.target = Math.exp(Math.log(flight.from[2]) + Math.log(flight.to[2] / flight.from[2]) * eased - flight.dip * Math.sin(Math.PI * eased));
                more = flight.t < 1;

                if (!more) {
                    view.flight = null;
                    motion = null;
                    miniature = null;
                }
            } else if (view.anchor) {
                view.k *= (view.target / view.k) ** (calm.matches ? 1 : 1 - Math.exp(-elapsed / 70));
                more = Math.abs(view.target / view.k - 1) > 0.002;

                if (!more) {
                    view.k = view.target;
                }

                const [x, y, wx, wy] = view.anchor;
                view.x = wx - (x - width / 2) / view.k;
                view.y = wy - (y - height / 2) / vertical();

                if (!more) {
                    view.anchor = null;
                }
            } else if (!pointers.size && Math.hypot(view.vx, view.vy) > 0.02) {
                view.x += view.vx * elapsed / view.k;
                view.y += view.vy * elapsed / vertical();
                view.vx *= Math.exp(-elapsed / 280);
                view.vy *= Math.exp(-elapsed / 280);
                more = true;
            }

            if (!motion) {
                view.x = Math.max(box.x0, Math.min(box.x1, view.x));
                view.y = Math.max(box.y0, Math.min(box.y1, view.y));
            }

            draw();
            clearTimeout(rest);

            if (more) {
                before = now;
                frame = requestAnimationFrame(tick);
            } else {
                rest = setTimeout(settle, 150);
            }
        }

        const firstAfter = (list, x) => {
            let low = 0;
            let high = list.length;

            while (low < high) {
                const middle = low + high >> 1;

                if (list[middle].x < x) {
                    low = middle + 1;
                } else {
                    high = middle;
                }
            }

            return low;
        };

        function personAt(px, py) {
            const [x, y] = world(px, py);

            if (circle()) {
                const radius = Math.hypot(x, y);
                const row = rings.find((candidate) => Math.abs(candidate.radius - radius) < CELL / 2 + 20);
                let angle = Math.atan2(y, x) - START;

                while (angle < -0.09) {
                    angle += 2 * Math.PI;
                }

                return row ? row.people.find((person) => Math.abs(person.angle - angle) * radius < SLOT / 2) || null : null;
            }

            const row = rows.find((candidate) => Math.abs(candidate.y - y) < HALF_HEIGHT + 4 / vertical());

            if (!row) {
                return null;
            }

            const index = firstAfter(row.people, x);
            const near = [row.people[index - 1], row.people[index]].filter(Boolean).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];

            return near && Math.abs(near.x - x) < HALF_WIDTH + 5 / view.k ? near : null;
        }

        function picture(person) {
            if (!person.image) {
                return null;
            }

            const known = images.get(person);

            if (known) {
                return known.complete && known.naturalWidth ? known : null;
            }

            queue.push(person);

            return null;
        }

        /** Loads the portraits that are on the screen, a few at a time. */
        function loadPictures() {
            while (loading < 6 && queue.length) {
                const person = queue.shift();

                if (images.has(person)) {
                    continue;
                }

                const image = new Image();
                const done = () => {
                    loading--;
                    wake();
                };
                loading++;
                image.onload = done;
                image.onerror = done;
                image.src = person.image;
                images.set(person, image);
            }

            queue = [];
        }

        /** A photo that is already on the card needs no marker. */
        const hasMore = (person) => person.photos > (person.image ? 1 : 0);

        function badge(x, y, label, background, ink, right) {
            pen.font = `700 12px ${fonts.text}`;
            const size = pen.measureText(label).width + 14;
            const left = right ? x - size : x;
            pen.fillStyle = background;
            pen.beginPath();
            pen.roundRect(left, y, size, 20, album ? 10 : 0);
            pen.fill();
            pen.fillStyle = ink;
            pen.fillText(label, left + size / 2, y + 14.5);
        }

        function portrait(person, x, y, w, h) {
            const image = picture(person);

            if (image) {
                if (person.crop) {
                    // Centered on the face, in the proportions of the card.
                    const [centerX, centerY, cropWidth, cropHeight] = person.crop;
                    const sourceWidth = image.naturalWidth * cropWidth / 100;
                    const sourceHeight = Math.min(image.naturalHeight * cropHeight / 100, sourceWidth * h / w);
                    pen.drawImage(image, image.naturalWidth * centerX / 100 - sourceWidth / 2, image.naturalHeight * centerY / 100 - sourceHeight / 2, sourceWidth, sourceHeight, x, y, w, h);
                } else {
                    pen.drawImage(image, x, y, w, h);
                }

                return;
            }

            pen.fillStyle = colors['silhouette-bg'];
            pen.fillRect(x, y, w, h);
            pen.fillStyle = colors.silhouette;
            pen.beginPath();
            pen.ellipse(x + w / 2, y + h * 0.42, w * 0.15, h * 0.23, 0, 0, 7);
            pen.fill();
            pen.beginPath();
            pen.ellipse(x + w / 2, y + h, w * 0.34, h * 0.27, 0, Math.PI, 0);
            pen.fill();
        }

        /** Small symbol in the corner of the card. */
        function sexMark(sex, x, y, color) {
            if (sex !== 'F' && sex !== 'M') {
                return;
            }

            pen.strokeStyle = color;
            pen.lineWidth = 1.1;
            pen.beginPath();

            if (sex === 'F') {
                pen.arc(x, y - 2, 3, 0, 7);
                pen.moveTo(x, y + 1);
                pen.lineTo(x, y + 6);
                pen.moveTo(x - 2, y + 3.5);
                pen.lineTo(x + 2, y + 3.5);
            } else {
                pen.arc(x - 1, y + 1, 3, 0, 7);
                pen.moveTo(x + 1.2, y - 1.2);
                pen.lineTo(x + 4.5, y - 4.5);
                pen.moveTo(x + 1.8, y - 4.5);
                pen.lineTo(x + 4.5, y - 4.5);
                pen.lineTo(x + 4.5, y - 1.8);
            }

            pen.stroke();
        }

        function card(person, id) {
            const color = person.colors[state.color];
            const selected = person === state.selected;
            pen.save();
            pen.translate(person.x, person.y);

            if (album) {
                pen.rotate([-0.022, 0.014, -0.008, 0.02][id % 4]);
                pen.fillStyle = 'rgba(0,0,0,.32)';
                pen.fillRect(-HALF_WIDTH + 4, -HALF_HEIGHT + 5, CARD_WIDTH, CARD_HEIGHT);
            }

            if (selected) {
                pen.fillStyle = colors.select;
                pen.fillRect(-HALF_WIDTH - 6, -HALF_HEIGHT - 6, CARD_WIDTH + 12, CARD_HEIGHT + 12);
            }

            pen.fillStyle = magazine ? colors['page-ink'] : colors.card;
            pen.fillRect(-HALF_WIDTH, -HALF_HEIGHT, CARD_WIDTH, CARD_HEIGHT);
            portrait(person, magazine ? -HALF_WIDTH : -54, magazine ? -HALF_HEIGHT : -69, magazine ? CARD_WIDTH : 108, magazine ? 104 : 93);
            pen.fillStyle = color;

            if (album) {
                pen.fillRect(-30, -86, 60, 18);
            } else {
                pen.fillRect(-HALF_WIDTH, magazine ? 27 : 70, CARD_WIDTH, 7);
            }

            pen.fillStyle = magazine ? colors.card : colors.ink;
            pen.font = album ? `700 25px ${fonts.display}` : magazine ? `400 20px ${fonts.display}` : `600 15px ${fonts.display}`;
            pen.fillText(person.first, 0, magazine ? 55 : 46, 114);
            pen.font = `600 12px ${fonts.text}`;
            pen.fillText(person.life || '', 0, 64 + (magazine ? 7 : 0), 116);
            sexMark(person.sex, HALF_WIDTH - 12, magazine ? 66 : 60, magazine ? colors.card : colors.muted);
            pen.restore();

            if (state.photos && (hasMore(person) || person.story)) {
                badge(person.x - 66, person.y - 66, hasMore(person) ? `${person.photos} ${person.photos > 1 ? text.photos : text.onePhoto}` : text.story, colors.photo, colors['photo-ink'], false);
            }

            if (state.missing && person.missing.length) {
                badge(person.x + 66, person.y - 66, text[person.missing[0]] + (person.missing.length > 1 ? ` +${person.missing.length - 1}` : ''), colors.missing, colors['missing-ink'], true);
            }
        }

        function years(visible) {
            const near = visible.filter((person) => person.near);
            const births = (near.length ? near : visible).map((person) => person.birth).sort((a, b) => a - b);

            if (!births.length) {
                return '';
            }

            const first = births[0];
            const final = births[births.length - 1];

            // A long period is only worth its middle.
            return first === final ? String(first) : final - first <= 45 ? `${first}–${final}` : `± ${births[births.length >> 1]}`;
        }

        /** Partners who are not side by side are joined below the cards. */
        function bracketOf(link) {
            if (link.far === null || link.far === undefined) {
                return null;
            }

            const other = link.partners.find((id) => id !== link.far);
            const side = Math.sign(people[link.far].x - people[other].x);
            const rank = Math.max(0, unionsOf[other].indexOf(link.key));

            return { x0: people[other].x + side * (rank - 2) * 9, x1: people[link.far].x, y: link.y + HALF_HEIGHT + 28 + (rank % 3) * 5 };
        }

        const SHIFT = 30; // The line to a second family arrives beside the main one.

        /** Dashed lines from a family to the children that it adopted or fosters, and who also have their own parents. */
        function secondHome(link, thickness) {
            const bracket = bracketOf(link);
            const lane = link.y + HALF_HEIGHT + 45;
            pen.strokeStyle = colors.select;
            pen.lineWidth = thickness;
            pen.setLineDash([9, 7]);
            pen.beginPath();
            link.others.forEach(({ id }) => {
                pen.moveTo(link.center + 9, bracket ? bracket.y : link.partners.length > 1 ? link.y : link.y + HALF_HEIGHT);
                pen.lineTo(link.center + 9, lane);
                pen.lineTo(people[id].x + SHIFT, lane);
                pen.lineTo(people[id].x + SHIFT, people[id].y - HALF_HEIGHT);
            });
            pen.stroke();
            pen.setLineDash([]);
        }

        /** Says which children were adopted or are fostered. */
        function childLabels(link) {
            const kinds = [
                ...link.others.map(({ id, kind }) => [people[id], kind, SHIFT]),
                ...link.children.filter((id) => (link.kinds || {})[id]).map((id) => [people[id], link.kinds[id], 0]),
            ];
            kinds.forEach(([person, kind, shift]) => pill(person.x + shift, person.y - HALF_HEIGHT - 27, text[kind], true));
        }

        /** Two rings, like the usual signs: linked for a marriage, crossed out after a divorce, apart for another union. */
        function drawRings(x, y, kind) {
            const gap = kind === 'together' ? 7.5 : 4;
            pen.lineWidth = 1.8;
            pen.strokeStyle = pen.fillStyle;
            pen.beginPath();
            pen.arc(x - gap, y, 5, 0, 7);
            pen.moveTo(x + gap + 5, y);
            pen.arc(x + gap, y, 5, 0, 7);

            if (kind === 'together') {
                pen.moveTo(x - 2.5, y);
                pen.lineTo(x + 2.5, y);
            } else if (kind === 'divorced') {
                pen.moveTo(x - 5, y + 8);
                pen.lineTo(x + 5, y - 8);
            }

            pen.stroke();
        }

        function pill(x, y, words, strong, rings = '') {
            pen.font = `700 15px ${fonts.text}`;
            const sign = rings ? (rings === 'together' ? 27 : 20) : 0;
            const space = sign && words ? 6 : 0;
            const size = pen.measureText(words).width + sign + space + 16;
            pen.fillStyle = strong ? colors.select : colors.card;
            pen.beginPath();
            pen.roundRect(x - size / 2, y, size, 22, album ? 11 : 0);
            pen.fill();
            pen.fillStyle = strong ? colors['select-ink'] : colors.ink;
            pen.fillText(words, x + (sign + space) / 2, y + 16.5);

            if (rings) {
                drawRings(x - size / 2 + 8 + sign / 2, y + 11, rings);
            }
        }

        /** Order, years and end of a marriage, below the couple. */
        function union(link) {
            if (link.aside) {
                pill(link.center, link.y + HALF_HEIGHT + 3, text.unknownParent, true, 'together');

                return;
            }

            if (link.partners.length !== 2 || link.y - HALF_HEIGHT > view.y + height / vertical() || people[link.partners[0]].level !== people[link.partners[1]].level) {
                return;
            }

            const counted = countedPartner(link, unionsOf, people.indexOf(state.selected));
            const partner = link.partners.find((id) => id !== counted);
            const several = unionsOf[counted];
            const divorced = link.how === 'divorce';
            const many = several.length > 1;
            const end = many && link.how === 'before' ? link.start && '…' : (divorced || many) && link.end;
            const years = [link.start, end].filter(Boolean);
            const words = [
                many && `${several.indexOf(link.key) + 1}.`,
                many && link.how === 'before' && !link.start && link.end ? text.before.replace('{year}', link.end) : years.length === 2 ? years.join('–') : years.length && !link.start ? `…–${end}` : years[0],
                divorced ? text.divorce : many && link.how === 'death' && '†',
            ].filter(Boolean).join(' ');
            const rings = link.married ? (divorced ? 'divorced' : 'married') : many ? 'together' : '';
            const [a, b] = link.partners.map((id) => people[id].x);
            const x = (a + b) / 2;
            // After several marriages, the label is below the partner that it is about.

            if (divorced && link.far === null) {
                // Two strokes across the line: the usual sign for a divorce.
                pen.strokeStyle = colors.select;
                pen.lineWidth = 2;
                pen.beginPath();
                [-3, 3].forEach((shift) => {
                    pen.moveTo(x + shift - 3, link.y + 8);
                    pen.lineTo(x + shift + 3, link.y - 8);
                });
                pen.stroke();
            }

            if (words || rings) {
                pill(many ? people[partner].x : x, link.y + HALF_HEIGHT + 3, words, many, rings);
            }
        }

        function drawTree() {
            const ky = vertical();
            const k = view.k;
            const [left, top] = world(0, 0);
            const [right, bottom] = world(width, height);
            const project = () => pen.setTransform(ratio * k, 0, 0, ratio * ky, ratio * (width / 2 - view.x * k), ratio * (height / 2 - view.y * ky));
            project();
            const trace = (link) => {
                const partners = link.partners.map((id) => people[id].x);

                if (Math.max(link.to, ...partners) < left || Math.min(link.from, ...partners) > right || link.y > bottom || (link.y < top - 900 && link.bus < top - 900)) {
                    return;
                }

                const bracket = bracketOf(link);

                if (bracket) {
                    // Somebody else stands between them: the line goes below the cards.
                    pen.moveTo(bracket.x0, link.y + HALF_HEIGHT);
                    pen.lineTo(bracket.x0, bracket.y);
                    pen.lineTo(bracket.x1, bracket.y);
                    pen.lineTo(bracket.x1, link.y + HALF_HEIGHT);
                } else if (partners.length > 1) {
                    pen.moveTo(Math.min(...partners), link.y);
                    pen.lineTo(Math.max(...partners), link.y);
                }

                if (link.children.length) {
                    if (partners.length) {
                        pen.moveTo(link.center, bracket ? bracket.y : link.y);
                        pen.lineTo(link.center, link.bus);
                    }

                    pen.moveTo(link.from, link.bus);
                    pen.lineTo(link.to, link.bus);
                    link.children.forEach((id) => {
                        pen.moveTo(people[id].x, link.bus);
                        pen.lineTo(people[id].x, people[id].y - HALF_HEIGHT);
                    });
                }
            };

            // A distant line that only passes by, without anybody on the screen, says nothing.
            const touches = (link) => [link.center, ...link.partners.map((id) => people[id].x), ...link.children.map((id) => people[id].x), ...link.others.map(({ id }) => people[id].x)]
                .some((x) => x > left - HALF_WIDTH && x < right + HALF_WIDTH);

            // The lines of the close relatives stand out, and those of the chosen person even more.
            const chosen = people.indexOf(state.selected);
            const strength = (link) => (link.partners.includes(chosen) || link.children.includes(chosen) || link.others.some(({ id }) => id === chosen) ? 2 : link.near ? 1 : 0);
            [0, 1, 2].forEach((near) => {
                project();
                pen.beginPath();
                links.forEach((link) => strength(link) === near && (near || touches(link)) && trace(link));
                pen.setTransform(ratio, 0, 0, ratio, 0, 0);
                pen.strokeStyle = colors.line;
                pen.lineWidth = Math.max([2, 3.2, 5][near] * k, [0.6, 1, 2][near]);
                pen.globalAlpha = near ? 1 : k < 0.1 ? 0.55 : 0.4;
                pen.stroke();
                pen.globalAlpha = 1;
            });
            project();
            links.forEach((link) => link.others.length && (link.near || touches(link)) && secondHome(link, Math.max((strength(link) + 2) * k, 1.2) / k));
            pen.textAlign = 'center';
            rows.forEach((row) => {
                if (!motion && (row.y + HALF_HEIGHT + 20 < top || row.y - HALF_HEIGHT - 20 > bottom)) {
                    return;
                }

                // While people move, they are not sorted from left to right.
                for (let i = motion ? 0 : firstAfter(row.people, left - 90); i < row.people.length && (motion || row.people[i].x < right + 90); i++) {
                    const person = row.people[i];

                    if (motion && (Math.abs(person.x - (left + right) / 2) > (right - left) / 2 + 90 || Math.abs(person.y - (top + bottom) / 2) > (bottom - top) / 2 + HALF_HEIGHT + 20)) {
                        continue;
                    }

                    if (k > NEAR) {
                        card(person, row.members[i]);
                        continue;
                    }

                    const faded = state.missing && !person.missing.length;
                    const selected = person === state.selected;

                    if (selected) {
                        const size = Math.max(CARD_WIDTH + 24, 7 / k);
                        pen.fillStyle = colors.select;
                        pen.fillRect(person.x - size / 2, person.y - HALF_HEIGHT - 14, size, CARD_HEIGHT + 28);
                    }

                    pen.globalAlpha = faded ? 0.28 : 1;
                    pen.fillStyle = person.colors[state.color];
                    pen.fillRect(person.x - HALF_WIDTH, person.y - HALF_HEIGHT, CARD_WIDTH, CARD_HEIGHT);
                    pen.globalAlpha = 1;

                    if (k > MIDDLE && !faded) {
                        pen.fillStyle = colors['layer-ink'];
                        pen.font = album ? `700 38px ${fonts.display}` : `600 28px ${fonts.display}`;
                        pen.fillText(person.first, person.x, person.y + 2, 116);
                        pen.font = `600 25px ${fonts.text}`;
                        pen.fillText(person.birth || '', person.x, person.y + 40);
                    }
                }
            });

            if (k > NEAR) {
                links.forEach((link) => {
                    if (link.near || touches(link)) {
                        union(link);
                        childLabels(link);
                    }
                });
            }

            // Years of birth of each generation: those of the people on the screen, close relatives first.
            pen.setTransform(ratio, 0, 0, ratio, 0, 0);
            pen.globalAlpha = 0.86;
            pen.fillStyle = colors.ground;
            pen.fillRect(0, 0, 72, height);
            pen.globalAlpha = 1;
            pen.fillStyle = colors['page-ink'];
            pen.font = `600 12px ${fonts.text}`;
            pen.textAlign = 'left';
            rows.forEach((row) => {
                const y = (row.y - view.y) * ky + height / 2;

                if (y > 12 && y < height - 12) {
                    pen.fillText(years(row.people.filter((person) => person.birth && person.x > left && person.x < right)), 6, y + 4);
                }
            });
        }

        /** Names are drawn once, then reused while moving. */
        function label(person) {
            let image = labels.get(person);

            if (image) {
                return image;
            }

            if (labels.size > 1500) {
                labels.clear();
            }

            image = document.createElement('canvas');
            image.width = CELL * ratio / 2;
            image.height = 64 * ratio;
            const ink = image.getContext('2d');
            ink.scale(ratio / 2, ratio / 2);
            ink.fillStyle = colors['layer-ink'];
            ink.font = album ? `700 60px ${fonts.display}` : `600 48px ${fonts.text}`;
            ink.fillText(person.name, 18, 66, CELL - 80);
            ink.font = `600 36px ${fonts.text}`;
            ink.fillText(person.life || '', 18, 110, CELL - 36);
            labels.set(person, image);

            return image;
        }

        function drawCircle() {
            const k = view.k;
            const [left, top] = world(0, 0);
            const [right, bottom] = world(width, height);
            const scale = ratio * k;
            const originX = ratio * (width / 2 - view.x * k);
            const originY = ratio * (height / 2 - view.y * k);
            const point = (angle, radius) => [Math.cos(angle + START) * radius, Math.sin(angle + START) * radius];
            pen.setTransform(scale, 0, 0, scale, originX, originY);

            if (k > 0.02) {
                pen.beginPath();
                links.forEach((link) => {
                    if (!link.partners.length) {
                        return;
                    }

                    const partners = link.partners.map((id) => people[id]);
                    const angle = partners.reduce((sum, person) => sum + person.angle, 0) / partners.length;
                    const inner = Math.max(...partners.map((person) => person.radius)) + CELL / 2;
                    const from = point(angle, inner);
                    link.children.forEach((id) => {
                        const child = people[id];
                        const to = point(child.angle, child.radius - CELL / 2);

                        if (Math.max(from[0], to[0]) < left || Math.min(from[0], to[0]) > right || Math.max(from[1], to[1]) < top || Math.min(from[1], to[1]) > bottom) {
                            return;
                        }

                        pen.moveTo(...from);

                        if (k < 0.09) {
                            pen.lineTo(...to);
                        } else {
                            const middle = (inner + child.radius - CELL / 2) / 2;
                            pen.bezierCurveTo(...point(angle, middle), ...point(child.angle, middle), ...to);
                        }
                    });
                });
                pen.strokeStyle = colors.line;
                pen.lineWidth = Math.max(5, 0.6 / k);
                pen.stroke();
            }

            const margin = CELL / 2 + 80;
            people.forEach((person) => {
                if (person.cx < left - margin || person.cx > right + margin || person.cy < top - margin || person.cy > bottom + margin) {
                    return;
                }

                const angle = person.angle + START;
                const flip = Math.cos(angle) < 0 ? -1 : 1;
                const cos = Math.cos(angle) * flip;
                const sin = Math.sin(angle) * flip;
                pen.setTransform(scale * cos, scale * sin, -scale * sin, scale * cos, originX + scale * person.cx, originY + scale * person.cy);

                if (person === state.selected) {
                    const border = Math.max(22, 3 / k);
                    pen.fillStyle = colors.select;
                    pen.fillRect(-CELL / 2 - border, -64 - border, CELL + 2 * border, 128 + 2 * border);
                }

                pen.globalAlpha = state.missing && !person.missing.length ? 0.28 : 1;
                pen.fillStyle = person.colors[state.color];
                pen.fillRect(-CELL / 2, -64, CELL, 128);

                if (k > 0.115) {
                    pen.drawImage(label(person), -CELL / 2, -64, CELL, 128);
                }

                if (state.photos && (hasMore(person) || person.story) && k > 0.07) {
                    pen.fillStyle = colors['layer-ink'];
                    pen.beginPath();
                    pen.arc(CELL / 2 - 34, -26, 15, 0, 7);
                    pen.fill();
                }

                pen.globalAlpha = 1;
            });
        }

        function drawMap() {
            const box = bounds();
            const target = map.getContext('2d');
            const key = state.view + state.color + state.missing;
            let sx = map.width / (box.x1 - box.x0);
            let sy = map.height / (box.y1 - box.y0);
            let shift = 0;

            if (circle()) {
                sx = sy;
                shift = (map.width - map.height) / 2;
            }

            if (!miniature || miniature.key !== key) {
                const image = document.createElement('canvas');
                image.width = map.width;
                image.height = map.height;
                const ink = image.getContext('2d');
                ink.fillStyle = colors.card;
                ink.fillRect(0, 0, image.width, image.height);
                people.forEach((person) => {
                    const [x, y] = spot(person);
                    const w = circle() ? 2.4 : Math.max(1.4, CARD_WIDTH * sx);
                    const h = circle() ? 2.4 : CARD_HEIGHT * sy;
                    ink.globalAlpha = state.missing && !person.missing.length ? 0.25 : 1;
                    ink.fillStyle = person.colors[state.color];
                    ink.fillRect(shift + (x - box.x0) * sx - w / 2, (y - box.y0) * sy - h / 2, w, h);
                });
                miniature = { key, image };
            }

            target.drawImage(miniature.image, 0, 0);
            const w = Math.max(8, width / view.k * sx);
            const h = Math.max(8, height / vertical() * sy);
            target.strokeStyle = colors.ink;
            target.lineWidth = 3;
            target.strokeRect(shift + (view.x - box.x0) * sx - w / 2, (view.y - box.y0) * sy - h / 2, w, h);
        }

        function draw() {
            pen.setTransform(ratio, 0, 0, ratio, 0, 0);
            pen.fillStyle = colors.ground;
            pen.fillRect(0, 0, width, height);
            (circle() ? drawCircle : drawTree)();
            loadPictures();
            drawMap();
        }

        function resize() {
            width = canvas.parentElement.clientWidth;
            height = canvas.parentElement.clientHeight;
            ratio = Math.min(2, window.devicePixelRatio || 1);
            canvas.width = width * ratio;
            canvas.height = height * ratio;
            map.width = 400;
            map.height = 140;
            miniature = null;
            wake();
        }

        async function select(person, move, remember = true) {
            state.selected = person;
            settle(); // Their name gets a color at once.
            wake();

            // The back button of the browser returns to the previous person.
            if (remember && window.history.state !== person.id) {
                const address = new URL(window.location.href);
                address.searchParams.set('person', person.id);
                window.history.pushState(person.id, '', address);
            }

            if (!circle() && person !== center) {
                gather(person, typeof move === 'number' ? move : Math.max(0.5, view.k), true);
            } else if (move) {
                reach(person, move === true ? 0 : move);
            }

            panel.hidden = false;
            panel.setAttribute('aria-busy', 'true');

            if (person.private) {
                const title = document.createElement('h2');
                const note = document.createElement('p');
                title.textContent = person.name;
                note.textContent = text.private;
                panel.replaceChildren(title, note);
            } else {
                try {
                    const response = await fetch(settings.panel.replace('XREF', encodeURIComponent(person.id)), { credentials: 'same-origin' });

                    if (!response.ok) {
                        throw new Error(String(response.status));
                    }

                    const content = await response.text();

                    // Another person may have been selected in the meantime.
                    if (state.selected === person) {
                        panel.innerHTML = content;
                        panel.scrollTop = 0;
                        explainColor();
                    }
                } catch (error) {
                    panel.textContent = text.error;
                }
            }

            panel.removeAttribute('aria-busy');
        }

        const onScreen = () => people.filter((person) => {
            const [x, y] = spot(person);

            return Math.abs(x - view.x) < width / 2 / view.k && Math.abs(y - view.y) < height / 2 / vertical();
        });

        /** Gives the colors to the names on the screen, once the view is still. */
        function settle() {
            if (assignColors(nameColors, rankNames(state.selected, onScreen(), nameOf), palette)) {
                paint();
                miniature = null;
                wake();
            }

            refreshLegend();
        }

        /** The family names of the people on the screen, and their colors. */
        function refreshLegend() {
            const visible = onScreen();
            const used = new Set(visible.concat(state.selected).map((person) => person.colors[state.color]));
            const spelling = usualSpelling(people.map(nameOf));
            const entries = rankNames(state.selected, visible, nameOf)
                .filter((key) => nameColors.has(key)).map((key) => [spelling.get(key), nameColors.get(key)]);

            if (entries.length && used.has(colors.neutral)) {
                entries.push([text.others, colors.neutral]);
            }

            legend.replaceChildren(...entries.map(([name, color]) => {
                const item = document.createElement('span');
                const mark = document.createElement('i');
                mark.style.background = color;
                item.append(mark, name);

                return item;
            }));
        }

        /** Says what the color of the selected person means. */
        function explainColor() {
            const line = panel.querySelector('[data-layer]');
            const person = state.selected;
            const name = nameOf(person);

            if (!line) {
                return;
            }

            const mark = document.createElement('i');
            mark.style.background = person.colors[state.color];
            line.replaceChildren(mark, name || '');
            line.hidden = !name;
        }

        const position = (event) => {
            const box = canvas.getBoundingClientRect();

            return [event.clientX - box.left, event.clientY - box.top];
        };

        canvas.addEventListener('wheel', (event) => {
            event.preventDefault();
            const delta = Math.max(-240, Math.min(240, event.deltaY * (event.deltaMode === 1 ? 20 : 1)));
            zoom(Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.0018)), ...position(event));
        }, { passive: false });

        canvas.addEventListener('pointerdown', (event) => {
            canvas.setPointerCapture(event.pointerId);
            pointers.set(event.pointerId, position(event));
            moved = pointers.size > 1 ? 99 : 0;
            arrive();
            Object.assign(view, { anchor: null, target: view.k, vx: 0, vy: 0 });
            last = performance.now();
            canvas.style.cursor = 'grabbing';
        });

        canvas.addEventListener('pointermove', (event) => {
            const now = position(event);

            if (!pointers.has(event.pointerId)) {
                canvas.style.cursor = personAt(...now) ? 'pointer' : 'grab';

                return;
            }

            const previous = pointers.get(event.pointerId);

            if (pointers.size === 2) {
                const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
                const distance = (point) => Math.max(1, Math.hypot(point[0] - other[0], point[1] - other[1]));
                const [wx, wy] = world((previous[0] + other[0]) / 2, (previous[1] + other[1]) / 2);
                view.k = view.target = limit(view.k * distance(now) / distance(previous));
                view.x = wx - ((now[0] + other[0]) / 2 - width / 2) / view.k;
                view.y = wy - ((now[1] + other[1]) / 2 - height / 2) / vertical();
            } else {
                const time = performance.now();
                const elapsed = Math.max(4, time - last);
                const dx = now[0] - previous[0];
                const dy = now[1] - previous[1];
                last = time;
                moved += Math.abs(dx) + Math.abs(dy);
                view.x -= dx / view.k;
                view.y -= dy / vertical();
                view.vx = view.vx * 0.6 - dx / elapsed * 0.4;
                view.vy = view.vy * 0.6 - dy / elapsed * 0.4;
            }

            pointers.set(event.pointerId, now);
            wake();
        });

        const release = (event) => {
            if (!pointers.delete(event.pointerId)) {
                return;
            }

            canvas.style.cursor = 'grab';

            if (event.type === 'pointerup' && moved < 6) {
                const person = personAt(...position(event));
                view.vx = view.vy = 0;

                if (person) {
                    select(person, view.k < (circle() ? 0.13 : 0.5) ? 0.85 : false);
                }
            }

            if (calm.matches || performance.now() - last > 80) {
                view.vx = view.vy = 0;
            }

            wake();
        };
        canvas.addEventListener('pointerup', release);
        canvas.addEventListener('pointercancel', release);

        canvas.addEventListener('keydown', (event) => {
            const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];

            if (step) {
                event.preventDefault();
                travel(view.x + step[0] * 140 / view.k, view.y + step[1] * 140 / vertical(), view.k, 160);
            } else if (event.key === '+' || event.key === '=') {
                zoom(1.4);
            } else if (event.key === '-') {
                zoom(1 / 1.4);
            }
        });

        const jump = (event) => {
            if (event.type === 'pointermove' && !event.buttons) {
                return;
            }

            const place = map.getBoundingClientRect();
            const box = bounds();
            const wide = circle() ? (box.y1 - box.y0) * place.width / place.height : box.x1 - box.x0;
            arrive();
            view.anchor = null;
            view.x = (box.x0 + box.x1) / 2 + ((event.clientX - place.left) / place.width - 0.5) * wide;
            view.y = box.y0 + (event.clientY - place.top) / place.height * (box.y1 - box.y0);
            wake();
        };
        map.addEventListener('pointerdown', jump);
        map.addEventListener('pointermove', jump);

        root.querySelectorAll('[data-zoom]').forEach((button) => button.addEventListener('click', () => ({
            in: () => zoom(1.6), out: () => zoom(1 / 1.6), all: seeAll, back: () => reach(state.selected, 0.85),
        })[button.dataset.zoom]()));

        panel.addEventListener('click', (event) => {
            const other = event.target.closest('[data-person]');
            const partner = other && people.find((person) => person.id === other.dataset.person);

            if (partner && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                event.preventDefault();
                select(partner, true);
            } else if (event.target.closest('[data-center]')) {
                reach(state.selected, 0.85);
            }
        });

        layers.addEventListener('submit', (event) => event.preventDefault());
        layers.addEventListener('change', () => {
            const values = new FormData(layers);
            const changed = values.get('view') !== state.view;
            Object.assign(state, { view: values.get('view'), color: values.get('color'), photos: values.has('photos'), missing: values.has('missing') });
            settle();
            explainColor();

            if (changed) {
                arrive();
                view.anchor = null;

                if (circle()) {
                    travel(0, 0, 0, 0);
                } else if (state.selected !== center) {
                    gather(state.selected, 0.78, false);
                } else {
                    travel(state.selected.x, state.selected.y, 0.78, 0);
                }
            }

            wake();
        });

        search.addEventListener('input', () => {
            const words = plain(search.value).split(/\s+/).filter(Boolean);
            const found = words.join('').length < 2 ? [] : people.filter((person) => words.every((word) => person.key.includes(word))).slice(0, 8);
            results.hidden = words.join('').length < 2;
            results.replaceChildren(...found.map((person) => {
                const button = document.createElement('button');
                const name = document.createElement('strong');
                const life = document.createElement('span');
                button.type = 'button';
                name.textContent = person.name;
                life.textContent = person.life || '';
                button.append(name, life);
                button.addEventListener('click', () => {
                    results.hidden = true;
                    search.value = '';
                    select(person, 0.85);
                });

                return button;
            }));

            if (!found.length) {
                results.textContent = text.none;
            }
        });
        search.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                results.hidden = true;
            } else if (event.key === 'Enter') {
                event.preventDefault();
                results.querySelector('button')?.click();
            }
        });
        document.addEventListener('click', (event) => {
            if (!event.target.closest('.bonsai-search')) {
                results.hidden = true;
            }
        });

        status.textContent = `${people.length.toLocaleString(settings.language)} ${text.people}`;
        resize();
        new ResizeObserver(resize).observe(canvas.parentElement);
        travel(state.selected.x, state.selected.y, 0.78, 0);
        window.history.replaceState(state.selected.id, '');
        select(state.selected, false, false);
        window.addEventListener('popstate', (event) => {
            const person = people.find((other) => other.id === event.state);
            person && select(person, true, false);
        });
        Promise.all([`700 25px ${fonts.display}`, `600 12px ${fonts.text}`].map((font) => document.fonts.load(font))).then(() => {
            labels.clear();
            wake();
        });

        // For the tests.
        root.bonsai = { state, view, people, draw, select, fitting, personAt, travel, screen: (person) => { const [x, y] = spot(person); return [(x - view.x) * view.k + width / 2, (y - view.y) * vertical() + height / 2]; } };
    }

    fetch(settings.data, { credentials: 'same-origin' })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
        .then(start)
        .catch((error) => {
            status.textContent = text.error;
            console.error(error);
        });
}());
