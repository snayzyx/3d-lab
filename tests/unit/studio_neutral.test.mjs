/** The studio follows the request: it adds no look of its own. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ramp } from '../../js/ai/studio/paint.js';
import { createScene } from '../../js/ai/studio/scene.js';

const run = (fn, context = {}) => { const scene = createScene({ density: 1, ...context }); fn(scene.api); return scene.finish(); };
const colors = picture => { const out = new Set(); for (let i = 0; i < picture.data[0].length; i += 4) out.add('#' + [...picture.data[0].slice(i, i + 3)].map(n => n.toString(16).padStart(2, '0')).join('')); return [...out]; };

test('a colour without a kind comes out exactly, on every side', () => {
	const plan = run(s => { s.detail(4); s.box('a', s.mat('red', '#c23b22'), [0, 0, 0], [4, 6, 8]); });
	assert.deepEqual([...new Set(plan.pictures.flatMap(colors))], ['#c23b22']);
});
test('listed tones are used as they are', () => {
	const tones = ['#101010', '#404040', '#808080'];
	const plan = run(s => s.box('a', s.mat('m', tones, 'metal'), [0, 0, 0], [12, 12, 12]));
	assert.deepEqual(plan.pictures.flatMap(colors).filter(c => !tones.includes(c)), []);
});
test('hue: 0 shades without tinting', () => {
	assert.ok(ramp('#808080', 1, 0).every(([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) <= 1), 'grey stays grey');
	const tinted = ramp('#c04040')[0], pure = ramp('#c04040', 1, 0)[0];
	assert.ok(tinted[2] > tinted[1] + 3); assert.ok(Math.abs(pure[2] - pure[1]) < tinted[2] - tinted[1]);
	const plan = run(s => { s.detail(2); s.box('a', s.mat('m', '#808080', 'metal', { hue: 0 }), [0, 0, 0], [8, 8, 8]); });
	for (const c of plan.pictures.flatMap(colors)) assert.ok(new Set(c.slice(1).match(/../g).map(x => parseInt(x, 16) >> 1)).size == 1, c);
});
test('the detail of the project is kept unless the script says otherwise', () => {
	const size = context => run(s => s.box('a', s.mat('m', '#fff'), [0, 0, 0], [4, 4, 4]), context).pictures[0].w;
	assert.equal(size({ density: undefined }), 4, 'one pixel per unit, as Minecraft does');
	assert.equal(size({ density: 3 }), 12);
});
