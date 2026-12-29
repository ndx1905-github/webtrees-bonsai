/* Small tools shared by the pages about photos. */
(function (root) {
    'use strict';

    /** Lower case, without accents: "Élise" is found by "elise". */
    const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

    /** Sends a form. Resolves to the answer, or rejects with a message for the user, if the server gave one. */
    async function send(url, token, values) {
        const body = new FormData();

        Object.entries(values).forEach(([name, value]) => body.append(name, value));

        const response = await fetch(url, { method: 'POST', body, headers: { 'X-CSRF-TOKEN': token, 'X-Requested-With': 'XMLHttpRequest' } });
        const answer = await response.json().catch(() => ({}));

        // An expired session answers with a page instead of data.
        if (!response.ok || !(answer.xref || answer.faces || answer.ok)) {
            throw new Error(answer.error || '');
        }

        return answer;
    }

    /** Reads the fields of a date as a GEDCOM date. Returns null when they make no sense. */
    function readDate(form) {
        if (form.elements.date) {
            return form.elements.date.value.trim();
        }

        const value = (name) => form.elements[name].value.trim();
        const [precision, day, month, year] = ['precision', 'day', 'month', 'year'].map(value);

        if (!day && !month && !year) {
            return '';
        }

        const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

        if (!/^\d{3,4}$/.test(year) || (day && !month)) {
            return null;
        }

        if (day) {
            const date = new Date(Date.UTC(2000, months.indexOf(month), Number(day)));
            date.setUTCFullYear(Number(year), months.indexOf(month), Number(day));

            if (!/^\d{1,2}$/.test(day) || date.getUTCDate() !== Number(day)) {
                return null;
            }
        }

        return [precision, day && Number(day), month, year].filter(Boolean).join(' ');
    }

    function writeDate(form, text) {
        const match = /^(?:(ABT|BEF|AFT) )?(?:(?:(\d{1,2}) )?([A-Z]{3}) )?(\d{3,4})$/.exec(text);

        if (match && !form.elements.date) {
            ['precision', 'day', 'month', 'year'].forEach((name, index) => { form.elements[name].value = match[index + 1] || ''; });
        }
    }

    /** Suggests the places that webtrees or other photos know, and points out a new one: it may be a typing mistake. */
    function suggestPlaces(input, list, url, text) {
        const hint = document.getElementById('bonsai-new-place');
        const ask = async (values) => {
            const response = await fetch(`${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams(values)}`).catch(() => null);

            return response && response.ok ? response.json().catch(() => null) : null;
        };
        let timer = 0;

        async function check() {
            const query = input.value.trim();
            const answer = query ? await ask({ query, check: 1 }) : null;

            // The text may have changed in the meantime.
            if (query !== input.value.trim()) {
                return;
            }

            hint.hidden = !answer || answer.known;
            hint.textContent = text.newPlace;

            if (answer && answer.close) {
                const use = document.createElement('button');
                use.type = 'button';
                use.textContent = text.usePlace.replace('{place}', answer.close);
                use.addEventListener('click', () => {
                    input.value = answer.close;
                    hint.hidden = true;
                    input.focus();
                });
                hint.append(' ', use);
            }
        }

        input.addEventListener('input', () => {
            hint.hidden = true;
            clearTimeout(timer);
            timer = setTimeout(async () => {
                if (input.value.trim().length >= 2) {
                    list.replaceChildren(...(await ask({ query: input.value.trim() }) || []).map(({ value }) => new Option(value, value)));
                }
            }, 200);
        });
        input.addEventListener('change', check);
        input.form.addEventListener('reset', () => { hint.hidden = true; });
    }

    /** A copy of an image, turned clockwise. */
    async function turn(address, angle) {
        const source = await (await fetch(address)).blob();
        const bitmap = await createImageBitmap(source);
        const canvas = document.createElement('canvas');
        const sideways = angle % 180 !== 0;
        canvas.width = sideways ? bitmap.height : bitmap.width;
        canvas.height = sideways ? bitmap.width : bitmap.height;
        const pen = canvas.getContext('2d');
        pen.translate(canvas.width / 2, canvas.height / 2);
        pen.rotate(angle * Math.PI / 180);
        pen.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
        bitmap.close();
        const type = source.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const blob = await new Promise((resolve) => { canvas.toBlob(resolve, type, 0.95); });

        if (!blob) {
            throw new Error('');
        }

        return blob;
    }

    root.Bonsai = { turn, plain, send, readDate, writeDate, suggestPlaces };
}(typeof window === 'undefined' ? module.exports : window));
