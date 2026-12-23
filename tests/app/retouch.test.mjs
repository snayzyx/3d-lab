/** Precise retouches: some pixels of a texture, aimed at on the model. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject, runTool, fakeClaude, script } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(fakeClaude()); page = lab.page; });
after(async () => { await lab.close(); assert.deepEqual(lab.errors, []); });

const until = (condition, arg) => page.waitForFunction(condition, arg, { timeout: 8000, polling: 20 });
/** One texture with a colour of its own for every pixel, on a cube whose north and south show the same 16 x 16, and its top 8 x 8 beside it */
const block = (format = 'free') => page.evaluate(async format => {
	window.newProject(Formats[format]); Project.name = 'essai';
	const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32; const ctx = canvas.getContext('2d');
	for (let x = 0; x < 32; x++) for (let y = 0; y < 32; y++) { ctx.fillStyle = `rgb(${x * 8},${y * 8},90)`; ctx.fillRect(x, y, 1, 1); }
	const tex = new Texture({ name: 'peau.png' }).fromDataURL(canvas.toDataURL()).add(false); await new Promise(r => setTimeout(r, 60)); Project.texture_width = Project.texture_height = 32;
	tex.uv_width = tex.uv_height = 32; tex.select();
	const cube = new Cube({ name: 'caisse', from: [-8, 0, -8], to: [8, 16, 8], autouv: 0, box_uv: false }).init();
	for (const face in cube.faces) cube.faces[face].extend({ texture: null });
	for (const face of ['north', 'south']) cube.faces[face].extend({ uv: [0, 0, 16, 16], texture: tex.uuid }); cube.faces.up.extend({ uv: [24, 0, 16, 8], texture: tex.uuid });
	Canvas.updateAll(); Undo.history.empty(); Undo.index = 0; return tex.uuid;
}, format);
const pixels = () => page.evaluate(() => Array.from(Texture.all[0].ctx.getImageData(0, 0, 32, 32).data));
const changed = (a, b) => { const out = []; for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some(k => a[i + k] != b[i + k])) out.push(`${(i / 4) % 32},${Math.floor(i / 128)}`); return out; };
const mark = boxes => page.evaluate(boxes => { Modes.options.paint.select(); const { selection } = Texture.all[0]; selection.clear(); for (const [x, y, w, h] of boxes) for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) selection.set(i, j, 1); UVEditor.updateSelectionOutline(); }, boxes);
const chips = () => page.locator('[data-ai=chip]').allInnerTexts().then(list => list.map(t => t.trim()));

