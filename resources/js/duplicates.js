/* Photos that look the same: compare the versions and keep the best one. */
(function () {
    'use strict';

    const settings = JSON.parse(document.getElementById('content').dataset.settings);
    const text = settings.text;
    const byId = (id) => document.getElementById(id);
    const { read, groups, measure, rank } = window.BonsaiHash;
    const message = byId('bonsai-message');
    const duel = byId('bonsai-duel');
    const [left, right] = duel.children;
    const [leftName, rightName] = document.querySelectorAll('.bonsai-duel-names span');
    const split = byId('bonsai-split');
    const photos = new Map(settings.photos.map((photo) => [photo.id, photo]));
    const WIDE = 30;
    let list = [];
    let current = null;
    let compared = null;
    let wide = false;

    const say = (words) => { message.textContent = words; };

    function element(tag, properties, ...children) {
        const node = Object.assign(document.createElement(tag), properties);
        node.append(...children);

        return node;
    }

    /** Fingerprints of all the photos, from the thumbnails, a few at a time. */
    async function readAll() {
        const waiting = settings.photos.slice();
        let done = 0;

        await Promise.all([1, 2, 3, 4].map(async () => {
            for (let photo = waiting.pop(); photo; photo = waiting.pop()) {
                try {
                    photo.print = await read(await (await fetch(photo.thumb)).blob());
                } catch {
                    photo.print = null;
                }

                say(text.reading.replace('{count}', `${++done} / ${settings.photos.length}`));
            }
        }));
    }

    /** Measures what the eye sees in each version. */
    async function measureAll(group) {
        await Promise.all(group.map(async (photo) => {
            try {
                Object.assign(photo, photo.quality ? {} : await measure(await (await fetch(photo.image)).blob()));
            } catch {
                photo.pixels = null;
            }
        }));
        const readable = group.filter((photo) => photo.pixels);
        rank(readable.map((photo) => photo.quality)).forEach((result, index) => Object.assign(readable[index], result));

        return readable.sort((x, y) => y.score - x.score)[0];
    }

    const selected = () => photos.get(new FormData(byId('bonsai-choice')).get('keep'));

    /** The version to keep on the right, another one on the left. */
    function show() {
        const kept = selected();

        if (compared === kept || !current.includes(compared)) {
            compared = current.find((photo) => photo !== kept);
        }

        const number = (photo) => text.version.replace('{number}', current.indexOf(photo) + 1);
        left.firstElementChild.src = compared.image;
        right.firstElementChild.src = kept.image;
        leftName.textContent = number(compared);
        rightName.textContent = number(kept);
        slide();
    }

    function slide() {
        duel.style.setProperty('--split', `${split.value}%`);
        left.style.clipPath = `inset(0 ${100 - split.value}% 0 0)`;
        right.style.clipPath = `inset(0 0 0 ${split.value}%)`;
    }

    function meter(label, value) {
        const bar = element('i', {});
        bar.style.setProperty('--value', `${Math.round(value * 100)}%`);

        return element('span', { className: 'bonsai-meter', title: `${Math.round(value * 100)} %` }, label, bar);
    }

    async function open(group) {
        current = group;
        zoom(false);
        drawGroups();
        byId('bonsai-candidates').replaceChildren(element('li', { textContent: '…' }));
        const best = await measureAll(group);

        if (current !== group) {
            return;
        }

        byId('bonsai-candidates').replaceChildren(...group.map((photo, index) => {
            const input = element('input', { type: 'radio', name: 'keep', value: photo.id, checked: photo === (best || group[0]) });
            const facts = [
                photo.pixels && text.pixels.replace('{size}', photo.pixels.map((value) => value.toLocaleString(settings.language)).join(' × ')),
                photo.date,
                photo.people && (photo.people > 1 ? text.people : text.person).replace('{count}', photo.people),
                photo.back && text.back,
            ].filter(Boolean).join(' · ');

            return element('li', {}, element('label', {}, input, element('img', { src: photo.thumb, alt: '' }),
                element('strong', { textContent: `${text.version.replace('{number}', index + 1)} · ${photo.label}` }),
                element('span', { textContent: facts || text.unreadable }),
                ...(photo === best ? [element('span', { className: 'bonsai-best', textContent: text.best })] : []),
                ...(photo.marks ? [meter(text.sharpness, photo.marks[0]), meter(text.contrast, photo.marks[1])] : [])));
        }));
        const shapes = group.filter((photo) => photo.pixels).map((photo) => photo.pixels[0] / photo.pixels[1]);
        byId('bonsai-framing').hidden = Math.max(...shapes) / Math.min(...shapes) < 1.03;
        byId('bonsai-framing').textContent = text.framing;
        show();
    }

    function drawGroups() {
        byId('bonsai-groups').replaceChildren(...list.map((group) => {
            const button = element('button', { type: 'button', title: group[0].label, onclick: () => open(group) }, element('img', { src: group[0].thumb, alt: group[0].label }));
            button.setAttribute('aria-pressed', String(group === current));

            return button;
        }));
    }

    function next(words = '') {
        byId('bonsai-duplicate').hidden = list.length === 0;
        byId('bonsai-wider').hidden = wide || settings.photos.length < 2;

        if (list.length) {
            say([words, text.left.replace('{count}', list.length)].filter(Boolean).join(' '));
            open(list[0]);
        } else {
            current = null;
            drawGroups();
            say(words ? `${words} ${text.done}` : text.none);
        }
    }

    async function decide(action, group) {
        const buttons = document.querySelectorAll('#bonsai-choice button');
        buttons.forEach((button) => { button.disabled = true; });
        say(text.saving);

        try {
            await window.Bonsai.send(settings.action, settings.token, { action, photos: group.map((photo) => photo.id).join(' ') });
            const kept = group[0];

            if (action === 'different') {
                group.forEach((photo) => photo.different.push(...group.filter((other) => other !== photo).map((other) => other.id)));
            } else {
                group.slice(1).forEach((photo) => photos.delete(photo.id));
                settings.photos = settings.photos.filter((photo) => photos.has(photo.id));
                kept.marks = null;
            }

            list = list.filter((other) => other !== current);
            next(action === 'different' ? text.saved : text.merged);
        } catch (error) {
            say(error.message || text.error);
        }

        buttons.forEach((button) => { button.disabled = false; });
    }

    byId('bonsai-choice').addEventListener('submit', (event) => {
        event.preventDefault();
        const kept = selected();
        kept && decide('merge', [kept, ...current.filter((photo) => photo !== kept)]);
    });
    byId('bonsai-different').addEventListener('click', () => decide('different', current));
    byId('bonsai-choice').addEventListener('change', show);
    split.addEventListener('input', slide);

    function zoom(on, x = 50, y = 50) {
        duel.classList.toggle('bonsai-zoomed', on);
        duel.querySelectorAll('img').forEach((image) => {
            image.style.transformOrigin = `${x}% ${y}%`;
            image.style.transform = on ? 'scale(4)' : '';
        });
    }

    duel.addEventListener('click', (event) => {
        const box = duel.getBoundingClientRect();
        zoom(!duel.classList.contains('bonsai-zoomed'), (event.clientX - box.left) / box.width * 100, (event.clientY - box.top) / box.height * 100);
    });

    byId('bonsai-wider').querySelector('button').addEventListener('click', () => {
        wide = true;
        list = groups(settings.photos, WIDE);
        next();
    });

    const chosen = settings.chosen.map((id) => photos.get(id)).filter(Boolean);

    if (chosen.length > 1) {
        list = [chosen];
        wide = true;
        next();
    } else {
        readAll().then(() => {
            list = groups(settings.photos);
            next();
        });
    }
}());
