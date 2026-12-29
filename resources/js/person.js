/* The page of a person: writing notes and events. */
(function () {
    'use strict';

    const page = document.getElementById('content');

    if (!page.dataset.settings) {
        return;
    }

    const settings = JSON.parse(page.dataset.settings);
    const text = settings.text;
    const { send, readDate, writeDate, suggestPlaces } = window.Bonsai;
    const noteBox = document.getElementById('bonsai-note');
    const eventBox = document.getElementById('bonsai-event');
    const noteForm = noteBox.querySelector('form');
    const eventForm = eventBox.querySelector('form');
    const field = (name) => eventForm.elements[name];
    const PERIODS = ['RESI', 'OCCU', 'EDUC'];
    const SIMPLE = /^(?:(?:ABT|BEF|AFT) )?(?:(?:\d{1,2} )?[A-Z]{3} )?\d{3,4}$/;
    let current = {};

    async function save(form, values) {
        const problem = form.querySelector('[role=alert]');
        const buttons = form.querySelectorAll('button');
        buttons.forEach((button) => { button.disabled = true; });
        problem.textContent = '';

        try {
            await send(settings.action, settings.token, values);
            window.location.reload();
        } catch (error) {
            problem.textContent = error.message || text.error;
            buttons.forEach((button) => { button.disabled = false; });
        }
    }

    function open(box, isNew) {
        box.querySelector('[role=alert]').textContent = '';
        box.querySelector('[data-delete]').hidden = isNew;
        box.showModal();
    }

    document.querySelectorAll('dialog [data-close]').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));

    /* Notes */

    document.querySelectorAll('[data-note]').forEach((button) => button.addEventListener('click', () => {
        current = JSON.parse(button.dataset.note);
        noteForm.elements.note.value = current.text || '';
        open(noteBox, !current.fact);
    }));

    noteForm.addEventListener('submit', (event) => {
        event.preventDefault();
        save(noteForm, { action: 'note', fact: current.fact || '', note: noteForm.elements.note.value });
    });

    /* Events */

    /** Shows the fields that make sense for this kind of event. */
    function adapt() {
        const choice = field('kind').selectedOptions[0];
        const tag = current.fact ? current.tag : choice.value.split(' ')[0];
        const titled = current.fact ? current.titled : tag === 'EVEN';
        field('title').closest('label').hidden = !titled;
        field('title').required = titled;
        field('value').closest('label').hidden = !(current.fact ? current.valued : titled || settings.withValue.includes(tag));
        field('until').closest('label').hidden = !PERIODS.includes(tag) || current.raw;
    }

    document.querySelectorAll('[data-event]').forEach((button) => button.addEventListener('click', () => {
        current = JSON.parse(button.dataset.event);
        eventForm.reset();
        ['title', 'value', 'place', 'note'].forEach((name) => { field(name).value = current[name] || ''; });

        // A period of two simple dates fits in the fields. A richer date is shown as it is written in webtrees.
        const date = current.date || '';
        const period = /^FROM (.+?)(?: TO (\d{3,4}))?$/.exec(date);
        const simple = period ? period[1] : date;
        current.raw = date !== '' && (!SIMPLE.test(simple) || (period !== null && !PERIODS.includes(current.tag)));
        eventForm.querySelector('.bonsai-date-fields').hidden = current.raw;
        field('raw').closest('label').hidden = !current.raw;
        field('raw').value = date;
        current.raw || writeDate(eventForm, simple);
        field('until').value = (period && period[2]) || '';
        current.open = period !== null && !period[2];

        field('kind').closest('label').hidden = Boolean(current.fact);
        eventBox.querySelector('h2').textContent = current.fact ? current.label : text.newEvent;
        adapt();
        open(eventBox, !current.fact);
    }));

    field('kind').addEventListener('change', adapt);
    suggestPlaces(field('place'), document.getElementById('bonsai-places'), settings.places, text);

    function date() {
        if (current.raw) {
            return field('raw').value.trim();
        }

        const until = field('until').closest('label').hidden ? '' : field('until').value.trim();
        const start = readDate(eventForm);
        const plain = start && start.replace(/^(ABT|BEF|AFT) /, '');

        if (start === null || !/^(\d{3,4})?$/.test(until) || (until && plain && Number(plain.slice(-4)) > Number(until))) {
            return null;
        }

        if (until) {
            return plain ? `FROM ${plain} TO ${until}` : `TO ${until}`;
        }

        return current.open && start ? `FROM ${plain}` : start;
    }

    eventForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const when = date();

        if (when === null) {
            eventForm.querySelector('[role=alert]').textContent = text.date;

            return;
        }

        const [tag, record] = field('kind').value.split(' ');
        const values = Object.fromEntries(['title', 'value', 'place', 'note'].map((name) => [name, field(name).closest('label').hidden ? '' : field(name).value]));
        save(eventForm, { action: 'event', fact: current.fact || '', record: current.fact ? current.record : record, tag: current.fact ? current.tag : tag, date: when, ...values });
    });

    [noteForm, eventForm].forEach((form) => form.querySelector('[data-delete]').addEventListener('click', () => {
        if (window.confirm(form === noteForm ? text.deleteNote : text.deleteEvent)) {
            save(form, { action: 'delete', fact: current.fact, ...(current.record ? { record: current.record } : {}) });
        }
    }));
}());