test('only the pixels aimed at change, in one step', async () => {
	const texture = await block(), before = await pixels(), target = { nodes: [], faces: {}, pixels: { texture, boxes: [[2, 3, 4, 2], [2, 5, 1, 1]] } };
	const r = await runTool(page, 'build', { script: "retouch(p=>{if(p.w!=4||p.h!=3)throw new Error(p.w+'x'+p.h);if(p.get(1,0)[0]!=24)throw new Error('not what is there');p.fill('#ff0000')})" }, target); assert.equal(r.error, false, r.text);
	assert.deepEqual(changed(before, await pixels()).sort(), ['2,3', '3,3', '4,3', '5,3', '2,4', '3,4', '4,4', '5,4', '2,5'].sort());
	assert.equal(await page.evaluate(() => Undo.history.length), 1); await page.evaluate(() => Undo.undo()); await page.waitForTimeout(100); assert.deepEqual(changed(before, await pixels()), []);
});
test('nothing else can change, and an area is needed', async () => {
	const texture = await block(), target = { nodes: [], faces: {}, pixels: { texture, boxes: [[2, 3, 4, 2]] } }, before = await pixels();
	for (const script of ["box('b','#fff',[0,0,0],[1,1,1]);retouch(p=>p.fill('#f00'))", "repaint('caisse',mat('m','#fff'))", "retouch(p=>{})"]) { const r = await runTool(page, 'build', { script }, target); assert.equal(r.error, true, script); }
	for (const [tool, input] of [['delete', { ids: ['caisse'] }], ['update', { items: [{ id: 'caisse', move: [1, 0, 0] }] }]]) assert.equal((await runTool(page, tool, input, target)).error, true, tool);
	const r = await runTool(page, 'build', { script: "retouch(p=>p.fill('#f00'))" }); assert.equal(r.error, true); assert.match(r.text, /selected/);
	assert.deepEqual(changed(before, await pixels()), []); assert.equal(await page.evaluate(() => Cube.all.length), 1);
});
test('Claude is shown the area: where, which faces, its colours and a picture', async () => {
	await block(); await mark([[2, 3, 4, 2]]); await until(() => document.querySelector('[data-ai=chip]')); assert.deepEqual(await chips(), ['Zone de peau.png, 4 × 2']);
	await page.evaluate(text => Lab.Turn.send({ text, images: [], target: Lab.Chat.target() }), script({ echo: true }));
	const items = await page.evaluate(() => JSON.parse(JSON.stringify(Lab.Turn.conversation.items))), told = items.filter(i => i.role == 'claude').map(i => i.text).join('');
	assert.match(told, /peau\.png/); assert.match(told, /x 2 to 5, y 3 to 4/); assert.match(told, /north[^.]*south/); assert.doesNotMatch(told, /up of/); assert.match(told, /#101 ?85a|#10185a/); assert.match(told, /retouch\(/); assert.match(told, /"image"/);
	assert.deepEqual(items.find(i => i.role == 'user').targets, ['Zone de peau.png']);
});
test('the chip goes, and the request is about the whole model again', async () => {
	await page.locator('[data-ai=chip] button').click(); assert.deepEqual(await chips(), []); assert.equal(await page.evaluate(() => Lab.Chat.target()), null);
	await page.evaluate(() => Modes.options.edit.select()); await until(() => Lab.Chat.target() === null);
});
test('what the user paints there meanwhile stays', async () => {
	const texture = await block(), target = { nodes: [], faces: {}, pixels: { texture, boxes: [[0, 0, 8, 8]] } };
	await page.evaluate(() => { const real = Lab.runTool; void real; });
	const r = await page.evaluate(async target => {
		Lab.AiEdit.start('Claude'); const answer = Lab.runTool('build', { script: "for(let i=0,t=Date.now();Date.now()-t<250;i++);retouch(p=>p.fill('#ff0000'))" }, target);
		await new Promise(r => setTimeout(r, 60)); Undo.initEdit({ textures: Texture.all, bitmap: true }); Texture.all[0].ctx.fillStyle = '#00ff00'; Texture.all[0].ctx.fillRect(1, 1, 2, 1); Texture.all[0].updateChangesAfterEdit(); Undo.finishEdit('Pinceau');
		const result = await answer; Lab.AiEdit.end(); return result;
	}, target); assert.ok(!r.isError, r.content[0].text);
	const now = await pixels(), at = (x, y) => now.slice((y * 32 + x) * 4, (y * 32 + x) * 4 + 3); assert.deepEqual([at(1, 1), at(2, 1)], [[0, 255, 0], [0, 255, 0]]); assert.deepEqual(at(3, 1), [255, 0, 0]);
});
test('with layers, what is erased is gone from all of them', async () => {
	const texture = await block(); await page.evaluate(() => { Texture.all[0].activateLayers(false); });
	const r = await runTool(page, 'build', { script: "retouch(p=>{p.erase(0,0);p.px(1,0,'#ff0000')})" }, { nodes: [], faces: {}, pixels: { texture, boxes: [[4, 4, 3, 1]] } }); assert.equal(r.error, false, r.text); await page.waitForTimeout(80);
	const now = await pixels(), at = x => now.slice((4 * 32 + x) * 4, (4 * 32 + x) * 4 + 4); assert.equal(at(4)[3], 0); assert.deepEqual(at(5), [255, 0, 0, 255]); assert.deepEqual(at(6), [48, 32, 90, 255]);
});

/** Where a point of the model is on the page */
const onScreen = point => page.evaluate(point => { const p = Preview.selected, box = p.canvas.getBoundingClientRect(), v = new THREE.Vector3(...point).applyMatrix4(Project.model_3d.matrixWorld).project(p.camera); return [box.left + (v.x + 1) / 2 * box.width, box.top + (1 - v.y) / 2 * box.height]; }, point);
const front = () => page.evaluate(() => { const p = Preview.selected; p.setProjectionMode(false); p.camera.position.set(0, 8, -60); p.controls.target.set(0, 8, 0); p.controls.update(); p.camera.updateMatrixWorld(true); p.render(); });
const drag = async (from, to, keys = []) => { const [a, b] = [await onScreen(from), await onScreen(to)]; for (const key of keys) await page.keyboard.down(key); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 3 }); await page.mouse.move(...b, { steps: 3 }); await page.mouse.up(); for (const key of keys) await page.keyboard.up(key); await page.waitForTimeout(60); };
const area = () => page.evaluate(() => { const { selection } = Texture.all[0]; return selection.is_custom ? selection.toBoxes().map(b => [...b]) : null; });

