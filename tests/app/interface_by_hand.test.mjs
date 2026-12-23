/** In an "Interface" tab too, what the user does by hand is safe, whatever Claude does at the same time. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { launchApp, newProject, fakeClaude, script, runTool } from './harness.mjs';

let lab, page, log;
before(async () => { log = path.join(await fs.mkdtemp(path.join(os.tmpdir(), '3d-lab-log-')), 'log.jsonl'); lab = await launchApp(fakeClaude({ FAKE_LOG: log })); page = lab.page; page.setDefaultTimeout(8000); });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); await fs.rm(path.dirname(log), { recursive: true, force: true }); });

const draw = (code, target = null) => runTool(page, 'draw', { script: code }, target);
const ok = async (code, target) => { const r = await draw(code, target); assert.equal(r.error, false, r.text); return r.data; };
const open = (options = {}) => page.evaluate(options => { Lab.Interfaces.open(options, null); return Project.uuid; }, options);
const pixel = (name, x, y) => page.evaluate(([name, x, y]) => Array.from(Texture.all.find(t => t.lab_sheet == name).ctx.getImageData(x, y, 1, 1).data), [name, x, y]);
const size = name => page.evaluate(name => { const t = Texture.all.find(t => t.lab_sheet == name); return [t.canvas.width, t.canvas.height]; }, name);
const paint = (name, x, y, w, h, color) => page.evaluate(([name, x, y, w, h, color]) => { Texture.all.find(t => t.lab_sheet == name).edit(canvas => { const c = canvas.getContext('2d'); c.fillStyle = color; c.fillRect(x, y, w, h); }, { edit_name: 'Pinceau' }); }, [name, x, y, w, h, color]);
const start = (...steps) => page.evaluate(text => { window.job = Lab.Turn.send({ text, images: [], target: null }); }, script(...steps)), done = () => page.evaluate(() => job);
const items = () => page.evaluate(() => JSON.parse(JSON.stringify(Lab.Turn.conversation.items)));
const until = (condition, arg) => page.waitForFunction(condition, arg, { timeout: 9000, polling: 20 });
const settle = (ms = 80) => page.waitForTimeout(ms);
const RED = [255, 0, 0, 255], GREEN = [0, 255, 0, 255];
const resize = async (name, w, h, mode) => { await page.evaluate(([name, w, h, mode]) => { Texture.all.find(t => t.lab_sheet == name).select(); Texture.selected.resizeDialog(); Dialog.open.setFormValues({ mode, size: [w, h] }); Dialog.open.confirm(); }, [name, w, h, mode]); await settle(250); };
const remove = name => page.evaluate(name => Texture.all.find(t => t.lab_sheet == name).remove(), name);

test('brush strokes made while Claude draws in the same tab all stay', async () => {
	await open({ type: 'tooltip' }); await settle(200);
	await start({ tool: 'draw', input: { script: "var e=Date.now()+150;while(Date.now()<e);edit('background',p=>p.rect(40,40,5,5,'#00ff00'))" } });
	await page.evaluate(async () => { const t = Texture.all.find(t => t.lab_sheet == 'background'); for (let i = 0; i < 14; i++) { t.edit(c => { const k = c.getContext('2d'); k.fillStyle = '#ff0000'; k.fillRect(10 + i * 5, 20, 3, 3); }, { edit_name: 'P' + i }); await new Promise(r => setTimeout(r, 120)); } });
	await done(); await settle();
	assert.equal(await page.evaluate(() => { const t = Texture.all.find(t => t.lab_sheet == 'background'); return Array.from({ length: 14 }, (_, i) => Number(t.ctx.getImageData(11 + i * 5, 21, 1, 1).data[0] == 255)).join(''); }), '1'.repeat(14));
	assert.deepEqual(await pixel('background', 42, 42), GREEN);
});
test('a text typed while Claude draws stays', async () => {
	await open({ type: 'tooltip' }); await settle();
	await start({ tool: 'draw', input: { script: "var e=Date.now()+300;while(Date.now()<e);edit('frame',p=>p.rect(40,40,5,5,'#00ff00'))" } }); await settle(120);
	await page.evaluate(() => { const box = document.querySelector('[data-lab=preview] textarea'); box.value = 'à moi'; box.dispatchEvent(new Event('input')); box.dispatchEvent(new Event('change')); });
	await done(); assert.equal(await page.evaluate(() => Project.lab_interface.tooltip.text), 'à moi'); assert.deepEqual(await pixel('frame', 42, 42), GREEN);
});
/** As they were made before the window moved to the middle */
const toCorner = () => page.evaluate(() => { const t = Texture.all.find(t => t.lab_sheet == 'gui'), info = Project.lab_interface.gui, [x, y] = info.origin, copy = t.ctx.getImageData(x, y, 256 - x, 256 - y); t.ctx.clearRect(0, 0, 256, 256); t.ctx.putImageData(copy, 0, 0); delete info.origin; t.updateChangesAfterEdit(); });
test('an older GUI moves to the middle with one button, and back with undo', async () => {
	await open({ type: 'gui', layout: 'furnace' }); await settle(); const middle = page.locator('[data-lab=center]'); assert.equal(await middle.count(), 0);
	await toCorner(); await page.evaluate(() => Texture.selected.select()); await middle.waitFor(); const [a, b] = [await pixel('gui', 5, 5), await pixel('gui', 100, 200)];
	await middle.click(); await middle.waitFor({ state: 'detached' }); assert.deepEqual([await pixel('gui', 45, 50), (await pixel('gui', 5, 5))[3]], [a, 0]); assert.deepEqual(await page.evaluate(() => Project.lab_interface.gui.origin), [40, 45]);
	await page.evaluate(() => Undo.undo()); await settle(200); assert.deepEqual([await pixel('gui', 5, 5), await pixel('gui', 100, 200)], [a, b]); assert.equal(await page.evaluate(() => Project.lab_interface.gui.origin), undefined);
});
test('what lies beside the window of a GUI stays, and can be drawn too', async () => {
	await open({ type: 'gui', layout: 'furnace' }); await settle(); await toCorner(); await paint('gui', 176, 0, 24, 17, '#ff0000');
	await ok("edit('gui',p=>{if(p.w!=176||p.h!=166||!p.slots.length)throw Error('size');p.rect(10,10,3,3,'#00ff00')})"); assert.deepEqual([await pixel('gui', 180, 5), await pixel('gui', 11, 11)], [RED, GREEN]);
	const target = { nodes: [], faces: {}, area: { sheet: 'gui', boxes: [[176, 0, 10, 17]] } };
	assert.match((await runTool(page, 'get_project', {}, target)).text, /edit\('sheet'/);
	await ok("edit('sheet',p=>p.rect(176,0,24,17,'#00ff00'))", target); assert.deepEqual([await pixel('gui', 180, 5), await pixel('gui', 190, 5)], [GREEN, RED]);
	await ok("gui('chest_3',{title:'x'},p=>p.fill('#404858'))"); assert.deepEqual([await pixel('gui', 190, 5), await pixel('gui', 5, 5)], [RED, [64, 72, 88, 255]]);
	await ok("gui('hopper',{title:'x'},p=>p.fill('#404858'))"); assert.equal((await pixel('gui', 5, 150))[3], 0, 'nothing is left of the taller window');
});
test('a GUI resized by hand keeps its size and its rows', async () => {
	await open({ type: 'gui', layout: 'furnace' }); await settle(); await resize('gui', 512, 512, 'scale'); const far = await pixel('gui', 300, 100);
	await ok("edit('gui',p=>p.rect(10,10,3,3,'#00ff00'))"); assert.deepEqual([await size('gui'), await pixel('gui', 300, 100), await pixel('gui', 51, 56)], [[512, 512], far, GREEN]);
	await open({ type: 'gui', layout: 'furnace' }); await settle(); await toCorner(); await resize('gui', 128, 128, 'crop'); await paint('gui', 0, 60, 128, 1, '#ff0000');
	await ok("edit('gui',p=>p.rect(10,10,3,3,'#00ff00'))"); assert.deepEqual([await size('gui'), await pixel('gui', 100, 60), await pixel('gui', 100, 59).then(p => p[0] == 255 && p[1] == 0), (await pixel('gui', 130, 59))[3]], [[256, 256], RED, false, 0]);
});
test('a new tab waits for the end of the stroke', async () => {
	const id = await open({ type: 'tooltip' }); await settle(300); await page.evaluate(() => { Texture.all.find(t => t.lab_sheet == 'background').select(); BarItems.brush_tool.select(); ColorPanel.set('#ff0000'); UVEditor.vue.centerView(); }); await settle(150);
	const box = await page.locator('#uv_frame').first().boundingBox(), k = box.width / 100;
	await start({ deaf: true }, { tool: 'new_model', input: { kind: 'model' } }, { wait: 9000 }); await until(() => document.querySelector('[data-ai=status]')?.textContent.includes('Arr'));
	await page.mouse.move(box.x + 20.5 * k, box.y + 50.5 * k); await page.mouse.down(); await page.mouse.move(box.x + 30.5 * k, box.y + 50.5 * k, { steps: 4 });
	await until(id => !Lab.Turn.isBusy(ModelProject.all.find(p => p.uuid == id)), id); await settle(300); assert.equal(await page.evaluate(() => Project.uuid), id, 'the tab stays while the button is held');
	await page.mouse.up(); await until(id => Project.uuid != id, id);
	await page.evaluate(id => ModelProject.all.find(p => p.uuid == id).select(), id); await settle(200);
	const [now, kept, history] = await page.evaluate(async () => { const t = Texture.all.find(t => t.lab_sheet == 'background'), i = new Image(); i.src = t.source; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 100; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return [Array.from(t.ctx.getImageData(25, 50, 1, 1).data), Array.from(x.getImageData(25, 50, 1, 1).data), Undo.history.length]; });
	assert.deepEqual([now, kept, history], [RED, RED, 1]); await page.evaluate(() => Lab.Turn.stop());
});
test('an adjustment left open is neither broken nor lost', async () => {
	await open({ type: 'tooltip' }); await settle(); await page.evaluate(() => Texture.all.find(t => t.lab_sheet == 'background').select()); const before = await pixel('background', 50, 50);
	await page.evaluate(() => { BarItems.adjust_brightness_contrast.click(); }); await settle(); await page.evaluate(() => { const v = Dialog.open.content_vue; v.brightness = 300; v.change?.(); });
	await start({ tool: 'draw', input: { script: "edit('background',p=>p.rect(40,40,5,5,'#00ff00'))" } }); await settle(2200);
	assert.match(await page.locator('#ai_chat [data-ai=status]').innerText(), /attend/i, 'the user is told what Claude waits for');
	await page.evaluate(() => Dialog.open.cancel()); await done(); await settle(); assert.deepEqual([await pixel('background', 50, 50), await pixel('background', 42, 42)], [before, GREEN]);
});
test('the picture under the brush of the user is not switched', async () => {
	const GUI = "gui('chest_1',{title:'x'},p=>p.fill('#404858'))", chosen = () => page.evaluate(() => Texture.selected?.lab_sheet);
	await open({ type: 'tooltip' }); await settle(); await start({ tool: 'draw', input: { script: GUI } }); await done(); assert.equal(await chosen(), 'gui', 'shown when the user only waits');
	await open({ type: 'tooltip' }); await settle(); await start({ wait: 500 }, { tool: 'draw', input: { script: GUI } }); await page.locator('[data-lab=sheet-background]').click(); await done(); assert.equal(await chosen(), 'background');
});
test('a pack the game would refuse is not written', async () => {
	const write = async dir => page.evaluate(dir => Lab.Interfaces.writePack(dir, { space: 'a', name: 'b', item: 'stick' }), dir), dir = path.join(lab.userData, 'refus'); await fs.mkdir(dir);
	await open({ type: 'tooltip' }); await settle(); await resize('background', 16, 16, 'scale'); await assert.rejects(write(dir), /fond.*16 × 16.*trop petit/i);
	await open({ type: 'tooltip' }); await settle(); await remove('background'); await assert.rejects(write(dir), /fond/i); assert.deepEqual(await fs.readdir(dir), []);
	await open({ type: 'tooltip' }); await settle(); await page.evaluate(() => { Texture.all[0].error = 1; }); await assert.rejects(write(dir), /fond/i);
});
test('with one of the two pictures deleted, the other lives on', async () => {
	await open({}); await ok("tooltip({size:[60,60],border:12,frame_border:14,text:'Nom'},(b,f)=>{b.rect(9,9,42,42,'#102030');f.rings(9,9,42,42,['#ff0000'])})"); await remove('background');
	assert.match((await runTool(page, 'get_project', {})).text, /frame 60 x 60.*no background/i);
	await ok("edit('frame',p=>p.rect(0,0,3,3,'#00ff00'))"); assert.deepEqual([await pixel('frame', 1, 1), await pixel('frame', 30, 9)], [GREEN, RED]); assert.equal((await runTool(page, 'look', {})).error, false);
	await page.locator('[data-lab=add-tooltip]').click(); await settle(); assert.deepEqual([await pixel('frame', 1, 1), await size('background')], [GREEN, [100, 100]]);
	assert.deepEqual(await page.evaluate(() => [Project.lab_interface.tooltip.frame.border, Project.lab_interface.tooltip.text]), [14, 'Nom']);
});
test('with layers, what Claude draws is seen, and the layers of the user stay', async () => {
	await open({ type: 'tooltip' }); await settle();
	await page.evaluate(() => { const t = Texture.all.find(t => t.lab_sheet == 'background'); t.select(); t.activateLayers(true); Undo.initEdit({ textures: [t], bitmap: true }); const l = new TextureLayer({ name: 'haut' }, t); l.setSize(100, 100); l.ctx.fillStyle = '#ff0000'; l.ctx.fillRect(20, 20, 20, 20); l.addForEditing(); t.updateLayerChanges(true); Undo.finishEdit('calque'); t.layers[0].select(); });
	await ok("edit('background',p=>{p.rect(25,25,5,5,'#00ff00');p.erase(32,32,3,3);p.rect(60,60,4,4,'#00ff00')})");
	assert.deepEqual([await pixel('background', 26, 26), (await pixel('background', 33, 33))[3], await pixel('background', 61, 61), await pixel('background', 21, 21)], [GREEN, 0, GREEN, RED]);
	assert.deepEqual(await page.evaluate(() => { const l = Texture.selected.layers.find(l => l.name == 'haut'); return Array.from(l.ctx.getImageData(26, 26, 1, 1).data); }), RED);
	await page.evaluate(() => Undo.undo()); await settle(150); assert.deepEqual([await pixel('background', 26, 26), await pixel('background', 33, 33)], [RED, RED]);
});
test('converted to a model, the tab gets the tools for models', async () => {
	await open({ type: 'tooltip' }); await start({ text: 'ok' }); await done(); await page.evaluate(() => Formats.free.convertTo()); await settle(); await start({ text: 'ok' }); await done();
	const calls = (await fs.readFile(log, 'utf8')).trim().split('\n').map(JSON.parse); assert.match(calls.at(-1).system, /k\.plant/); assert.doesNotMatch(calls.at(-2).system, /k\.plant/);
});
test('saving from the text field saves what is typed', async () => {
	await open({ type: 'tooltip' }); await settle(); const file = path.join(lab.userData, 'texte.bbmodel'); await page.evaluate(file => { Project.save_path = file; }, file);
	const field = page.locator('[data-lab=preview] textarea'); await field.fill('&6Tout neuf'); await field.press('Control+s'); for (let i = 0; i < 40 && !(await fs.stat(file).catch(() => null)); i++) await settle(50); assert.match(await fs.readFile(file, 'utf8'), /Tout neuf/);
});
test('the notice after a stop says how undo really works', async () => {
	const EDIT = name => ({ tool: 'draw', input: { script: `edit('${name}',p=>p.fill('#0000ff'))` } });
	await open({ type: 'tooltip' }); await settle(); await start(EDIT('background'), { wait: 20000 }); await until(() => Undo.history.length == 1); await page.evaluate(() => Lab.Turn.stop()); assert.match((await items()).at(-1).text, /d'un coup/);
	await open({ type: 'tooltip' }); await settle(); await start(EDIT('background'), { wait: 500 }, EDIT('frame'), { wait: 20000 }); await until(() => Undo.history.length == 1); await paint('background', 1, 1, 2, 2, '#ff0000'); await until(() => Undo.history.length == 3); await page.evaluate(() => Lab.Turn.stop());
	assert.doesNotMatch((await items()).at(-1).text, /d'un coup/); assert.match((await items()).at(-1).text, /Ctrl\+Z.*étape/);
});
test('no empty tab is left behind when the user went elsewhere', async () => {
	await newProject(page, 'free'); const other = await page.evaluate(() => Project.uuid); await page.evaluate(() => Interface.tab_bar.openNewTab()); const count = await page.evaluate(() => ModelProject.all.length);
	await page.locator('#ai_chat [data-ai=input]').fill(script({ wait: 400 }, { tool: 'new_model', input: { kind: 'interface' } }, { tool: 'draw', input: { script: "gui('chest_1',{title:'x'},p=>p.fill('#404858'))" } })); await page.locator('#ai_chat [data-ai=input]').press('Enter');
	await until(count => ModelProject.all.length == count + 1, count); await page.evaluate(id => ModelProject.all.find(p => p.uuid == id).select(), other);
	await until(() => ModelProject.all.some(p => p.format.id == 'lab_interface' && p.name.startsWith('x ('))); await until(() => !Lab.Turn.anyBusy);
	assert.deepEqual(await page.evaluate(() => [Project.uuid, ModelProject.all.length]), [other, count + 1]);
});
test('a file opens with its picture ready to paint', async () => {
	await open({ type: 'gui', layout: 'furnace' }); await settle(); const content = await page.evaluate(() => Codecs.project.compile());
	await page.evaluate(content => Codecs.project.load(JSON.parse(content), { path: 'x.bbmodel', no_file: true, name: 'x' }), content); await settle(400);
	assert.deepEqual(await page.evaluate(() => [Texture.selected?.lab_sheet, UVEditor.vue.texture?.lab_sheet, Undo.history.length, Project.saved]), ['gui', 'gui', 0, true]);
});
test('guides show the slots, the corners and the place of the text, and can be hidden', async () => {
	const guides = () => page.evaluate(() => { const g = document.querySelector('#uv_frame .lab_guides'); return g && { box: g.getAttribute('viewBox'), slots: g.querySelectorAll('.slot').length, lines: g.querySelectorAll('.edge').length, text: g.querySelector('.text')?.getAttribute('width'), wide: Math.round(g.getBoundingClientRect().width) == document.querySelector('#uv_frame').clientWidth }; });
	await open({ type: 'gui', layout: 'furnace' }); await settle(250); assert.deepEqual(await guides(), { box: '0 0 256 256', slots: 39, lines: 0, text: undefined, wide: true });
	await open({}); await ok("tooltip({size:[60,50],border:12,frame_border:14,text:'a'},(b,f)=>{b.fill('#102030');f.rings(9,9,42,32,['#ff0000'])})"); await page.evaluate(() => Texture.all.find(t => t.lab_sheet == 'frame').select()); await settle(250);
	assert.deepEqual(await guides(), { box: '0 0 60 50', slots: 0, lines: 4, text: '36', wide: true });
	assert.equal(await page.evaluate(() => { const box = document.querySelector('#uv_frame').getBoundingClientRect(); return !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2).closest('.lab_guides'); }), false, 'they do not catch the brush');
	await page.locator('[data-lab=guides]').click(); await settle(); assert.equal(await guides(), null); await page.locator('[data-lab=guides]').click(); await settle(); assert.ok(await guides());
	await newProject(page, 'image'); await settle(); assert.equal(await guides(), null);
});
