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
    function closest(print, items) {
        let best = null;
        let least = CLOSE + 1;

        items.forEach((item) => {
            const far = item.print ? distance(print, item.print) : least;

            if (far < least) {
                best = item;
                least = far;
            }
        });

        return best;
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

    root.BonsaiHash = { fingerprint, distance, closest, read, SIZE: SIDE * DETAIL };
}(typeof window === 'undefined' ? module.exports : window));
