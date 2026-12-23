/**
 * Paints pixel-art materials from one base colour. Runs inside the script worker, and in the unit tests.
 * Everything is worked out from the size and the seed, so equal faces come out equal and can share pixels.
 */

// Colour

const clamp = (n, low = 0, high = 1) => Math.max(low, Math.min(high, n));
const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** @returns {number[]} red, green, blue, alpha from 0 to 255 */
export function readColor(color) {
	if (Array.isArray(color)) return color;
	if (typeof color != 'string' || !COLOR.test(color)) throw new Error(`"${color}" is not a colour. Use '#rrggbb'.`);
	let hex = color.slice(1);
	if (hex.length == 3) hex = [...hex].map(c => c + c).join('');
	return [0, 2, 4, 6].map(i => i < hex.length ? parseInt(hex.slice(i, i + 2), 16) : 255);
}

const toLinear = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const fromLinear = c => clamp(Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255), 0, 255);

function toOklch([r, g, b]) {
	[r, g, b] = [r, g, b].map(toLinear);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
	return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A) * 180 / Math.PI];
}
function fromOklch(L, C, h) {
	const make = C => {
		const A = C * Math.cos(h * Math.PI / 180), B = C * Math.sin(h * Math.PI / 180);
		const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
		return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
	};
	let rgb = make(C);
	// Outside what a screen can show: lose some saturation rather than shift the hue
	for (let i = 0; i < 12 && rgb.some(c => c < -0.002 || c > 1.002); i++) rgb = make(C *= 0.9);
	return rgb.map(c => fromLinear(clamp(c)));
}
/** Moves a hue towards another one the short way round, by at most `step` degrees. */
function lean(hue, goal, step) {
	const gap = ((goal - hue) % 360 + 540) % 360 - 180;
	return hue + Math.sign(gap) * Math.min(Math.abs(gap), step);
}

const ramps = new Map();
/**
 * Seven tones, darkest first; the base is number 3. Shadows lean to violet and lights to yellow, as pixel artists do; `hue` 0 turns that off.
 * @param {string|string[]} color a base colour, or the tones themselves from dark to light
 */
export function ramp(color, contrast = 1, hue = 1) {
	const key = [color, contrast, hue].join('/');
	if (ramps.has(key)) return ramps.get(key);
	let tones;
	if (Array.isArray(color)) {
		const list = color.map(readColor);
		if (!list.length) throw new Error('The list of tones is empty.');
		tones = [0, 1, 2, 3, 4, 5, 6].map(i => list[Math.round(i / 6 * (list.length - 1))]);
	} else {
		const base = readColor(color);
		const [L, C, h] = toOklch(base);
		const grey = C < 0.02;
		tones = [-3, -2, -1, 0, 1, 2, 3].map(k => {
			if (!k) return base;
			const n = Math.abs(k) - 1;
			if (k < 0) {
				const drop = [0.17, 0.35, 0.55][n] * contrast;
				return [...fromOklch(L * (1 - clamp(drop, 0, 0.9)), grey ? Math.max(C, (0.012 + n * 0.006) * hue) : C * [1.02, 0.94, 0.72][n], grey ? 285 : lean(h, 305, [9, 18, 28][n] * hue)), base[3]];
			}
			const rise = [0.24, 0.48, 0.74][n] * contrast;
			return [...fromOklch(L + (1 - L) * clamp(rise, 0, 0.95), C * [1, 0.88, 0.6][n], grey ? h : lean(h, 98, [6, 13, 20][n] * hue)), base[3]];
		});
	}
	ramps.set(key, tones);
	return tones;
}

// Randomness that is the same each time

export function hash(...parts) {
	let h = 2166136261;
	for (const part of parts) {
		const text = String(part);
		for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
		h = Math.imul(h ^ 47, 16777619);
	}
	return h >>> 0;
}
const at = (x, y, seed) => {
	let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h = Math.imul(h ^ (h >>> 16), 2246822519);
	return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};
const ease = t => t * t * (3 - 2 * t);
/** Soft noise from 0 to 1. `loop` makes it repeat along y after that many cells. */
function soft(x, y, seed, loop = 0) {
	const x0 = Math.floor(x), y0 = Math.floor(y), fx = ease(x - x0), fy = ease(y - y0);
	const row = n => loop ? ((n % loop) + loop) % loop : n;
	const mix = (a, b, t) => a + (b - a) * t;
	return mix(mix(at(x0, row(y0), seed), at(x0 + 1, row(y0), seed), fx), mix(at(x0, row(y0 + 1), seed), at(x0 + 1, row(y0 + 1), seed), fx), fy);
}

// Canvas

