/* The timeline: lives, events, photos and history. */
(function () {
    'use strict';

    const root = document.getElementById('bonsai-timeline');
    const settings = JSON.parse(root.dataset.settings);
    const text = settings.text;
    const time = window.BonsaiTime;
    const { lineage } = window.BonsaiGeo;
    const { keyOf, rankNames, usualSpelling } = window.BonsaiNames;
    const palette = getComputedStyle(document.body).getPropertyValue('--palette').split(',').map((color) => color.trim());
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
    const PHOTOS = 116;
    const ROW = 46;
    const ICON = 22;
    // Color and drawing of each kind of moment, on a square of 16.
    const ICONS = {
        birth: ['#2f7d4f', 'M8 2L9.8 6L14 6.5L10.9 9.4L11.7 13.6L8 11.5L4.3 13.6L5.1 9.4L2 6.5L6.2 6Z'],
        marriage: ['#b0305c', 'M2.2 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M6.8 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0'],
        divorce: ['#75525f', 'M1.2 8a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0M9.6 8a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0M9.2 3L6.8 13'],
        photo: ['#b84e14', 'M2 5H5L6 3.2H10L11 5H14V12.8H2ZM5.8 8.8a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0'],
        home: ['#2f62ad', 'M2.5 8L8 3L13.5 8M4 7V13H12V7'],
        travel: ['#176f7b', 'M2.5 8H13M9 4L13 8L9 12'],
        school: ['#5b4bb0', 'M8 4.5C6.5 3.4 4.5 3.2 2.5 3.5V12.3C4.5 12 6.5 12.2 8 13.3C9.5 12.2 11.5 12 13.5 12.3V3.5C11.5 3.2 9.5 3.4 8 4.5V13.3'],
        work: ['#85570f', 'M2.5 5.5H13.5V13H2.5ZM6 5.5V3.5H10V5.5'],
        military: ['#4a5a2a', 'M8 2.2L13 4V8C13 11 10.8 13 8 14C5.2 13 3 11 3 8V4Z'],
        other: ['#666a71', 'M4.5 14V2.8M4.5 3.2H12.5L10.5 6L12.5 8.8H4.5'],
        death: ['#24272b', 'M8 2.2V13.8M4.5 5.8H11.5'],
    };
    const drawings = Object.fromEntries(Object.entries(ICONS).map(([name, [, path]]) => [name, new Path2D(path)]));
    const now = time.toYear(Date.now() / 86400000 + 2440587.5);

    function element(tag, properties, ...children) {
        const node = Object.assign(document.createElement(tag), properties);
        node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));

        return node;
    }

    function iconOf(name) {
        const node = document.createElement('i');
        node.className = 'bonsai-moment';
        node.style.background = ICONS[name][0];
        node.innerHTML = `<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="${ICONS[name][1]}"/></svg>`;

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
        const index = new Map(people.map((person, id) => [person.id, id]));
        photos.forEach((photo) => { photo.icon = 'photo'; photo.ids = photo.people.filter((id) => index.has(id)).map((id) => index.get(id)); });
        // Everything that gets an icon in the life of a person: events and photos, in order.
        const momentsOf = people.map((person, id) => eventsOf[id].map((event) => {
            event.at = event.kind === 'birth' && event.icon === 'birth' ? event.from : (event.from + event.to) / 2;

            return event;
        }));
        photos.forEach((photo) => photo.ids.forEach((id) => momentsOf[id].push(photo)));
        momentsOf.forEach((list) => list.sort((a, b) => a.at - b.at));
        const sharing = new Map();
        events.forEach((event) => sharing.set(event.fact, (sharing.get(event.fact) || new Set()).add(event.person)));
        const spelling = usualSpelling(people.map((person) => person.surname).filter(Boolean));
        const familyOf = (id) => spelling.get(keyOf(people[id].surname)) || '';
        const countries = regions.filter((region) => region.id !== 'europe');
        const countryOf = (place) => {
            const [found] = time.regionsOf(place, countries);
            const parts = place.split(', ');

            // A town alone says nothing about its country.
            return found ? countries.find((region) => region.id === found).label : parts.length > 1 ? parts[parts.length - 1] : '';
        };
        const homes = people.map((person, id) => (lives[id] ? time.homeOf(eventsOf[id], lives[id], countryOf) : ''));
        const firstName = (id) => people[id].name.split(' ')[0];
        const state = { order: 'family', icons: new Set(Object.keys(ICONS)), front: null, photo: null, hover: null, who: 'all', person: null, year: null, picked: null, regions: null };
        const view = { from: 1900, scale: 5, top: 0, flight: null };
        let width = 0;
        let height = 0;
        let ratio = 1;
        let rows = [];
        let slots = []; // Titles and lives, from top to bottom, with their position.
        let slotOf = new Map();
        let nameColors = new Map();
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
            const alive = [...chosen].filter((id) => lives[id]);
            // The people of the photo that was clicked come first, so that it is clear whose photo it is.
            const front = (state.front || []).filter((id) => alive.includes(id));
            const others = alive.filter((id) => !front.includes(id));
            const groupOf = { family: familyOf, country: (id) => homes[id], birth: null }[state.order];
            const sections = time.arrange(others, people, (id) => lives[id].from, groupOf, others.length > 14);
            slots = [];
            let y = 0;
            const add = (slot, tall) => {
                slots.push({ ...slot, y, tall });
                y += tall;
            };
            front.length && add({ title: text.onPhoto }, 34);
            front.forEach((id) => add({ id }, ROW));
            sections.forEach(({ era, group, ids: list }, position) => {
                if (era !== null && (!position || sections[position - 1].era !== era)) {
                    add({ title: text.era.replace('{from}', era).replace('{to}', era + 29) }, 44);
                } else if (era === null && !position && front.length) {
                    add({ title: '' }, 14);
                }

                // Nothing to tell apart when there is only one group.
                if (group !== null && (group || sections.some((other) => other.era === era && other.group))) {
                    add({ group: group || (state.order === 'family' ? text.otherFamilies : text.unknownCountry), family: state.order === 'family' ? group : '' }, 28);
                }

                list.forEach((id) => add({ id }, ROW));
            });
            slotOf = new Map(slots.filter((slot) => slot.id !== undefined).map((slot) => [slot.id, slot]));
            rows = [...slotOf.keys()];
            nameColors = new Map(rankNames({ surname: state.person === null ? '' : people[state.person].surname }, rows.map((id) => people[id]), (person) => person.surname)
                .slice(0, palette.length).map((key, position) => [key, palette[position]]));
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

        const maxTop = () => Math.max(0, (slots.length ? slots[slots.length - 1].y + slots[slots.length - 1].tall : 0) + 16 - (bottom() - livesTop()));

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

        /** Title of a generation, or of a family or country in it. */
        function drawTitle({ title, group, family, tall }, y) {
            pen.fillStyle = colors['page-ink'];

            if (group) {
                pen.font = `700 13px ${font}`;
                pen.fillText(group, 28, y + tall - 9);
                pen.fillStyle = nameColors.get(keyOf(family)) || colors.line;
                pen.fillRect(10, y + tall - 15, 12, 12);
            } else if (title) {
                pen.font = `700 16px ${font}`;
                pen.fillText(title, 10, y + tall - 15);
                pen.globalAlpha = 0.5;
                pen.fillRect(0, y + 4, width, 1);
                pen.globalAlpha = 1;
            }
        }

        /** One icon for one or several moments, with their number. */
        function drawMoment(x, y, items) {
            const chosen = state.picked && state.picked.items && state.picked.items.some((item) => items.includes(item));
            const on = chosen || lit().some((photo) => items.includes(photo));
            // The rarest kinds say the most.
            const main = ['marriage', 'divorce', 'military', 'birth', 'death', 'travel', 'photo', 'home', 'school', 'work', 'other'].find((icon) => items.some((item) => item.icon === icon));
            pen.fillStyle = ICONS[main][0];
            pen.strokeStyle = on ? colors.select : colors.card;
            pen.lineWidth = on ? 4 : 1.5;
            pen.beginPath();
            pen.arc(x, y, ICON / 2, 0, 7);
            pen.stroke();
            pen.fill();
            pen.save();
            pen.translate(x - 7.2, y - 7.2);
            pen.scale(0.9, 0.9);
            pen.strokeStyle = '#ffffff';
            pen.lineWidth = 1.6;
            pen.lineJoin = 'round';
            pen.lineCap = 'round';
            pen.stroke(drawings[main]);
            pen.restore();

            if (items.length > 1) {
                pen.fillStyle = colors.card;
                pen.beginPath();
                pen.arc(x + 10, y - 9, 7.5, 0, 7);
                pen.fill();
                pen.fillStyle = colors.ink;
                pen.font = `700 11px ${font}`;
                pen.textAlign = 'center';
                pen.fillText(items.length, x + 10, y - 8.5);
                pen.textAlign = 'left';
            }
        }

        /** The photos to point out: the one under the mouse, otherwise those that were clicked. */
        const lit = () => (state.photo ? [state.photo] : state.hover || (state.picked && state.picked.photos) || []);

        /** Lines from a photo to the lives of the people in it. */
        function drawLinks(top, floor) {
            const groups = time.group(shownPhotos, view.scale, 90);
            pen.strokeStyle = colors.select;
            pen.lineWidth = 2;
            lit().forEach((photo) => {
                const group = groups.find(({ items }) => items.includes(photo));

                if (!group) {
                    return;
                }

                const last = Math.max(-1, ...photo.ids.filter((id) => slotOf.has(id)).map((id) => slotOf.get(id).y));

                if (last >= 0) {
                    const y = Math.min(floor, top + last - view.top + 21);
                    pen.beginPath();
                    pen.moveTo(xOf(group.at), AXIS + 100);
                    pen.lineTo(xOf(photo.at), top);
                    y > top && pen.lineTo(xOf(photo.at), y);
                    pen.stroke();
                }
            });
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
            pen.textAlign = 'left';
            const visible = slots.filter((slot) => slot.y + slot.tall > view.top - ROW && slot.y < view.top + floor - top);

            // Husbands and wives are linked at the date of their marriage.
            visible.forEach(({ id }) => id !== undefined && eventsOf[id].filter((event) => event.icon === 'marriage').forEach((event) => {
                [...sharing.get(event.fact)].filter((other) => slotOf.has(other) && slotOf.get(other).y > slotOf.get(id).y).forEach((other) => {
                    if (slotOf.get(other).y - slotOf.get(id).y <= ROW * 3) {
                        pen.fillStyle = ICONS.marriage[0];
                        pen.fillRect(xOf(event.at) - 1.5, top + slotOf.get(id).y - view.top + 32, 3, slotOf.get(other).y - slotOf.get(id).y);
                    }
                });
            }));

            for (const slot of visible) {
                const { id } = slot;

                if (id === undefined) {
                    drawTitle(slot, top + slot.y - view.top);
                    continue;
                }

                const life = lives[id];
                const y = top + slot.y - view.top + 28;
                const family = nameColors.get(keyOf(people[id].surname)) || colors.line;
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
                pen.fillStyle = on ? colors.select : family;
                pen.beginPath();
                pen.roundRect(x0, y, x1 - x0, 9, 4.5);
                pen.fill();

                // An end that is only guessed fades away.
                life.sure.forEach((sure, end) => {
                    if (!sure) {
                        const room = 26;
                        const at = end ? x1 : x0 - room;
                        const shade = pen.createLinearGradient(at, 0, at + room, 0);
                        shade.addColorStop(end ? 0 : 1, on ? colors.select : family);
                        shade.addColorStop(end ? 1 : 0, 'rgb(0 0 0 / 0)');
                        pen.fillStyle = shade;
                        pen.fillRect(at - (end ? 5 : -5), y + 2, room, 5);
                    }
                });

                const chosen = id === state.person;
                pen.font = `${on || chosen ? 700 : 600} 14px ${font}`;
                pen.fillStyle = colors['page-ink'];
                pen.fillText(people[id].name, Math.max(8, Math.min(x0 + 13, width - pen.measureText(people[id].name).width - 8)), y - 12);
                targets.push({ x0: Math.min(x0, width - 160), x1: Math.max(x1, x0 + 160), y0: y - 20, y1: y + 10, person: id });

                // How long an event lasted.
                eventsOf[id].forEach((event) => {
                    const from = xOf(event.from);
                    const to = xOf(event.to);

                    if (to - from > ICON + 6 && state.icons.has(event.icon) && event.kind !== 'birth' && event.kind !== 'death') {
                        pen.fillStyle = ICONS[event.icon][0];
                        pen.fillRect(from, y + 3, to - from, 3);
                    }
                });

                time.group(momentsOf[id].filter((item) => state.icons.has(item.icon)), view.scale, ICON).forEach((group) => {
                    const x = xOf(group.at);

                    if (x > -ICON && x < width + ICON) {
                        drawMoment(x, y + 4.5, group.items);
                        targets.push({ x0: x - 13, x1: x + 13, y0: y - 9, y1: y + 18, person: id, items: group.items });
                    }
                });
            }

            pen.restore();

            // The photos.
            if (shownPhotos.length) {
                pen.fillStyle = colors.ground;
                pen.fillRect(0, AXIS, width, PHOTOS);
                drawLinks(top, floor);
                time.group(shownPhotos, view.scale, 90).forEach((group) => {
                    const x = xOf(group.at);

                    if (x < -90 || x > width + 90) {
                        return;
                    }

                    const image = thumbnail(group.items[0]);
                    const on = lit().some((photo) => group.items.includes(photo));
                    const many = group.items.length > 1;

                    // Several photos look like a pile.
                    (many ? [6, 3, 0] : [0]).forEach((shift) => {
                        pen.fillStyle = on ? colors.select : colors.card;
                        pen.fillRect(x - 38 + shift, AXIS + 9 - shift, 76, 72);
                        pen.strokeStyle = colors.ground;
                        pen.lineWidth = 1;
                        pen.strokeRect(x - 38 + shift, AXIS + 9 - shift, 76, 72);
                    });

                    if (image) {
                        const fit = Math.max(68 / image.naturalWidth, 64 / image.naturalHeight);
                        const w = 68 / fit;
                        const h = 64 / fit;
                        pen.drawImage(image, (image.naturalWidth - w) / 2, (image.naturalHeight - h) / 4, w, h, x - 34, AXIS + 13, 68, 64);
                    }

                    pen.textAlign = 'center';

                    if (many) {
                        pen.font = `700 12px ${font}`;
                        const words = `${group.items.length}`;
                        const wide = pen.measureText(words).width + 30;
                        pen.fillStyle = colors.select;
                        pen.fillRect(x + 38 - wide, AXIS + 59, wide, 22);
                        pen.strokeStyle = colors['select-ink'];
                        pen.lineWidth = 1.5;
                        pen.save();
                        pen.translate(x + 41 - wide, AXIS + 62);
                        pen.stroke(drawings.photo);
                        pen.restore();
                        pen.fillStyle = colors['select-ink'];
                        pen.fillText(words, x + 38 - (wide - 18) / 2 + 1, AXIS + 70.5);
                    }

                    // Who is in the photo.
                    const names = [...new Set(group.items.flatMap((photo) => photo.ids))].map(firstName);
                    pen.font = `600 12.5px ${font}`;
                    pen.fillStyle = colors['page-ink'];
                    pen.fillText(clip(names.join(', '), 88), x, AXIS + 93);
                    pen.textAlign = 'left';

                    targets.push({ x0: x - 42, x1: x + 44, y0: AXIS + 2, y1: AXIS + 102, photos: group.items });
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
            .sort((a, b) => Boolean(a.weak) - Boolean(b.weak) || Boolean(b.items) - Boolean(a.items) || (a.x1 - a.x0) - (b.x1 - b.x0))[0];

        canvas.addEventListener('pointerdown', (event) => {
            canvas.setPointerCapture(event.pointerId);
            pointers.set(event.pointerId, local(event));
            moved = pointers.size > 1 ? 99 : 0;
        });
        canvas.addEventListener('pointermove', (event) => {
            const at = local(event);

            if (!pointers.has(event.pointerId)) {
                hover(under(...at), ...at);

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

        const tip = byId('bonsai-tip');

        function hover(target, x, y) {
            canvas.style.cursor = target ? 'pointer' : '';
            const before = state.hover;
            const found = target && (target.photos || (target.items && target.items.filter((item) => item.icon === 'photo')));
            state.hover = found && found.length ? found : null;
            (before !== state.hover) && wake();
            const items = target && (target.items || target.photos);
            tip.hidden = !items;

            if (items) {
                tip.replaceChildren(...items.slice(0, 6).map((item) => element('span', {}, iconOf(item.icon), describe(item, target.person))),
                    ...(items.length > 6 ? [element('span', { textContent: text.more.replace('{count}', items.length - 6) })] : []));
                tip.style.left = `${Math.max(8, Math.min(x + 14, width - tip.offsetWidth - 8))}px`;
                tip.style.top = `${y + 20 + tip.offsetHeight > height ? y - tip.offsetHeight - 12 : y + 20}px`;
            }
        }

        canvas.addEventListener('pointerleave', () => hover(null));

        /** "Marriage · June 1926 · with Otto" */
        function describe(item, person) {
            if (item.icon === 'photo') {
                return [item.ids.map(firstName).join(', ') || item.label, item.date].join(' · ');
            }

            const others = [...sharing.get(item.fact)].filter((id) => id !== person).map((id) => people[id].name);

            return [item.label, ...others, item.date, item.place.split(', ')[0]].filter(Boolean).join(' · ');
        }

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
                Escape: () => pick(null, null),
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
            tip.hidden = true;
            state.picked = target ? { ...target } : null;
            const items = target && (target.items || target.photos);
            state.year = target && target.weak ? null : items ? Math.floor(items[0].at) : target && target.history ? Math.floor(target.history.from) : year;
            const pictures = items ? items.filter((item) => item.icon === 'photo') : [];

            if (state.picked && pictures.length) {
                state.picked.photos = pictures;
            }

            // From the row of photos: its people come first. From the life of somebody: nothing moves.
            const front = target && target.photos ? [...new Set(pictures.flatMap((photo) => photo.ids))] : target && target.items && state.front ? state.front : null;
            const moved = String(front) !== String(state.front);
            state.front = front;
            state.photo = null;
            state.hover = null;
            drawTray(pictures);

            if (moved) {
                refresh();
                front && fly(view.from, view.scale, 0);
            }

            if (target && target.weak) {
                // The name at the edge brings the life into view.
                const life = lives[target.person];
                fly((life.from + life.to) / 2 - width / view.scale / 2, view.scale);
            }

            drawPanel();
            wake();
        }

        /** The photos in full, side by side, each with the names of its people. */
        function drawTray(list) {
            const tray = byId('bonsai-tray');
            tray.hidden = !list.length;
            tray.replaceChildren(...(list.length ? [
                element('header', {}, element('strong', { textContent: list.length > 1 ? text.count.replace('{count}', list.length) : list[0].date }), element('button', { type: 'button', className: 'bonsai-link', textContent: text.close, onclick: () => pick(null, null) })),
                element('div', {}, ...list.map((photo) => {
                    const card = element('figure', { onmouseenter: () => point(photo), onmouseleave: () => point(null) },
                        element('a', { href: photo.url, title: text.open }, element('img', { src: photo.thumb, alt: photo.label })),
                        element('figcaption', {},
                            photo.ids.length ? element('strong', {}, ...photo.ids.flatMap((id, position) => [position ? ', ' : null, personLink(id)])) : element('strong', { textContent: photo.label }),
                            element('span', { textContent: photo.ids.length ? [photo.label, photo.date].join(' · ') : photo.date })));
                    card.addEventListener('focusin', () => point(photo));

                    return card;
                })),
            ] : []));
        }

        function point(photo) {
            state.photo = photo;
            wake();
        }

        const personLink = (id) => element('a', { href: people[id].url, textContent: people[id].name });
        const yearsText = ({ from, to, lasting }) => (lasting ? `${Math.floor(from)}–${Math.floor(to)}` : `${Math.floor(from)}`);

        function agesIn(year) {
            return rows.slice().sort((a, b) => lives[a].from - lives[b].from).filter((id) => Math.floor(lives[id].from) <= year && Math.floor(lives[id].to) >= year)
                .map((id) => element('li', {}, personLink(id), element('span', { className: 'bonsai-muted', textContent: lives[id].sure[0] ? text.age.replace('{age}', year - Math.floor(lives[id].from)) : '' })));
        }

        function lifeList(id) {
            const chosen = (state.picked && state.picked.items) || [];

            return element('ul', { className: 'bonsai-list bonsai-place-events bonsai-moments' }, ...momentsOf[id].map((item) => {
                const age = lives[id].sure[0] ? Math.floor(item.at - lives[id].from) : 0;
                const others = item.icon === 'photo' ? [] : [...sharing.get(item.fact)].filter((other) => other !== id).map((other) => people[other].name);

                return element('li', { className: chosen.includes(item) ? 'bonsai-chosen' : '' },
                    element('span', { className: 'bonsai-muted', textContent: item.date }),
                    element('strong', {}, iconOf(item.icon), item.icon === 'photo' ? element('a', { href: item.url }, element('img', { src: item.thumb, alt: item.label, loading: 'lazy' })) : item.label),
                    element('span', { textContent: [...others, (item.place || '').split(', ')[0], age > 0 && item.kind !== 'birth' && text.age.replace('{age}', age)].filter(Boolean).join(' · ') }));
            }));
        }

        function photoList(list) {
            return element('div', { className: 'bonsai-photos' }, ...list.map((photo) => element('figure', { className: 'bonsai-print' },
                element('a', { href: photo.url }, element('img', { src: photo.thumb, alt: photo.label, loading: 'lazy' })),
                element('figcaption', { textContent: `${photo.label} · ${photo.date}` }))));
        }

        function drawPanel() {
            const { picked, year } = state;
            const parts = [];

            if (picked && picked.photos && picked.person === undefined) {
                const ids = [...new Set(picked.photos.flatMap((photo) => photo.ids))];
                parts.push(element('h2', { textContent: text.onPhoto }), ids.length
                    ? element('ul', { className: 'bonsai-list' }, ...ids.map((id) => element('li', {}, personLink(id), element('span', { className: 'bonsai-muted', textContent: lives[id] && lives[id].sure[0] ? text.age.replace('{age}', Math.max(0, Math.floor(picked.photos[0].at - lives[id].from))) : '' }))))
                    : element('p', { textContent: picked.photos[0].label }));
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
            panel.querySelector('.bonsai-chosen')?.scrollIntoView({ block: 'nearest' });
        }

        /* Settings */

        function choose(id, who) {
            Object.assign(state, { person: id, who, picked: null, year: null, front: null, photo: null });
            drawTray([]);
            const labels = [...byId('bonsai-scope').querySelectorAll('label')].slice(1);
            labels.forEach((label) => { label.hidden = false; });
            labels[0].querySelector('span').textContent = people[id].name;
            byId('bonsai-scope').querySelector(`[value=${who}]`).checked = true;
            refresh();
            fit();
            drawPanel();
        }

        byId('bonsai-regions').append(...regions.map((region) => element('label', {}, element('input', { type: 'checkbox', value: region.id }), element('span', { textContent: region.label }))));
        byId('bonsai-icons').append(...Object.keys(settings.icons).map((icon) => element('label', {}, element('input', { type: 'checkbox', value: icon, checked: true }), element('span', {}, iconOf(icon), settings.icons[icon]))));
        byId('bonsai-layers').addEventListener('submit', (event) => event.preventDefault());
        byId('bonsai-layers').addEventListener('change', ({ target }) => {
            if (target.name === 'who') {
                Object.assign(state, { who: target.value, picked: null, year: null, front: null, photo: null });
                drawTray([]);
                refresh();
                fit();
            } else if (target.name === 'order') {
                state.order = target.value;
                remember(target.value);
                refresh();
                fly(view.from, view.scale, 0);
            } else if (target.closest('#bonsai-regions')) {
                state.regions = new Set([...byId('bonsai-regions').querySelectorAll('input:checked')].map((input) => input.value));
                refresh();
            } else if (target.closest('#bonsai-icons')) {
                state.icons = new Set([...byId('bonsai-icons').querySelectorAll('input:checked')].map((input) => input.value));
                wake();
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
            ['bonsai-history', 'bonsai-marks'].forEach((id) => event.target.closest(`#${id}`) || (byId(id).open = false));
        });

        // The browser may refuse to remember.
        const remember = (order) => { try { localStorage.setItem('bonsai-timeline-order', order); } catch (error) { /* Not important. */ } };
        let usual = null;
        try { usual = localStorage.getItem('bonsai-timeline-order'); } catch (error) { /* Not important. */ }
        const orders = [...document.querySelectorAll('[name=order]')];
        (orders.find((input) => input.value === usual) || orders[0]).checked = true;
        state.order = orders.find((input) => input.checked).value;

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
