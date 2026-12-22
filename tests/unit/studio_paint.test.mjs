import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hash, KINDS, paintMaterial, Pixels, ramp, readColor } from '../../js/ai/studio/paint.js';

const light = ([r, g, b]) => r * 0.3 + g * 0.6 + b * 0.1;
const draw = (m, w = 16, h = 16, info = { face: 'north' }) => paintMaterial({ m }, 'm', w, h, info);
const count = (p, fn) => { let n = 0; for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (fn(p.get(x, y), x, y)) n++; return n; };

test('reads colours, and explains bad ones', () => {
	assert.deepEqual(readColor('#fa0'), [255, 170, 0, 255]); assert.deepEqual(readColor('#11223344'), [17, 34, 51, 68]);
	for (const bad of ['red', '#12', '#ggg', null, 5]) assert.throws(() => readColor(bad), /not a colour/);
});
test('seven tones go from dark to light around the exact base', () => {
	for (const color of ['#c06030', '#808080', '#101418', '#f0f4ff', '#00ff00', '#000000', '#ffffff']) {
		const tones = ramp(color);
		assert.equal(tones.length, 7); assert.deepEqual(tones[3].slice(0, 3), readColor(color).slice(0, 3));
		for (let i = 1; i < 7; i++) assert.ok(light(tones[i]) >= light(tones[i - 1]) - 0.5, `${color} ${i}`);
	}
	assert.ok(light(ramp('#808080', 2)[0]) < light(ramp('#808080', 0.5)[0]), 'contrast widens the range');
	assert.ok(ramp('#336699', 0).every(t => Math.abs(light(t) - light(ramp('#336699')[3])) < 14), 'contrast 0 is nearly flat');
});
test('every kind paints every size, always the same way', () => {
	for (const kind in KINDS) for (const [w, h] of [[1, 1], [2, 3], [5, 1], [16, 16], [40, 7], [3, 60]]) for (const face of ['north', 'up', 'down']) {
		const a = draw({ kind, color: '#6688aa' }, w, h, { face, along: 'x' }), b = draw({ kind, color: '#6688aa' }, w, h, { face, along: 'x' });
		assert.deepEqual([a.w, a.h, a.data.length], [w, h, w * h * 4], kind); assert.deepEqual(a.data, b.data, kind);
		if (!['vines', 'leaves', 'flame', 'smoke', 'grille', 'glow', 'window', 'liquid', 'plain'].includes(kind)) assert.equal(count(a, p => p[3] < 255), 0, `${kind} ${w}x${h} has holes`);
	}
});
test('options add only what they name', () => {
	const near = (color, [r, g, b]) => ramp(color).some(t => Math.abs(t[0] - r) + Math.abs(t[1] - g) + Math.abs(t[2] - b) < 4);
	const has = (m, color, face = 'north') => count(draw({ kind: 'plain', color: '#884422', ...m }, 16, 24, { face }), p => near(color, p));
	assert.equal(has({}, '#22cc99'), 0);
	for (const option of ['drip', 'grow', 'moss', 'trim']) assert.ok(has({ [option]: '#22cc99' }, '#22cc99') > 5, option);
	const rows = (m, half) => count(draw({ kind: 'plain', color: '#884422', ...m }, 16, 24), (p, x, y) => near('#22cc99', p) && (half == 'top' ? y < 12 : y >= 12));
	assert.ok(rows({ drip: '#22cc99' }, 'top') > rows({ drip: '#22cc99' }, 'bottom')); assert.ok(rows({ grow: '#22cc99' }, 'bottom') > rows({ grow: '#22cc99' }, 'top'));
	assert.ok(draw({ kind: 'plain', color: '#ffffff', alpha: 0.5 }).get(3, 3)[3] >= 127 && draw({ kind: 'plain', color: '#ffffff', alpha: 0.5 }).get(3, 3)[3] <= 128);
});
test('a pixel drawing keeps its pixels, over its base', () => {
	const materials = { skin: { kind: 'plain', color: '#aa8866' }, eye: { rows: ['X.', '.X'], palette: { X: '#000000' }, base: 'skin' } };
	const p = paintMaterial(materials, 'eye', 2, 2, { face: 'north' });
	assert.deepEqual([p.get(0, 0), p.get(1, 0), p.get(0, 1), p.get(1, 1)].map(c => c.slice(0, 3).join()), ['0,0,0', '170,136,102', '170,136,102', '0,0,0']);
	const big = paintMaterial(materials, 'eye', 8, 8, { face: 'north' });
	assert.equal(count(big, c => c.slice(0, 3).join() == '0,0,0'), 32, 'enlarged by whole steps');
});
test('a painting function draws inside its face only', () => {
	const p = paintMaterial({ m: { fn: p => { p.fill('#000'); p.px(-1, 0, '#fff'); p.px(99, 99, '#fff'); p.rect(2, 2, 2, 2, '#f00'); p.line(0, 7, 7, 7, '#0f0'); p.disc(100, 100, 3, '#fff'); } } }, 'm', 8, 8, { face: 'north' });
	assert.equal(count(p, c => c[0] == 255 && c[1] == 0), 4); assert.equal(count(p, c => c[1] == 255 && !c[0]), 8); assert.equal(count(p, c => c[0] == 255 && c[1] == 255), 0);
	assert.throws(() => paintMaterial({ a: { fn: p => p.use('a') } }, 'a', 4, 4), /uses itself/);
	assert.throws(() => paintMaterial({}, 'toString', 4, 4), /no material/);
});
test('moving materials change over time and loop', () => {
	for (const kind of ['flame', 'smoke', 'liquid']) {
		const at = frame => draw({ kind, color: '#ff8800' }, 16, 24, { face: 'north', frame }).data;
		const [a, b] = [at(0), at(0.5)]; assert.ok(a.filter((n, i) => n != b[i]).length > a.length / 10, `${kind} moves as a whole`); assert.deepEqual(at(0), at(1), `${kind} comes back to its start`);
	}
});
test('hash is stable', () => { assert.equal(hash('a', 1), hash('a', 1)); assert.notEqual(hash('a', 1), hash('a', 2)); assert.notEqual(hash('ab', 'c'), hash('a', 'bc')); assert.ok(new Pixels(3, 2).data.length == 24); });