export class Pixels {
	constructor(w, h, info = {}) {
		this.w = Math.max(1, Math.round(w));
		this.h = Math.max(1, Math.round(h));
		this.data = new Uint8ClampedArray(this.w * this.h * 4);
		this.face = info.face ?? 'north';
		/** Direction of the long side of the box as seen on this face: 'x', 'y', or 'end' */
		this.along = info.along ?? (this.w > this.h ? 'x' : 'y');
		this.seed = info.seed ?? 1;
		/** From 0 to 1 through an animated material */
		this.frame = info.frame ?? 0;
		this.materials = info.materials;
	}
	px(x, y, color) {
		x = Math.floor(x); y = Math.floor(y);
		if (x < 0 || y < 0 || x >= this.w || y >= this.h || !color) return;
		const [r, g, b, a = 255] = readColor(color), i = (y * this.w + x) * 4, d = this.data;
		if (a == 255 || !d[i + 3]) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; return; }
		const under = d[i + 3] / 255, over = a / 255, sum = over + under * (1 - over);
		[r, g, b].forEach((c, k) => { d[i + k] = (c * over + d[i + k] * under * (1 - over)) / sum; });
		d[i + 3] = sum * 255;
	}
	erase(x, y) {
		if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.data.fill(0, (y * this.w + x) * 4, (y * this.w + x) * 4 + 4);
	}
	get(x, y) {
		if (x < 0 || y < 0 || x >= this.w || y >= this.h) return [0, 0, 0, 0];
		return Array.from(this.data.subarray((y * this.w + x) * 4, (y * this.w + x) * 4 + 4));
	}
	fill(color) { this.rect(0, 0, this.w, this.h, color); }
	rect(x, y, w, h, color) {
		color = color && readColor(color);
		for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, color);
	}
	frameRect(x, y, w, h, color) {
		this.rect(x, y, w, 1, color); this.rect(x, y + h - 1, w, 1, color);
		this.rect(x, y + 1, 1, h - 2, color); this.rect(x + w - 1, y + 1, 1, h - 2, color);
	}
	line(x0, y0, x1, y1, color) {
		const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
		for (let i = 0; i <= steps; i++) this.px(Math.round(x0 + (x1 - x0) * i / steps), Math.round(y0 + (y1 - y0) * i / steps), color);
	}
	disc(cx, cy, r, color) {
		for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if (Math.hypot(x - cx, y - cy) <= r) this.px(x, y, color);
	}
	each(fn) { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const color = fn(x, y); if (color) this.px(x, y, color); } }
	/** One of seven tones made from a colour: -3 darkest, 0 the colour, 3 lightest */
	tone(color, k = 0) { return ramp(color)[clamp(Math.round(k), -3, 3) + 3]; }
	noise(x, y, size = 1) { return size > 1 ? soft(x / size, y / size, this.seed) : at(x, y, this.seed); }
	/** Paints another material here, over the whole face or one area */
	use(name, x = 0, y = 0, w = this.w, h = this.h) {
		const part = paintMaterial(this.materials, name, w, h, { face: this.face, along: this.along, frame: this.frame });
		for (let j = 0; j < part.h; j++) for (let i = 0; i < part.w; i++) this.px(x + i, y + j, part.get(i, j));
	}
}

// Building blocks of the materials. `r` is always a ramp of seven tones.

function bevel(p, r, x = 0, y = 0, w = p.w, h = p.h) {
	if (w >= 3) { p.rect(x, y, 1, h, r[4]); p.rect(x + w - 1, y, 1, h, r[2]); }
	if (h >= 3) { p.rect(x, y, w, 1, r[5]); p.rect(x, y + h - 1, w, 1, r[1]); }
	else if (h == 2) p.rect(x, y, w, 1, r[4]);
	if (w >= 5 && h >= 5) p.px(x, y, r[6]);
}
function speckle(p, color, amount, x0 = 0, y0 = 0, w = p.w, h = p.h, salt = 0) {
	for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (at(x, y, p.seed + 91 + salt) < amount) p.px(x, y, color);
}
/** Small irregular stains, about one per `area` pixels */
function stains(p, color, area, salt = 0) {
	const count = Math.round(p.w * p.h / area);
	for (let i = 0; i < count; i++) {
		const x = Math.floor(at(i, salt, p.seed + 5) * p.w), y = Math.floor(at(i, salt, p.seed + 6) * p.h);
		p.rect(x - 1, y, 4, 2, color); p.rect(x, y - 1, 2, 4, color);
		if (at(i, salt, p.seed + 7) < 0.5) p.rect(x + 2, y + 1, 2, 2, color);
	}
}
function rivet(p, r, x, y) {
	p.px(x, y, r[6]); p.px(x + 1, y, r[4]); p.px(x, y + 1, r[4]);
	p.px(x + 1, y + 1, r[1]); p.px(x + 2, y + 1, r[2]); p.px(x + 1, y + 2, r[2]);
}
/** Splits a length into pieces of about `goal` pixels. Returns the start of each, and the end. */
const split = (length, goal) => {
	const count = Math.max(1, Math.round(length / goal));
	return Array.from({ length: count + 1 }, (_, i) => Math.round(i * length / count));
};
/** Runs a painter made for a grain along x on a face whose grain goes along y. */
function turned(p, draw) {
	if (p.along != 'y') return draw(p);
	const q = new Pixels(p.h, p.w, { face: p.face, along: 'x', seed: p.seed, frame: p.frame });
	draw(q);
	for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) p.px(x, y, q.get(p.h - 1 - y, x));
}
const pick = (r, k) => r[clamp(Math.round(k), 0, 6)];
/** Nearest and second nearest centre of a grid of scattered cells */
function cells(x, y, size, seed) {
	let best = 9e9, next = 9e9, id = 0, off = [0, 0];
	const cx = Math.floor(x / size), cy = Math.floor(y / size);
	for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
		const gx = cx + i, gy = cy + j;
		const dx = (gx + 0.15 + at(gx, gy, seed) * 0.7) * size - x, dy = (gy + 0.15 + at(gx, gy, seed + 1) * 0.7) * size - y;
		const d = Math.hypot(dx, dy);
		if (d < best) { next = best; best = d; id = at(gx, gy, seed + 2); off = [dx, dy]; } else if (d < next) next = d;
	}
	return { edge: next - best, id, dx: off[0], dy: off[1], near: best };
}

