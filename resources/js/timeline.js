/* The timeline: lives, events, photos and history. */
(function () {
    'use strict';

    const root = document.getElementById('bonsai-timeline');
    const settings = JSON.parse(root.dataset.settings);
    const text = settings.text;
    const time = window.BonsaiTime;
    const { lineage } = window.BonsaiGeo;
    const byId = (id) => document.getElementById(id);
    const canvas = byId('bonsai-view');
    const pen = canvas.getContext('2d');
    const panel = byId('bonsai-panel');
    const status = byId('bonsai-status');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const css = getComputedStyle(document.body);
    const colors = Object.fromEntries(['ground', 'line', 'card', 'page-ink', 'action-ink', 'ink', 'muted', 'action', 'select', 'select-ink', 'accent', 'accent-ink'].map((name) => [name, css.getPropertyValue(`--${name}`).trim()]));
    const font = css.getPropertyValue('--text').trim();
    const language = settings.language.startsWith('fr') ? 'fr' : 'en';
    const AXIS = 34;
    const PHOTOS = 92;
    const ROW = 38;
    const now = time.toYear(Date.now() / 86400000 + 2440587.5);

    function element(tag, properties, ...children) {
        const node = Object.assign(document.createElement(tag), properties);
        node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));

        return node;
    }

    function start(data, history) {
        const { people } = data;
        const inYears = (item) => ({ ...item, from: time.toYear(item.from), to: time.toYear(item.to + 1) });
        const events = data.events.map(inYears);
        const photos = data.photos.map(inYears).map((photo) => ({ ...photo, at: (photo.from + photo.to) / 2 })).sort((a, b) => a.at - b.at);
        const regions = history.map((region) => ({
            ...region,
            label: region.name[language],
            plain: new Set(region.places.map(time.plain)),
            events: region.events.map(([from, to, words]) => ({ from: time.readMonth(from), to: time.readMonth(to || from), lasting: to !== '', label: words[language], region: region.name[language] })),
        }));
        const eventsOf = people.map(() => []);
        events.forEach((event) => eventsOf[event.person].push(event));
        eventsOf.forEach((list) => list.sort((a, b) => a.from - b.from));
        const lives = people.map((person, id) => time.lifeOf(person, eventsOf[id], now));
        const staysOf = people.map((person, id) => (lives[id] ? time.stays(eventsOf[id], lives[id], regions) : new Map()));
        const state = { who: 'all', person: null, year: null, picked: null, regions: null };
        const view = { from: 1900, scale: 5, top: 0, flight: null };
        let width = 0;
        let height = 0;
        let ratio = 1;
        let rows = [];
        let shownPhotos = [];
        let lanes = [];
        let targets = [];
        let frame = 0;

        const xOf = (year) => (year - view.from) * view.scale;
        const yearOf = (x) => view.from + x / view.scale;
        const laneHeight = () => (lanes.length > 3 ? 30 : 48);
        const bottom = () => height - Math.min(lanes.length * laneHeight(), height * 0.45);
        const livesTop = () => AXIS + (shownPhotos.length ? PHOTOS : 0) + 6;

        /* What to show */

        function chosenPeople() {
            if (state.person === null || state.who === 'all') {
                return new Set(people.keys());
            }

            return state.who === 'person' ? new Set([state.person]) : state.who === 'close' ? time.closeFamily(people, state.person) : lineage(people, state.person, state.who);
        }

        function refresh() {
            const chosen = chosenPeople();
            rows = [...chosen].filter((id) => lives[id]).sort((a, b) => lives[a].from - lives[b].from || a - b);
            const ids = new Set([...chosen].map((id) => people[id].id));
            shownPhotos = state.who === 'all' ? photos : photos.filter((photo) => photo.people.some((id) => ids.has(id)));

            const lived = new Map();
            chosen.forEach((id) => staysOf[id].forEach((periods, region) => lived.set(region, (lived.get(region) || []).concat(periods))));
            const wanted = state.regions || new Set(lived.keys());
            const limited = byId('bonsai-lived').checked;
            const [first, last] = span();
            lanes = regions.filter((region) => wanted.has(region.id)).map((region) => ({
                label: region.label,
                events: region.events.filter((event) => event.from <= last + 1 && event.to >= first - 1 && (!limited || !lived.has(region.id) || time.during(lived.get(region.id), event.from, event.to))),
            })).filter((lane) => lane.events.length);
            byId('bonsai-history-count').textContent = wanted.size ? `(${wanted.size})` : '';
            byId('bonsai-regions').querySelectorAll('input').forEach((input) => { input.checked = wanted.has(input.value); });

            const missing = chosen.size - rows.length;
            status.textContent = text.people.replace('{count}', rows.length) + (missing ? ` · ${text.undated.replace('{count}', missing)}` : '');
            status.style.bottom = `${height - bottom() + 8}px`;
            view.top = Math.max(0, Math.min(view.top, maxTop()));
            wake();
        }

        function span() {
            const from = rows.map((id) => lives[id].from).concat(shownPhotos.map((photo) => photo.at));
            const to = rows.map((id) => lives[id].to).concat(shownPhotos.map((photo) => photo.at));

            return from.length ? [Math.min(...from), Math.max(...to)] : [now - 100, now];
        }

        const maxTop = () => Math.max(0, rows.length * ROW + 16 - (bottom() - livesTop()));

        /* Drawing */

        const images = new Map();

        function thumbnail(photo) {
            if (!images.has(photo.thumb)) {
                const image = new Image();
                image.onload = wake;
                image.src = photo.thumb;
                images.set(photo.thumb, image);
            }

            const image = images.get(photo.thumb);

            return image.complete && image.naturalWidth ? image : null;
        }

        function clip(words, room) {
            if (pen.measureText(words).width <= room) {
                return words;
            }

            let size = words.length;

            while (size > 1 && pen.measureText(`${words.slice(0, size)}…`).width > room) {
                size--;
            }

            return size > 3 ? `${words.slice(0, size)}…` : '';
        }

        function draw() {
            pen.setTransform(ratio, 0, 0, ratio, 0, 0);
            pen.fillStyle = colors.ground;
            pen.fillRect(0, 0, width, height);
            targets = [];
            const floor = bottom();
            const top = livesTop();
            const step = time.step(view.scale);
            const [low, high] = [yearOf(0), yearOf(width)];

            // The years.
            pen.textBaseline = 'middle';
            pen.textAlign = 'center';
            pen.font = `600 13px ${font}`;

            for (let year = Math.ceil(low / step) * step; year <= high; year += step) {
                pen.fillStyle = colors.line;
                pen.globalAlpha = 0.35;
                pen.fillRect(Math.round(xOf(year)), AXIS - 4, 1, height - AXIS + 4);
                pen.globalAlpha = 1;
                pen.fillStyle = colors['page-ink'];
                pen.fillText(year, xOf(year), AXIS / 2);
            }

            if (now > low && now < high) {
                pen.fillStyle = colors.line;
                pen.globalAlpha = 0.25;
                pen.fillRect(xOf(now), AXIS, width - xOf(now), height);
                pen.globalAlpha = 1;
            }

            // The lives.
            pen.save();
            pen.beginPath();
            pen.rect(0, top, width, floor - top);
            pen.clip();
            const first = Math.max(0, Math.floor((view.top - 16) / ROW));
            const last = Math.min(rows.length, Math.ceil((view.top + floor - top) / ROW) + 1);
            pen.textAlign = 'left';

            for (let index = first; index < last; index++) {
                const id = rows[index];
                const life = lives[id];
                const y = top + index * ROW - view.top + 25;
                const x0 = xOf(life.from);
                const x1 = Math.max(x0 + 3, xOf(life.to));

                if (x1 < 0 || x0 > width) {
                    // Outside the window: the name stays at the edge that leads to it.
                    pen.fillStyle = colors['page-ink'];
                    pen.globalAlpha = 0.6;
                    pen.font = `400 13px ${font}`;
                    pen.textAlign = x1 < 0 ? 'left' : 'right';
                    pen.fillText(x1 < 0 ? `← ${people[id].name}` : `${people[id].name} →`, x1 < 0 ? 8 : width - 8, y - 11);
                    pen.textAlign = 'left';
                    pen.globalAlpha = 1;
                    targets.push({ x0: x1 < 0 ? 0 : width - 180, x1: x1 < 0 ? 180 : width, y0: y - 22, y1: y, person: id, weak: true });
                    continue;
                }

                const on = state.picked && state.picked.person === id;
                pen.fillStyle = on ? colors.select : colors.line;
                pen.beginPath();
                pen.roundRect(x0, y, x1 - x0, 9, 4.5);
                pen.fill();

                // An end that is only guessed fades away.
                life.sure.forEach((sure, end) => {
                    if (!sure) {
                        const room = 26;
                        const at = end ? x1 : x0 - room;
                        const shade = pen.createLinearGradient(at, 0, at + room, 0);
                        shade.addColorStop(end ? 0 : 1, on ? colors.select : colors.line);
                        shade.addColorStop(end ? 1 : 0, 'rgb(0 0 0 / 0)');
                        pen.fillStyle = shade;
                        pen.fillRect(at - (end ? 5 : -5), y + 2, room, 5);
                    }
                });

                const chosen = id === state.person;
                pen.font = `${on || chosen ? 700 : 600} 14px ${font}`;
                pen.fillStyle = colors['page-ink'];
                pen.fillText(people[id].name, Math.max(8, Math.min(x0, width - pen.measureText(people[id].name).width - 8)), y - 11);
                targets.push({ x0: Math.min(x0, width - 160), x1: Math.max(x1, x0 + 160), y0: y - 20, y1: y + 14, person: id });

                eventsOf[id].forEach((event) => {
                    const from = xOf(event.from);
                    const to = xOf(event.to);
                    const x = (from + to) / 2;
                    const marked = state.picked && state.picked.event === event;

                    if (event.kind === 'birth' || event.kind === 'death' || x < -10 || x > width + 10) {
                        return;
                    }

                    if (to - from > 14) {
                        pen.fillStyle = marked ? colors.select : colors.card;
                        pen.globalAlpha = 0.55;
                        pen.fillRect(from, y + 3, to - from, 3);
                        pen.globalAlpha = 1;
                    }

                    pen.fillStyle = marked ? colors.select : event.kind === 'marriage' ? colors.accent : colors.card;
                    pen.strokeStyle = colors.ground;
                    pen.lineWidth = 2;
                    pen.beginPath();
                    event.kind === 'home' ? pen.rect(x - 5, y - 0.5, 10, 10) : pen.arc(x, y + 4.5, marked ? 8 : 6.5, 0, 7);
                    pen.fill();
                    pen.stroke();
                    targets.push({ x0: x - 11, x1: x + 11, y0: y - 6, y1: y + 16, person: id, event });
                });
            }

            pen.restore();

            // The photos.
            if (shownPhotos.length) {
                pen.fillStyle = colors.ground;
                pen.fillRect(0, AXIS, width, PHOTOS);
                time.group(shownPhotos, view.scale, 82).forEach((group) => {
                    const x = xOf(group.at);

                    if (x < -90 || x > width + 90) {
                        return;
                    }

                    const image = thumbnail(group.items[0]);
                    const on = state.picked && state.picked.photos && state.picked.photos[0] === group.items[0];
                    pen.fillStyle = on ? colors.select : colors.card;
                    pen.fillRect(x - 38, AXIS + 6, 76, 72);

                    if (image) {
                        const fit = Math.max(68 / image.naturalWidth, 64 / image.naturalHeight);
                        const w = 68 / fit;
                        const h = 64 / fit;
                        pen.drawImage(image, (image.naturalWidth - w) / 2, (image.naturalHeight - h) / 4, w, h, x - 34, AXIS + 10, 68, 64);
                    }

                    pen.fillStyle = colors.line;
                    pen.fillRect(x - 0.5, AXIS + 78, 1, 10);

                    if (group.items.length > 1) {
                        pen.font = `700 12px ${font}`;
                        const words = `+${group.items.length - 1}`;
                        const wide = pen.measureText(words).width + 12;
                        pen.fillStyle = colors.action;
                        pen.fillRect(x + 38 - wide, AXIS + 56, wide, 22);
                        pen.fillStyle = colors['action-ink'];
                        pen.textAlign = 'center';
                        pen.fillText(words, x + 38 - wide / 2, AXIS + 67.5);
                        pen.textAlign = 'left';
                    }

                    targets.push({ x0: x - 40, x1: x + 40, y0: AXIS + 4, y1: AXIS + 84, photos: group.items });
                });
            }

            // The history, always in view.
            pen.textAlign = 'left';
            const tall = lanes.length ? (height - floor) / lanes.length : 0;
            lanes.forEach((lane, index) => {
                const y = floor + index * tall;
                pen.fillStyle = colors.accent;
                pen.fillRect(0, y, width, tall - 1);
                pen.fillStyle = colors['accent-ink'];
                pen.font = `700 13px ${font}`;
                const name = pen.measureText(lane.label).width + 20;
                const taken = [[], []];
                pen.font = `400 13px ${font}`;
                // The longest events are named first.
                lane.events.slice().sort((a, b) => (b.to - b.from) - (a.to - a.from)).forEach((event) => {
                    const x0 = xOf(event.from);
                    const x1 = xOf(event.to);

                    if (x1 < 0 || x0 > width) {
                        return;
                    }

                    // A mark at the bottom of the lane, as long as the event; the words stay above.
                    const lasting = event.lasting && x1 - x0 > 3;
                    pen.fillStyle = colors['accent-ink'];
                    pen.fillRect(x0 - (lasting ? 0 : 1.5), y + tall - 8, lasting ? x1 - x0 : 3, 6);
                    targets.push({ x0: Math.min(x0, x1 - 6) - 5, x1: Math.max(x1, x0) + 6, y0: y, y1: y + tall, history: event });
                    const lines = tall >= 44 ? 2 : 1;
                    const at = Math.max(x0 - 1, name);

                    for (let line = 0; line < lines; line++) {
                        const words = event.label;
                        const wide = pen.measureText(words).width;

                        if (at < width - 30 && taken[line].every(([from, to]) => at > to || at + wide + 12 < from)) {
                            pen.fillText(words, at, y + (tall - 8) * (lines === 2 ? 0.28 + 0.46 * line : 0.52));
                            taken[line].push([at, at + wide + 12]);
                            targets.push({ x0: at, x1: at + wide, y0: y + (tall / lines) * line, y1: y + (tall / lines) * (line + 1), history: event });
                            break;
                        }
                    }
                });
                pen.fillStyle = colors.accent;
                pen.fillRect(0, y, name - 6, tall - 1);
                pen.fillStyle = colors['accent-ink'];
                pen.font = `700 13px ${font}`;
                pen.fillText(lane.label, 10, y + tall / 2);
            });

            if (state.year !== null) {
                const x = xOf(state.year + 0.5);
                pen.fillStyle = colors.select;
                pen.fillRect(x - 1, AXIS, 2, height);
                pen.font = `700 14px ${font}`;
                pen.fillRect(x - 24, 5, 48, 24);
                pen.fillStyle = colors['select-ink'];
                pen.textAlign = 'center';
                pen.fillText(state.year, x, AXIS / 2);
            }
        }

        function tick(at) {
            frame = 0;
            const flight = view.flight;

            if (flight) {
                const t = Math.min(1, (at - flight.start) / 500);
                const eased = 1 - (1 - t) ** 3;
                ['from', 'scale', 'top'].forEach((key) => { view[key] = flight.from[key] + (flight.to[key] - flight.from[key]) * eased; });
                view.flight = t < 1 ? flight : null;
            }

            draw();
            view.flight && wake();
        }

        function wake() {
            frame = frame || requestAnimationFrame(tick);
        }

        function look(from, scale, top = view.top) {
            view.flight = null;
            const [low, high] = span();
            view.scale = Math.max(width / 400, Math.min(120, scale));
            view.from = Math.max(low - 0.8 * width / view.scale, Math.min(high - 0.2 * width / view.scale, from));
            view.top = Math.max(0, Math.min(maxTop(), top));
            wake();
        }

        function fly(from, scale, top = view.top) {
            const to = { from, scale, top: Math.max(0, Math.min(maxTop(), top)) };

            if (calm.matches || !width) {
                Object.assign(view, to);
            } else {
                view.flight = { from: { from: view.from, scale: view.scale, top: view.top }, to, start: performance.now() };
            }

            wake();
        }

        function fit() {
            if (!width) {
                return; // The first drawing calls it again.
            }

            const [low, high] = span();
            const scale = Math.max(width / 400, Math.min(60, (width - 90) / Math.max(10, high - low)));
            fly((low + high) / 2 - width / scale / 2, scale, 0);
        }

        function zoom(factor, x = width / 2) {
            const year = yearOf(x);
            const scale = Math.max(width / 400, Math.min(120, view.scale * factor));
            look(year - x / scale, scale);
        }

        function resize() {
            const box = canvas.parentElement.getBoundingClientRect();
            const first = !width;
            width = box.width;
            height = box.height;
            ratio = Math.min(2, window.devicePixelRatio || 1);
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);

            status.style.bottom = `${height - bottom() + 8}px`;

            if (first) {
                fit();
            }

            draw();
        }

        /* Gestures */

        const pointers = new Map();
        let moved = 0;
        const local = (event) => {
            const box = canvas.getBoundingClientRect();

            return [event.clientX - box.left, event.clientY - box.top];
        };
        const under = (x, y) => targets.filter((target) => x >= target.x0 && x <= target.x1 && y >= target.y0 && y <= target.y1)
            .sort((a, b) => Boolean(a.weak) - Boolean(b.weak) || Boolean(b.event) - Boolean(a.event) || (a.x1 - a.x0) - (b.x1 - b.x0))[0];

        canvas.addEventListener('pointerdown', (event) => {
            canvas.setPointerCapture(event.pointerId);
            pointers.set(event.pointerId, local(event));
            moved = pointers.size > 1 ? 99 : 0;
        });
        canvas.addEventListener('pointermove', (event) => {
            const at = local(event);

            if (!pointers.has(event.pointerId)) {
                canvas.style.cursor = under(...at) ? 'pointer' : '';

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
                look(view.from - (at[0] - old[0]) / view.scale, view.scale, view.top - (at[1] - old[1]));
            } else {
                const after = [...pointers.values()];
                const wide = ([a, b]) => Math.max(20, Math.abs(a[0] - b[0]));
                const middle = ([a, b]) => (a[0] + b[0]) / 2;
                look(view.from - (middle(after) - middle(before)) / view.scale, view.scale);
                zoom(wide(after) / wide(before), middle(after));
            }
        });

        const release = (event) => {
            const at = pointers.get(event.pointerId);
            pointers.delete(event.pointerId);

            if (at && moved < 5 && event.type !== 'pointercancel') {
                pick(under(...at), Math.floor(yearOf(at[0])));
            }
        };
        canvas.addEventListener('pointerup', release);
        canvas.addEventListener('pointercancel', release);
        canvas.addEventListener('wheel', (event) => {
            event.preventDefault();
            const unit = event.deltaMode ? 30 : 1;

            if (event.ctrlKey || event.metaKey) {
                zoom(Math.exp(-event.deltaY * unit * 0.006), local(event)[0]);
            } else if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
                look(view.from + (event.deltaX || event.deltaY) * unit / view.scale, view.scale);
            } else if (maxTop() > 0) {
                look(view.from, view.scale, view.top + event.deltaY * unit);
            } else {
                zoom(Math.exp(-event.deltaY * unit * 0.0015), local(event)[0]);
            }
        }, { passive: false });
        canvas.addEventListener('dblclick', (event) => zoom(2, local(event)[0]));
        canvas.addEventListener('keydown', (event) => {
            const actions = {
                ArrowLeft: () => look(view.from - 80 / view.scale, view.scale),
                ArrowRight: () => look(view.from + 80 / view.scale, view.scale),
                ArrowUp: () => look(view.from, view.scale, view.top - ROW),
                ArrowDown: () => look(view.from, view.scale, view.top + ROW),
                '+': () => zoom(1.5),
                '=': () => zoom(1.5),
                '-': () => zoom(1 / 1.5),
                Enter: () => pick(undefined, Math.floor(yearOf(width / 2))),
            };

            if (actions[event.key]) {
                event.preventDefault();
                actions[event.key]();
            }
        });
        root.querySelectorAll('[data-zoom]').forEach((control) => control.addEventListener('click', () => ({
            in: () => zoom(1.6), out: () => zoom(1 / 1.6), all: fit,
        })[control.dataset.zoom]()));

        /* Panel */

        function pick(target, year) {
            state.picked = target || null;
            state.year = target && target.weak ? null : target && target.event ? Math.floor((target.event.from + target.event.to) / 2)
                : target && target.photos ? Math.floor(target.photos[0].at) : target && target.history ? Math.floor(target.history.from) : year;

            if (target && target.weak) {
                // The name at the edge brings the life into view.
                const life = lives[target.person];
                fly((life.from + life.to) / 2 - width / view.scale / 2, view.scale);
            }

            drawPanel();
            wake();
        }

        const personLink = (id) => element('a', { href: people[id].url, textContent: people[id].name });
        const yearsText = ({ from, to, lasting }) => (lasting ? `${Math.floor(from)}–${Math.floor(to)}` : `${Math.floor(from)}`);

        function agesIn(year) {
            return rows.filter((id) => Math.floor(lives[id].from) <= year && Math.floor(lives[id].to) >= year)
                .map((id) => element('li', {}, personLink(id), element('span', { className: 'bonsai-muted', textContent: lives[id].sure[0] ? text.age.replace('{age}', year - Math.floor(lives[id].from)) : '' })));
        }

        function lifeList(id) {
            return element('ul', { className: 'bonsai-list bonsai-place-events' }, ...eventsOf[id].map((event) => {
                const age = lives[id].sure[0] ? Math.floor((event.from + event.to) / 2 - lives[id].from) : 0;

                return element('li', {},
                    element('span', { className: 'bonsai-muted', textContent: event.date }),
                    element('strong', { textContent: event.label }),
                    element('span', { textContent: [event.place.split(', ')[0], age > 0 && event.kind !== 'birth' && text.age.replace('{age}', age)].filter(Boolean).join(' · ') }));
            }));
        }

        function photoList(list) {
            return element('div', { className: 'bonsai-photos' }, ...list.slice(0, 8).map((photo) => element('figure', { className: 'bonsai-print' },
                element('a', { href: photo.url }, element('img', { src: photo.thumb, alt: photo.label, loading: 'lazy' })),
                element('figcaption', { textContent: `${photo.label} · ${photo.date}` }))));
        }

        function drawPanel() {
            const { picked, year } = state;
            const parts = [];

            if (picked && picked.photos) {
                parts.push(element('h2', { textContent: text.photos }), photoList(picked.photos));
            } else if (picked && picked.history) {
                parts.push(element('h2', { textContent: picked.history.label }), element('p', { textContent: `${picked.history.region} · ${yearsText(picked.history)}` }));
            } else if (picked && picked.person !== undefined) {
                parts.push(element('h2', {}, personLink(picked.person)), element('p', { textContent: people[picked.person].life }), lifeList(picked.person));
            }

            if (year !== null) {
                const alive = agesIn(year);
                const world = lanes.flatMap((lane) => lane.events).filter((event) => Math.floor(event.from) <= year && Math.floor(event.to) >= year);
                const near = shownPhotos.filter((photo) => Math.floor(photo.from) <= year && Math.floor(photo.to - 0.01) >= year);
                parts.push(
                    element(parts.length ? 'h3' : 'h2', { textContent: text.inYear.replace('{year}', year) }),
                    world.length > 0 && element('h3', { textContent: text.history }),
                    world.length > 0 && element('ul', { className: 'bonsai-list' }, ...world.map((event) => element('li', {}, element('span', { textContent: event.label }), element('span', { className: 'bonsai-muted', textContent: event.region })))),
                    !(picked && picked.photos) && near.length > 0 && photoList(near.slice(0, 4)),
                    element('h3', { textContent: text.alive }),
                    alive.length ? element('ul', { className: 'bonsai-list' }, ...alive.slice(0, 40)) : element('p', { textContent: text.noOne }),
                    alive.length > 40 && element('p', { className: 'bonsai-muted', textContent: text.more.replace('{count}', alive.length - 40) }));
            } else if (state.person !== null && state.who !== 'all') {
                parts.push(element('h2', {}, personLink(state.person)), element('p', { textContent: people[state.person].life }), lifeList(state.person));
            } else {
                parts.push(element('h2', { textContent: document.title.split(' – ')[0] }), element('p', { textContent: rows.length ? text.start : text.nothing }));
            }

            panel.replaceChildren(...parts.filter(Boolean));
            panel.scrollTop = 0;
        }

        /* Settings */

        function choose(id, who) {
            Object.assign(state, { person: id, who, picked: null, year: null });
            const labels = [...byId('bonsai-scope').querySelectorAll('label')].slice(1);
            labels.forEach((label) => { label.hidden = false; });
            labels[0].querySelector('span').textContent = people[id].name;
            byId('bonsai-scope').querySelector(`[value=${who}]`).checked = true;
            refresh();
            fit();
            drawPanel();
        }

        byId('bonsai-regions').append(...regions.map((region) => element('label', {}, element('input', { type: 'checkbox', value: region.id }), element('span', { textContent: region.label }))));
        byId('bonsai-layers').addEventListener('submit', (event) => event.preventDefault());
        byId('bonsai-layers').addEventListener('change', ({ target }) => {
            if (target.name === 'who') {
                Object.assign(state, { who: target.value, picked: null, year: null });
                refresh();
                fit();
            } else if (target.closest('#bonsai-regions')) {
                state.regions = new Set([...byId('bonsai-regions').querySelectorAll('input:checked')].map((input) => input.value));
                refresh();
            } else if (target.id === 'bonsai-lived') {
                refresh();
            }

            drawPanel();
        });

        const search = byId('bonsai-search');
        const results = byId('bonsai-results');
        const names = people.map((person) => time.plain(person.name));
        search.addEventListener('input', () => {
            const words = time.plain(search.value).split(/\s+/).filter(Boolean);
            const enough = words.join('').length >= 2;
            const found = enough ? [...people.keys()].filter((id) => words.every((word) => names[id].includes(word))).slice(0, 8) : [];
            results.hidden = !enough;
            results.replaceChildren(...found.map((id) => element('button', { type: 'button', onclick: () => {
                results.hidden = true;
                search.value = '';
                choose(id, 'close');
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
        document.addEventListener('click', (event) => {
            event.target.closest('.bonsai-search') || (results.hidden = true);
            event.target.closest('#bonsai-history') || (byId('bonsai-history').open = false);
        });

        refresh();
        new ResizeObserver(resize).observe(canvas.parentElement);
        const asked = people.findIndex((person) => person.id === settings.person);
        asked >= 0 ? choose(asked, 'close') : drawPanel();
        canvas.bonsai = { state, view, people, xOf, get rows() { return rows; }, get lanes() { return lanes; }, get targets() { return targets; } };
    }

    Promise.all([settings.data, settings.history].map((address) => fetch(address, { credentials: 'same-origin' }).then((response) => response.json())))
        .then(([data, history]) => start(data, history))
        .catch((error) => {
            status.textContent = text.loadError;
            throw error;
        });
}());
