/** Shows tooltips and GUIs the way the game draws them. Pictures are {w, h, data}, data as in a canvas. */
import { glyph } from './font.js';
import { makeLayout, placeOf } from './layouts.js';

export const picture = (w, h) => ({ w, h, data: new Uint8ClampedArray(w * h * 4) });

function put(to, x, y, [r, g, b, a]) {
	if (!a || x < 0 || y < 0 || x >= to.w || y >= to.h) return;
	const d = to.data, i = (y * to.w + x) * 4, over = a / 255, under = d[i + 3] / 255 * (1 - over), sum = over + under;
	d[i] = (r * over + d[i] * under) / sum; d[i + 1] = (g * over + d[i + 1] * under) / sum; d[i + 2] = (b * over + d[i + 2] * under) / sum; d[i + 3] = sum * 255;
}
export function draw(to, from, x0 = 0, y0 = 0) {
	for (let y = 0; y < from.h; y++) for (let x = 0; x < from.w; x++) { const i = (y * from.w + x) * 4; put(to, x0 + x, y0 + y, from.data.subarray(i, i + 4)); }
}
export function enlarge(from, scale) {
	const to = picture(from.w * scale, from.h * scale), a = new Uint32Array(from.data.buffer, from.data.byteOffset, from.w * from.h), b = new Uint32Array(to.data.buffer);
	for (let y = 0; y < to.h; y++) for (let x = 0; x < to.w; x++) b[y * to.w + x] = a[Math.floor(y / scale) * from.w + Math.floor(x / scale)];
	return to;
}

/** Left, top, right, bottom */
export const borders = border => Array.isArray(border) ? border : [border, border, border, border];

/** Which pixel of the sheet each pixel shows, along one side */
function slice(length, sheet, first, last, stretch) {
	first = Math.min(first, Math.floor(length / 2)); last = Math.min(last, Math.floor(length / 2));
	const middle = length - first - last, source = sheet - first - last;
	return Array.from({ length }, (_, i) => i < first ? i : i >= length - last ? sheet - (length - i)
		: first + (source < 1 ? 0 : stretch ? Math.floor((i - first + 0.5) * source / middle) : (i - first) % source));
}
/** The corners keep their size; what is between them repeats, or stretches */
export function nineSlice(sheet, { border = 0, stretch = false }, w, h) {
	const [left, top, right, bottom] = borders(border), to = picture(w, h);
	const columns = slice(w, sheet.w, left, right, stretch), rows = slice(h, sheet.h, top, bottom, stretch);
	const a = new Uint32Array(sheet.data.buffer, sheet.data.byteOffset, sheet.w * sheet.h), b = new Uint32Array(to.data.buffer);
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = a[rows[y] * sheet.w + columns[x]];
	return to;
}

// Text

const COLORS = ['000000', '0000aa', '00aa00', '00aaaa', 'aa0000', 'aa00aa', 'ffaa00', 'aaaaaa', '555555', '5555ff', '55ff55', '55ffff', 'ff5555', 'ff55ff', 'ffff55', 'ffffff'].map(c => '#' + c);
const readHex = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));

/** Splits a text with & or § codes into lines of runs. White by default. */
export function readLines(text) {
	return String(text).split('\n').map(line => {
		const runs = [];
		let style = { color: '#ffffff', bold: false, italic: false, underline: false }, words = '';
		const close = () => { if (words) runs.push({ text: words, ...style }); words = ''; };
		const letters = [...line];
		for (let i = 0; i < letters.length; i++) {
			const code = letters[i] == '§' || letters[i] == '&' ? letters[i + 1]?.toLowerCase() : null;
			if (!code || !/[0-9a-flonr]/.test(code)) { words += letters[i]; continue; }
			close(); i++;
			if (/[0-9a-f]/.test(code)) style = { color: COLORS[parseInt(code, 16)], bold: false, italic: false, underline: false };
			else if (code == 'r') style = { color: '#ffffff', bold: false, italic: false, underline: false };
			else style = { ...style, ...({ l: { bold: true }, o: { italic: true }, n: { underline: true } })[code] };
		}
		close();
		return runs;
	});
}
const width = runs => runs.reduce((sum, run) => sum + [...run.text].reduce((sum, letter) => sum + glyph(letter).width + 1 + (run.bold ? 1 : 0), 0), 0);
export const measure = line => width(readLines(line)[0]);

