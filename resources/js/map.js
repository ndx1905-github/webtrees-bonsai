/* The map: who lived where, and when. */
(function () {
    'use strict';

    const root = document.getElementById('bonsai-places-map');
    const settings = JSON.parse(root.dataset.settings);
    const text = settings.text;
    const { project, unproject, decode, cluster, journey, whereAt, lineage } = window.BonsaiGeo;
    const { plain, send, suggestPlaces } = window.Bonsai;
    const byId = (id) => document.getElementById(id);
    const ground = byId('bonsai-ground');
    const canvas = byId('bonsai-view');
    const panel = byId('bonsai-panel');
    const status = byId('bonsai-status');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const css = getComputedStyle(document.body);
    const token = (name) => css.getPropertyValue(`--${name}`).trim();
    const colors = Object.fromEntries(['sea', 'land', 'border', 'action', 'action-ink', 'select', 'select-ink', 'card', 'ink'].map((name) => [name, token(name)]));
    const font = token('text');
    const TILE = 256;
    const DETAILED = 6.5; // Zoom from which the detailed map replaces the drawing.
    const MANY = 40; // Above this number of people, their journeys would hide the map.
    const KINDS = ['birth', 'marriage', 'home', 'death', 'other'];

    function element(tag, properties, ...children) {
        const node = Object.assign(document.createElement(tag), properties);
        node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));

        return node;
    }

    const button = (label, action, className = 'bonsai-button') => element('button', { type: 'button', className, textContent: label, onclick: action });

    function start(data, world) {
        const { people, events, photos, places } = data;
        const eventsOf = people.map(() => []);
        events.forEach((event) => eventsOf[event.person].push(event));
        places.forEach((place) => { place.short = place.name.split(', ')[0]; });
        const known = (index) => places[index].lat !== null;
        const land = world.land.map((rings) => rings.map(decode));
        const borders = world.borders.map(decode);
        const state = { who: 'all', person: null, kinds: new Set([...KINDS, 'photo']), year: null, place: null, locating: null, candidate: null, found: [] };
        const view = { x: 0.5, y: 0.35, z: 3, flight: null };
        let width = 0;
        let height = 0;
        let ratio = 1;
        let marks = [];
        let moves = [];
        let frame = 0;
        let playing = 0;
        let stale = true;

        const size = () => TILE * 2 ** view.z;
        const screen = (x, y) => [(x - view.x) * size() + width / 2, (y - view.y) * size() + height / 2];
        const world2 = (px, py) => [view.x + (px - width / 2) / size(), view.y + (py - height / 2) / size()];

        /* What to show */

        function chosenPeople() {
            if (state.person === null || state.who === 'all') {
                return new Set(people.keys());
            }

            return state.who === 'person' ? new Set([state.person]) : lineage(people, state.person, state.who);
        }

        function shownEvents() {
            const chosen = chosenPeople();

            return events.filter((event) => chosen.has(event.person) && state.kinds.has(event.kind));
        }

        /** Places with their weight. A family event counts once, even if it belongs to two people. */
        function refresh() {
            const weights = new Map();
            const chosen = chosenPeople();
            const add = (place, key) => {
                weights.has(place) || weights.set(place, new Set());
                weights.get(place).add(key);
            };

            if (state.year === null) {
                shownEvents().forEach((event) => add(event.place, event.fact));
                state.kinds.has('photo') && state.who === 'all' && photos.forEach((photo, index) => add(photo.place, `photo${index}`));
            } else {
                chosen.forEach((id) => {
                    const place = whereAt(people[id], eventsOf[id], state.year, known);
                    place !== null && add(place, id);
                });
            }

            marks = [...weights].filter(([place]) => known(place)).map(([place, keys]) => {
                const [x, y] = project(places[place].lng, places[place].lat);

                return { x, y, place, weight: keys.size };
            });
            moves = [];

            if (chosen.size <= MANY) {
                const lines = new Map();
                chosen.forEach((id) => journey(eventsOf[id].filter((event) => state.kinds.has(event.kind)), known).forEach((move) => {
                    if (state.year === null || (move.year <= state.year && move.year > state.year - 5)) {
                        lines.set(`${move.from} ${move.to}`, move);
                    }
                }));
                moves = [...lines.values()].map(({ from, to }) => [from, to].map((place) => project(places[place].lng, places[place].lat)));
            }

            const count = weights.size;
            status.textContent = state.year === null ? text.count.replace('{count}', count) : `${state.year}`;
            wake();
        }

        /* Drawing */

        const tiles = new Map();

        function tile(z, x, y) {
            const layer = settings.tiles;
            const key = `${z}/${x}/${y}`;

            if (!tiles.has(key)) {
                const image = new Image();
                const names = layer.subdomains || ['a'];
                // Some servers refuse the requests that do not say where they come from.
                image.referrerPolicy = layer.referrerPolicy || 'strict-origin-when-cross-origin';
                image.onload = () => { stale = true; wake(); };
                image.src = layer.url.replace(/\{(\w+)\}/g, (match, name) => ({ z, x, y, r: '', s: names[(x + y) % names.length] }[name] ?? layer[name] ?? ''));
                tiles.set(key, image);

                if (tiles.size > 400) {
                    tiles.delete(tiles.keys().next().value);
                }
            }

            const image = tiles.get(key);

            return image.complete && image.naturalWidth ? image : null;
        }

        function drawGround() {
            const pen = ground.getContext('2d');
            const scale = size();
            const [left, top] = world2(0, 0);
            const [right, bottom] = world2(width, height);
            pen.setTransform(ratio, 0, 0, ratio, 0, 0);
            pen.fillStyle = colors.sea;
            pen.fillRect(0, 0, width, height);
            const trace = (line) => {
                for (let i = 0; i < line.length; i++) {
                    const x = (line[i][0] - view.x) * scale + width / 2;
                    const y = (line[i][1] - view.y) * scale + height / 2;
                    i ? pen.lineTo(x, y) : pen.moveTo(x, y);
                }
            };
            const visible = (line) => {
                line.box = line.box || line.reduce((box, [x, y]) => [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)], [2, 2, -1, -1]);

                return line.box[0] < right && line.box[2] > left && line.box[1] < bottom && line.box[3] > top;
            };
            pen.fillStyle = colors.land;
            pen.strokeStyle = colors.border;
            pen.lineWidth = 0.8;
            pen.beginPath();
            land.filter(([outline]) => visible(outline)).forEach((rings) => rings.forEach((ring) => {
                trace(ring);
                pen.closePath();
            }));
            pen.fill('evenodd');
            pen.stroke();
            pen.beginPath();
            borders.filter(visible).forEach(trace);
            pen.stroke();

            const detailed = settings.tiles && view.z >= DETAILED;

            if (detailed) {
                const z = Math.min(settings.tiles.maxZoom || 19, Math.round(view.z));
                const count = 2 ** z;
                const side = scale / count;

                for (let y = Math.max(0, Math.floor(top * count)); y <= Math.min(count - 1, Math.floor(bottom * count)); y++) {
                    for (let x = Math.max(0, Math.floor(left * count)); x <= Math.min(count - 1, Math.floor(right * count)); x++) {
                        const image = tile(z, x, y);
                        const [px, py] = screen(x / count, y / count);
                        image && pen.drawImage(image, px, py, side + 0.5, side + 0.5);
                    }
                }
            }

            const credit = byId('bonsai-credit');

            if (credit.dataset.detailed !== String(Boolean(detailed))) {
                credit.dataset.detailed = String(Boolean(detailed));

                if (detailed) {
                    credit.innerHTML = settings.tiles.attribution || ''; // Written by the map module of webtrees.
                } else {
                    credit.textContent = text.sourceMap;
                }
            }
        }

        function drawMarks(now) {
            const pen = canvas.getContext('2d');
            pen.setTransform(ratio, 0, 0, ratio, 0, 0);
            pen.clearRect(0, 0, width, height);
            const groups = cluster(marks, size(), 34);
            drawn = groups;

            // Thin curves, with a small arrow that travels along each one.
            pen.lineWidth = 1.6;
            moves.forEach(([from, to], index) => {
                const [x0, y0] = screen(...from);
                const [x1, y1] = screen(...to);
                const length = Math.hypot(x1 - x0, y1 - y0);

                if (length < 24) {
                    return;
                }

                const cx = (x0 + x1) / 2 + (y1 - y0) * 0.16;
                const cy = (y0 + y1) / 2 - (x1 - x0) * 0.16;
                pen.strokeStyle = colors.action;
                pen.globalAlpha = 0.75;
                pen.beginPath();
                pen.moveTo(x0, y0);
                pen.quadraticCurveTo(cx, cy, x1, y1);
                pen.stroke();
                pen.globalAlpha = 1;
                const t = calm.matches ? 0.55 : ((now / Math.max(2600, length * 9) + index * 0.37) % 1);
                const at = (a, b, c) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;
                const angle = Math.atan2((1 - t) * (cy - y0) + t * (y1 - cy), (1 - t) * (cx - x0) + t * (x1 - cx));
                pen.save();
                pen.translate(at(x0, cx, x1), at(y0, cy, y1));
                pen.rotate(angle);
                pen.fillStyle = colors.action;
                pen.beginPath();
                pen.moveTo(7, 0);
                pen.lineTo(-5, -5);
                pen.lineTo(-2, 0);
                pen.lineTo(-5, 5);
                pen.fill();
                pen.restore();
            });

            pen.textAlign = 'center';
            pen.textBaseline = 'middle';
            const taken = [];
            groups.forEach((group) => {
                const [x, y] = screen(group.x, group.y);

                if (x < -40 || y < -40 || x > width + 40 || y > height + 40) {
                    return;
                }

                const on = group.points.some((point) => point.place === state.place);
                const radius = Math.min(26, 11 + Math.sqrt(group.weight) * 2);
                pen.fillStyle = on ? colors.select : colors.action;
                pen.strokeStyle = colors.card;
                pen.lineWidth = 2;
                pen.beginPath();
                pen.arc(x, y, radius, 0, 7);
                pen.fill();
                pen.stroke();
                pen.fillStyle = on ? colors['select-ink'] : colors['action-ink'];
                pen.font = `700 13px ${font}`;
                pen.fillText(group.weight, x, y + 0.5);

                const label = places[group.points[0].place].short + (group.points.length > 1 ? ` +${group.points.length - 1}` : '');
                pen.font = `600 13px ${font}`;
                const wide = pen.measureText(label).width + 10;
                const box = [x - wide / 2, y + radius + 3, x + wide / 2, y + radius + 23];

                // A name that would cover another one is left out.
                if (on || !taken.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) {
                    taken.push(box);
                    pen.fillStyle = colors.card;
                    pen.fillRect(box[0], box[1], wide, 20);
                    pen.fillStyle = colors.ink;
                    pen.fillText(label, x, box[1] + 10.5);
                }
            });

            const pins = state.locating === null ? [] : [...state.found, ...(state.candidate ? [state.candidate] : [])];
            pins.forEach((pin) => {
                const [x, y] = screen(...project(pin.lng, pin.lat));
                const chosen = pin === state.candidate;
                pen.fillStyle = chosen ? colors.select : colors.card;
                pen.strokeStyle = colors.ink;
                pen.lineWidth = 2;
                pen.beginPath();
                pen.arc(x, y - 18, chosen ? 11 : 8, Math.PI * 0.8, Math.PI * 0.2);
                pen.lineTo(x, y);
                pen.closePath();
                pen.fill();
                pen.stroke();
            });
        }

        let drawn = [];

        function tick(now) {
            frame = 0;
            const flight = view.flight;

            if (flight) {
                const t = Math.min(1, (now - flight.start) / flight.duration);
                const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
                ['x', 'y', 'z'].forEach((key) => { view[key] = flight.from[key] + (flight.to[key] - flight.from[key]) * eased; });
                view.flight = t < 1 ? flight : null;
                stale = true;
            }

            if (stale) {
                stale = false;
                drawGround();
            }

            drawMarks(now);

            if (view.flight || (moves.length && !calm.matches && !document.hidden)) {
                frame = requestAnimationFrame(tick);
            }
        }

        function wake() {
            frame = frame || requestAnimationFrame(tick);
        }

        document.addEventListener('visibilitychange', wake);

        function look(x, y, z) {
            view.flight = null;
            view.z = Math.max(1.5, Math.min(18, z));
            view.x = Math.max(0, Math.min(1, x));
            view.y = Math.max(0.02, Math.min(0.98, y));
            stale = true;
            wake();
        }

        function fly(x, y, z) {
            const to = { x, y, z: Math.max(1.5, Math.min(18, z)) };

            if (calm.matches) {
                look(to.x, to.y, to.z);
            } else {
                view.flight = { from: { x: view.x, y: view.y, z: view.z }, to, start: performance.now(), duration: 700 };
                wake();
            }
        }

        function fit(points = marks, animate = true) {
            if (!points.length || !width) {
                return;
            }

            const xs = points.map(({ x }) => x);
            const ys = points.map(({ y }) => y);
            const span = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
            const z = Math.min(9, Math.log2(Math.min((width - 170) / Math.max(span[0], 1e-6), (height - 170) / Math.max(span[1], 1e-6)) / TILE));
            (animate ? fly : look)((Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2, z);
        }

        function zoom(factor, px = width / 2, py = height / 2) {
            const [x, y] = world2(px, py);
            const z = Math.max(1.5, Math.min(18, view.z + factor));
            const scale = TILE * 2 ** z;
            look(x - (px - width / 2) / scale, y - (py - height / 2) / scale, z);
        }

        function resize() {
            const box = canvas.parentElement.getBoundingClientRect();
            const first = !width;
            width = box.width;
            height = box.height;
            ratio = Math.min(2, window.devicePixelRatio || 1);
            [ground, canvas].forEach((layer) => {
                layer.width = Math.round(width * ratio);
                layer.height = Math.round(height * ratio);
            });
            stale = true;
            first ? fit(marks, false) : wake();
            wake();
        }

        /* Gestures */

        const pointers = new Map();
        let moved = 0;
        const local = (event) => {
            const box = canvas.getBoundingClientRect();

            return [event.clientX - box.left, event.clientY - box.top];
        };

        canvas.addEventListener('pointerdown', (event) => {
            canvas.setPointerCapture(event.pointerId);
            pointers.set(event.pointerId, local(event));
            moved = pointers.size > 1 ? 99 : 0;
        });
        canvas.addEventListener('pointermove', (event) => {
            const at = local(event);

            if (!pointers.has(event.pointerId)) {
                canvas.style.cursor = state.locating !== null ? 'crosshair' : markAt(...at) ? 'pointer' : '';

                return;
            }

            const before = [...pointers.values()];
            const old = pointers.get(event.pointerId);
            pointers.set(event.pointerId, at);
            moved += Math.hypot(at[0] - old[0], at[1] - old[1]);

            if (moved < 5) {
                return;
            }

            if (before.length === 1) {
                look(view.x - (at[0] - old[0]) / size(), view.y - (at[1] - old[1]) / size(), view.z);
            } else {
                const after = [...pointers.values()];
                const spread = ([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
                const middle = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
                const [m0, m1] = [middle(before), middle(after)];
                look(view.x - (m1[0] - m0[0]) / size(), view.y - (m1[1] - m0[1]) / size(), view.z);
                zoom(Math.log2(Math.max(1, spread(after)) / Math.max(1, spread(before))), ...m1);
            }
        });

        const markAt = (px, py) => drawn.find((group) => {
            const [x, y] = screen(group.x, group.y);

            return Math.hypot(x - px, y - py) < Math.max(20, 13 + Math.sqrt(group.weight) * 2);
        });

        const release = (event) => {
            const at = pointers.get(event.pointerId);
            pointers.delete(event.pointerId);

            if (!at || moved >= 5 || event.type === 'pointercancel') {
                return;
            }

            if (state.locating !== null) {
                const [lng, lat] = unproject(...world2(...at));
                state.candidate = { lng, lat };
                drawPanel();
                wake();

                return;
            }

            const group = markAt(...at);

            if (!group) {
                return;
            }

            // Places that are apart from each other: comes closer. Otherwise shows the first one.
            const spread = Math.max(...group.points.map((point) => Math.hypot(point.x - group.x, point.y - group.y)));

            if (group.points.length > 1 && spread > 1e-6 && view.z < 11) {
                fit(group.points);
            } else {
                open(group.points[0].place);
            }
        };
        canvas.addEventListener('pointerup', release);
        canvas.addEventListener('pointercancel', release);
        canvas.addEventListener('wheel', (event) => {
            event.preventDefault();
            zoom(-event.deltaY * (event.deltaMode ? 0.05 : event.ctrlKey ? 0.012 : 0.0025), ...local(event));
        }, { passive: false });
        canvas.addEventListener('dblclick', (event) => state.locating === null && zoom(1, ...local(event)));
        canvas.addEventListener('keydown', (event) => {
            const step = { ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] }[event.key];

            if (step) {
                look(view.x + step[0] / size(), view.y + step[1] / size(), view.z);
            } else if (event.key === '+' || event.key === '=') {
                zoom(0.7);
            } else if (event.key === '-') {
                zoom(-0.7);
            } else {
                return;
            }

            event.preventDefault();
        });
        root.querySelectorAll('[data-zoom]').forEach((control) => control.addEventListener('click', () => ({
            in: () => zoom(1), out: () => zoom(-1), all: () => fit(),
        })[control.dataset.zoom]()));

        /* Panel */

        function open(place) {
            state.place = place;
            const { lng, lat } = places[place];

            if (lat !== null) {
                const [x, y] = project(lng, lat);
                const [px, py] = screen(x, y);

                if (px < 40 || py < 40 || px > width - 40 || py > height - 40) {
                    fly(x, y, Math.max(view.z, 5));
                }
            }

            drawPanel();
            wake();
        }

        function choose(id, who = 'person') {
            state.person = id;
            state.who = who;
            state.place = null;
            const labels = [...byId('bonsai-scope').querySelectorAll('label')].slice(1);
            labels.forEach((label) => { label.hidden = id === null; });

            if (id !== null) {
                labels[0].querySelector('span').textContent = people[id].name;
            }

            byId('bonsai-scope').querySelector(`[value=${who}]`).checked = true;
            refresh();
            fit();
            drawPanel();
        }

        /** One line for each event. A family event shows both partners. */
        function eventList(list, withPlace) {
            const lines = new Map();
            list.forEach((event) => {
                lines.has(event.fact) || lines.set(event.fact, { event, who: [] });
                lines.get(event.fact).who.push(event.person);
            });

            return element('ul', { className: 'bonsai-list bonsai-place-events' }, ...[...lines.values()]
                .sort((a, b) => (a.event.day || Infinity) - (b.event.day || Infinity))
                .map(({ event, who }) => element('li', {},
                    element('span', { className: 'bonsai-muted', textContent: event.date || text.undated }),
                    withPlace
                        ? element('button', { type: 'button', className: 'bonsai-link', textContent: places[event.place].short, onclick: () => open(event.place) })
                        : element('span', {}, ...who.flatMap((id, index) => [index ? ' & ' : null, element('a', { href: people[id].url, textContent: people[id].name })])),
                    element('span', { textContent: event.label }))));
        }

        function drawPanel() {
            const parts = state.locating !== null ? locatePanel() : state.place !== null ? placePanel(state.place) : listPanel();
            panel.replaceChildren(...parts.filter(Boolean));
            panel.scrollTop = 0;
        }

        function placePanel(index) {
            const place = places[index];
            const list = shownEvents().filter((event) => event.place === index);
            const images = photos.filter((photo) => photo.place === index);

            return [
                element('h2', { textContent: place.short }),
                place.name !== place.short && element('p', { className: 'bonsai-muted', textContent: place.name.split(', ').slice(1).join(', ') }),
                images.length > 0 && element('div', { className: 'bonsai-photos' }, ...images.slice(0, 6).map((photo) => element('a', { className: 'bonsai-print', href: photo.url }, element('img', { src: photo.thumb, alt: photo.label, loading: 'lazy' })))),
                list.length ? eventList(list, false) : !images.length && element('p', { textContent: text.nothing }),
                element('p', { className: 'bonsai-actions' },
                    button(text.all, () => { state.place = null; drawPanel(); wake(); }),
                    settings.canLocate && button(text.position, () => locate(index), 'bonsai-button bonsai-button-light')),
            ];
        }

        function listPanel() {
            const counts = new Map();
            shownEvents().forEach((event) => counts.set(event.place, (counts.get(event.place) || new Set()).add(event.fact)));
            state.who === 'all' && state.kinds.has('photo') && photos.forEach((photo) => counts.set(photo.place, (counts.get(photo.place) || new Set()).add(photo.url)));
            const alone = state.person !== null && state.who === 'person';
            const missing = [...counts.keys()].filter((index) => !known(index)).sort((a, b) => counts.get(b).size - counts.get(a).size);
            const located = [...counts.keys()].filter(known).sort((a, b) => counts.get(b).size - counts.get(a).size);
            const line = (index, action) => element('li', {},
                element('button', { type: 'button', className: 'bonsai-link', textContent: places[index].name, onclick: action }),
                element('span', { className: 'bonsai-muted', textContent: counts.get(index).size }));

            return [
                element('h2', { textContent: alone ? text.journey.replace('{name}', people[state.person].name) : text.title }),
                settings.canEdit && element('p', { className: 'bonsai-actions' }, button(text.add, addHome, 'bonsai-button bonsai-button-light')),
                alone ? (counts.size ? eventList(eventsOf[state.person].filter((event) => state.kinds.has(event.kind)), true) : null) : element('ul', { className: 'bonsai-list' }, ...located.map((index) => line(index, () => open(index)))),
                !counts.size && element('p', { textContent: text.nothing }),
                missing.length > 0 && element('section', { className: 'bonsai-missing' },
                    element('h3', { textContent: text.locate.replace('{count}', missing.length) }),
                    element('p', { className: 'bonsai-muted', textContent: settings.canLocate ? text.locateHelp : text.locateNo }),
                    element('ul', { className: 'bonsai-list' }, ...missing.map((index) => (settings.canLocate ? line(index, () => locate(index)) : element('li', { textContent: places[index].name }))))),
            ];
        }

        /* Position of a place */

        function locate(index) {
            Object.assign(state, { locating: index, place: null, candidate: known(index) ? { lng: places[index].lng, lat: places[index].lat } : null, found: [], words: places[index].name, message: '' });
            drawPanel();
            panel.querySelector('input').focus();
            wake();
        }

        async function searchPlace(words) {
            Object.assign(state, { words, message: '…', found: [], candidate: null });
            drawPanel();
            const address = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ format: 'jsonv2', limit: 6, 'accept-language': settings.language, q: words })}`;
            const found = await fetch(address, { referrerPolicy: 'strict-origin-when-cross-origin' }).then((response) => (response.ok ? response.json() : [])).catch(() => []);
            state.found = found.map((item) => ({ lng: Number(item.lon), lat: Number(item.lat), name: item.display_name }));
            state.message = state.found.length ? '' : text.notFound;
            state.found.length && pick(state.found[0]);
            drawPanel();
        }

        function pick(result) {
            state.candidate = result;
            fly(...project(result.lng, result.lat), 9);
        }

        function locatePanel() {
            const index = state.locating;
            const words = element('input', { type: 'text', value: state.words });
            const close = () => {
                Object.assign(state, { locating: null, candidate: null, found: [] });
                refresh();
                drawPanel();
            };
            const form = element('form', { className: 'bonsai-form' },
                element('label', {}, places[index].name, words),
                element('button', { type: 'submit', className: 'bonsai-button bonsai-button-light', textContent: text.search }),
                element('p', { className: 'bonsai-muted', textContent: text.searchHelp }));
            form.addEventListener('submit', (event) => {
                event.preventDefault();
                words.value.trim() && searchPlace(words.value.trim());
            });

            return [
                element('h2', { textContent: places[index].short }),
                form,
                element('p', { role: 'status', textContent: state.message || text.click }),
                state.found.length > 0 && element('ul', { className: 'bonsai-list' }, ...state.found.map((result) => {
                    const choice = element('button', { type: 'button', className: 'bonsai-link', textContent: result.name, onclick: () => { pick(result); drawPanel(); } });
                    choice.setAttribute('aria-pressed', String(result === state.candidate));

                    return element('li', {}, choice);
                })),
                element('p', { className: 'bonsai-actions' },
                    state.candidate && button(text.saveHere, async (event) => {
                        event.target.disabled = true;
                        const { lng, lat } = state.candidate;

                        try {
                            await send(settings.action, settings.token, { action: 'locate', place: places[index].name, lat: lat.toFixed(5), lng: lng.toFixed(5) });
                            Object.assign(places[index], { lat, lng });
                            close();
                        } catch (error) {
                            state.message = error.message || text.error;
                            drawPanel();
                        }
                    }),
                    button(text.cancel, close, 'bonsai-button bonsai-button-light')),
            ];
        }

        /* A new place of life */

        function addHome() {
            const list = element('datalist', { id: 'bonsai-people-list' }, ...people.map((person) => new Option(person.life, `${person.name} (${person.id})`)));
            const field = (name, label, properties = {}) => element('label', {}, label, element(name === 'note' ? 'textarea' : 'input', { name, autocomplete: 'off', ...properties }));
            const who = field('person', text.person, { value: state.person === null ? '' : `${people[state.person].name} (${people[state.person].id})` });
            const place = field('place', text.home);
            who.querySelector('input').setAttribute('list', 'bonsai-people-list');
            place.querySelector('input').setAttribute('list', 'bonsai-places');
            const problem = element('p', { role: 'alert' });
            const form = element('form', { className: 'bonsai-form' }, element('h2', { textContent: text.add }), who, list, place,
                element('datalist', { id: 'bonsai-places' }), element('p', { id: 'bonsai-new-place', className: 'bonsai-new-place', hidden: true }),
                field('start', text.from, { inputMode: 'numeric', maxLength: 4 }), field('end', text.to, { inputMode: 'numeric', maxLength: 4 }), field('note', text.note, { rows: 2 }), problem,
                element('p', { className: 'bonsai-actions' }, element('button', { type: 'submit', className: 'bonsai-button', textContent: text.save }), button(text.cancel, drawPanel, 'bonsai-button bonsai-button-light')));
            form.addEventListener('submit', async (event) => {
                event.preventDefault();
                const values = Object.fromEntries(new FormData(form));
                const id = /\(([^()]+)\)$/.exec(values.person)?.[1];

                if (!people.some((person) => person.id === id)) {
                    problem.textContent = text.nobody;
                } else if (!values.place.trim() || ![values.start, values.end].every((year) => /^(\d{3,4})?$/.test(year.trim())) || (values.start && values.end && Number(values.start) > Number(values.end))) {
                    problem.textContent = text.years;
                } else {
                    try {
                        await send(settings.action, settings.token, { action: 'home', person: id, place: values.place.trim(), start: values.start.trim(), end: values.end.trim(), note: values.note.trim() });
                        const address = new URL(window.location.href);
                        address.searchParams.set('person', id);
                        window.location.assign(address);
                    } catch (error) {
                        problem.textContent = error.message || text.error;
                    }
                }
            });
            panel.replaceChildren(form);
            suggestPlaces(place.querySelector('input'), byId('bonsai-places'), settings.places, text);
            (state.person === null ? who : place).querySelector('input').focus();
        }

        /* Settings */

        byId('bonsai-layers').addEventListener('submit', (event) => event.preventDefault());
        byId('bonsai-layers').addEventListener('change', (event) => {
            if (event.target.name === 'who') {
                state.who = event.target.value;
                state.place = null;
            } else if (event.target.name === 'kind') {
                state.kinds = new Set([...document.querySelectorAll('[name=kind]:checked')].map((input) => input.value));
            } else {
                return;
            }

            refresh();
            event.target.name === 'who' && fit();
            state.locating === null && drawPanel();
        });

        const search = byId('bonsai-search');
        const results = byId('bonsai-results');
        const keys = people.map((person) => plain(person.name));
        search.addEventListener('input', () => {
            const words = plain(search.value).split(/\s+/).filter(Boolean);
            const found = words.join('').length < 2 ? [] : [...people.keys()].filter((id) => words.every((word) => keys[id].includes(word))).slice(0, 8);
            results.hidden = words.join('').length < 2;
            results.replaceChildren(...found.map((id) => element('button', { type: 'button', onclick: () => {
                results.hidden = true;
                search.value = '';
                choose(id);
            } }, element('strong', { textContent: people[id].name }), element('span', { textContent: people[id].life }))));
            found.length || results.append(text.nobody);
        });
        search.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                results.querySelector('button')?.click();
            } else if (event.key === 'Escape') {
                results.hidden = true;
            }
        });
        document.addEventListener('click', (event) => event.target.closest('.bonsai-search') || (results.hidden = true));

        /* Year by year */

        const slider = byId('bonsai-year');
        const play = byId('bonsai-play');
        const now = byId('bonsai-year-now');
        const years = events.map((event) => event.year).filter(Boolean);
        slider.min = years.length ? Math.min(...years) : 1900;
        slider.max = new Date().getFullYear();
        slider.value = Math.round((Number(slider.min) + Number(slider.max)) / 2);

        function setYear(year) {
            state.year = year;
            [slider, play, now].forEach((control) => { control.hidden = year === null; });

            if (year !== null) {
                slider.value = year;
                now.textContent = year;
            }

            refresh();
        }

        function stop() {
            clearInterval(playing);
            playing = 0;
            play.textContent = text.play;
        }

        byId('bonsai-by-year').addEventListener('change', ({ target }) => {
            stop();
            setYear(target.checked ? Number(slider.value) : null);
        });
        slider.addEventListener('input', () => {
            stop();
            setYear(Number(slider.value));
        });
        play.addEventListener('click', () => {
            if (playing) {
                stop();

                return;
            }

            Number(slider.value) >= Number(slider.max) && setYear(Number(slider.min));
            play.textContent = text.pause;
            playing = setInterval(() => (state.year >= Number(slider.max) ? stop() : setYear(state.year + 1)), 160);
        });

        new ResizeObserver(resize).observe(canvas.parentElement);
        const asked = people.findIndex((person) => person.id === settings.person);
        refresh();
        resize();
        asked >= 0 ? choose(asked) : drawPanel();
        canvas.bonsai = { state, view, places, screen, get marks() { return drawn; }, get moves() { return moves; } };
    }

    Promise.all([settings.data, settings.world].map((address) => fetch(address, { credentials: 'same-origin' }).then((response) => response.json())))
        .then(([data, world]) => start(data, world))
        .catch((error) => {
            status.textContent = text.loadError;
            throw error;
        });
}());
