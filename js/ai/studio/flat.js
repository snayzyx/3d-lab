/**
 * What a script can call to draw tooltips and GUIs. Collects finished pictures; the editor puts them into its textures.
 * Runs inside the script worker, and in the unit tests.
 */
import { borders, readLines } from '../interface/render.js';
import { makeLayout } from '../interface/layouts.js';
import { createMaterials, HELPERS } from './materials.js';
import { Pixels, paintMaterial, ramp, readColor } from './paint.js';

const SIDE = 100;
/** How much two neighbours may differ before stretching shows: a gradient passes, an ornament does not */
const STEP = 56;

/** A picture to draw on: everything a painted material has, and what windows need */
class Sheet extends Pixels {
	constructor(w, h, materials, from) {
		super(w, h, { materials });
		if (from) this.lay(from);
	}
	/** Replaces the top left corner with another picture, or with what fits of it */
	lay(from) {
		const w = Math.min(this.w, from.w), h = Math.min(this.h, from.h);
		for (let y = 0; y < h; y++) this.data.set(from.data.subarray(y * from.w * 4, (y * from.w + w) * 4), y * this.w * 4);
	}
	erase(x, y, w = 1, h = 1) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) super.erase(x + i, y + j); }
	/** Lines around an area from the outside in. Each is a colour, or [top and left, bottom and right] */
	rings(x, y, w, h, colors) {
		if (!Array.isArray(colors)) throw new Error("rings(x, y, w, h, ['#outer', ['#light', '#dark'], ...])");
		colors.forEach((color, i) => {
			const [light, dark] = Array.isArray(color) ? color : [color, color], [a, b, c, d] = [x + i, y + i, w - i * 2, h - i * 2];
			if (c < 1 || d < 1) return;
			if (dark) { this.rect(a, b + d - 1, c, 1, dark); this.rect(a + c - 1, b, 1, d, dark); }
			if (light) { this.rect(a, b, c - 1, 1, light); this.rect(a, b, 1, d - 1, light); }
		});
	}
	/** Draws the top left corner once and reflects it to the other three. `inset` moves it away from the edges */
	corners(size, fn, inset = 0) {
		const [w, h] = Array.isArray(size) ? size : [size, size], c = new Sheet(w, h, this.materials);
		if (typeof fn != 'function') throw new Error('corners(size, c => {...}, inset?)');
		fn(c);
		for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
			const color = c.get(x, y), i = x + inset, j = y + inset;
			if (color[3]) for (const [a, b] of [[i, j], [this.w - 1 - i, j], [i, this.h - 1 - j], [this.w - 1 - i, this.h - 1 - j]]) this.px(a, b, color);
		}
	}
	/** A picture made with pix, pixel for pixel, from its top left corner */
	stamp(name, x, y) {
		const m = this.materials[name];
		if (!m?.rows) throw new Error(`stamp("${name}") needs a picture made with pix.`);
		this.use(name, x, y, Math.max(...m.rows.map(row => row.length)), m.rows.length);
	}
	/** The usual hollow around an item. `look` is a colour or a material */
	slot({ x, y, size = 18 }, look, edge = {}) {
		const a = x - (size - 16) / 2, b = y - (size - 16) / 2, made = Object.hasOwn(this.materials, look);
		if (made) this.use(look, a, b, size, size); else this.rect(a, b, size, size, look);
		const middle = made ? paintMaterial(this.materials, look, 1, 1).get(0, 0).slice(0, 3) : readColor(look), tones = ramp('#' + middle.slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join(''));
		this.rings(a, b, size, size, [[edge.dark ?? tones[1], edge.light ?? tones[5]]]);
	}
}

/**
 * @param {{info?: any, sheets?: Record<string, {w: number, h: number, data: Uint8ClampedArray}>, materials?: object}} context
 */
