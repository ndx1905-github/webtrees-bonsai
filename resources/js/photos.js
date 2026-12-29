/* The photos of the family: filters, import, and changes to several photos. */
(function () {
    'use strict';

    const page = document.getElementById('content');
    const settings = JSON.parse(page.dataset.settings);
    const text = settings.text;
    const cards = [...document.querySelectorAll('#bonsai-grid > li')];
    const { send, turn, readDate, suggestPlaces } = window.Bonsai;

    /* Filters */

    const matches = {
        all: () => true,
        faces: (card) => Number(card.dataset.unknown) > 0,
        unnamed: (card) => Number(card.dataset.people) === 0,
    };

    function filter() {
        const chosen = document.querySelector('[name=filter]:checked').value;
        cards.forEach((card) => { card.hidden = !matches[chosen](card); });
        select();
    }

    document.querySelectorAll('[name=filter]').forEach((input) => input.addEventListener('change', filter));

    /* Changes to several photos */

    const together = document.getElementById('bonsai-together');
    const chosen = () => cards.filter((card) => !card.hidden && card.querySelector('input')?.checked);

    function select(message) {
        if (together) {
            const count = chosen().length;
            together.hidden = count === 0 && !message;
            const compare = document.getElementById('bonsai-compare');
            compare.hidden = count < 2;
            compare.href = compare.dataset.url.replace('XREFS', chosen().map((card) => card.dataset.xref).join('.'));
            document.getElementById('bonsai-selected').textContent = message || text.selected.replace('{count}', count);
        }
    }

    if (together) {
        document.getElementById('bonsai-grid').addEventListener('change', () => select());
        suggestPlaces(together.elements.place, document.getElementById('bonsai-places'), settings.places, text);

        together.addEventListener('reset', () => {
            cards.forEach((card) => { card.querySelector('input').checked = false; });
            select();
        });

        /** Does the same work on each selected photo, one after the other, then shows the result. */
        async function each(words, work) {
            const buttons = together.querySelectorAll('button');
            const picked = chosen();
            buttons.forEach((button) => { button.disabled = true; });

            try {
                for (const [index, card] of picked.entries()) {
                    select(`${words} ${index + 1} / ${picked.length}`);
                    await work(card);
                    card.querySelector('input').checked = false;
                }

                window.location.reload();
            } catch (error) {
                select(error.message || text.error);
                buttons.forEach((button) => { button.disabled = false; });
            }
        }

        together.querySelectorAll('[data-turn]').forEach((button) => button.addEventListener('click', () => each(text.turning, async (card) => {
            const angle = Number(button.dataset.turn);
            const file = new File([await turn(card.dataset.image, angle)], `${card.dataset.file}.jpg`);
            await send(settings.upload, settings.token, { replaces: card.dataset.xref, turn: angle, file });
        })));

        document.getElementById('bonsai-delete').addEventListener('click', () => {
            if (window.confirm(text.delete.replace('{count}', chosen().length))) {
                each(text.deleting, (card) => send(settings.action.replace('XREF', card.dataset.xref), settings.token, { action: 'delete' }));
            }
        });

        together.addEventListener('submit', async (event) => {
            event.preventDefault();
            const date = readDate(together);
            const place = together.elements.place.value.trim();
            const values = { action: 'details', ...(date ? { date } : {}), ...(place ? { place } : {}) };
            const button = together.querySelector('[type=submit]');

            if (date === null) {
                select(text.date);

                return;
            }

            if (Object.keys(values).length === 1) {
                return;
            }

            button.disabled = true;

            try {
                for (const card of chosen()) {
                    await send(settings.action.replace('XREF', card.dataset.xref), settings.token, values);
                    card.querySelector('input').checked = false;
                }

                window.location.reload();
            } catch (error) {
                select(error.message || text.error);
                button.disabled = false;
            }
        });
    }

    /* Import */

    const input = document.getElementById('bonsai-files');

    if (input) {
        const panel = document.getElementById('bonsai-import');
        const queue = document.getElementById('bonsai-queue');
        const progress = document.getElementById('bonsai-progress');
        const types = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
        const known = cards.map((card) => ({ image: card.querySelector('img').src, url: card.querySelector('a').href, xref: card.dataset.xref, original: card.dataset.image, name: card.querySelector('strong').textContent }));
        let first = '';
        let busy = Promise.resolve();
        let left = 0;
        let sending = 0;

        const baseName = (file) => file.name.replace(/\.[^.]+$/, '').toLowerCase();
        const BACK = /[ _-]*(?:[ _-]b|back|verso|dos)$/;

        /** Compares with the photos of the family. Their fingerprints are read once, a few at a time. */
        async function readKnown() {
            const waiting = known.filter((photo) => photo.print === undefined);

            await Promise.all([1, 2, 3, 4].map(async () => {
                for (let photo = waiting.pop(); photo; photo = waiting.pop()) {
                    try {
                        photo.print = await window.BonsaiHash.read(await (await fetch(photo.image)).blob());
                    } catch {
                        photo.print = null; // Unreadable: it cannot be compared.
                    }
                }
            }));
        }

        function row(file, name) {
            const item = document.createElement('li');
            const image = document.createElement('img');
            const label = document.createElement('div');
            const title = document.createElement('strong');
            const status = document.createElement('span');
            image.src = URL.createObjectURL(file);
            image.alt = '';
            title.textContent = name || file.name;
            status.textContent = text.waiting;
            label.append(title, status);
            item.append(image, label);
            queue.append(item);

            return { item, status };
        }

        function count(change) {
            left += change;
            progress.textContent = left > 0 ? `${text.waiting} : ${left}` : '';
        }

        const button = (label, action) => {
            const element = document.createElement('button');
            element.type = 'button';
            element.textContent = label;
            element.addEventListener('click', action);

            return element;
        };

        /**
         * Asks what to do when the photo looks like another one, and says which one looks better.
         * Resolves to "skip", "replace" or "both".
         */
        async function ask(line, twin, file) {
            const choice = document.createElement('div');
            const link = document.createElement('a');
            const image = document.createElement('img');
            const advice = document.createElement('p');
            image.src = twin.image;
            image.alt = twin.name;
            link.href = twin.url;
            link.target = '_blank';
            link.append(image);
            choice.className = 'bonsai-twin';
            line.status.textContent = text.close;
            let better = null;

            try {
                const versions = await Promise.all([file, await (await fetch(twin.original)).blob()].map(window.BonsaiHash.measure));
                const [here, there] = window.BonsaiHash.rank(versions.map((version) => version.quality));
                const size = (version) => version.pixels.map((value) => value.toLocaleString()).join(' × ');
                const percent = (result) => `${Math.round(result.marks[0] * 100)} %`;
                better = Math.abs(here.score - there.score) < 0.04 ? null : here.score > there.score ? 'new' : 'old';
                const verdict = document.createElement('strong');
                verdict.textContent = better === 'new' ? text.newBetter : better === 'old' ? text.oldBetter : text.sameQuality;
                advice.append(verdict, document.createElement('br'), `${text.newOne} : ${size(versions[0])}, ${text.sharpness} ${percent(here)}`, document.createElement('br'), `${text.oldOne} : ${size(versions[1])}, ${text.sharpness} ${percent(there)}`);
            } catch {
                // Without a measure, the images remain to decide.
            }

            return new Promise((resolve) => {
                const answer = (value) => () => {
                    choice.remove();
                    resolve(value);
                };
                const replace = button(text.replace, answer('replace'));
                const skip = button(text.skip, answer('skip'));
                (better === 'new' ? replace : skip).className = 'bonsai-advised';
                choice.append(link, advice, skip, replace, button(text.anyway, answer('both')));
                line.item.append(choice);
            });
        }

        /** Sends one file. Resolves to the answer. After an error, waits until the user tries again with success. */
        async function upload(file, line, values) {
            line.status.textContent = '…';

            try {
                sending++;

                return await send(settings.upload, settings.token, { ...values, file });
            } catch (error) {
                line.status.textContent = error.message || text.error;

                return new Promise((resolve) => {
                    const again = button(text.again, () => {
                        again.remove();
                        resolve(upload(file, line, values));
                    });
                    line.item.append(again);
                });
            } finally {
                sending--;
            }
        }

        async function importPhoto(photo) {
            const line = photo.line;
            let print = null;

            try {
                print = await window.BonsaiHash.read(photo.file);
            } catch {
                // The server will say if the image cannot be read.
            }

            const twin = print && window.BonsaiHash.closest(print, known);

            const decision = twin ? await ask(line, twin, photo.file) : 'both';

            if (decision === 'skip') {
                line.status.textContent = text.skipped;
                photo.back && (photo.back.line.status.textContent = text.skipped);

                return;
            }

            const answer = await upload(photo.file, line, { ...(decision === 'replace' ? { replaces: twin.xref } : {}), ...(settings.person ? { person: settings.person } : {}) });

            if (answer.duplicate) {
                line.status.textContent = text.same;
            } else {
                line.status.textContent = decision === 'replace' ? text.replaced : text.done;
                first = first || answer.url;
            }

            const link = document.createElement('a');
            link.href = answer.url;
            link.textContent = text.open;
            link.target = '_blank'; // The import goes on here.
            line.item.append(link);
            known.push({ image: line.item.querySelector('img').src, original: line.item.querySelector('img').src, xref: answer.xref, url: answer.url, name: photo.file.name, print });

            if (photo.back) {
                await upload(photo.back.file, photo.back.line, { front: answer.xref });
                photo.back.line.status.textContent = text.done;
            }
        }

        function start(files) {
            const valid = [];
            panel.hidden = false;
            document.getElementById('bonsai-imported').hidden = true;

            [...files].forEach((file) => {
                if (types.includes(file.type) && file.size < settings.maxSize) {
                    valid.push(file);
                } else {
                    row(file).status.textContent = types.includes(file.type) ? text.tooLarge : text.badType;
                }
            });

            // "wedding_b.jpg" is the back of "wedding.jpg", if both are here.
            const names = new Map(valid.map((file) => [baseName(file), file]));
            const backs = new Map();

            valid.forEach((file) => {
                const front = names.get(baseName(file).replace(BACK, ''));

                if (front && front !== file) {
                    backs.set(front, file);
                }
            });

            const taken = new Set(backs.values());
            const photos = valid.filter((file) => !taken.has(file)).map((file) => {
                const line = row(file);
                const back = backs.get(file);

                return { file, line, back: back && { file: back, line: row(back, text.back.replace('{name}', file.name)) } };
            });

            count(photos.length);
            panel.scrollIntoView({ block: 'nearest' });

            busy = busy.then(async () => {
                progress.textContent = text.comparing;
                await readKnown();
                count(0);

                // The photos that need an answer do not hold back the others.
                const questions = [];

                for (const photo of photos) {
                    const work = importPhoto(photo).then(() => count(-1));
                    questions.push(work);
                    await Promise.race([work, settled(photo)]);
                }

                Promise.all(questions).then(() => {
                    const done = document.getElementById('bonsai-imported');
                    done.hidden = first === '';
                    document.getElementById('bonsai-first').href = first;
                });
            });
        }

        /** Resolves when a photo waits for an answer of the user. */
        function settled(photo) {
            return new Promise((resolve) => {
                const watcher = new MutationObserver(() => {
                    if (photo.line.item.querySelector('button') || photo.back?.line.item.querySelector('button')) {
                        watcher.disconnect();
                        resolve();
                    }
                });
                watcher.observe(queue, { childList: true, subtree: true });
            });
        }

        input.addEventListener('change', () => {
            start(input.files);
            input.value = '';
        });

        document.addEventListener('dragover', (event) => {
            if (event.dataTransfer.types.includes('Files')) {
                event.preventDefault();
            }
        });

        document.addEventListener('drop', (event) => {
            if (event.dataTransfer.files.length) {
                event.preventDefault();
                start(event.dataTransfer.files);
            }
        });

        window.addEventListener('beforeunload', (event) => {
            // Questions without an answer are not lost work: only a transfer in progress is.
            if (sending > 0) {
                event.preventDefault();
            }
        });
    }
}());
