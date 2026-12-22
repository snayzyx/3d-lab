import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScene } from '../../js/ai/studio/scene.js';

const run = (fn, context = {}) => { const scene = createScene({ density: 1, canAnimate: true, canDisplay: true, ...context }); scene.api.mat('m', '#808080'); fn(scene.api); return scene.finish(); };
const near = (a, b, what = '') => { assert.equal(a.length, b.length, what); a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < 0.01, `${what} ${JSON.stringify(a)} / ${JSON.stringify(b)}`)); };
const RAD = Math.PI / 180;
const turn = ([x, y, z], [a, b, c]) => {
	[y, z] = [y * Math.cos(a * RAD) - z * Math.sin(a * RAD), y * Math.sin(a * RAD) + z * Math.cos(a * RAD)];
	[x, z] = [x * Math.cos(b * RAD) + z * Math.sin(b * RAD), -x * Math.sin(b * RAD) + z * Math.cos(b * RAD)];
	return [x * Math.cos(c * RAD) - y * Math.sin(c * RAD), x * Math.sin(c * RAD) + y * Math.cos(c * RAD), z];
};
/** Corners of a box as the editor will show it, bones included, sorted */
const corners = (plan, cube) => [0, 1, 2, 3, 4, 5, 6, 7].map(i => {
	const around = (p, origin, rotation) => turn(p.map((n, k) => n - origin[k]), rotation).map((n, k) => n + origin[k]);
	let p = around([0, 1, 2].map(k => i >> k & 1 ? cube.to[k] : cube.from[k]), cube.origin, cube.rotation);
	for (let at = plan.groups.find(g => g.key == cube.parent); at; at = plan.groups.find(g => g.key == at.parent)) p = around(p, at.origin, at.rotation);
	return p.map(n => Math.round(n * 50) / 50 || 0);
}).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
const sameBox = (a, b) => a.forEach((p, i) => near(p, b[i]));