export function createSheets(context = {}) {
	const materials = Object.assign(Object.create(null), context.materials);
	const used = new Set(), sheets = {}, notes = [];
	const info = JSON.parse(JSON.stringify(context.info ?? {}));
	const { mat, pix, paint } = createMaterials(materials, used);
	let told = false;
	/** The game reads windows from a square sheet. What lies beside the window belongs to the user, or to their mod. */
	let whole = null, beside = context.sheets?.gui;
	const naturalSide = ([w, h]) => Math.max(256, 2 ** Math.ceil(Math.log2(Math.max(w, h))));
	const windowSize = () => makeLayout(info.gui.layout, info.gui).size;
	function wholeSheet() {
		const side = naturalSide(windowSize()), from = whole ?? beside, w = Math.max(side, from?.w ?? 0), h = Math.max(side, from?.h ?? 0);
		if (!whole || whole.w != w || whole.h != h) whole = new Sheet(w, h, materials, from);
		if (sheets.gui) whole.lay(sheets.gui);
		return whole;
	}

	const readBorder = (value, name) => {
		if (!borders(value).every(n => Number.isInteger(n) && n >= 0 && n <= 200) || borders(value).length != 4) throw new Error(`${name} is a whole number of pixels, or [left, top, right, bottom].`);
		return value;
	};
	const checkText = value => {
		if (typeof value != 'string' || !value.trim()) throw new Error('text is one string, its lines separated by \\n.');
		return value.slice(0, 2000);
	};
	function tooltip(options, fn) {
		if (typeof options == 'function') { fn = options; options = {}; }
		if (typeof fn != 'function') throw new Error('tooltip(options, (back, frame) => {...})');
		const { size = [SIDE, SIDE], border = 9, frame_border = 10, stretch = false, frame_stretch = true } = options, before = info.tooltip;
		if (!Array.isArray(size) || !size.every(n => Number.isInteger(n) && n >= 24 && n <= 512)) throw new Error('size is [width, height], from 24 to 512.');
		for (const [value, name] of [[border, 'border'], [frame_border, 'frame_border']]) {
			const [left, top, right, bottom] = borders(readBorder(value, name));
			if (left + right >= size[0] || top + bottom >= size[1]) throw new Error(`${name}: nothing is left between the borders of a ${size.join(' x ')} picture.`);
		}
		sheets.background = new Sheet(...size, materials); sheets.frame = new Sheet(...size, materials);
		info.tooltip = { text: checkText(options.text ?? before?.text ?? '&fNom\n&7Description'), background: { border, stretch: !!stretch }, frame: { border: frame_border, stretch: !!frame_stretch } };
		fn(sheets.background, sheets.frame);
	}
	function gui(layout, options, fn) {
		if (typeof options == 'function') { fn = options; options = {}; }
		if (typeof fn != 'function') throw new Error('gui(layout, options, p => {...})');
		const { title = info.gui?.title ?? '', text_color, size, slots, player } = options;
		const made = makeLayout(layout, { size, slots, player });
		if (text_color) ramp(text_color);
		if (info.gui && (whole || beside)) {
			const old = windowSize();
			// Enlarged by hand, it was no longer a sheet of the game
			if ((whole ?? beside).w > Math.max(naturalSide(old), naturalSide(made.size))) whole = beside = null;
			else { wholeSheet().erase(0, 0, ...old); delete sheets.gui; }
		}
		info.gui = { layout, title: String(title).slice(0, 200), ...(text_color ? { text_color } : {}), ...(size ? { size } : {}), ...(slots ? { slots } : {}), ...(player === false ? { player } : {}) };
		sheets.gui = new Sheet(...made.size, materials);
		sheets.gui.slots = made.slots;
		fn(sheets.gui);
	}
	/** Paints over a picture that is already there */
	function edit(name, fn) {
		if (typeof fn != 'function') throw new Error("edit('background' | 'frame' | 'gui' | 'sheet', p => {...})");
		if (name == 'sheet' && info.gui && (sheets.gui || beside)) {
			const p = wholeSheet();
			p.slots = makeLayout(info.gui.layout, info.gui).slots;
			fn(p);
			sheets.gui = new Sheet(...windowSize(), materials, p);
			return;
		}
		const there = sheets[name] ?? (Object.hasOwn(context.sheets ?? {}, name) ? context.sheets[name] : null);
		if (!['background', 'frame', 'gui'].includes(name) || !there) throw new Error(`There is no ${name} to edit. There is: ${Object.keys({ ...context.sheets, ...sheets }).join(', ') || 'nothing yet'}.`);
		const layout = name == 'gui' && makeLayout(info.gui.layout, info.gui);
		const p = there instanceof Sheet ? there : new Sheet(...(layout ? layout.size : [there.w, there.h]), materials, there);
		if (layout) p.slots = layout.slots;
		fn(p);
		sheets[name] = p;
	}
	function text(value) {
		if (!info.tooltip) throw new Error('text() is for the tooltip, and there is none yet.');
		info.tooltip.text = checkText(value);
		told = true;
	}

	function finish() {
		if (!Object.keys(sheets).length && !told) throw new Error('The script drew nothing. Call tooltip, gui or edit.');
		if (sheets.background || sheets.frame) checkTooltip(sheets, context.sheets ?? {}, info.tooltip, notes);
		const out = {};
		for (const name in sheets) {
			const p = name == 'gui' ? wholeSheet() : sheets[name];
			out[name] = { w: p.w, h: p.h, data: p.data };
		}
		return { sheets: out, info, notes };
	}
	return { api: { mat, pix, paint, tooltip, gui, edit, text, ...HELPERS }, materials, used, finish };
}