function flameAt(p, r, x, y, w, h) {
	// Two layers of noise that rise with the animation. They move by one whole period, so that the last frame leads to the first
	const rows = 4, move = p.frame * rows;
	const n = soft(x / 3.4, y / 4.6 * 1 + move, p.seed, rows) * 0.62 + soft(x / 1.7, y / 2.3 + move * 2, p.seed + 3, rows * 2) * 0.38;
	const side = 1 - Math.abs((x + 0.5) / w * 2 - 1) ** 2.6;
	const up = (y + 0.5) / h; // 0 at the top
	return (up * 1.25 - 0.2) * (0.45 + side * 0.55) + (n - 0.5) * 0.95;
}

// [alpha, tone] from the outside of a flame to its heart
const FIRE = [[0.09, 1, 70], [0.2, 2, 130], [0.32, 3, 190], [0.5, 4, 235], [0.72, 5, 250], [0.95, 6, 255]];
const fire = (r, v) => {
	let found = null;
	for (const [from, tone, alpha] of FIRE) if (v >= from) found = [...r[tone].slice(0, 3), alpha];
	return found;
};

/** @type {Record<string, (p: Pixels, r: number[][], o: any) => void>} */
export const KINDS = {
	plain(p, r) { p.fill(r[3]); },

	smooth(p, r) {
		p.each((x, y) => r[y < p.h * 0.34 ? 4 : y > p.h * 0.78 && p.h > 5 ? 2 : 3]);
		if (p.h > 7) p.each((x, y) => (y == Math.floor(p.h * 0.34) || y == Math.floor(p.h * 0.78)) && (x + y) % 2 ? r[3] : null);
		bevel(p, r);
	},

	metal(p, r) {
		p.fill(r[3]);
		if (p.w >= 9 && p.h >= 9) {
			const cut = Math.round(p.h * 0.5);
			p.rect(0, cut, p.w, p.h - cut, r[2]);
			speckle(p, r[2], 0.05, 2, 2, p.w - 4, cut - 2); speckle(p, r[1], 0.045, 2, cut, p.w - 4, p.h - cut - 2, 1);
			p.frameRect(1, 1, p.w - 2, p.h - 2, r[3]); p.frameRect(2, 2, p.w - 4, p.h - 4, r[1]);
			p.rect(3, p.h - 3, p.w - 6, 1, r[4]);
		} else {
			speckle(p, r[2], 0.07);
			if (p.h >= 5) p.rect(1, Math.ceil(p.h * 0.55), p.w - 2, Math.floor(p.h * 0.45) - 1, r[2]);
			else if (p.w >= 5 && p.h >= 3) p.rect(Math.ceil(p.w * 0.6), 1, 1, p.h - 2, r[4]);
		}
		bevel(p, r);
	},

	plates(p, r, o) {
		const size = o.size ?? 14;
		const xs = split(p.w, size), ys = split(p.h, size * 0.75);
		p.fill(r[3]);
		stains(p, r[4], 150); stains(p, r[2], 110, 1);
		for (let j = 0; j + 1 < ys.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
			const x = xs[i], y = ys[j], w = xs[i + 1] - x, h = ys[j + 1] - y;
			bevel(p, r, x, y, w, h);
			if (h > 5) p.rect(x + 1, y + h - 2, w - 2, 1, r[2]);
			if (w >= 9 && h >= 8) for (const [a, b] of [[2, 2], [w - 5, 2], [2, h - 5], [w - 5, h - 5]]) rivet(p, r, x + a, y + b);
			else if (w >= 5 && h >= 5) rivet(p, r, x + 1, y + 1);
			if (i + 2 < xs.length || w > 6) p.rect(x + w - 1, y, 1, h, r[0]);
			if (j + 2 < ys.length || h > 6) p.rect(x, y + h - 1, w, 1, r[0]);
		}
	},

	panel(p, r) {
		p.fill(r[3]);
		if (p.w < 10 || p.h < 10) return KINDS.metal(p, r);
		p.each((x, y) => { const n = at(x >> 2, y, p.seed); return n < 0.16 ? r[2] : n > 0.9 ? r[4] : null; });
		const m = Math.min(p.w, p.h) > 18 ? 4 : 3;
		p.frameRect(m, m, p.w - m * 2, p.h - m * 2, r[0]);
		p.rect(m + 1, p.h - m - 1, p.w - m * 2 - 1, 1, r[5]); p.rect(p.w - m - 1, m + 1, 1, p.h - m * 2 - 1, r[4]);
		p.rect(m + 1, m + 1, p.w - m * 2 - 2, 1, r[1]);
		bevel(p, r);
		p.rect(0, p.h - 1, p.w, 1, r[0]); p.rect(p.w - 1, 1, 1, p.h - 1, r[1]);
		if (m == 4) for (const [x, y] of [[1, 1], [p.w - 4, 1], [1, p.h - 4], [p.w - 4, p.h - 4]]) rivet(p, r, x, y);
		if (p.w > 20 && p.h > 16) {
			const cx = p.w >> 1, cy = p.h >> 1, s = Math.min(4, Math.floor(Math.min(p.w, p.h) / 7));
			for (let y = -s; y <= s; y++) for (let x = -s; x <= s; x++) {
				const d = Math.abs(x) + Math.abs(y);
				if (d <= s) p.px(cx + x, cy + y, d == s ? r[y < 0 || (y == 0 && x < 0) ? 5 : 1] : r[x + y < 0 ? 4 : 3]);
			}
		}
	},

	/** Upright ribs: machines, columns, chests */
	ribs(p, r, o) {
		const xs = split(p.w, o.size ?? 5);
		for (let i = 0; i + 1 < xs.length; i++) {
			const x = xs[i], w = xs[i + 1] - x;
			for (let k = 0; k < w; k++) p.rect(x + k, 0, 1, p.h, r[k == 0 ? 5 : k == w - 1 ? 1 : k == w - 2 ? 2 : k < w / 2 ? 4 : 3]);
		}
		speckle(p, r[2], 0.04);
		if (p.h > 3) { p.rect(0, 0, p.w, 1, r[5]); p.rect(0, p.h - 1, p.w, 1, r[1]); }
	},

	tiles(p, r, o) {
		const w = o.size ?? 8, h = Math.round(w * 0.62), rows = Math.ceil(p.h / h) + 1;
		p.fill(r[0]);
		for (let row = rows; row >= -1; row--) for (let i = -1; i <= p.w / w + 1; i++) {
			const cx = i * w + (row & 1 ? w / 2 : 0) + (w - 1) / 2, top = row * h - 2, tall = h * 1.75;
			for (let y = 0; y < tall; y++) for (let x = -w / 2; x < w / 2; x++) {
				const dx = (x + 0.5) / (w / 2 - 0.4), dy = y / tall, d = Math.hypot(dx, dy < 0.45 ? 0 : (dy - 0.45) / 0.55);
				if (d > 1) continue;
				const lit = 3.7 - d * d * 2.9 - (dx > 0.3 ? 0.5 : 0) + (dx < 0 && d < 0.55 ? 0.7 : 0) - (dy < 0.35 ? 1.4 : 0);
				p.px(Math.floor(cx + x + 0.5), top + y, pick(r, d > 0.86 ? 0.8 : lit));
			}
		}
	},

	planks(p, r, o) {
		if (p.along == 'end' && Math.max(p.w, p.h) < 7) return KINDS.log(p, r, o);
		turned(p, p => {
			const ys = split(p.h, o.size ?? 5);
			for (let j = 0; j + 1 < ys.length; j++) {
				const y0 = ys[j], h = ys[j + 1] - y0, tint = at(j, 3, p.seed);
				for (let y = 0; y < h; y++) for (let x = 0; x < p.w; x++) {
					const n = soft(x / 5 + j * 17, y0 + y, p.seed), dash = at(x >> 2, y0 + y, p.seed);
					let k = 3 + (tint < 0.3 ? -0.45 : 0) + (n > 0.68 ? 0.8 : n < 0.3 ? -0.9 : 0) + (dash > 0.9 ? 0.7 : 0);
					if (y == 0) k = 4 + (dash > 0.75 ? 1 : 0); else if (y == h - 1 && h > 2) k = 1.4;
					p.px(x, y0 + y, pick(r, k));
				}
				if (h > 2 && ys.length > 2) p.rect(0, y0 + h - 1, p.w, 1, r[0]);
				const length = 26, start = Math.floor(at(j, 8, p.seed) * length);
				if (h > 3) for (let x = start; x < p.w - 2; x += length) { if (x < 3) continue; p.rect(x, y0, 1, h - 1, r[0]); p.px(x + 1, y0, r[5]); p.px(x - 2, y0 + (h >> 1), r[1]); p.px(x + 3, y0 + (h >> 1), r[1]); }
			}
		});
	},

	log(p, r) {
		if (p.along == 'end') {
			const cx = (p.w - 1) / 2, cy = (p.h - 1) / 2;
			p.each((x, y) => { const d = Math.max(Math.abs(x - cx), Math.abs(y - cy)) * 0.6 + Math.hypot(x - cx, y - cy) * 0.4; return pick(r, Math.round(d) % 2 ? 4.2 : 3); });
			if (p.w > 3 && p.h > 3) p.frameRect(0, 0, p.w, p.h, r[1]);
			return;
		}
		turned(p, p => {
			p.each((x, y) => { const n = soft(x / 7, y * 0.9, p.seed) * 0.65 + at(x >> 2, y, p.seed) * 0.35; return r[n < 0.27 ? 1 : n < 0.46 ? 2 : n < 0.7 ? 3 : 4]; });
			if (p.h > 3) p.each((x, y) => y == 0 && at(x >> 1, 0, p.seed) > 0.3 ? r[4] : y == p.h - 1 ? r[1] : null);
			if (p.w > 14 && p.h > 6) { const x = 4 + Math.floor(at(1, 1, p.seed) * (p.w - 9)), y = p.h >> 1; p.rect(x, y - 1, 4, 3, r[1]); p.rect(x + 1, y, 2, 1, r[0]); p.rect(x, y - 2, 4, 1, r[4]); }
		});
	},

	bricks(p, r, o) {
		const w = o.size ?? 9, h = Math.max(3, Math.round(w * 0.5));
		p.each((x, y) => {
			const row = Math.floor(y / h), shift = row & 1 ? w >> 1 : 0, col = Math.floor((x + shift) / w), bx = (x + shift) % w, by = y % h;
			if (by == h - 1 || bx == w - 1) return r[0];
			const tint = at(col, row, p.seed);
			if (by == 0) return r[tint > 0.7 ? 5 : 4];
			if (bx == 0) return r[4];
			if (by == h - 2 || bx == w - 2) return r[2];
			return r[at(x, y, p.seed) < 0.1 ? 2 : tint < 0.25 ? 2 : tint > 0.8 ? 4 : 3];
		});
	},

	stone(p, r) {
		p.each((x, y) => { const n = soft(x / 4, y / 3, p.seed) * 0.7 + at(x, y, p.seed) * 0.3; return r[n < 0.3 ? 1 : n < 0.45 ? 2 : n < 0.63 ? 3 : n < 0.76 ? 4 : 5]; });
		if (p.w > 5 && p.h > 5) p.each((x, y) => y == 0 && at(x, 0, p.seed) > 0.25 ? r[5] : y == p.h - 1 ? r[1] : x == p.w - 1 && at(y, 1, p.seed) > 0.4 ? r[2] : null);
	},

	cobble(p, r, o) {
		const size = o.size ?? 6;
		p.each((x, y) => {
			const c = cells(x, y, size, p.seed);
			if (c.edge < 1) return r[c.id < 0.5 ? 0 : 1];
			const k = 3 + (c.id - 0.5) * 1.6 + (c.dx + c.dy) / size * 2.1;
			return pick(r, clamp(k, 1.5, 5.4));
		});
	},

	plaster(p, r) {
		p.fill(r[4]);
		p.each((x, y) => { const n = soft(x / 6, y / 5, p.seed); return n > 0.72 ? r[5] : n < 0.24 ? r[3] : null; });
		for (let i = 0; i < p.w * p.h / 260; i++) { const x = at(i, 1, p.seed) * p.w, y = at(i, 2, p.seed) * p.h; p.line(x, y, x + 3, y + 1, r[2]); p.px(x + 3, y + 2, r[2]); }
		if (p.h > 6) for (let x = 0; x < p.w; x++) p.rect(x, p.h - 1 - Math.floor(at(x >> 1, 9, p.seed) * 3), 1, 3, r[3]);
		if (p.h > 4) { p.rect(0, 0, p.w, 1, r[2]); p.rect(0, 1, p.w, 1, r[3]); p.rect(0, p.h - 1, p.w, 1, r[2]); }
	},

	leaves(p, r) {
		p.each((x, y) => r[at(x, y, p.seed) < 0.4 ? 0 : 1]);
		for (let i = 0; i < p.w * p.h / 7; i++) {
			const x = Math.floor(at(i, 1, p.seed) * (p.w + 2)) - 1, y = Math.floor(at(i, 2, p.seed) * (p.h + 2)) - 1, k = at(i, 3, p.seed) < 0.35 ? 2 : 3;
			p.rect(x, y, 3, 2, r[k]); p.px(x + 1, y + 2, r[k - 1]); p.px(x, y, r[k + 1]); p.px(x + 1, y, r[Math.min(6, k + 2)]); p.px(x + 2, y + 1, r[k - 1]);
		}
	},

	/** Hanging plants on see-through ground */
	vines(p, r) {
		const strand = (x, length, salt) => {
			for (let y = 0; y < length; y++) {
				p.px(x + Math.round(Math.sin(y * 0.55 + salt) * 0.8), y, r[1]);
				if (y > 1 && at(y >> 1, salt, p.seed) > 0.42 && y % 2) {
					const s = at(y, salt, p.seed) > 0.5 ? 1 : -2;
					p.rect(x + s, y, 2, 2, r[3]); p.px(x + s, y, r[5]); p.px(x + s + 1, y + 1, r[2]);
				}
			}
			p.rect(x - 1, length - 1, 2, 2, r[4]); p.px(x, length, r[2]);
		};
		for (let x = 1, i = 0; x < p.w; x += 3, i++) strand(x, Math.max(2, Math.round(p.h * (0.35 + 0.62 * at(i, 5, p.seed)))), i);
		const top = Math.min(4, Math.ceil(p.h * 0.2));
		for (let y = 0; y < top; y++) for (let x = 0; x < p.w; x++) if (at(x >> 1, y >> 1, p.seed) > y / top * 0.7) p.px(x, y, r[1 + Math.floor(at(x, y, p.seed) * 4)]);
	},

	crystal(p, r, o) {
		// Broad facets cut by slanted edges, each with its own light
		const step = o.size ?? Math.max(4, Math.min(8, Math.round(Math.min(p.w, p.h) * 0.8) + 2));
		p.each((x, y) => {
			const slant = p.along == 'x' ? y + Math.floor(x * 0.55) : x + Math.floor(y * 0.55);
			const facet = Math.floor(slant / step), inside = ((slant % step) + step) % step;
			const cross = Math.floor(((p.along == 'x' ? x - y * 0.4 : y - x * 0.4) + facet * 5) / (step * 1.9));
			const k = [2, 4, 3, 5, 2.6, 3.6][(facet * 2 + cross * 3 + 60) % 6];
			if (inside == 0) return pick(r, k + 2);
			if (inside == step - 1) return pick(r, k - 1);
			return pick(r, k + (at(x, y, p.seed) > 0.94 ? 1 : 0));
		});
		if (p.w > 4 && p.h > 4) { p.each((x, y) => y == 0 || x == 0 ? r[5] : y == p.h - 1 || x == p.w - 1 ? r[1] : null); p.px(1, 1, r[6]); p.px(2, 1, r[6]); p.px(1, 2, r[6]); }
	},

	/** A cut stone seen from the front, bright in the middle */
	gem(p, r) {
		const cx = (p.w - 1) / 2, cy = (p.h - 1) / 2;
		p.each((x, y) => {
			const dx = (x - cx) / (p.w / 2), dy = (y - cy) / (p.h / 2), d = Math.max(Math.abs(dx), Math.abs(dy));
			if (d < 0.3) return r[6];
			if (d < 0.55) return r[5];
			const up = Math.abs(dy) > Math.abs(dx) ? dy < 0 : dx < 0;
			return d > 0.88 ? r[up ? 5 : 1] : r[up ? 4 : 2 + (d < 0.7 ? 1 : 0)];
		});
	},

	glow(p, r) {
		const cx = (p.w - 1) / 2, cy = (p.h - 1) / 2;
		p.each((x, y) => { const d = Math.hypot((x - cx) / p.w, (y - cy) / p.h) * 2 + (at(x, y, p.seed) - 0.5) * 0.16; return r[d < 0.32 ? 6 : d < 0.62 ? 5 : d < 0.95 ? 4 : 3]; });
	},

	window(p, r, o) {
		const frame = o.trim ? ramp(o.trim) : ramp('#4a2a1a');
		p.each((x, y) => { const k = 6 - Math.floor((y + (x > p.w / 2 ? 1 : 0)) / p.h * 3.4) + (at(x, y, p.seed) > 0.85 ? -1 : 0); return pick(r, k); });
		if (p.w < 4 || p.h < 4) return;
		p.frameRect(0, 0, p.w, p.h, frame[2]); p.rect(0, 0, p.w, 1, frame[4]);
		for (const x of split(p.w, 6).slice(1, -1)) p.rect(x, 1, 1, p.h - 2, frame[2]);
		for (const y of split(p.h, 6).slice(1, -1)) p.rect(1, y, p.w - 2, 1, frame[2]);
	},

	grille(p, r, o) {
		const back = o.back ? ramp(o.back) : null;
		p.each((x, y) => back ? pick(back, 1 + (y / p.h) * 5 + (at(x, y, p.seed) - 0.5) * 2) : r[0]);
		const xs = split(p.w, 4);
		for (const x of xs) { p.rect(x, 0, 1, p.h, r[4]); p.rect(x + 1, 0, 1, p.h, r[2]); }
		if (p.h > 4) { p.rect(0, 0, p.w, 1, r[5]); p.rect(0, 1, p.w, 1, r[2]); p.rect(0, p.h - 1, p.w, 1, r[1]); }
	},

	cloth(p, r) {
		p.each((x, y) => { const fold = Math.sin((x + soft(0, y / 6, p.seed) * 5) * 0.75 + p.seed % 7); return pick(r, 3 + fold * 0.95 + ((x + y) % 2 ? 0.22 : -0.22)); });
		if (p.h > 4) { p.rect(0, 0, p.w, 1, r[4]); p.rect(0, p.h - 1, p.w, 1, r[1]); }
	},

	/** Strips wound around a handle */
	wrap(p, r, o) {
		const step = o.size ?? 5;
		p.each((x, y) => { const n = (((p.along == 'x' ? x + (y >> 1) : y + (x >> 1)) % step) + step) % step; return pick(r, n == 0 ? 1 : n == 1 ? 4.6 : n == step - 1 ? 2 : 3 + (at(x, y, p.seed) < 0.12 ? -1 : 0)); });
	},

	leather(p, r) {
		p.each((x, y) => { const n = soft(x / 3, y / 3, p.seed) * 0.6 + at(x, y, p.seed) * 0.4; return r[n < 0.3 ? 2 : n > 0.72 ? 4 : 3]; });
		bevel(p, r);
		if (p.w > 8 && p.h > 8) for (let i = 2; i < Math.max(p.w, p.h) - 2; i += 3) { p.px(i < p.w - 2 ? i : -1, 2, r[5]); p.px(i < p.w - 2 ? i : -1, p.h - 3, r[5]); p.px(2, i < p.h - 2 ? i : -1, r[5]); p.px(p.w - 3, i < p.h - 2 ? i : -1, r[5]); }
	},

	fur(p, r) {
		p.each((x, y) => {
			const lock = Math.floor((y + at(x >> 1, 4, p.seed) * 5) / 5), n = at(x >> 1, lock, p.seed), tip = (y + Math.floor(at(x >> 1, 4, p.seed) * 5)) % 5;
			return pick(r, 2 + n * 2.1 + (tip == 4 ? -1.2 : tip == 0 ? 0.8 : 0) + (x % 2 ? -0.25 : 0.2));
		});
	},

	feathers(p, r) { KINDS.tiles(p, r, { size: 6 }); p.each((x, y) => x % 6 == 3 && at(x, y >> 1, p.seed) > 0.4 ? r[2] : null); },

	scales(p, r, o) {
		const w = o.size ?? 4, h = Math.max(2, Math.round(w * 0.75));
		p.each((x, y) => {
			const row = Math.floor(y / h), bx = (x + (row & 1 ? w >> 1 : 0)) % w, by = y % h, tint = at(Math.floor((x + (row & 1 ? w >> 1 : 0)) / w), row, p.seed);
			return pick(r, (by == h - 1 ? 1.5 : by == 0 ? 4.1 : 3.1) + (bx == 0 ? -1 : 0) + (tint > 0.85 ? 0.9 : tint < 0.15 ? -0.6 : 0));
		});
	},

	skin(p, r) {
		p.each((x, y) => { const n = soft(x / 4, y / 4, p.seed), light = 0.55 - (y + 0.5) / p.h; return pick(r, 3 + light * 1.5 + (n - 0.5) * 1.5 + (at(x, y, p.seed) - 0.5) * 0.5); });
	},

	bone(p, r) {
		p.each((x, y) => { const edge = p.along == 'x' ? y / Math.max(1, p.h - 1) : x / Math.max(1, p.w - 1); return pick(r, 4.6 - edge * 2.2 + (at(x, y, p.seed) < 0.07 ? -1.5 : 0)); });
	},

	ground(p, r) {
		p.each((x, y) => { const n = at(x >> 1, y >> 1, p.seed) * 0.6 + at(x, y, p.seed) * 0.4; return r[n < 0.25 ? 1 : n < 0.45 ? 2 : n < 0.72 ? 3 : 4]; });
	},

	/** Bright cracks between dark plates: lava, magic runes, embers */
	cracks(p, r, o) {
		const crust = ramp(o.back ?? '#2a1a1c');
		p.each((x, y) => {
			const c = cells(x + soft(x / 3, y / 3, p.seed) * 2, y, o.size ?? 7, p.seed);
			if (c.edge < 0.9) return r[6];
			if (c.edge < 1.7) return r[4];
			if (c.edge < 2.5) return r[2];
			return pick(crust, 2.4 + c.id * 1.6 + (c.dx + c.dy) * 0.25);
		});
	},

	rope(p, r) { p.each((x, y) => { const n = ((p.along == 'x' ? x + y : y + x) % 4 + 4) % 4; return r[[1, 3, 5, 3][n]]; }); },

	/** Marks a surface as having a flowing liquid or energy inside */
	liquid(p, r) {
		p.each((x, y) => { const n = soft(y / 2.5, x / 4 + p.frame * 4, p.seed, 4) * 0.7 + soft(x / 2, y / 1.6 - p.frame * 8, p.seed + 4, 8) * 0.3; return r[n < 0.3 ? 2 : n < 0.55 ? 3 : n < 0.7 ? 4 : n < 0.8 ? 5 : 6]; });
	},

	flame(p, r) {
		p.each((x, y) => fire(r, flameAt(p, r, x, y, p.w, p.h)));
		// Loose sparks above
		for (let i = 0; i < p.w * p.h / 110; i++) {
			const x = Math.floor(at(i, 1, p.seed) * p.w), y = Math.floor((at(i, 2, p.seed) - p.frame + 1) % 1 * p.h * 0.8);
			if (!p.get(x, y)[3]) p.px(x, y, [...r[4].slice(0, 3), 200]);
		}
	},

	smoke(p, r) {
		const cx = (p.w - 1) / 2, cy = (p.h - 1) / 2;
		p.each((x, y) => {
			const d = Math.hypot((x - cx) / (p.w / 2), (y - cy) / (p.h / 2)), n = soft(x / 2.6, y / 2.6 + p.frame * 8, p.seed, 8);
			return pick(r, 3.4 - d * 0.9 + (n - 0.5) * 3 - (y - cy) / p.h * 1.8);
		});
	},
};

