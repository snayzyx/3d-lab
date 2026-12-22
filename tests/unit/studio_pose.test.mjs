/** Planted feet and the check of the ground: the numbers are verified with a separate, plain calculation. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScene } from '../../js/ai/studio/scene.js';

const run = (fn, context = {}) => { const scene = createScene({ density: 1, canAnimate: true, ...context }); scene.api.mat('m', '#808080'); fn(scene.api); return scene.finish(); };
const RAD = Math.PI / 180;
const turn = ([x, y, z], [a, b, c]) => {
	[y, z] = [y * Math.cos(a * RAD) - z * Math.sin(a * RAD), y * Math.sin(a * RAD) + z * Math.cos(a * RAD)];
	[x, z] = [x * Math.cos(b * RAD) + z * Math.sin(b * RAD), -x * Math.sin(b * RAD) + z * Math.cos(b * RAD)];
	return [x * Math.cos(c * RAD) - y * Math.sin(c * RAD), x * Math.sin(c * RAD) + y * Math.cos(c * RAD), z];
};
const plus = (a, b) => a.map((n, i) => n + b[i]), minus = (a, b) => a.map((n, i) => n - b[i]);
/** Value of a track with straight lines between its keys */
const value = (track, time, rest) => {
	if (!track) return rest;
	const after = track.keys.findIndex(([t]) => t >= time - 1e-6);
	if (after < 0) return track.keys.at(-1)[1];
	const [t1, b] = track.keys[after], [t0, a] = track.keys[Math.max(0, after - 1)];
	return t1 == t0 ? b : a.map((n, i) => n + (b[i] - n) * (time - t0) / (t1 - t0));
};
/** Where a point fixed to a group is, given at rest from the group's pivot */
const where = (groups, animation, key, time, p = [0, 0, 0]) => {
	for (let at = groups.find(g => g.key == key); at;) {
		const parent = groups.find(g => g.key == at.parent), track = channel => animation?.tracks.find(t => t.bone == at.key && t.channel == channel);
		p = turn(p, plus(at.rotation, value(track('rotation'), time, [0, 0, 0])));
		p = plus(plus(p, minus(at.origin, parent?.origin ?? [0, 0, 0])), value(track('position'), time, [0, 0, 0]));
		at = parent;
	}
	return p;
};
const close = (a, b, reach, what) => assert.ok(Math.hypot(...minus(a, b)) < reach, `${what}: ${a.map(n => n.toFixed(2))} / ${b.map(n => n.toFixed(2))}`);
const TIMES = Array.from({ length: 41 }, (_, i) => i / 40);
/** Hips at 20, knees at 11, ankles at 2, a toe in front of each foot */
const LEGS = (s, tilt = [0, 0, 0]) => s.group('corps', [0, 20, 0], () => {
	s.box('bassin', 'm', [0, 0, 0], [10, 6, 6]);
	s.mirror(() => s.group('cuisse', [3, 0, 0], tilt, () => { s.bar('c', 'm', [0, 0, 0], [0, -9, 0], 3); s.group('tibia', [0, -9, 0], tilt.map(n => -n), () => { s.bar('t', 'm', [0, 0, 0], [0, -9, 0], 3); s.group('pied', [0, -9, 0], () => s.box('p', 'm', [0, -2, -1], [3, 2, 5])); }); }));
});
const feet = groups => groups.filter(g => g.name.startsWith('pied'));
const planted = (groups, animation, seconds, reach = 0.06, offset = () => [0, 0, 0], times = TIMES) => {
	for (const foot of feet(groups)) for (const t of times) for (const p of [[0, 0, 0], [0, -2, -3], [2, 0, 0]]) {
		close(where(groups, animation, foot.key, t * seconds, p), plus(where(groups, null, foot.key, 0, p), offset(t, foot)), reach, `${foot.name} at ${t}`);
	}
};
const CROUCH = (s, k) => { k.pos('corps', t => [s.sin(t * s.TAU) * 2, -1.5 - 5 * s.sin(t * s.PI), 1]); k.rot('corps', t => [18 * s.sin(t * s.PI), 12 * s.sin(t * s.TAU), 5]); };

