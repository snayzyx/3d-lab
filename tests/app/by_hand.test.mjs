/** The user and Claude work on the same model: what the user made or changed by hand stays theirs. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject, runTool, snapshot } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });
const build = async (script, target) => { const r = await runTool(page, 'build', { script }, target); assert.equal(r.error, false, r.text); return r.data; };
/** Everything about the parts with these names, with the pixels each face shows */
const look = (...names) => page.evaluate(names => Cube.all.filter(c => names.includes(c.name)).map(c => ({
	name: c.name, from: c.from.slice(), to: c.to.slice(), rotation: c.rotation.slice(), origin: c.origin.slice(), inflate: c.inflate, parent: c.parent.name ?? 'root',
	faces: Object.fromEntries(Object.keys(c.faces).map(face => {
		const tex = c.faces[face].getTexture(); if (!tex) return [face, null];
		const i = ['east', 'west', 'up', 'down', 'south', 'north'].indexOf(face), uv = c.mesh.geometry.attributes.uv, us = [0, 1, 2, 3].map(k => uv.getX(i * 4 + k) * tex.canvas.width), vs = [0, 1, 2, 3].map(k => (1 - uv.getY(i * 4 + k)) * tex.canvas.height);
		const x = Math.round(Math.min(...us)), y = Math.round(Math.min(...vs)), w = Math.max(1, Math.round(Math.max(...us)) - x), h = Math.max(1, Math.round(Math.max(...vs)) - y);
		return [face, [w, h, [...tex.ctx.getImageData(x, y, w, h).data].join()]];
	})),
})), names);
/** A base as a person makes it: with the editor's own buttons, without Claude */
const base = (textured, box_uv) => page.evaluate(async ([textured, box_uv]) => {
	BarItems.add_group.click(); Group.first_selected.name = 'Mon corps';
	BarItems.add_cube.click(); const a = Cube.all.at(-1); Undo.initEdit({ elements: [a] }); a.extend({ name: 'ventre', from: [-4, 0, -3], to: [4, 7, 3] }); if (box_uv !== null) a.setUVMode(box_uv); Canvas.updateAll(); Undo.finishEdit('x');
	BarItems.add_cube.click(); const b = Cube.all.at(-1); Undo.initEdit({ elements: [b] }); b.extend({ name: 'tete', from: [-3, 7, -3], to: [3, 12, 3], rotation: [0, 10, 0], origin: [0, 7, 0] }); if (box_uv !== null) b.setUVMode(box_uv); Canvas.updateAll(); Undo.finishEdit('x');
	if (!textured) return;
	const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64; const ctx = canvas.getContext('2d');
	for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { ctx.fillStyle = `rgb(${x * 4},${y * 4},90)`; ctx.fillRect(x, y, 1, 1); }
	Undo.initEdit({ textures: [], elements: Cube.all, uv_only: true, uv_mode: true });
	const tex = new Texture({ name: 'ma texture.png' }).fromDataURL(canvas.toDataURL()).add(false); await new Promise(r => setTimeout(r, 150));
	Project.texture_width = Project.texture_height = 64;
	for (const cube of Cube.all) { cube.applyTexture(tex, true); cube.setUVMode(cube.box_uv); if (!cube.box_uv) { cube.autouv = 1; cube.mapAutoUV(); } } Canvas.updateAll(); Undo.finishEdit('x', { textures: [tex], elements: Cube.all });
}, [textured, box_uv]);

