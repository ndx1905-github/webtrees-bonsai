/* The journeys of the people who served in a war: on the map, and month by month. */
(function () {
    'use strict';

    const root = document.getElementById('bonsai-war');
    const settings = JSON.parse(root.dataset.settings);
    const text = settings.text;
    const { project, cluster } = window.BonsaiGeo;
    const { toYear, readMonth, stepsOf, positionAt } = window.BonsaiTime;
    const { send, readDate, writeDate, suggestPlaces } = window.Bonsai;
    const byId = (id) => document.getElementById(id);
    const panel = byId('bonsai-panel');
    const status = byId('bonsai-status');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const css = getComputedStyle(document.body);
    const token = (name) => css.getPropertyValue(`--${name}`).trim();
    const colors = Object.fromEntries(['sea', 'land', 'border', 'select', 'select-ink', 'card', 'ink'].map((name) => [name, token(name)]));
    const font = token('text');
    // Dark enough for a thin line on every background.
    const PALETTE = ['#1c3bc7', '#a84c08', '#08735c', '#7a1f5c', '#8a1c1c', '#4a5a12', '#0b6a8f', '#5b3fa3'];
    const RANGES = { first: [1914.4, 1919.6], second: [1939.5, 1946.5] };
    const DASHES = { proven: [], deduced: [9, 7], unsure: [2, 6] };

    function element(tag, properties, ...children) {
        const node = Object.assign(document.createElement(tag), properties);
        node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));

        return node;
    }

    const button = (label, action, className = 'bonsai-button') => element('button', { type: 'button', className, textContent: label, onclick: action });

    function start(data, world) {
        const { places } = data;
        const ready = (step) => {
            const [from, to] = step.from ? [toYear(step.from), toYear(step.to + 1)] : [null, null];
            const place = step.place === null ? null : places[step.place];

            // A long period begins when it begins; "1943" alone is the middle of the year.
            return {
                ...step,
                from,
                to,
                at: from === null ? null : step.raw.startsWith('FROM') ? from : (from + to) / 2,
                where: place && place.lat !== null ? project(place.lng, place.lat) : null,
                name: place ? place.name.split(', ')[0] : '',
            };
        };
        const people = data.people.map((person, index) => ({ ...person, color: PALETTE[index % PALETTE.length], steps: person.steps.map(ready), end: person.end && ready(person.end) }));
        const state = { war: 'first', person: null, step: null, at: null };
        let journeys = [];
        let range = RANGES.first;
        let drawn = [];
        let playing = 0;

        /* What to show */

        const shown = () => (state.person === null ? journeys : journeys.filter(({ person }) => person.id === state.person));

        const marks = () => {
            const found = new Map();
            shown().forEach(({ person, steps }) => steps.forEach((step, index) => {
                if (step.where) {
                    const mark = found.get(step.place) || found.set(step.place, { x: step.where[0], y: step.where[1], weight: 0, name: step.name, items: [] }).get(step.place);
                    mark.weight++;
                    mark.items.push({ person, step, number: index + 1 });
                }
            }));

            return [...found.values()];
        };

        function refresh() {
            journeys = people.map((person) => ({ person, steps: stepsOf(person, state.war) })).filter(({ steps }) => steps.length);
            journeys.some(({ person }) => person.id === state.person) || (state.person = null);

            const dated = journeys.flatMap(({ steps }) => steps).filter((step) => step.at !== null);
            const base = RANGES[state.war] || [Infinity, -Infinity];
            range = [Math.min(base[0], ...dated.map((step) => step.at - 0.2)), Math.max(base[1], ...dated.map((step) => step.at + 0.3))];
            byId('bonsai-war-time').hidden = !dated.length;
            status.textContent = text.steps.replace('{count}', shown().reduce((sum, { steps }) => sum + steps.length, 0));
            drawLanes();
            drawPanel();
            atlas.wake();
        }

        /* Map */

        function drawArrow(pen, [x0, y0], [x1, y1], color, dash, moment, faded) {
            const length = Math.hypot(x1 - x0, y1 - y0);

            if (length < 6) {
                return;
            }

            const cx = (x0 + x1) / 2 + (y1 - y0) * 0.16;
            const cy = (y0 + y1) / 2 - (x1 - x0) * 0.16;
            pen.globalAlpha = faded ? 0.18 : 0.95;
            pen.strokeStyle = color;
            pen.lineWidth = 2;
            pen.lineCap = 'round';
            pen.setLineDash(dash);
            pen.beginPath();
            pen.moveTo(x0, y0);
            pen.quadraticCurveTo(cx, cy, x1, y1);
            pen.stroke();
            pen.setLineDash([]);

            if (length > 26 && !faded) {
                const t = moment;
                const at = (a, b, c) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;
                pen.save();
                pen.translate(at(x0, cx, x1), at(y0, cy, y1));
                pen.rotate(Math.atan2((1 - t) * (cy - y0) + t * (y1 - cy), (1 - t) * (cx - x0) + t * (x1 - cx)));
                pen.fillStyle = color;
                pen.beginPath();
                pen.moveTo(7, 0);
                pen.lineTo(-5, -5);
                pen.lineTo(-2, 0);
                pen.lineTo(-5, 5);
                pen.fill();
                pen.restore();
            }

            pen.globalAlpha = 1;
        }

        function label(pen, words, x, y, taken, force) {
            pen.font = `600 13px ${font}`;
            const wide = pen.measureText(words).width + 10;
            const box = [x - wide / 2, y, x + wide / 2, y + 20];

            if (force || !taken.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) {
                taken.push(box);
                pen.fillStyle = colors.card;
                pen.fillRect(box[0], y, wide, 20);
                pen.fillStyle = colors.ink;
                pen.fillText(words, x, y + 10.5);
            }
        }

        function draw(pen, now) {
            const taken = [];
            const { screen } = atlas;
            let count = 0;

            shown().forEach(({ person, steps }) => {
                const located = steps.filter((step) => step.where && step.at !== null);
                located.slice(1).forEach((step, index) => {
                    const moment = calm.matches ? 0.55 : (now / 3400 + (count++) * 0.37) % 1;
                    drawArrow(pen, screen(...located[index].where), screen(...step.where), person.color, DASHES[step.cert], moment, state.at !== null && step.at > state.at);
                });
            });

            pen.textAlign = 'center';
            pen.textBaseline = 'middle';
            drawn = cluster(marks(), atlas.size(), 24);
            drawn.forEach((group) => {
                const [x, y] = screen(group.x, group.y);
                const items = group.points.flatMap((point) => point.items);
                const on = items.some(({ step }) => step === state.step);
                const alone = state.person !== null;
                const words = alone ? `${items[0].number}${items.length > 1 ? '…' : ''}` : items.length > 1 ? `${items.length}` : '';
                const radius = words ? 12 : 8;
                pen.fillStyle = on ? colors.select : new Set(items.map(({ person }) => person)).size > 1 ? colors.ink : items[0].person.color;
                pen.strokeStyle = colors.card;
                pen.lineWidth = 2;
                pen.beginPath();
                pen.arc(x, y, radius, 0, 7);
                pen.fill();
                pen.stroke();

                if (words) {
                    pen.fillStyle = on ? colors['select-ink'] : new Set(items.map(({ person }) => person)).size > 1 ? colors.card : '#ffffff';
                    pen.font = `700 13px ${font}`;
                    pen.fillText(words, x, y + 0.5);
                }

                label(pen, group.points[0].name + (group.points.length > 1 ? ` +${group.points.length - 1}` : ''), x, y + radius + 3, taken, on);
            });

            // Where everybody is at the chosen moment.
            state.at === null || shown().forEach(({ person, steps }) => {
                const place = positionAt(steps.filter((step) => step.where), state.at);

                if (!place) {
                    return;
                }

                const [x0, y0] = screen(...place.from.where);
                const [x1, y1] = screen(...place.to.where);
                const t = place.part;
                const cx = (x0 + x1) / 2 + (y1 - y0) * 0.16;
                const cy = (y0 + y1) / 2 - (x1 - x0) * 0.16;
                const x = (1 - t) ** 2 * x0 + 2 * t * (1 - t) * cx + t * t * x1;
                const y = (1 - t) ** 2 * y0 + 2 * t * (1 - t) * cy + t * t * y1;
                pen.fillStyle = person.color;
                pen.strokeStyle = colors.select;
                pen.lineWidth = 4;
                pen.beginPath();
                pen.arc(x, y, 11, 0, 7);
                pen.fill();
                pen.stroke();
                label(pen, person.name, x, y - 36, taken, true);
            });
        }

        const under = (x, y) => drawn.find((group) => {
            const [px, py] = atlas.screen(group.x, group.y);

            return Math.hypot(px - x, py - y) < 20;
        });

        const atlas = window.BonsaiAtlas({
            root, world, settings, colors, draw,
            tap(x, y) {
                const group = under(x, y);

                if (group) {
                    const items = group.points.flatMap((point) => point.items);
                    // Another click on the same mark shows the next step made there.
                    const { person, step } = items[(items.findIndex((item) => item.step === state.step) + 1) % items.length];
                    choose(person.id, step);
                }
            },
            cursor: (x, y) => (under(x, y) ? 'pointer' : ''),
            moving: () => shown().some(({ steps }) => steps.filter((step) => step.where).length > 1),
            points: marks,
        });

        function choose(person, step = null) {
            const other = state.person !== person;
            Object.assign(state, { person, step });
            refresh();

            if (step && step.where) {
                const [x, y] = atlas.screen(...step.where);

                if (x < 40 || y < 40 || x > atlas.width - 60 || y > atlas.height - 40) {
                    atlas.fly(...step.where, Math.max(4.5, atlas.view.z));
                }
            } else if (other) {
                atlas.fit();
            }
        }

        /* Month by month */

        const slider = byId('bonsai-slider');
        const play = byId('bonsai-play');
        const part = (at) => Math.max(0, Math.min(1, (at - range[0]) / (range[1] - range[0])));
        const month = new Intl.DateTimeFormat(settings.language, { month: 'long', year: 'numeric', timeZone: 'UTC' });

        function drawLanes() {
            byId('bonsai-lanes').replaceChildren(...journeys.map(({ person, steps }) => {
                const dated = steps.filter((step) => step.at !== null);
                const name = button(person.name, () => choose(state.person === person.id ? null : person.id), 'bonsai-lane-name');
                name.style.setProperty('--person', person.color);
                name.setAttribute('aria-pressed', String(state.person === person.id));

                return element('div', { className: 'bonsai-lane' }, name, element('div', {}, ...dated.map((step, index) => {
                    const next = dated[index + 1];
                    const segment = element('button', { type: 'button', className: `bonsai-step-${step.kind}`, title: `${step.title || settings.kinds[step.kind]} · ${step.date}`, onclick: () => choose(person.id, step) });
                    segment.setAttribute('aria-label', segment.title);
                    segment.setAttribute('aria-pressed', String(step === state.step));
                    const ending = step.raw.startsWith('FROM') && step.raw.includes(' TO ') ? step.to : step.at + 0.12;
                    segment.style.left = `${part(step.at) * 100}%`;
                    segment.style.width = `${Math.max(0.6, (part(next ? next.at : ending) - part(step.at)) * 100)}%`;

                    return segment;
                })));
            }));
            byId('bonsai-dates').replaceChildren(...settings.dates[state.war].map(([when, words]) => {
                const mark = element('span', { textContent: words });
                mark.style.left = `${part(readMonth(when)) * 100}%`;

                return mark;
            }));
            showMoment();
        }

        function showMoment() {
            byId('bonsai-moment').textContent = state.at === null ? text.whole : month.format(new Date((state.at - 1970) * 365.2425 * 86400000));
            byId('bonsai-war-time').style.setProperty('--moment', state.at === null ? 1 : part(state.at));
            slider.value = state.at === null ? 1000 : part(state.at) * 1000;
        }

        function setMoment(at) {
            state.at = at;
            showMoment();
            atlas.wake();
        }

        function stop() {
            cancelAnimationFrame(playing);
            playing = 0;
            play.textContent = text.play;
        }

        slider.addEventListener('input', () => {
            stop();
            setMoment(Number(slider.value) >= 1000 ? null : range[0] + (range[1] - range[0]) * Number(slider.value) / 1000);
        });
        play.addEventListener('click', () => {
            if (playing) {
                stop();

                return;
            }

            let at = state.at === null ? range[0] : state.at;
            let before = performance.now();
            play.textContent = text.pause;
            playing = requestAnimationFrame(function step(now) {
                // The whole war lasts about twenty-five seconds.
                at += (range[1] - range[0]) * Math.min(100, now - before) / 25000;
                before = now;

                if (at >= range[1]) {
                    stop();
                    setMoment(null);
                } else {
                    setMoment(at);
                    playing = requestAnimationFrame(step);
                }
            });
        });

        /* Panel */

        function drawPanel() {
            const journey = journeys.find(({ person }) => person.id === state.person);
            const parts = [];

            if (journey) {
                const { person, steps } = journey;
                const units = [...new Set(steps.map((step) => step.unit).filter(Boolean))];
                parts.push(
                    element('h2', {}, element('a', { href: person.url, textContent: person.name })),
                    element('p', { textContent: [person.life, ...units].filter(Boolean).join(' · ') }),
                    element('ol', { className: 'bonsai-steps' }, ...steps.map((step, index) => stepLine(person, step, index))),
                    element('p', { className: 'bonsai-actions' },
                        settings.canEdit && button(text.addStep, () => openForm(person, null)),
                        journeys.length > 1 && button(text.everyone, () => { choose(null); }, 'bonsai-button bonsai-button-light')));
            } else {
                parts.push(
                    element('h2', { textContent: text.title }),
                    journeys.length
                        ? element('ul', { className: 'bonsai-list' }, ...journeys.map(({ person, steps }) => element('li', {}, button(person.name, () => choose(person.id), 'bonsai-link'), element('span', { className: 'bonsai-muted', textContent: text.steps.replace('{count}', steps.length) }))))
                        : element('p', { textContent: text.empty }),
                    !journeys.length && settings.canEdit && element('p', { textContent: text.emptyHelp }),
                    settings.canEdit && element('p', { className: 'bonsai-actions' }, button(text.addPerson, () => openForm(null, null))));
            }

            panel.replaceChildren(...parts.filter(Boolean));
            panel.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
        }

        function stepLine(person, step, index) {
            const place = step.place === null ? null : places[step.place];
            const line = button('', () => choose(person.id, step), 'bonsai-step');
            line.setAttribute('aria-pressed', String(step === state.step));
            line.append(
                element('i', { className: `bonsai-step-${step.kind}`, textContent: index + 1 }),
                element('span', {}, element('strong', { textContent: step.title || settings.kinds[step.kind] }), element('br'),
                    [step.date || text.undated, place && place.name].filter(Boolean).join(' · '), element('br'),
                    element('small', { textContent: [settings.certainty[step.cert], step.note].filter(Boolean).join(' · ') })));

            return element('li', {}, line, element('p', { className: 'bonsai-tools' },
                step.pending && element('span', { className: 'bonsai-badge bonsai-waiting', textContent: text.waiting }),
                step.editable && button(text.edit, () => openForm(person, step), 'bonsai-link'),
                place && !step.where && (settings.canLocate
                    ? element('a', { href: settings.locate.replace('PLACE', encodeURIComponent(place.name)), textContent: text.putOnMap })
                    : element('span', { textContent: text.noPlace }))));
        }

        /* Form */

        const box = byId('bonsai-step');
        const form = box && box.querySelector('form');
        const SIMPLE = /^(?:(?:ABT|BEF|AFT) )?(?:(?:\d{1,2} )?[A-Z]{3} )?\d{3,4}$/;
        let current = {};

        function openForm(person, step) {
            current = { person, step, raw: Boolean(step && step.raw && !SIMPLE.test(step.raw)) };
            form.reset();
            const values = step ? { value: step.title, kind: step.kind, place: step.place === null ? '' : places[step.place].name, unit: step.unit, cert: step.cert, note: step.note }
                : { kind: 'service', cert: 'unsure', unit: person ? person.steps.map(({ unit }) => unit).filter(Boolean).pop() || '' : '' };
            Object.entries(values).forEach(([name, value]) => { form.elements[name].value = value; });
            form.elements.person.closest('label').hidden = person !== null;
            form.elements.raw.closest('label').hidden = !current.raw;
            form.elements.raw.value = step ? step.raw : '';
            form.querySelector('.bonsai-date-fields').hidden = current.raw;
            step && !current.raw && writeDate(form, step.raw);
            box.querySelector('h2').textContent = step ? text.editStep : person ? `${text.addStep} · ${person.name}` : text.addPerson;
            box.querySelector('[data-delete]').hidden = !step;
            box.querySelector('[role=alert]').textContent = '';
            box.showModal();
        }

        async function save(id, values) {
            const buttons = form.querySelectorAll('button');
            buttons.forEach((control) => { control.disabled = true; });

            try {
                await send(settings.action.replace('PERSON', id), settings.token, values);
                const address = new URL(window.location.href);
                address.searchParams.set('person', id);
                window.location.assign(address);
            } catch (error) {
                form.querySelector('[role=alert]').textContent = error.message || text.error;
                buttons.forEach((control) => { control.disabled = false; });
            }
        }

        if (form) {
            byId('bonsai-people-list').append(...data.everyone.map((person) => new Option(person.life, `${person.name} (${person.id})`)));
            suggestPlaces(form.elements.place, byId('bonsai-places'), settings.places, text);
            box.querySelector('[data-close]').addEventListener('click', () => box.close());
            box.querySelector('[data-delete]').addEventListener('click', () => {
                window.confirm(text.delete) && save(current.person.id, { action: 'delete', fact: current.step.fact });
            });
            form.addEventListener('submit', (event) => {
                event.preventDefault();
                const problem = form.querySelector('[role=alert]');
                const id = current.person ? current.person.id : /\(([^()]+)\)$/.exec(form.elements.person.value.trim())?.[1];
                const date = current.raw ? form.elements.raw.value.trim() : readDate(form);

                if (!current.person && !data.everyone.some((person) => person.id === id)) {
                    problem.textContent = text.nobody;
                } else if (date === null) {
                    problem.textContent = text.date;
                } else {
                    const values = Object.fromEntries(['value', 'kind', 'place', 'unit', 'cert', 'note'].map((name) => [name, form.elements[name].value]));
                    save(id, { action: 'event', tag: '_MILT', fact: current.step ? current.step.fact : '', date, ...values });
                }
            });
        }

        /* Beginning */

        const has = (war, person) => people.some((other) => (!person || other.id === person) && stepsOf(other, war).length);
        const asked = people.some((person) => person.id === settings.person) ? settings.person : null;
        state.war = ['first', 'second', 'other'].find((war) => has(war, asked)) || 'first';
        state.person = asked;
        byId('bonsai-wars').querySelectorAll('input').forEach((input) => {
            input.checked = input.value === state.war;
            input.closest('label').hidden = input.value === 'other' && !has('other');
        });
        byId('bonsai-layers').addEventListener('submit', (event) => event.preventDefault());
        byId('bonsai-layers').addEventListener('change', ({ target }) => {
            stop();
            Object.assign(state, { war: target.value, step: null, at: null });
            refresh();
            atlas.fit();
        });
        refresh();
        atlas.start();

        // Somebody without a journey: straight to the form.
        const newcomer = !asked && settings.canEdit && data.everyone.find((person) => person.id === settings.person);
        newcomer && openForm({ ...newcomer, steps: [] }, null);
        byId('bonsai-view').bonsai = { state, atlas, get marks() { return drawn; }, get journeys() { return journeys; } };
    }

    Promise.all([settings.data, settings.world].map((address) => fetch(address, { credentials: 'same-origin' }).then((response) => response.json())))
        .then(([data, world]) => start(data, world))
        .catch((error) => {
            status.textContent = text.loadError;
            throw error;
        });
}());