/** Drips from the top edge, or tufts growing from the bottom one */
function drip(p, color, from_bottom) {
	const r = ramp(color), most = Math.max(1, Math.min(9, p.h * 0.5));
	const length = x => Math.max(1, Math.round((at(x >> 1, 21, p.seed) ** 2 * 0.9 + 0.1 + soft(x / 5, 2, p.seed) * 0.35) * most));
	for (let x = 0; x < p.w; x++) {
		const n = length(x), y = from_bottom ? i => p.h - 1 - i : i => i;
		for (let i = 0; i < n; i++) p.px(x, y(i), r[i == 0 ? 5 : i == n - 1 ? (from_bottom ? 5 : 2) : 3 + (at(x, i, p.seed) > 0.6 ? 1 : 0)]);
		if (!from_bottom && n > 3 && length(x + 1) < n) p.px(x + 1, n - 2, r[2]);
	}
}
function patches(p, color, amount = 0.32) {
	const r = ramp(color);
	p.each((x, y) => {
		const n = soft(x / 4.5, y / 4, p.seed + 40) * 0.75 + at(x >> 1, y >> 1, p.seed + 41) * 0.25;
		return n > 1 - amount ? r[n > 1 - amount * 0.45 ? 4 : 3] : n > 0.95 - amount ? r[1] : null;
	});
}
function border(p, color) {
	const r = ramp(color);
	if (p.w < 5 || p.h < 5) return;
	p.frameRect(0, 0, p.w, p.h, r[3]);
	if (p.w >= 9 && p.h >= 9) { p.frameRect(1, 1, p.w - 2, p.h - 2, r[2]); p.frameRect(2, 2, p.w - 4, p.h - 4, r[0]); }
	p.rect(0, 0, p.w, 1, r[5]); p.rect(0, 0, 1, p.h, r[4]); p.rect(0, p.h - 1, p.w, 1, r[1]); p.rect(p.w - 1, 1, 1, p.h - 1, r[2]);
}