const NAMES = { background: 'The background', frame: 'The frame' };
function checkTooltip(sheets, before, info, notes) {
	const now = { ...before, ...sheets };
	for (const name of ['background', 'frame']) {
		const p = now[name];
		if (!p) { notes.push(`There is no ${name} yet.`); continue; }
		if (!p.data.some((n, i) => i % 4 == 3 && n)) { notes.push(`${NAMES[name]} is empty.`); continue; }
		if (!sheets[name] || !info[name].stretch) continue;
		const [left, top, right, bottom] = borders(info[name].border), get = (x, y) => p.data.subarray((y * p.w + x) * 4, (y * p.w + x) * 4 + 4);
		const jump = (a, b) => { const k = Math.min(a[3], b[3]) / 255; return Math.abs(a[3] - b[3]) + k * (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])); };
		const across = new Set(), down = new Set();
		for (let y = 0; y < p.h; y++) if (y < top || y >= p.h - bottom) for (let x = left; x < p.w - right - 1; x++) if (jump(get(x, y), get(x + 1, y)) > STEP) across.add(x);
		for (let x = 0; x < p.w; x++) if (x < left || x >= p.w - right) for (let y = top; y < p.h - bottom - 1; y++) if (jump(get(x, y), get(x, y + 1)) > STEP) down.add(y);
		const places = [across.size && `x ${Math.min(...across)} to ${Math.max(...across) + 1}`, down.size && `y ${Math.min(...down)} to ${Math.max(...down) + 1}`].filter(Boolean);
		if (places.length) notes.push(`${NAMES[name]} is stretched between its borders, and something drawn there would smear (${places.join(', ')}). Keep ornaments in the corners, inside the border, or make the border bigger.`);
	}
	// Can the words be read on what lies behind them?
	const p = now.background, sum = [0, 0, 0], light = ([r, g, b]) => [r, g, b].map(c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
	let count = 0;
	if (!p) return;
	for (let y = p.h >> 2; y < p.h * 0.75; y++) for (let x = p.w >> 2; x < p.w * 0.75; x++) { const i = (y * p.w + x) * 4; if (p.data[i + 3] > 150) { for (let k = 0; k < 3; k++) sum[k] += p.data[i + k]; count++; } }
	if (!count) return;
	const behind = light(sum.map(n => n / count));
	const hard = new Set(readLines(info.text).flat().map(run => run.color).filter(color => { const own = light(readColor(color)); return (Math.max(own, behind) + 0.05) / (Math.min(own, behind) + 0.05) < 2.2; }));
	if (hard.size) notes.push(`Text in ${[...hard].join(', ')} is hard to read on this background.`);
}
