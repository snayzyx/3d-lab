import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });

const run = (name, input, target = null) => page.evaluate(async ([name, input, target]) => {
	Lab.AiEdit.start('Claude');
	try { const r = await Lab.runTool(name, input, target); return { error: !!r.isError, text: r.content[0].text, ids: r.isError ? null : JSON.parse(r.content[0].text).ids }; } finally { Lab.AiEdit.end(); }
}, [name, input, target]);
/** Colour really displayed on each face, read from the 3D geometry UVs and the texture pixels. */
const shown = name => page.evaluate(name => {
	const cube = Cube.all.find(c => c.name == name), uv = cube.mesh.geometry.attributes.uv, out = {};
	['east', 'west', 'up', 'down', 'south', 'north'].forEach((face, i) => {
		const tex = cube.faces[face].getTexture();
		if (!tex) return out[face] = null;
		let u = 0, v = 0; for (let k = 0; k < 4; k++) { u += uv.getX(i * 4 + k) / 4; v += uv.getY(i * 4 + k) / 4; }
		const p = tex.ctx.getImageData(Math.floor(u * tex.canvas.width), Math.floor((1 - v) * tex.canvas.height), 1, 1).data;
		out[face] = '#' + [...p].slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('');
	});
	return out;
}, name);
const all = color => ({ east: color, west: color, up: color, down: color, south: color, north: color });

for (const format of ['java_block', 'modded_entity', 'bedrock', 'free']) {
	test(`${format}: every part shows its own colours`, async () => {
		await newProject(page, format);
		const cubes = Array.from({ length: 60 }, (_, i) => ({ key: 'k' + i, name: 'c' + i, from: [0, i % 16, 0], to: [1 + i % 7, i % 16 + 1 + i % 3, 1 + i % 5], color: '#' + (0x102030 + i * 0x030507).toString(16).padStart(6, '0') }));
		cubes.push({ key: 'die', name: 'die', from: [0, 0, 0], to: [2, 2, 2], color: '#ffffff', faces: { up: '#ff0000', north: '#0000ff' } });
		const made = await run('create', { cubes });
		assert.equal(made.error, false, made.text);
		for (const i of [0, 13, 59]) assert.deepEqual(await shown('c' + i), all(cubes[i].color), 'c' + i);
		assert.deepEqual(await shown('die'), { ...all('#ffffff'), up: '#ff0000', north: '#0000ff' });
		const one = await run('set_color', { items: [{ id: made.ids.die, faces: { down: '#00ff00' } }] });
		assert.equal(one.error, false, one.text);
		assert.deepEqual(await shown('die'), { ...all('#ffffff'), up: '#ff0000', north: '#0000ff', down: '#00ff00' });
		// growing a part must not make it show its neighbours' pixels
		await run('update', { items: [{ id: made.ids.k13, to: [12, 15, 12] }] });
		assert.deepEqual(await shown('c13'), all(cubes[13].color));
		for (const i of [12, 14]) assert.deepEqual(await shown('c' + i), all(cubes[i].color));
		assert.equal(await page.evaluate(() => Texture.all.length), 1);
	});
	test(`${format}: recolouring a copy leaves the original alone`, async () => {
		await newProject(page, format);
		const { ids } = await run('create', { cubes: [{ key: 'a', name: 'a', from: [0, 0, 0], to: [2, 2, 2], color: '#112233' }] });
		const copy = await run('duplicate', { ids: [ids.a], offset: [4, 0, 0], name: 'b' });
		await run('set_color', { items: [{ id: copy.ids[ids.a], faces: { up: '#ff0000' } }] });
		assert.deepEqual(await shown('a'), all('#112233'));
		assert.deepEqual(await shown('b'), { ...all('#112233'), up: '#ff0000' });
	});
}

test('a Java export has no missing texture', async () => {
	await newProject(page, 'java_block', '26.3');
	await run('create', { cubes: [{ name: 'a', from: [0, 0, 0], to: [2, 2, 2], color: '#112233' }, { name: 'plain', from: [4, 0, 0], to: [6, 2, 2] }] });
	const json = await page.evaluate(() => Codecs.java_block.compile());
	assert.doesNotMatch(json, /#missing/);
	assert.match(json, /"textures"/);
});

for (const format of ['modded_entity', 'java_block']) {
	test(`${format}: a hand painted texture keeps every pixel and its parts`, async () => {
		await newProject(page, format);
		await page.evaluate(async () => {
			const canvas = document.createElement('canvas'); canvas.width = canvas.height = 16;
			const ctx = canvas.getContext('2d'); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { ctx.fillStyle = `rgb(${x * 16},${y * 16},77)`; ctx.fillRect(x, y, 1, 1); }
			const tex = new Texture({ name: 'main.png' }).fromDataURL(canvas.toDataURL()).add(false);
			await new Promise(r => setTimeout(r, 150));
			Project.texture_width = Project.texture_height = 16;
			const cube = new Cube({ name: 'hand', from: [0, 0, 0], to: [2, 2, 2] }).init(); cube.applyTexture(tex, true); Canvas.updateAll();
		});
		const before = await shown('hand');
		const made = await run('create', { cubes: [{ name: 'new', from: [4, 0, 0], to: [9, 5, 5], color: '#abcdef' }] });
		assert.equal(made.error, false, made.text);
		assert.deepEqual(await shown('hand'), before);
		assert.deepEqual(await shown('new'), all('#abcdef'));
		const kept = await page.evaluate(() => { const d = Texture.all[0].ctx.getImageData(0, 0, 16, 16).data; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (d[(y * 16 + x) * 4] != x * 16 || d[(y * 16 + x) * 4 + 1] != y * 16) return false; return true; });
		assert.equal(kept, true);
		await page.evaluate(() => Undo.undo());
		await page.waitForTimeout(150);
		assert.deepEqual(await page.evaluate(() => [Texture.all[0].width, Project.texture_width, Texture.all.length]), [16, 16, 1]);
		assert.deepEqual(await shown('hand'), before);
	});
}

test('a texture with layers keeps them, colours go to their own layer', async () => {
	await newProject(page, 'bedrock');
	await page.evaluate(async () => {
		const canvas = document.createElement('canvas'); canvas.width = canvas.height = 16;
		const ctx = canvas.getContext('2d'); ctx.fillStyle = '#336699'; ctx.fillRect(0, 0, 16, 16);
		const tex = new Texture({ name: 'main.png' }).fromDataURL(canvas.toDataURL()).add(false);
		await new Promise(r => setTimeout(r, 150));
		Project.texture_width = Project.texture_height = 16;
		tex.activateLayers(false);
		new Cube({ name: 'hand', from: [0, 0, 0], to: [2, 2, 2] }).init(); Canvas.updateAll();
	});
	const made = await run('create', { cubes: [{ name: 'new', from: [4, 0, 0], to: [6, 2, 2], color: '#abcdef' }] });
	assert.equal(made.error, false, made.text);
	assert.deepEqual(await shown('hand'), all('#336699'));
	assert.deepEqual(await shown('new'), all('#abcdef'));
	assert.equal(await page.evaluate(() => Texture.all[0].layers.length), 2);
});

test('300 parts in one texture stay fast', async () => {
	await newProject(page, 'java_block', '26.3');
	const cubes = Array.from({ length: 300 }, (_, i) => ({ name: 'c' + i, from: [i % 16, 0, 0], to: [i % 16 + 4, 6, 5], color: '#445566' }));
	const start = Date.now();
	const made = await run('create', { cubes });
	assert.equal(made.error, false, made.text);
	assert.ok(Date.now() - start < 5000, `${Date.now() - start} ms`);
});