function drawRows(p, { rows, palette, base }) {
	const width = Math.max(...rows.map(row => row.length)), scale = Math.max(1, Math.floor(Math.min(p.w / width, p.h / rows.length)));
	const x0 = Math.floor((p.w - width * scale) / 2), y0 = Math.floor((p.h - rows.length * scale) / 2);
	if (base) p.use(base);
	rows.forEach((row, y) => [...row].forEach((letter, x) => { if (palette[letter]) p.rect(x0 + x * scale, y0 + y * scale, scale, scale, palette[letter]); }));
}

/**
 * Paints one face.
 * @param {Record<string, any>} materials definitions made with `mat`, `pix` or `paint`
 * @param {{face?: string, along?: string, frame?: number}} info
 */
export function paintMaterial(materials, name, w, h, info = {}) {
	const m = Object.hasOwn(materials, name) ? materials[name] : null;
	if (!m) throw new Error(`There is no material "${name}". Define it with mat().`);
	const p = new Pixels(w, h, { ...info, materials, seed: hash(name, m.seed ?? 0, Math.round(w), Math.round(h)) % 100000 });
	painting.push(name);
	painted.add(name);
	try {
		if (painting.length > 8) throw new Error(`The material "${name}" uses itself.`);
		if (m.rows) drawRows(p, m);
		else if (m.fn) { if (m.base) p.use(m.base); m.fn(p); }
		else {
			let r = ramp(m.color, m.contrast ?? 1, m.hue ?? 1);
			if (p.face == 'down' && !['flame', 'glow', 'plain', 'liquid', 'gem', 'smoke'].includes(m.kind)) r = [r[0], r[0], r[1], r[2], r[3], r[4], r[5]];
			KINDS[m.kind](p, r, m);
			if (m.moss) patches(p, m.moss, m.moss_amount);
			if (p.face != 'down' && p.face != 'up') { if (m.drip) drip(p, m.drip); if (m.grow) drip(p, m.grow, true); }
			if (m.trim && m.kind != 'window') border(p, m.trim);
		}
	} finally {
		painting.pop();
	}
	if (m.alpha !== undefined) for (let i = 3; i < p.data.length; i += 4) p.data[i] *= clamp(m.alpha);
	return p;
}
const painting = [];
/** Names of the materials painted since it was last cleared */
export const painted = new Set();
