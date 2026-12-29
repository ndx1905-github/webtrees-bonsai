/* One photo: frames around the faces, names, date, place, event and back. */
(function () {
    'use strict';

    const page = document.getElementById('content');
    const settings = JSON.parse(page.dataset.settings);
    const text = settings.text;
    const { plain, send, readDate, writeDate, suggestPlaces } = window.Bonsai;
    const byId = (id) => document.getElementById(id);
    const surface = byId('bonsai-surface');
    const image = surface.querySelector('img');
    const list = byId('bonsai-people');
    const message = byId('bonsai-message');
    const state = { data: settings.data, selected: null, draft: null, framing: null, people: [], relatives: new Map() };

    function element(tag, properties, ...children) {
        const node = Object.assign(document.createElement(tag), properties);
        node.append(...children);

        return node;
    }

    const say = (words, failed = false) => {
        message.textContent = words;
        message.classList.toggle('bonsai-failed', failed);
    };

    /** Sends a change, one after the other, then shows the answer of the server. */
    let last = Promise.resolve();

    function save(values) {
        say(text.saving);
        const work = last.then(() => send(settings.action, settings.token, values));
        last = work.catch(() => {});

        return work.then((data) => {
            state.data = data;
            page.querySelector('h1').textContent = data.label;
            say(text.saved);

            return true;
        }).catch((error) => {
            say(error.message || text.error, true);

            return false;
        });
    }

    /* Faces */

    const faces = () => state.data.faces;
    const selected = () => (state.selected === 'draft' ? state.draft : faces().find((face) => face.id === state.selected));
    const toText = (box) => box.map((value) => value.toFixed(2)).join(' ');
    const ratio = () => surface.clientWidth / surface.clientHeight;

    /** Frames are square on the screen, and stay inside the image. The size is a percentage of the width. */
    function square(centerX, centerY, size) {
        const width = Math.max(2, Math.min(size, 99, 99 / ratio()));
        const height = width * ratio();

        return [Math.max(0, Math.min(100 - width, centerX - width / 2)), Math.max(0, Math.min(100 - height, centerY - height / 2)), width, height];
    }

    function place(frame, box) {
        ['left', 'top', 'width', 'height'].forEach((name, index) => { frame.style[name] = `${box[index]}%`; });
    }

    function draw() {
        surface.querySelectorAll('.bonsai-face').forEach((frame) => frame.remove());

        [...faces(), ...(state.draft ? [state.draft] : [])].filter((face) => face.box).forEach((face) => {
            const known = face.name !== '';
            const on = face.id === state.selected;
            const label = element('span', { textContent: known ? face.name : text.unknown });
            const frame = element(settings.canEdit ? 'button' : 'div', { className: `bonsai-face${known ? '' : ' bonsai-face-unknown'}${on ? ' bonsai-face-on' : ''}${face.box[1] + face.box[3] > 90 ? ' bonsai-face-low' : ''}` }, label);
            frame.dataset.id = face.id;
            place(frame, face.box);

            if (settings.canEdit) {
                frame.type = 'button';
                frame.setAttribute('aria-pressed', String(on));
                frame.setAttribute('aria-label', `${text.face} : ${label.textContent}`);

                if (on) {
                    frame.append(element('i', { className: 'bonsai-handle' }));
                }
            }

            surface.append(frame);
        });

        list.replaceChildren(...faces().filter((face) => face.name).map((face) => {
            const item = element('li', {}, element('a', { href: face.url, textContent: face.name }));

            if (settings.canEdit) {
                const actions = element('span', {});

                if (!face.box) {
                    actions.append(element('button', { type: 'button', textContent: text.frame, onclick: () => {
                        state.framing = face;
                        choose(null);
                        say(text.framing.replace('{name}', face.name));
                    } }));
                }

                if (face.portrait) {
                    actions.append(element('em', { textContent: text.portrait }));
                } else {
                    actions.append(element('button', { type: 'button', textContent: text.usePortrait, onclick: () => save({ action: 'portrait', person: face.id }).then(draw) }));
                }

                const remove = element('button', { type: 'button', textContent: text.remove, onclick: () => change(face, '', null) });
                remove.setAttribute('aria-label', text.removeName.replace('{name}', face.name));
                actions.append(remove);
                item.append(actions);
            }

            return item;
        }));

        if (!list.childElementCount) {
            list.append(element('li', { className: 'bonsai-muted', textContent: text.nobody }));
        }

        if (settings.canEdit) {
            drawQuestion();
            drawEvents();
        }
    }

    function choose(id) {
        if (id !== 'draft') {
            state.draft = null;
        }

        state.selected = id;
        byId('bonsai-name') && (byId('bonsai-name').value = '');
        draw();
    }

    /** Replaces the answer given for a face. */
    async function change(face, person, box) {
        const old = face && face.id !== 'draft' ? face.id : '';
        const done = await save({ action: 'face', old, person, box: box ? toText(box) : '' });

        if (done) {
            choose(null);
        }

        return done;
    }

    if (settings.canEdit) {
        edit();
    }

    byId('bonsai-names').addEventListener('click', () => {
        const hidden = surface.classList.toggle('bonsai-nameless');
        byId('bonsai-names').textContent = hidden ? text.show : text.hide;
    });

    function edit() {
        const name = byId('bonsai-name');
        const point = (event) => {
            const area = surface.getBoundingClientRect();

            return [(event.clientX - area.left) / area.width * 100, (event.clientY - area.top) / area.height * 100];
        };
        const usual = () => {
            const known = faces().filter((face) => face.box).map((face) => face.box[2]).sort((a, b) => a - b);

            return known.length ? known[Math.floor(known.length / 2)] : 12;
        };

        function propose(box) {
            if (state.framing) {
                const face = state.framing;
                state.framing = null;
                change(face, face.id, box);

                return;
            }

            state.draft = { id: 'draft', name: '', box };
            choose('draft');
            name.focus({ preventScroll: true });
        }

        let gesture = null;

        surface.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) {
                return;
            }

            const frame = event.target.closest('.bonsai-face');
            const [x, y] = point(event);

            if (frame) {
                const face = [...faces(), state.draft].find((item) => item && item.id === frame.dataset.id);
                gesture = { face, frame, x, y, box: face.box, resize: event.target.classList.contains('bonsai-handle'), moved: false };
                surface.setPointerCapture(event.pointerId);
            } else {
                gesture = { x, y, touch: event.pointerType === 'touch', moved: false, startX: event.clientX, startY: event.clientY };

                if (!gesture.touch) {
                    event.preventDefault();
                    surface.setPointerCapture(event.pointerId);
                }
            }
        });

        surface.addEventListener('pointermove', (event) => {
            if (!gesture) {
                return;
            }

            const [x, y] = point(event);
            const far = Math.hypot(x - gesture.x, (y - gesture.y) / ratio());

            if (!gesture.moved && far < 0.8) {
                return;
            }

            gesture.moved = true;

            if (gesture.face) {
                const [left, top, width, height] = gesture.box;
                const size = Math.max(x - left, (y - top) / ratio());

                if (gesture.resize) {
                    const limit = Math.max(2, Math.min(size, 100 - left, (100 - top) / ratio()));
                    gesture.now = [left, top, limit, limit * ratio()];
                } else {
                    gesture.now = [Math.max(0, Math.min(100 - width, left + x - gesture.x)), Math.max(0, Math.min(100 - height, top + y - gesture.y)), width, height];
                }

                place(gesture.frame, gesture.now);
            } else if (!gesture.touch) {
                // Draws a new frame.
                const size = Math.max(Math.abs(x - gesture.x), Math.abs(y - gesture.y) / ratio());
                gesture.now = square(gesture.x + Math.sign(x - gesture.x) * size / 2, gesture.y + Math.sign(y - gesture.y) * size * ratio() / 2, size);
                gesture.frame = gesture.frame || surface.appendChild(element('div', { className: 'bonsai-face bonsai-face-on' }));
                place(gesture.frame, gesture.now);
            }
        });

        surface.addEventListener('pointerup', (event) => {
            const done = gesture;
            gesture = null;

            if (!done) {
                return;
            }

            if (done.face) {
                if (!done.moved) {
                    choose(done.face.id);
                    name.focus({ preventScroll: true });
                } else {
                    move(done.face, done.now);
                }
            } else if (done.now) {
                propose(done.now);
            } else if (!done.touch || Math.hypot(event.clientX - done.startX, event.clientY - done.startY) < 10) {
                propose(square(done.x, done.y, usual()));
            }
        });

        surface.addEventListener('pointercancel', () => {
            gesture = null;
            draw();
        });

        async function move(face, box) {
            if (face.id === 'draft') {
                face.box = box;
                choose('draft');

                return;
            }

            // An unknown face gets a new identifier, a person keeps theirs.
            if (!await change(face, face.name ? face.id : '', box)) {
                draw();
            }
        }

        byId('bonsai-add').addEventListener('click', () => propose(square(50, 50, usual())));

        surface.addEventListener('keydown', (event) => {
            const face = selected();
            const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
            const size = { '+': 1.1, '-': 1 / 1.1 }[event.key];

            if (!face || !face.box || (!step && !size)) {
                return;
            }

            event.preventDefault();
            const [left, top, width, height] = face.box;
            face.box = square(left + width / 2 + (step ? step[0] : 0), top + height / 2 + (step ? step[1] * ratio() : 0), width * (size || 1));
            const frame = event.target.closest('.bonsai-face');
            frame && place(frame, face.box);
            face.touched = true;
        });

        // Keyboard changes are saved when the frame loses the focus.
        surface.addEventListener('focusout', (event) => {
            const face = selected();

            if (face && face.touched && face.id !== 'draft' && event.target.classList.contains('bonsai-face')) {
                face.touched = false;
                move(face, face.box);
            }
        });

        surface.addEventListener('click', (event) => {
            // From the keyboard. The pointer is handled above.
            const frame = event.target.closest('.bonsai-face');

            if (frame && event.detail === 0) {
                choose(frame.dataset.id);
                name.focus({ preventScroll: true });
            }
        });

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && (state.selected || state.framing)) {
                state.framing = null;
                say('');
                choose(null);
            }
        });

        name.addEventListener('input', drawSuggestions);
        name.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                byId('bonsai-suggestions').querySelector('button')?.click();
            }
        });

        byId('bonsai-unknown').addEventListener('click', () => {
            const face = selected();
            face && change(face, '', face.box);
        });

        byId('bonsai-remove').addEventListener('click', () => {
            const face = selected();

            if (face && face.id === 'draft') {
                choose(null);
            } else if (face) {
                change(face, '', null);
            }
        });

        /* Date, place and event */

        const details = byId('bonsai-details');
        suggestPlaces(details.elements.place, byId('bonsai-places'), settings.places, text);

        details.addEventListener('submit', async (event) => {
            event.preventDefault();
            const date = readDate(details);

            if (date === null) {
                say(text.date, true);
            } else if (await save({ action: 'details', date, title: details.elements.title.value.trim(), place: details.elements.place.value.trim() })) {
                draw();
            }
        });

        byId('bonsai-event').addEventListener('change', async (event) => {
            const chosen = state.data.events.find((item) => item.id === event.target.value);

            if (chosen && await save({ action: 'event', event: chosen.id, linked: '1' })) {
                const date = readDate(details) === '' ? chosen.date : null;
                const where = details.elements.place.value.trim() === '' ? chosen.place : null;

                // An event completes what is still empty.
                if (date || where) {
                    date && writeDate(details, date);
                    where && (details.elements.place.value = where);
                    await save({ action: 'details', ...(date ? { date } : {}), ...(where ? { place: where } : {}) });
                }
            }

            draw();
        });

        document.querySelectorAll('[data-version]').forEach((button) => button.addEventListener('click', async () => {
            if (await save({ action: 'version', file: button.dataset.version })) {
                window.location.reload();
            }
        }));

        byId('bonsai-delete').addEventListener('click', async () => {
            if (window.confirm(text.delete)) {
                try {
                    await send(settings.action, settings.token, { action: 'delete' });
                    window.location.replace(byId('bonsai-delete').dataset.next);
                } catch (error) {
                    say(error.message || text.error, true);
                }
            }
        });

        /* Back */

        byId('bonsai-transcript')?.addEventListener('submit', async (event) => {
            event.preventDefault();

            if (await save({ action: 'transcript', transcript: event.target.elements.transcript.value })) {
                draw();
            }
        });

        byId('bonsai-back-file')?.addEventListener('change', async (event) => {
            const [file] = event.target.files;

            if (file) {
                say(text.saving);

                try {
                    await send(settings.upload, settings.token, { front: settings.xref, file });
                    window.location.reload();
                } catch (error) {
                    say(error.message || text.error, true);
                    event.target.value = '';
                }
            }
        });

        fetch(settings.people).then((response) => response.json()).then(({ people, families }) => {
            state.people = people.filter((person) => !person.private).map((person) => ({ ...person, key: plain(person.name) }));
            families.forEach((family) => {
                const ids = (group) => group.map((index) => people[index].id);
                const relate = (from, to, kind) => from.forEach((a) => to.forEach((b) => a !== b && state.relatives.set(`${a} ${b}`, kind)));
                relate(ids(family.partners), ids(family.partners), text.partner);
                relate(ids(family.partners), ids(family.children), text.parent);
                relate(ids(family.children), ids(family.partners), text.child);
                relate(ids(family.children), ids(family.children), text.sibling);
            });
            drawSuggestions();
        }).catch(() => say(text.error, true));
    }

    /* Suggestions */

    function drawQuestion() {
        const face = selected();
        byId('bonsai-question').textContent = face ? (face.name || text.who) : text.somebody;
        byId('bonsai-answers').hidden = !face;
        byId('bonsai-unknown').hidden = Boolean(face && face.id !== 'draft' && !face.name);
        drawSuggestions();
    }

    /** People who match the search or, without a search, the most likely ones for the selected face. */
    function drawSuggestions() {
        const box = byId('bonsai-suggestions');
        const search = plain(byId('bonsai-name').value);
        const face = selected();
        const present = faces().filter((other) => other.name);
        const words = new Set(plain(state.data.transcript).split(/[^\p{L}\p{N}]+/u));
        const form = byId('bonsai-details');
        const year = Number((/\d{3,4}$/.exec(readDate(form) || '') || [0])[0]);

        if (!search && !face) {
            box.replaceChildren();

            return;
        }

        const terms = search.split(/\s+/);
        const found = state.people
            .filter((person) => !present.some((other) => other.id === person.id && (other.box || !face)))
            .filter((person) => terms.every((term) => person.key.includes(term)))
            .map((person) => {
                const reasons = [];
                const cited = words.has(plain(person.first));
                const kin = present.map((other) => [state.relatives.get(`${person.id} ${other.id}`), other.name]).find(([kind]) => kind);
                const early = year && person.birth && year < person.birth;
                const late = year && person.death && year > person.death;
                cited && reasons.push(text.cited);
                kin && reasons.push(kin[0].replace('{name}', kin[1]));
                early && reasons.push(text.born);
                late && reasons.push(text.dead);
                year && person.birth && !early && !late && reasons.push(text.age.replace('{age}', year - person.birth));

                return { person, reasons, score: (cited ? 4 : 0) + (kin ? 2 : 0) + (present.some((other) => other.id === person.id) ? 5 : 0) - (early || late ? 8 : 0) };
            })
            .filter(({ score }) => search || score > 0)
            .sort((a, b) => b.score - a.score || a.person.key.localeCompare(b.person.key))
            .slice(0, 6);

        box.replaceChildren(...found.map(({ person, reasons }) => element('button', { type: 'button', onclick: () => change(face, person.id, face ? face.box : null).then((done) => done && byId('bonsai-name').focus({ preventScroll: true })) },
            element('strong', { textContent: person.name }),
            element('span', { textContent: [person.life, ...reasons].filter(Boolean).join(' · ') }))));

        if (search && !found.length && state.people.length) {
            box.append(element('p', { className: 'bonsai-muted', textContent: text.none }));
        }
    }

    function drawEvents() {
        const events = state.data.events;
        const free = events.filter((event) => !event.linked);
        byId('bonsai-event').replaceChildren(new Option(text.attach, ''), ...free.map((event) => new Option(event.label, event.id)));
        byId('bonsai-event-label').hidden = free.length === 0;
        byId('bonsai-events').replaceChildren(...events.filter((event) => event.linked).map((event) => element('li', {},
            element('span', { textContent: event.label }),
            element('button', { type: 'button', textContent: text.detach, onclick: () => save({ action: 'event', event: event.id, linked: '0' }).then(draw) }))));
    }

    /* Rotation: shown at once, saved when the user is happy with it. */

    const turnSave = byId('bonsai-turn-save');
    let quarter = 0;

    document.querySelectorAll('.bonsai-tools [data-turn]').forEach((button) => button.addEventListener('click', () => {
        quarter = (quarter + Number(button.dataset.turn)) % 360;
        const shrink = quarter % 180 ? Math.min(1, surface.clientHeight / surface.clientWidth, surface.clientWidth / surface.clientHeight) : 1;
        surface.style.transform = quarter ? `rotate(${quarter}deg) scale(${shrink})` : '';
        surface.style.pointerEvents = quarter ? 'none' : '';
        turnSave.hidden = quarter === 0;
    }));

    turnSave?.addEventListener('click', async () => {
        turnSave.disabled = true;
        say(text.saving);

        try {
            const file = await window.Bonsai.turn(settings.image, quarter);
            await send(settings.upload, settings.token, { replaces: settings.xref, turn: quarter, file: new File([file], `${settings.file}.jpg`, { type: file.type }) });
            window.location.reload();
        } catch (error) {
            say(error.message || text.error, true);
            turnSave.disabled = false;
        }
    });

    /* Front and back */

    byId('bonsai-turn')?.addEventListener('click', ({ currentTarget }) => {
        const back = byId('bonsai-back');
        back.hidden = !back.hidden;
        byId('bonsai-front').hidden = !back.hidden;
        byId('bonsai-rotate').hidden = back.hidden;
        currentTarget.textContent = back.hidden ? currentTarget.dataset.back : currentTarget.dataset.front;
    });

    let angle = 0;
    byId('bonsai-rotate')?.addEventListener('click', () => {
        const picture = byId('bonsai-back').querySelector('img');
        angle = (angle + 90) % 360;
        picture.style.transform = angle % 180 ? `rotate(${angle}deg) scale(${Math.min(1, picture.clientHeight / picture.clientWidth, picture.clientWidth / picture.clientHeight)})` : `rotate(${angle}deg)`;
    });

    if (image.complete) {
        draw();
    } else {
        image.addEventListener('load', draw);
        image.addEventListener('error', draw);
    }
}());
