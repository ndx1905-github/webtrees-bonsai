/* A map that moves and zooms: a drawn background, then the detailed map of webtrees. The pages draw on top of it. */
(function () {
    'use strict';

    const { decode } = window.BonsaiGeo;
    const TILE = 256;
    const DETAILED = 6.5; // Zoom from which the detailed map replaces the drawing.

    /**
     * @param {HTMLElement} root    The page
     * @param {Object}   world      Content of world.json
     * @param {Object}   settings   tiles, and the text "sourceMap"
     * @param {Object}   colors     sea, land, border
     * @param {Function} draw       Draws what is on the map: (pen, time)
     * @param {Function} tap        Somebody clicked: (x, y)
     * @param {Function} cursor     Mouse pointer for a position: (x, y)
     * @param {Function} moving     Whether something moves all the time
     * @param {Function} points     Points that "see everything" must show
     */
    window.BonsaiAtlas = function ({ root, world, settings, colors, draw, tap, cursor, moving, points }) {
        const { text } = settings;
        const byId = (id) => document.getElementById(id);
        const ground = byId('bonsai-ground');
        const canvas = byId('bonsai-view');
        const calm = matchMedia('(prefers-reduced-motion: reduce)');
        const land = world.land.map((rings) => rings.map(decode));
        const borders = world.borders.map(decode);
        const view = { x: 0.5, y: 0.35, z: 3, flight: null };
        let width = 0;
        let height = 0;
        let ratio = 1;
        let frame = 0;
        let stale = true;

        const size = () => TILE * 2 ** view.z;
        const screen = (x, y) => [(x - view.x) * size() + width / 2, (y - view.y) * size() + height / 2];
        const world2 = (px, py) => [view.x + (px - width / 2) / size(), view.y + (py - height / 2) / size()];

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

            const pen = canvas.getContext('2d');
            pen.setTransform(ratio, 0, 0, ratio, 0, 0);
            pen.clearRect(0, 0, width, height);
            draw(pen, now);

            if (view.flight || (moving() && !calm.matches && !document.hidden)) {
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

        function fit(chosen = points(), animate = true) {
            if (!chosen.length || !width) {
                return;
            }

            const xs = chosen.map(({ x }) => x);
            const ys = chosen.map(({ y }) => y);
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
            first ? fit(points(), false) : wake();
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
                canvas.style.cursor = cursor(...at);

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

        const release = (event) => {
            const at = pointers.get(event.pointerId);
            pointers.delete(event.pointerId);

            if (!at || moved >= 5 || event.type === 'pointercancel') {
                return;
            }

            tap(...at);
        };
        canvas.addEventListener('pointerup', release);
        canvas.addEventListener('pointercancel', release);
        canvas.addEventListener('wheel', (event) => {
            event.preventDefault();
            zoom(-event.deltaY * (event.deltaMode ? 0.05 : event.ctrlKey ? 0.012 : 0.0025), ...local(event));
        }, { passive: false });
        canvas.addEventListener('dblclick', (event) => cursor(...local(event)) !== 'crosshair' && zoom(1, ...local(event)));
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

        return {
            view, size, screen, world2, look, fly, fit, zoom, wake,
            get width() { return width; },
            get height() { return height; },
            start() {
                new ResizeObserver(resize).observe(canvas.parentElement);
                resize();
            },
        };
    };
}());