export function drawRuns(to, runs, x, y, { shadow = true, scale = 1 } = {}) {
	for (const run of runs) {
		const color = readHex(run.color), dark = color.map(n => n >> 2);
		const from = x;
		const dot = (dx, dy, rgb) => { for (let j = 0; j < scale; j++) for (let i = 0; i < scale; i++) put(to, dx * scale + i, dy * scale + j, [...rgb, 255]); };
		for (const pass of shadow ? [1, 0] : [0]) {
			x = from;
			for (const letter of run.text) {
				const { width, dots } = glyph(letter);
				for (const [i, j] of dots) for (const bold of run.bold ? [0, 1] : [0]) dot(x + i + bold + pass + (run.italic ? 1 - Math.floor(j / 3) : 0), y + j + pass, pass ? dark : color);
				x += width + 1 + (run.bold ? 1 : 0);
			}
			if (run.underline) for (let i = from; i < x; i++) dot(i + pass, y + 8 + pass, pass ? dark : color);
		}
	}
}

// Windows

/** Between the text and the outside of the two pictures of a tooltip */
export const PADDING = 12;
export function tooltipSize(text) {
	const lines = readLines(text);
	return { w: Math.max(...lines.map(width)) + PADDING * 2, h: (lines.length == 1 ? 8 : lines.length * 10) + PADDING * 2 };
}
export function renderTooltip({ background, frame, info }) {
	const { w, h } = tooltipSize(info.text), to = picture(w, h);
	if (background) draw(to, nineSlice(background, info.background, w, h));
	if (frame) draw(to, nineSlice(frame, info.frame, w, h));
	readLines(info.text).forEach((runs, i) => drawRuns(to, runs, PADDING, PADDING + i * 10 + (i ? 2 : 0)));
	return to;
}

/** What there is to see of a window: itself and all that sticks out of it. `x` and `y` say where the window lies in there. */
export function guiBounds(sheet, info) {
	const { x, y, w, h, shown } = placeOf(info), right = Math.min(sheet.w, shown[0]), bottom = Math.min(sheet.h, shown[1]);
	let [x0, y0, x1, y1] = [x, y, x + w, y + h];
	for (let j = 0; j < bottom; j++) for (let i = 0; i < right; i++) if (sheet.data[(j * sheet.w + i) * 4 + 3]) { x0 = Math.min(x0, i); y0 = Math.min(y0, j); x1 = Math.max(x1, i + 1); y1 = Math.max(y1, j + 1); }
	return { left: x0, top: y0, w: x1 - x0, h: y1 - y0, x: x - x0, y: y - y0 };
}
/** What the game shows of the sheet, with its texts, and the item in its slots. The item is drawn as finely as `scale` allows. */
export function renderGui({ sheet, info, item, scale = 1 }) {
	const layout = makeLayout(info.layout, info), [w] = layout.size, bounds = guiBounds(sheet, info), window = picture(bounds.w, bounds.h), { x: left, y: top } = bounds;
	draw(window, sheet, -bounds.left, -bounds.top);
	const color = info.text_color ?? '#404040', plain = text => readLines(text)[0].map(run => ({ ...run, color: /[&§][0-9a-f]/i.test(text) ? run.color : color }));
	if (info.title) { const runs = plain(info.title); drawRuns(window, runs, left + (layout.center ? Math.floor((w - width(runs)) / 2) : layout.title[0]), top + layout.title[1], { shadow: false }); }
	if (layout.label) drawRuns(window, plain('Inventaire'), left + layout.label[0], top + layout.label[1], { shadow: false });
	const to = scale == 1 ? window : enlarge(window, scale);
	const shown = [layout.slots.find(slot => slot.role != 'player'), layout.slots.find(slot => slot.role == 'result'), layout.slots.at(-9)].filter((slot, i, all) => slot && all.indexOf(slot) == i);
	if (item) for (const { x, y } of shown) draw(to, resize(item, 16 * scale), (left + x) * scale, (top + y) * scale);
	return { ...to, x: left, y: top };
}
/** To a square, each pixel the mean of those it stands for */
export function resize(from, size) {
	const to = picture(size, size);
	for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
		const x0 = Math.floor(x * from.w / size), x1 = Math.max(x0 + 1, Math.floor((x + 1) * from.w / size)), y0 = Math.floor(y * from.h / size), y1 = Math.max(y0 + 1, Math.floor((y + 1) * from.h / size));
		let r = 0, g = 0, b = 0, a = 0;
		for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const k = (j * from.w + i) * 4, alpha = from.data[k + 3]; r += from.data[k] * alpha; g += from.data[k + 1] * alpha; b += from.data[k + 2] * alpha; a += alpha; }
		if (a) to.data.set([r / a, g / a, b / a, a / ((x1 - x0) * (y1 - y0))], (y * size + x) * 4);
	}
	return to;
}
