/** What an edit by Claude must leave alone: movement, sounds, painted faces, settings. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject, runTool } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });
const build = (script, target) => runTool(page, 'build', { script: `mat('m','#888');${script}` }, target);
const ok = async (script, target) => { const r = await build(script, target); assert.equal(r.error, false, r.text); return r.data; };
const keys = () => page.evaluate(() => Object.fromEntries(Animation.all.map(a => [a.name, Object.fromEntries(Object.entries(a.animators).filter(([, b]) => b.keyframes.length).map(([id, b]) => [id == 'effects' ? id : OutlinerNode.uuids[id]?.name ?? 'lost', b.keyframes.map(k => [k.channel, k.time, k.data_points[0].x ?? k.data_points[0].effect])]))])));
const LEGS = "for(const n of ['patte_R','patte_L'])group(n,[n=='patte_R'?3:-3,4,0],()=>box(n+'_os','m',[0,-4,0],[2,4,2]));";
const WALK = "anim('marche',1,k=>{k.rot('patte_R',{0:[0,0,0],.5:[20,0,0],1:[0,0,0]});k.rot('patte_L',{0:[0,0,0],.5:[-20,0,0],1:[0,0,0]})});";

test('a group made again under the same name keeps its movement, in one script or in two calls', async () => {
	await newProject(page, 'free'); await ok(LEGS + WALK);
	const before = await keys();
	const made = await ok("remove('patte_R');group('patte_R',[3,4,0],()=>box('neuve','m',[0,-4,0],[3,4,3]))");
	assert.equal(made.check, undefined);
	assert.deepEqual(await keys(), before);
	const id = await page.evaluate(() => Group.all.find(g => g.name == 'patte_L').uuid);
	assert.equal((await runTool(page, 'delete', { ids: [id] })).error, false);
	assert.equal((await keys()).marche.patte_L, undefined);
	await page.evaluate(() => Undo.undo()); assert.deepEqual(await keys(), before);
	await page.evaluate(async id => { Lab.AiEdit.start('x'); await Lab.runTool('delete', { ids: [id] }, null); await Lab.runTool('build', { script: "mat('m','#888');group('patte_L',[-3,4,0],()=>box('autre','m',[0,-4,0],[3,4,3]))" }, null); Lab.AiEdit.end(); }, id);
	assert.deepEqual(await keys(), before);
	await page.evaluate(() => Undo.undo()); assert.deepEqual(await keys(), before);
});
test('movement lost for good is said', async () => {
	await newProject(page, 'free'); await ok(LEGS + WALK);
	assert.match((await ok("remove('patte_R')")).check, /patte_R.*marche/);
	const id = await page.evaluate(() => Group.all[0].uuid);
	assert.match((await runTool(page, 'delete', { ids: [id] })).text, /patte_L.*marche/);
});
test('an animation made by hand keeps its sounds, marks and settings when its movement changes', async () => {
	await newProject(page, 'free'); await ok(LEGS + WALK);
	const id = await page.evaluate(() => {
		const a = Animation.all[0]; a.blend_weight = '0.5'; a.markers.push(new TimelineMarker({ time: 0.5, color: 1 }));
		a.extend({ animators: { effects: { name: 'effects', type: 'effect', keyframes: [{ channel: 'sound', time: 0.5, data_points: [{ effect: 'pas', file: '' }] }] } } });
		return a.uuid;
	});
	const read = await runTool(page, 'get_elements', { animation: 'marche' });
	assert.match(read.text, /patte_R/); assert.match(read.text, /20/); assert.match(read.text, /pas/);
	const some = await ok("anim('marche',2,k=>k.rot('patte_R',{0:[0,0,0],.5:[45,0,0],1:[0,0,0]}))");
	assert.match(some.check, /marche.*patte_L/);
	const now = await page.evaluate(() => { const a = Animation.all[0]; return [Animation.all.length, a.uuid, a.length, a.blend_weight, a.markers.length]; });
	assert.deepEqual(now, [1, id, 2, '0.5', 1]);
	assert.deepEqual((await keys()).marche.effects, [['sound', 0.5, 'pas']]); assert.equal((await keys()).marche.patte_L, undefined);
	await page.evaluate(() => Undo.undo());
	assert.ok((await keys()).marche.patte_L); assert.equal(await page.evaluate(() => Animation.all[0].length), 1);
	assert.equal((await ok("anim('marche',1,k=>{k.keep();k.rot('patte_R',{0:[0,0,0],.5:[45,0,0],1:[0,0,0]})})")).check, undefined);
	assert.equal((await keys()).marche.patte_L.length, 3); assert.equal((await keys()).marche.patte_R[1][2], '45');
});
test('an animation can be made faster without rebuilding it', async () => {
	await newProject(page, 'free'); await ok(LEGS + WALK);
	await ok("retime('marche',.5)");
	assert.equal(await page.evaluate(() => Animation.all[0].length), 0.5);
	assert.deepEqual((await keys()).marche.patte_R.map(k => k[1]), [0, 0.25, 0.5]);
	await page.evaluate(() => Undo.undo());
	assert.deepEqual((await keys()).marche.patte_R.map(k => k[1]), [0, 0.5, 1]);
	assert.match((await build("retime('nage',1)")).text, /marche/);
});
test('replacing a whole animated model in one script', async () => {
	await newProject(page, 'free'); await ok(`group('robot',[0,0,0],()=>{${LEGS}});` + WALK);
	const made = await ok(`remove('robot');group('robot',[0,0,0],()=>{${LEGS}});anim('marche',1,k=>k.rot('patte_*',(t,i)=>[i*10+sin(t*TAU)*5,0,0]))`);
	assert.equal(made.total, 2); assert.doesNotMatch(made.check, /went away|no longer/);
	assert.deepEqual((await keys()).marche.patte_R[0], ['rotation', 0, '0']); assert.deepEqual((await keys()).marche.patte_L[0], ['rotation', 0, '10']);
});
test('undo also takes back materials and pixels per unit; so does a build that fails', async () => {
	await newProject(page, 'free'); await ok("box('a','m',[0,0,0],[2,2,2])");
	const state = () => page.evaluate(() => [Object.keys(Project.lab_materials).sort(), Project.lab_detail]);
	const before = await state();
	await ok("detail(4);mat('or','#fc0','metal');box('b','or',[4,0,0],[2,2,2])");
	assert.deepEqual(await state(), [['m', 'or'], 4]);
	await page.evaluate(() => Undo.undo()); assert.deepEqual(await state(), before);
	await page.evaluate(() => Undo.redo()); assert.deepEqual(await state(), [['m', 'or'], 4]);
	await newProject(page, 'java_block');
	assert.equal((await build("detail(4);box('b','m',[8,0,8],[2,2,2]);display('chapeau')")).error, true);
	assert.deepEqual(await page.evaluate(() => [Object.keys(Project.lab_materials ?? {}), Project.lab_detail || 0]), [[], 0]);
});
/** Six flat colours, one per face, in the box layout: what each face shows after a change tells whether it kept its picture */
const COLORS = { north: '#ff0000', south: '#00ff00', east: '#0000ff', west: '#ffff00', up: '#ff00ff', down: '#00ffff' };
const shown = () => page.evaluate(() => {
	const cube = Cube.all[0], [w, h, d] = [0, 1, 2].map(i => Math.floor(cube.to[i] - cube.from[i])), [u, v] = cube.uv_offset;
	const at = { east: [0, d, d, h], north: [d, d, w, h], west: [d + w, d, d, h], south: [2 * d + w, d, w, h], up: [d, 0, w, d], down: [d + w, 0, w, d] };
	const out = {};
	for (const face in at) { const t = cube.faces[face].getTexture(), k = t.width / Project.texture_width, [x, y, a, b] = at[face]; const { data } = t.ctx.getImageData((u + x) * k, (v + y) * k, a * k, b * k); out[face] = [...new Set(Array.from({ length: data.length / 4 }, (_, i) => '#' + [0, 1, 2].map(c => data[i * 4 + c].toString(16).padStart(2, '0')).join('')))].join(); }
	return out;
});
test('a part painted by hand keeps each face when it is resized, in box layout too', async () => {
	await newProject(page, 'modded_entity');
	const id = await page.evaluate(COLORS => {
		Project.texture_width = Project.texture_height = 64;
		const cube = new Cube({ name: 'tete', from: [-4, 0, -2], to: [4, 8, 2], box_uv: true, uv_offset: [0, 0] }).init();
		const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64; const c = canvas.getContext('2d');
		for (const [f, x, y, w, h] of [['east', 0, 4, 4, 8], ['north', 4, 4, 8, 8], ['west', 12, 4, 4, 8], ['south', 16, 4, 8, 8], ['up', 4, 0, 8, 4], ['down', 12, 0, 8, 4]]) { c.fillStyle = COLORS[f]; c.fillRect(x, y, w, h); }
		const t = new Texture({ name: 'peau' }).fromDataURL(canvas.toDataURL()).add(false); window.hand = t; for (const f in cube.faces) cube.faces[f].texture = t.uuid;
		return cube.uuid;
	}, COLORS);
	await page.waitForFunction(() => window.hand.width == 64); await page.waitForTimeout(100);
	assert.deepEqual(await shown(), COLORS);
	const r = await runTool(page, 'update', { items: [{ id, from: [-5, 0, -3], to: [5, 9, 3] }] }); assert.equal(r.error, false, r.text);
	assert.deepEqual(await shown(), COLORS);
});
test('a mirrored copy mirrors its picture', async () => {
	await newProject(page, 'free'); await ok("mat('rouge','#ff0000');mat('bleu','#0000ff');box('bras','m',[6,0,0],[4,8,4],{faces:{east:'rouge',west:'bleu'}})");
	const id = await page.evaluate(() => Cube.all[0].uuid);
	assert.equal((await runTool(page, 'duplicate', { ids: [id], mirror: 'x' })).error, false);
	const now = await page.evaluate(() => Cube.all.map(c => [c.from[0], c.to[0], JSON.stringify(c.faces.east.uv), JSON.stringify(c.faces.west.uv), c.lab_material]));
	const flip = uv => { const [a, b, c, d] = JSON.parse(uv); return JSON.stringify([c, b, a, d]); };
	assert.deepEqual(now[1], [-8, -4, flip(now[0][3]), flip(now[0][2]), 'm|east:bleu,west:rouge']);
	await page.evaluate(() => Undo.undo());
	assert.equal((await runTool(page, 'duplicate', { ids: [id], mirror: 'x', offset: [0, 3, 0] })).error, false);
	assert.deepEqual(await page.evaluate(() => [Cube.all[1].from, Cube.all[1].name].flat()), [-8, 3, -2, 'bras']);
});
test('how an item is held does not change when only a part is selected', async () => {
	await newProject(page, 'java_block'); await ok("box('lame','m',[8,0,8],[2,9,2])");
	const target = { nodes: [await page.evaluate(() => Cube.all[0].uuid)], faces: {} };
	const r = await build("display('tool')", target);
	assert.equal(r.error, true); assert.match(r.text, /selected/);
	assert.deepEqual(await page.evaluate(() => Object.keys(Project.display_settings)), []);
});
test('one bad material never blocks the others', async () => {
	await newProject(page, 'free');
	await ok("const C='#ff0000';const P={oeil(p){p.rect(0,0,p.w,p.h,'#00ff00')}};paint('fixe',p=>p.rect(0,0,p.w,p.h,C));paint('oeil',P.oeil);box('a','fixe',[0,0,0],[2,2,2]);box('b','oeil',[4,0,0],[2,2,2])");
	assert.deepEqual(await page.evaluate(() => Object.keys(Project.lab_materials).sort()), ['m', 'oeil'], 'what depends on the rest of its script cannot be used again, so it is not offered');
	await page.evaluate(() => Lab.resetSandbox(Project.uuid));
	await ok("box('c','oeil',[8,0,0],[2,2,2])");
	const id = await page.evaluate(() => Cube.all[0].uuid);
	assert.equal((await runTool(page, 'update', { items: [{ id, scale: [2, 1, 1] }] })).error, false);
	await page.evaluate(() => { Project.lab_materials = { boucle: { fn: '()=>{for(;;);}' }, cassé: { fn: 'p=>{' }, ...Project.lab_materials }; });
	await ok("box('d','m',[12,0,0],[2,2,2])");
	assert.match((await build("box('e','cassé',[12,4,0],[2,2,2])")).text, /cassé/);
	const kept = await page.evaluate(() => { const model = Codecs.project.compile({ raw: true }); model.lab_materials = { vide: null, texte: 'x', bon: { color: '#fff', kind: 'plain' } }; Codecs.project.load(model, { path: '' }); return Object.keys(Project.lab_materials); });
	assert.deepEqual(kept, ['bon']);
});