test('planted feet stay where they stand while the body moves, and the knees go forward', () => {
	for (const tilt of [[0, 0, 0], [25, 0, 0], [15, 20, 10]]) {
		const plan = run(s => { LEGS(s, tilt); s.anim('a', 2, k => { CROUCH(s, k); k.plant('pied_*'); }); });
		const [a] = plan.animations;
		planted(plan.groups, a, 2);
		for (const knee of plan.groups.filter(g => g.name.startsWith('tibia'))) assert.ok(where(plan.groups, a, knee.key, 1)[2] < where(plan.groups, null, knee.key, 0)[2] - 1, 'the knee bends forward');
		assert.ok(a.tracks.every(track => track.keys.every(([, v]) => v.every(Number.isFinite))));
	}
});
test('a leg that already bends backwards keeps bending that way, and `bend` decides otherwise', () => {
	const knee = (tilt, options) => { const plan = run(s => { LEGS(s, tilt); s.anim('a', 1, k => { k.pos('corps', { 0: [0, 0, 0], 0.5: [0, -4, 0], 1: [0, 0, 0] }, 'linear'); k.plant('pied_*', null, options); }); }); const key = plan.groups.find(g => g.name.startsWith('tibia')).key; return where(plan.groups, plan.animations[0], key, 0.5)[2]; };
	assert.ok(knee([-25, 0, 0]) > 4); assert.ok(knee([0, 0, 0], { bend: [0, 0, 1] }) > 2); assert.ok(knee([0, 0, 0]) < -2);
});
test('nothing moves: no keys at all', () => {
	assert.deepEqual(run(s => { LEGS(s); s.anim('a', 1, k => k.plant('pied_*')); }).animations[0].tracks, []);
	const still = run(s => { LEGS(s, [-20, 5, 0]); s.anim('a', 1, k => k.plant('pied_*')); });
	assert.deepEqual(still.animations[0].tracks, []);
});
test('planted feet can take steps: a function, keys or one place', () => {
	const step = (t, i) => [0, Math.max(0, Math.sin((t + i / 2) * Math.PI * 2)) * 3, Math.cos((t + i / 2) * Math.PI * 2) * 3];
	const walk = run(s => { LEGS(s); s.anim('marche', 1, k => { k.pos('corps', t => [0, -2 - s.sin(t * s.TAU * 2) * 0.5, 0]); k.plant('pied_*', step); }); });
	const order = feet(walk.groups).map(g => g.key);
	planted(walk.groups, walk.animations[0], 1, 0.2, (t, foot) => step(t, order.indexOf(foot.key)));
	const keys = run(s => { LEGS(s); s.anim('a', 1, k => { k.pos('corps', { 0: [0, -3, 0], 1: [0, -3, 0] }); k.plant('pied_*', { 0: [0, 0, 0], 1: [0, 0, -4] }); }); });
	planted(keys.groups, keys.animations[0], 1, 0.06, t => [0, 0, t ? -4 : 0], [0, 1]);
	const place = run(s => { LEGS(s); s.anim('a', 1, k => { k.pos('corps', { 0: [0, -3, 0], 1: [0, -3, 0] }); k.plant('pied_*', [0, 1, -2]); }); });
	planted(place.groups, place.animations[0], 1, 0.06, () => [0, 1, -2]);
});
test('a foot planted for a part of the time then follows the leg', () => {
	const plan = run(s => { LEGS(s); s.anim('a', 2, 'hold', k => { k.pos('corps', { 0: [0, 0, 0], 0.5: [0, -5, 0], 1: [0, -5, 0] }, 'linear'); k.rot('cuisse_*', { 0: [0, 0, 0], 1: [90, 0, 0] }, 'linear'); k.plant('pied_*', null, { to: 0.5 }); }); });
	const [a] = plan.animations;
	planted(plan.groups, a, 2, 0.06, undefined, TIMES.filter(t => t <= 0.5));
	const [foot] = feet(plan.groups); const hip = plan.groups.find(g => g.name.startsWith('cuisse')).origin;
	close(where(plan.groups, a, foot.key, 2), plus(hip, [0, -5, -18]), 0.1, 'the leg ends horizontal');
});
test('the turn of a planted foot is added to its resting turn', () => {
	const plan = run(s => { LEGS(s); s.anim('a', 1, k => { k.pos('corps', { 0: [0, -4, 0], 1: [0, -4, 0] }); k.rot('pied_*', { 0: [30, 0, 0], 1: [30, 0, 0] }); k.plant('pied_*'); }); });
	const [foot] = feet(plan.groups);
	close(where(plan.groups, plan.animations[0], foot.key, 0.5, [0, 0, -3]), plus(foot.origin, turn([0, 0, -3], [30, 0, 0])), 0.06, 'toe');
});
test('bones of the project can be planted too, turned ones included', () => {
	const made = run(s => LEGS(s, [-20, 10, 0])).groups;
	const nodes = made.map(g => ({ id: 'id-' + g.key, name: g.name, group: true, parent: g.parent && 'id-' + g.parent, origin: g.origin, rotation: g.rotation }));
	const plan = run(s => s.anim('a', 2, k => { CROUCH(s, k); k.plant('pied_*'); }), { nodes });
	planted(nodes.map(n => ({ ...n, key: n.id })), plan.animations[0], 2);
});
test('what cannot be planted is said', () => {
	assert.throws(() => run(s => { s.group('jambe', [0, 5, 0], () => s.box('a', 'm', [0, 0, 0], [1, 1, 1])); s.anim('a', 1, k => k.plant('jambe')); }), /two groups above/);
	const far = run(s => { LEGS(s); s.anim('saut', 1, k => { k.pos('corps', { 0: [0, 0, 0], 0.5: [0, 8, 0], 1: [0, 0, 0] }); k.plant('pied_*'); }); });
	assert.match(far.notes.join(), /"saut".*pied_R.*too short/);
	assert.ok(far.animations[0].tracks.flatMap(t => t.keys.flatMap(([, v]) => v)).every(Number.isFinite));
});
test('parts that sink below the ground and falls that end in the air are reported', () => {
	const notes = (loop, fn) => run(s => { LEGS(s); s.anim('mort', 1, loop, fn); }).notes.join(' ');
	assert.match(notes('once', k => k.pos('corps', { 0: [0, 0, 0], 0.5: [0, -6, 0], 1: [0, 0, 0] })), /"mort".*6 below the ground.*p_[RL]/);
	assert.match(notes('hold', k => { k.pos('corps', { 0: [0, 0, 0], 1: [0, 8, 0] }); }), /"mort" ends 8 above the ground/);
	assert.equal(notes('once', k => k.pos('corps', { 0: [0, 0, 0], 0.5: [0, 8, 0], 1: [0, 0, 0] })), '');
	assert.equal(notes('loop', k => { k.pos('corps', { 0: [0, 0, 0], 0.5: [0, -6, 0], 1: [0, 0, 0] }); k.plant('pied_*'); }), '');
	assert.equal(run(s => { s.group('o', [0, 9, 0], () => s.box('oeil', 'm', [0, 0, 0], [2, 2, 2])); s.anim('vol', 1, 'hold', k => k.pos('o', { 0: [0, 0, 0], 1: [0, 5, 0] })); }).notes.join(), '', 'it was already in the air');
});
test('keys outside the animation, and empty ones, are refused like everywhere else', () => {
	for (const move of [{ 0: [0, 0, 0], 2: [0, 0, -4] }, {}, { a: [0, 0, 0] }]) assert.throws(() => run(s => { LEGS(s); s.anim('a', 2, k => k.plant('pied_*', move)); }), /from 0 \(start\) to 1 \(end\)/);
});