test('a box stands on y, centred on x and z', () => {
	const [c] = run(s => s.box('a', 'm', [1, 2, 3], [4, 6, 2])).cubes;
	near(c.from, [-1, 2, 2]); near(c.to, [3, 8, 4]); near(c.rotation, [0, 0, 0]);
	near(run(s => s.box('a', 'm', [1, 2, 3], [4, 6, 2], { mid: true })).cubes[0].from, [-1, -1, 2]);
});
test('a turn around a pivot lands where the maths says', () => {
	for (const rot of [[30, 0, 0], [0, 50, 0], [0, 0, 70], [20, 130, -40], [0, 90, 0], [180, 0, 45]]) {
		const plan = run(s => s.box('a', 'm', [2, 1, 0], [2, 4, 6], { rot, pivot: [0, 1, 0] }));
		const wanted = [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const p = [i & 1 ? 3 : 1, i & 2 ? 5 : 1, i & 4 ? 3 : -3]; const t = turn([p[0], p[1] - 1, p[2]], rot); return [t[0], t[1] + 1, t[2]].map(n => Math.round(n * 50) / 50 || 0); }).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
		sameBox(corners(plan, plan.cubes[0]), wanted);
	}
	near(run(s => s.box('a', 'm', [0, 0, 0], [2, 4, 6], { rot: [0, 90, 0] })).cubes[0].rotation, [0, 0, 0], 'a quarter turn needs no rotation');
});
test('bars join their two points', () => {
	for (const [a, b] of [[[0, 0, 0], [3, 4, 0]], [[1, 5, 2], [1, 0, 2]], [[0, 0, 0], [-2, 3, 5]], [[4, 0, 4], [0, 0, 0]]]) {
		const plan = run(s => s.bar('b', 'm', a, b, 1)), list = corners(plan, plan.cubes[0]);
		const reach = Math.hypot(...a.map((n, i) => n - b[i])) + 0; const dir = b.map((n, i) => (n - a[i]) / reach);
		const along = list.map(p => p.reduce((sum, n, i) => sum + (n - a[i]) * dir[i], 0));
		assert.ok(Math.abs(Math.min(...along)) < 0.05 && Math.abs(Math.max(...along) - reach) < 0.05, JSON.stringify(along));
	}
});
test('groups are bones, or plain folders where bones cannot turn', () => {
	const script = s => s.group('a', [0, 5, 0], [0, 0, 30], () => { s.box('x', 'm', [2, 0, 0], [2, 2, 2]); s.group('b', [4, 0, 0], [0, 40, 0], () => s.box('y', 'm', [0, 1, 1], [1, 3, 1])); });
	const bones = run(script), flat = run(script, { bones: false });
	near(bones.groups[0].rotation, [0, 0, 30]); near(flat.groups[0].rotation, [0, 0, 0]);
	for (const i of [0, 1]) sameBox(corners(bones, bones.cubes[i]), corners(flat, flat.cubes[i]));
	assert.equal(bones.groups[1].parent, bones.groups[0].key);
});
test('mirror makes an exact reflection, also in nested turned bones', () => {
	const plan = run(s => s.mirror(() => s.group('aile', [3, 2, 0], [10, 20, 30], () => { s.box('os', 'm', [2, 0, 1], [4, 1, 2], { rot: [0, 15, 5] }); s.group('bout', [4, 0, 0], [0, 35, 0], () => s.bar('p', 'm', [0, 0, 0], [2, 1, 3], 0.5)); })), { center: 8 });
	assert.deepEqual(plan.groups.map(g => g.name), ['aile_L', 'bout_L', 'aile_R', 'bout_R'], 'x = 3 is left of the middle, 8');
	for (const i of [0, 1]) {
		const right = corners(plan, plan.cubes[i + 2]).map(([x, y, z]) => [16 - x, y, z].map(n => Math.round(n * 50) / 50)).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
		sameBox(corners(plan, plan.cubes[i]), right);
	}
});
test('left and right are those of the model, which faces north, whichever side was drawn', () => {
	const names = (x, rot = [0, 0, 0]) => run(s => s.turn([0, 0, 0], rot, () => s.mirror(() => s.group('bras', [x, 0, 0], () => s.box('main', 'm', [0, 0, 0], [1, 1, 1]))))).cubes.map(c => [c.name, Math.sign(c.from[0] + c.to[0])]);
	for (const list of [names(4), names(-4), names(4, [0, 180, 0])]) for (const [name, side] of list) assert.equal(name, side > 0 ? 'main_R' : 'main_L');
	const four = run(s => s.mirror(() => s.group('aile', [-5, 0, 0], () => s.mirror(() => s.box('plume', 'm', [2, 0, 0], [1, 1, 1])))));
	assert.deepEqual(four.cubes.map(c => c.name).sort(), ['plume_L_L', 'plume_L_R', 'plume_R_L', 'plume_R_R']);
	for (const cube of four.cubes) assert.equal(cube.name.at(-3), cube.from[0] > 0 ? 'R' : 'L', cube.name);
});
test('a mirrored picture is reflected too, and a turned one follows the box', () => {
	const pixel = (plan, cube, face, x, y) => { const p = plan.pictures[cube.faces[face].picture]; return p.data[0][(y * p.w + x) * 4]; };
	const draw = s => s.pix('o', ['X.', '..'], { X: '#ff0000' }, s.mat('n', '#000000'));
	const flipped = run(s => { draw(s); s.mirror(() => s.box('a', 'n', [3, 0, 0], [2, 2, 2], { faces: { north: 'o' } })); });
	assert.equal(pixel(flipped, flipped.cubes[0], 'north', 0, 0), 255); assert.equal(pixel(flipped, flipped.cubes[1], 'north', 1, 0), 255); assert.equal(pixel(flipped, flipped.cubes[1], 'north', 0, 0), 0);
	const side = run(s => { draw(s); s.mirror(() => s.box('a', 'n', [3, 0, 0], [2, 2, 2], { faces: { east: 'o' } })); });
	assert.deepEqual(side.cubes.map(c => ['east', 'west'].filter(f => c.faces[f].material == 'o').join()), ['east', 'west'], 'the outer side stays the outer side');
	const turned = run(s => { draw(s); s.box('a', 'n', [0, 0, 0], [2, 2, 2], { rot: [0, 90, 0], faces: { north: 'o' } }); });
	const face = ['north', 'south', 'east', 'west', 'up', 'down'].find(f => turned.cubes[0].faces[f].material == 'o');
	assert.equal(face, 'west'); assert.equal(pixel(turned, turned.cubes[0], 'west', 0, 0), 255);
});
test('two faces in one plane are moved apart, and only then', () => {
	const plan = run(s => { s.box('a', 'm', [0, 0, 0], [4, 4, 4]); s.box('b', 'm', [1, 0, 0], [4, 4, 4]); s.box('c', 'm', [20, 0, 0], [4, 4, 4]); });
	assert.equal(plan.cubes[0].inflate, 0); assert.notEqual(plan.cubes[1].inflate, 0); assert.ok(Math.abs(plan.cubes[1].inflate) <= 0.18); assert.equal(plan.cubes[2].inflate, 0);
});
test('parts that touch nothing are reported, except on purpose', () => {
	const base = s => { s.box('a', 'm', [0, 0, 0], [4, 4, 4]); s.box('b', 'm', [0, 4, 0], [2, 2, 2]); };
	assert.match(run(s => { base(s); s.box('perdu', 'm', [0, 20, 0], [1, 1, 1]); }).notes.join(), /perdu/);
	assert.deepEqual(run(s => { base(s); s.box('voulu', 'm', [0, 20, 0], [1, 1, 1], { loose: true }); }).notes, []);
});
test('formats with whole sizes get whole sizes in the same place', () => {
	const [c] = run(s => s.box('a', 'm', [0, 0, 0], [2.4, 3.2, 0.3]), { wholeSizes: true }).cubes;
	assert.ok([0, 1, 2].every(i => Number.isInteger(Math.round((c.to[i] - c.from[i]) * 1e6) / 1e6))); near([(c.from[0] + c.to[0]) / 2, c.from[1], (c.from[2] + c.to[2]) / 2], [0, 0, 0]);
});
test('rings and chains', () => {
	const ring = run(s => s.ring(4, 'y', () => s.box('d', 'm', [5, 0, 0], [1, 1, 1])));
	assert.deepEqual(ring.cubes.map(c => c.origin.map(n => Math.round(n)).join()).sort(), ['-5,1,0', '0,1,-5', '0,1,5', '5,1,0']);
	const chain = run(s => s.chain('c', 'm', [[0, 0, 0], [0, 4, 0], [0, 8, 2]], t => 2 - t));
	assert.equal(chain.cubes.length, 2); assert.deepEqual(chain.notes, []);
});
test('equal boxes share their pictures, the faces of one box do not', () => {
	const plan = run(s => { s.mat('b', '#884422', 'bricks'); for (let i = 0; i < 50; i++) s.box('a', 'b', [i * 9, 0, 0], [4, 4, 4], { loose: true }); });
	assert.equal(plan.pictures.length, 6); assert.equal(new Set(Object.values(plan.cubes[7].faces).map(f => f.picture)).size, 6);
	assert.deepEqual(plan.cubes[0].faces.north.picture, plan.cubes[49].faces.north.picture);
});
test('animations: patterns, functions, keys, and useless tracks left out', () => {
	const plan = run(s => {
		for (const n of ['patte_a', 'patte_b', 'tete']) s.group(n, [0, 0, 0], () => s.box(n, 'm', [0, 0, 0], [1, 1, 1]));
		s.anim('marche', 2, k => { k.rot('patte_*', (t, i) => [s.sin(t * s.TAU + i * s.PI) * 20, 0, 0]); k.pos('tete', { 0: [0, 0, 0], 0.5: [0, 1, 0], 1: [0, 0, 0] }); k.rot('tete', { 0: [0, 0, 0], 1: [0, 0, 0] }); });
	});
	const [a] = plan.animations;
	assert.deepEqual([a.name, a.length, a.loop, a.tracks.length], ['marche', 2, 'loop', 3]);
	near(a.tracks[0].keys.at(-1)[1], a.tracks[0].keys[0][1], 'the loop closes'); near(a.tracks[2].keys.map(k => k[0]), [0, 1, 2]);
	near(a.tracks[0].keys[4][1], a.tracks[1].keys[4][1].map(n => -n), 'opposite legs');
});
test('mistakes are explained', () => {
	const fails = [
		[s => s.box('a', 'x', [0, 0, 0], [1, 1, 1]), /no material "x"/], [s => s.box('a', 'm', [0, 0], [1, 1, 1]), /position/], [s => s.box('a', 'm', [0, 0, 0], [1, -1, 1]), /0 or more/], [s => s.box('', 'm', [0, 0, 0], [1, 1, 1]), /name/],
		[s => s.box('a', 'm', [0, 0, 0], [1, 1, 1], { faces: { front: 'm' } }), /no face "front"/], [s => s.mat('q', '#fff', 'velours'), /no kind/], [s => s.bar('b', 'm', [0, 0, 0], [0, 0, 0], 1), /same point/], [s => s.into('x', () => {}), /nothing/],
		[s => s.anim('a', 1, k => k.rot('x', { 0: [0, 0, 0] })), /no group/], [s => s.detail(50), /0.5 to 8/], [s => { for (;;) s.box('a', 'm', [0, 0, 0], [1, 1, 1]); }, /Too many boxes/],
		[s => { s.detail(8); s.box('a', 'm', [0, 0, 0], [200, 1, 200]); }, /too big for its detail/], [s => s.aura('f', '#f00'), /no shape in this group/],
	];
	for (const [fn, message] of fails) assert.throws(() => run(fn), message);
	assert.throws(() => run(s => s.anim('a', 1, () => {}), { canAnimate: false }), /no animations/);
});
test('an aura surrounds the outline of its group', () => {
	const plan = run(s => { s.box('a', 'm', [0, 0, 0], [4, 10, 2]); s.aura('feu', '#ff8800', { grow: 2, up: 5 }); }, { canAnimateTextures: true });
	const halo = plan.cubes[1], picture = plan.pictures[halo.faces.north.picture];
	assert.ok(halo.from[0] <= -4 && halo.to[0] >= 4 && halo.from[1] <= -2 && halo.to[1] >= 15); assert.ok(picture.frames > 1); assert.notDeepEqual(picture.data[0], picture.data[3]);
});
test('a group made earlier in the script takes more parts, exactly like one of the project', () => {
	const LIMB = s => s.group('corps', [0, 10, 0], [10, 20, 0], () => { s.box('c', 'm', [0, 0, 0], [4, 4, 4]); s.mirror(() => s.group('main', [2.5, 1, 0], [0, 0, 30], () => s.box('p', 'm', [0, 0, 0], [2, 2, 2]))); });
	const first = run(LIMB), whole = run(s => { LIMB(s); s.into('main_R', () => s.group('outil', [0, 1, 0], [40, 0, 0], () => s.box('manche', 'm', [0, 0, 0], [1, 8, 1]))); s.into('main_L', () => s.box('griffe', 'm', [1, 0, 0], [3, 1, 1])); });
	assert.equal(whole.groups.find(g => g.name == 'outil').parent, whole.groups.find(g => g.name == 'main_R').key);
	// The same thing in a second script, on the project the first one left
	const nodes = first.groups.map(g => ({ id: 'id_' + g.key, name: g.name, group: true, parent: g.parent && 'id_' + g.parent, origin: g.origin, rotation: g.rotation }));
	const later = run(s => { s.into('main_R', () => s.group('outil', [0, 1, 0], [40, 0, 0], () => s.box('manche', 'm', [0, 0, 0], [1, 8, 1]))); s.into('main_L', () => s.box('griffe', 'm', [1, 0, 0], [3, 1, 1])); }, { nodes });
	for (const name of ['manche', 'griffe']) { const [a, b] = [whole, later].map(plan => plan.cubes.find(c => c.name == name)); near(a.from, b.from, name); near(a.to, b.to, name); near(a.rotation, b.rotation, name); }
	near(whole.groups.find(g => g.name == 'outil').origin, later.groups.find(g => g.name == 'outil').origin);
	assert.deepEqual([whole.notes, later.cubes.length], [[], 2], 'what goes into a group is seen where it is');
});
test('into works inside mirror: each side gets its half', () => {
	const make = nodes => run(s => {
		if (!nodes) s.mirror(() => s.group('main', [5, 1, 0], () => s.box('p', 'm', [0, 0, 0], [2, 2, 2])));
		s.mirror(() => s.into('main', () => s.box('pouce', 'm', [1.5, 0, 0], [2, 1, 1])));
	}, { nodes });
	const both = (plan, x) => { const [r, l] = ['pouce_R', 'pouce_L'].map(name => plan.cubes.find(c => c.name == name)); near(r.from, [x + 0.5, 1, -0.5]); near(l.to, [-x - 0.5, 2, 0.5]); return [r.parent, l.parent]; };
	const plan = make(); assert.deepEqual(both(plan, 5), ['main_R', 'main_L'].map(name => plan.groups.find(g => g.name == name).key));
	assert.deepEqual(both(make([['main_R', 5], ['main_L', -5]].map(([name, x]) => ({ id: 'id_' + name, name, group: true, parent: null, origin: [x, 1, 0], rotation: [0, 0, 0] }))), 5), ['id_main_R', 'id_main_L']);
});
test('parts of the same script can be repainted and removed', () => {
	const plan = run(s => {
		s.mat('n', '#102030'); s.group('g', [0, 0, 0], () => { s.box('a', 'm', [0, 0, 0], [2, 2, 2]); s.box('b', 'm', [0, 2, 0], [2, 2, 2]); s.group('h', [0, 4, 0], () => s.box('c', 'm', [0, 0, 0], [2, 2, 2])); });
		s.repaint('b', 'n'); s.repaint('a', 'n', ['north']); s.remove('h');
	});
	assert.deepEqual([plan.cubes.map(c => c.name), plan.groups.map(g => g.name)], [['a', 'b'], ['g']]);
	const [a, b] = plan.cubes; assert.equal(b.material, 'n'); assert.equal(b.faces.up.material, 'n'); assert.deepEqual([a.material, a.faces.north.material, a.faces.south.material], ['m', 'n', 'm']);
	assert.throws(() => run(s => { s.group('g', [0, 0, 0], () => s.box('a', 'm', [0, 0, 0], [1, 1, 1])); s.remove('g'); s.into('g', () => {}); }), /nothing .* called "g"/);
});
test('an aura may be asked for before its shape, and around parts of the project', () => {
	const size = (fn, context) => { const c = run(fn, context).cubes.find(c => c.name == 'feu'); return [c.from, c.to]; };
	const after = size(s => s.group('g', [0, 0, 0], () => { s.box('a', 'm', [0, 0, 0], [6, 10, 2]); s.aura('feu', '#ff8800'); }));
	const first = size(s => s.group('g', [0, 0, 0], () => { s.aura('feu', '#ff8800'); s.box('a', 'm', [0, 0, 0], [6, 10, 2]); }));
	const existing = size(s => s.into('g', () => s.aura('feu', '#ff8800')), { nodes: [{ id: 'id_g', name: 'g', group: true, parent: null, origin: [0, 0, 0], rotation: [0, 0, 0] }, { id: 'id_a', name: 'a', parent: 'id_g', from: [-3, 0, -1], to: [3, 10, 1], world: { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], at: [0, 5, 0], half: [3, 5, 1] } }] });
	for (const other of [first, existing]) { near(other[0], after[0]); near(other[1], after[1]); }
	assert.throws(() => run(s => s.group('g', [0, 0, 0], () => s.aura('feu', '#ff8800'))), /aura/);
});