const same = (now, before, format, textured) => {
	if (textured || format == 'free') return assert.deepEqual(now, before);
	// One texture for the whole model: the parts keep the colour they had in the view instead of turning invisible
	const shape = list => list.map(c => ({ ...c, faces: 0 }));
	assert.deepEqual(shape(now), shape(before));
	for (const cube of now) for (const [, , data] of Object.values(cube.faces)) { const px = data.match(/\d+,\d+,\d+,\d+/g); assert.equal(new Set(px).size, 1); assert.match(px[0], /,255$/); }
};
for (const [format, textured, box_uv] of [['free', false, null], ['modded_entity', false, null], ['free', true, false], ['free', true, true], ['java_block', true, null], ['bedrock', false, null], ['bedrock', true, null], ['modded_entity', true, null]]) {
	test(`${format}, ${textured ? 'own texture' : 'no texture'}${box_uv ? ', box UV' : ''}: Claude adds to a hand-made base without touching it`, async () => {
		await newProject(page, format, format == 'java_block' ? '26.3' : undefined);
		await base(textured, box_uv);
		const before = await look('ventre', 'tete'), whole = await snapshot(page);
		assert.equal(before.length, 2);
		const { text } = await runTool(page, 'get_project', {});
		assert.match(text, /"ventre" cube .*(painted|no texture)/); assert.match(text, /Mon.?corps/i);
		const measured = await page.evaluate(() => Texture.all.length ? Texture.all[0].width / Texture.all[0].getUVWidth() : null);
		assert.equal(text.match(/Pixels per unit so far: (\S+)/)?.[1], textured ? String(measured) : undefined);
		const body = await page.evaluate(() => Group.all[0].uuid);
		await build(`mat('fer','#8899aa','metal');into('${body}',()=>{box('casque','fer',[0,13,0],[8,3,8]);mirror(()=>box('corne','fer',[3,16,0],[1,3,1]))})`);
		same(await look('ventre', 'tete'), before, format, textured);
		assert.deepEqual((await look('casque')).map(c => c.parent), [before[0].parent]);
		await page.evaluate(() => Undo.undo()); await page.waitForTimeout(120);
		const end = await snapshot(page);
		assert.deepEqual(end.elements, whole.elements); assert.deepEqual(end.textures.map(t => [t.width, t.height]), whole.textures.map(t => [t.width, t.height]));
		assert.deepEqual(await look('ventre', 'tete'), before);
	});
	test(`${format}, ${textured ? 'own texture' : 'no texture'}${box_uv ? ', box UV' : ''}: repainting one part of the base leaves the other`, async () => {
		const before = await look('ventre', 'tete');
		const head = await page.evaluate(() => Cube.all.find(c => c.name == 'tete').uuid);
		await build(`repaint('${head}',mat('rouge','#cc2211'))`);
		const after = await look('ventre', 'tete');
		same([after[0]], [before[0]], format, textured);
		assert.match(after[1].faces.north[2], /^204,34,17,255/);
		assert.deepEqual({ ...after[1], faces: 0 }, { ...before[1], faces: 0 }, 'its shape does not move');
	});
}
test('hand changes on a model by Claude survive its next message', async () => {
	await newProject(page, 'bedrock');
	await build(`detail(2);mat('bois','#8a5a2b','planks');mat('or','#e0b030','metal');group('coffre',[0,0,0],()=>{box('caisse','bois',[0,0,0],[14,8,10]);box('couvercle','bois',[0,8,0],[14,4,10]);box('serrure','or',[0,6,-5],[2,3,1])})`);
	await page.evaluate(() => {
		const box = Cube.all.find(c => c.name == 'serrure'), lid = Cube.all.find(c => c.name == 'couvercle'), tex = Texture.all[0];
		Undo.initEdit({ elements: [box] }); box.from[1] += 1; box.to[1] += 1; box.name = 'ma serrure'; Canvas.updateAll(); Undo.finishEdit('déplacé');
		Undo.initEdit({ textures: [tex], bitmap: true }); const [x, y] = lid.faces.north.uv; const s = tex.width / tex.getUVWidth(); tex.ctx.fillStyle = '#ff00ff'; tex.ctx.fillRect(Math.round(x * s) + 3, Math.round(y * s) + 3, 2, 2); tex.updateChangesAfterEdit(); Undo.finishEdit('peint');
	});
	const before = await look('caisse', 'couvercle', 'ma serrure');
	assert.match(before.find(c => c.name == 'couvercle').faces.north[2], /255,0,255,255/);
	await build(`into('coffre',()=>ring(4,'y',i=>box('pied','or',[5,-1,0],[2,1,2])))`);
	assert.deepEqual(await look('caisse', 'couvercle', 'ma serrure'), before);
	assert.match((await runTool(page, 'get_project', {})).text, /"ma serrure"/);
});
test('resizing redraws a material, but never a face painted by hand', async () => {
	const lid = await page.evaluate(() => Cube.all.find(c => c.name == 'couvercle').uuid);
	const [before] = await look('couvercle');
	const r = await runTool(page, 'update', { items: [{ id: lid, to: [7, 14, 5] }] });
	assert.equal(r.error, false, r.text);
	const [now] = await look('couvercle');
	assert.match(now.faces.south[2], /^\d/); assert.deepEqual(now.faces.south.slice(0, 2), [28, 12], 'redrawn at the new size');
	assert.deepEqual(now.faces.north, before.faces.north, 'the painted face keeps its pixels');
});
test('a locked part is never touched, even through its group', async () => {
	await page.evaluate(() => { Cube.all.find(c => c.name == 'caisse').locked = true; });
	const start = await snapshot(page);
	for (const script of [`remove('coffre')`, `repaint('caisse',mat('x','#000'))`, `repaint('coffre',mat('x','#000'))`]) {
		const r = await runTool(page, 'build', { script });
		assert.equal(r.error, true, script); assert.match(r.text, /locked/); assert.deepEqual(await snapshot(page), start);
	}
});
