/** The functions of a script that define materials. They are the same for models and for flat pictures. */
import { hash, KINDS, ramp } from './paint.js';

/** @param {Record<string, any>} materials filled in place @param {Set<string>} used names this script defined */
export function createMaterials(materials, used) {
	const known = name => {
		if (!Object.hasOwn(materials, name) && !(name in materials)) throw new Error(`There is no material "${name}". Define it with mat() first.`);
		return name;
	};

	function define(name, value) {
		if (typeof name != 'string' || !name) throw new Error('A material needs a name.');
		materials[name] = value;
		used.add(name);
		return name;
	}
	function mat(name, color, kind = 'plain', options = {}) {
		if (!KINDS[kind]) throw new Error(`There is no kind "${kind}". Kinds: ${Object.keys(KINDS).join(', ')}.`);
		if (Array.isArray(color) && color.length < 2) throw new Error(`Material "${name}": give at least two tones.`);
		ramp(color);
		for (const key of ['drip', 'grow', 'moss', 'trim', 'back']) if (options[key]) ramp(options[key]);
		return define(name, { ...options, color, kind });
	}
	function pix(name, rows, palette, base) {
		if (!Array.isArray(rows) || !rows.length || rows.some(row => typeof row != 'string')) throw new Error(`Picture "${name}": rows must be a list of strings.`);
		for (const color of Object.values(palette ?? {})) ramp(color);
		return define(name, { rows, palette: palette ?? {}, ...(base ? { base: known(base) } : {}) });
	}
	function paint(name, fn, options = {}) {
		if (typeof fn != 'function') throw new Error(`paint("${name}") needs a function.`);
		return define(name, { ...options, fn });
	}
	return { known, define, mat, pix, paint };
}

/** What every script can use for its sums */
export const HELPERS = {
	tone: (color, k) => '#' + ramp(color)[Math.max(0, Math.min(6, Math.round(k) + 3))].map(n => Math.round(n).toString(16).padStart(2, '0')).join('').replace(/ff$/, ''),
	rnd: (...seed) => hash(...seed) / 4294967296,
	sin: Math.sin, cos: Math.cos, abs: Math.abs, min: Math.min, max: Math.max, floor: Math.floor, round: Math.round, sqrt: Math.sqrt, PI: Math.PI, TAU: Math.PI * 2,
	lerp: (a, b, t) => Array.isArray(a) ? a.map((n, i) => n + (b[i] - n) * t) : a + (b - a) * t,
};