test('an area is drawn right on the model', async () => {
	await block(); await page.evaluate(() => { Modes.options.paint.select(); BarItems.selection_tool.select(); }); await page.waitForTimeout(100); await front();
	// The north face seen from the north: x goes from 8 on the left to -8 on the right, one pixel per unit
	await drag([5.5, 13.5, -8], [1.5, 10.5, -8]); assert.deepEqual(await area(), [[2, 2, 5, 4]]); assert.deepEqual(await chips(), ['Zone de peau.png, 5 × 4']);
	assert.equal(await page.evaluate(() => Undo.history.filter(e => e.type != 'selection').length), 0, 'the model did not change');
	await drag([-3.5, 13.5, -8], [-4.5, 12.5, -8], ['Shift']); assert.equal((await area()).length, 2, 'Shift adds'); assert.deepEqual(await chips(), ['Zone de peau.png, 11 × 4']);
	await drag([7.5, 1.5, -8], [-20, 0.5, -8]); assert.deepEqual(await area(), [[0, 14, 16, 2]], 'it ends at the edge of the face');
	const [x, y] = await onScreen([4, 4, -8]); await page.mouse.click(x, y); await page.waitForTimeout(60); assert.equal(await area(), null, 'a click lets go'); assert.deepEqual(await chips().then(l => l.filter(t => /Zone/.test(t))), []);
});
test('the area shows on every face that has it, but not in the pictures of Claude', async () => {
	const texture = await block(); await mark([[2, 3, 4, 2]]); await until(() => Lab.Aim.outline.visible);
	const points = await page.evaluate(() => { const p = Lab.Aim.outline.geometry.attributes.position, out = []; for (let i = 0; i < p.count; i++) out.push([p.getX(i), p.getY(i), p.getZ(i)].map(n => Math.round(n * 10) / 10)); return out; });
	assert.deepEqual([...new Set(points.map(p => Math.sign(p[2])))].sort(), [-1, 1], 'north and south'); const north = points.filter(p => p[2] < 0); assert.deepEqual([Math.max(...north.map(p => p[0])), Math.min(...north.map(p => p[0])), Math.max(...north.map(p => p[1])), Math.min(...north.map(p => p[1]))], [6, 2, 13, 11]);
	const shot = () => page.evaluate(async target => (await Lab.runTool('look', { views: ['front'] }, target)).content.find(c => c.type == 'image').data, { nodes: [], faces: {}, pixels: { texture, boxes: [[2, 3, 4, 2]] } });
	const marked = await shot(); await page.evaluate(() => { Texture.all[0].selection.clear(); UVEditor.updateSelectionOutline(); }); await until(() => !Lab.Aim.outline.visible); assert.equal(await shot(), marked);
	await mark([[2, 3, 4, 2]]); await until(() => Lab.Aim.outline.visible); await page.evaluate(() => Modes.options.edit.select()); await until(() => !Lab.Aim.outline.visible);
});
test('after the chip is gone, another area counts again', async () => {
	await block(); await mark([[2, 3, 4, 2]]); await until(() => document.querySelector('[data-ai=chip]')); await page.locator('[data-ai=chip] button').click(); assert.deepEqual(await chips(), []);
	await mark([[9, 9, 4, 2]]); await until(() => document.querySelector('[data-ai=chip]')); assert.deepEqual(await chips(), ['Zone de peau.png, 4 × 2']); await page.evaluate(() => Modes.options.edit.select());
});
