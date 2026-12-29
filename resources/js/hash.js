/*
 * Recognises photos that look the same, whatever their size, compression or brightness.
 *
 * The image is reduced to 9 × 9 gray levels. Each bit says whether a level is darker than its neighbor.
 */
(function (root) {
    'use strict';

    const SIDE = 9;
    const DETAIL = 8; // Pixels averaged for each level.
    const FLAT = 1.5; // Smaller differences are noise.
    const CLOSE = 18; // Different bits, out of 144, that still mean the same photo.

    /** @param pixels RGBA values of an image of 72 × 72 pixels */
    function fingerprint(pixels) {
        const size = SIDE * DETAIL;
        const levels = new Float64Array(SIDE * SIDE);

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const at = (y * size + x) * 4;
                levels[Math.floor(y / DETAIL) * SIDE + Math.floor(x / DETAIL)] += (pixels[at] * 0.299 + pixels[at + 1] * 0.587 + pixels[at + 2] * 0.114) / (DETAIL * DETAIL);
            }
        }

        const bits = [];

        for (let y = 0; y < SIDE; y++) {
            for (let x = 0; x < SIDE; x++) {
                if (x < SIDE - 1) {
                    bits.push(levels[y * SIDE + x + 1] - levels[y * SIDE + x] > FLAT ? 1 : 0);
                }

                if (y < SIDE - 1) {
                    bits.push(levels[(y + 1) * SIDE + x] - levels[y * SIDE + x] > FLAT ? 1 : 0);
                }
            }
        }

        return bits;
    }

    const distance = (a, b) => a.reduce((sum, bit, index) => sum + (bit === b[index] ? 0 : 1), 0);

    /** The closest item that looks the same, or null. Items have a "print" property. */
    function closest(print, items, limit = CLOSE) {
        let best = null;
        let least = limit + 1;

        items.forEach((item) => {
            const far = item.print ? distance(print, item.print) : least;

            if (far < least) {
                best = item;
                least = far;
            }
        });

        return best;
    }

    /**
     * Groups the photos that look the same. Each group starts with one photo, and all the others look like that one.
     *
     * @param items With "id", "print" and "different", the identifiers of photos that somebody already compared
     */
    function groups(items, limit = CLOSE) {
        const free = items.filter((item) => item.print);
        const found = [];

        while (free.length) {
            const first = free.shift();
            const group = [first];

            for (let index = 0; index < free.length;) {
                const other = free[index];

                if (distance(first.print, other.print) <= limit && !group.some((item) => item.different.includes(other.id) || other.different.includes(item.id))) {
                    group.push(other);
                    free.splice(index, 1);
                } else {
                    index++;
                }
            }

            if (group.length > 1) {
                found.push(group);
            }
        }

        return found;
    }

    /**
     * What the eye sees, whatever the number of pixels: the sharpness of the details and the range of the grays.
     * Compare only images that have been drawn at the same size.
     *
     * @param pixels RGBA values
     */
    function quality(pixels, width, height) {
        const gray = new Float32Array(width * height);
        const histogram = new Uint32Array(256);

        for (let i = 0; i < gray.length; i++) {
            gray[i] = pixels[i * 4] * 0.299 + pixels[i * 4 + 1] * 0.587 + pixels[i * 4 + 2] * 0.114;
            histogram[Math.min(255, Math.round(gray[i]))]++;
        }

        const level = (share) => {
            let count = 0;

            return histogram.findIndex((value) => (count += value) >= gray.length * share);
        };
        const contrast = Math.max(1, level(0.98) - level(0.02));

        // A small blur first: the grain and the traces of compression are not details.
        const soft = new Float32Array(gray.length);

        for (let y = 1; y < height - 1; y++) {
            for (let x = 1; x < width - 1; x++) {
                const at = y * width + x;
                soft[at] = (gray[at] * 4 + (gray[at - 1] + gray[at + 1] + gray[at - width] + gray[at + width]) * 2
                    + gray[at - width - 1] + gray[at - width + 1] + gray[at + width - 1] + gray[at + width + 1]) / 16;
            }
        }

        let edges = 0;

        for (let y = 2; y < height - 2; y++) {
            for (let x = 2; x < width - 2; x++) {
                const at = y * width + x;
                edges += (4 * soft[at] - soft[at - 1] - soft[at + 1] - soft[at - width] - soft[at + width]) ** 2;
            }
        }

        return { sharpness: Math.sqrt(edges / gray.length) / contrast, contrast: contrast / 255 };
    }

    /** @param source Blob of an image */
    async function read(source) {
        const bitmap = await createImageBitmap(source);
        const canvas = document.createElement('canvas');
        const side = SIDE * DETAIL;
        canvas.width = side;
        canvas.height = side;
        const pen = canvas.getContext('2d', { willReadFrequently: true });
        pen.imageSmoothingQuality = 'high';
        pen.drawImage(bitmap, 0, 0, side, side);
        const print = fingerprint(pen.getImageData(0, 0, side, side).data);
        bitmap.close();

        return print;
    }

    /** Size and quality of an image. Every image is measured at the same size: see quality(). */
    async function measure(source) {
        const bitmap = await createImageBitmap(source);
        const pixels = [bitmap.width, bitmap.height];
        const scale = 900 / Math.max(...pixels);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const pen = canvas.getContext('2d', { willReadFrequently: true });
        pen.imageSmoothingQuality = 'high';
        pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();

        return { pixels, quality: quality(pen.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height) };
    }

    /** Marks from 0 to 1 for the versions of one photo, compared with the best of them. */
    function rank(qualities) {
        const top = (name) => Math.max(...qualities.map((item) => item[name]));
        const best = [top('sharpness'), top('contrast')];

        return qualities.map((item) => {
            const marks = [item.sharpness / best[0], item.contrast / best[1]];

            return { marks, score: marks[0] * 0.7 + marks[1] * 0.3 };
        });
    }

    root.BonsaiHash = { measure, rank, fingerprint, distance, closest, groups, quality, read, SIZE: SIDE * DETAIL };
}(typeof window === 'undefined' ? module.exports : window));
