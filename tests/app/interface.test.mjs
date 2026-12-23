/** The "Interface" tab: tooltips and GUIs that go with a model. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { launchApp, newProject, fakeClaude, script, runTool } from './harness.mjs';

let lab, page, log;
before(async () => { log = path.join(await fs.mkdtemp(path.join(os.tmpdir(), '3d-lab-log-')), 'log.jsonl'); lab = await launchApp(fakeClaude({ FAKE_LOG: log })); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); await fs.rm(path.dirname(log), { recursive: true, force: true }); });

const el = name => page.locator(`#ai_chat [data-ai="${name}"]`);
const draw = (code, target = null) => runTool(page, 'draw', { script: code }, target);
const ok = async (code, target) => { const r = await draw(code, target); assert.equal(r.error, false, r.text); return r.data; };
const open = (options, link = false) => page.evaluate(([options, link]) => { Lab.Interfaces.open(options, link ? Lab.Interfaces.linkTo(Project) : null); return Project.uuid; }, [options, link]);
const sheets = () => page.evaluate(() => Object.fromEntries(Texture.all.map(t => [t.lab_sheet, [t.width, t.height]])));
const pixel = (name, x, y) => page.evaluate(([name, x, y]) => Array.from(Texture.all.find(t => t.lab_sheet == name).ctx.getImageData(x, y, 1, 1).data), [name, x, y]);
const info = () => page.evaluate(() => JSON.parse(JSON.stringify(Project.lab_interface)));
/** A pixel of the preview, counted in pixels of the game */
const seen = (x, y) => page.evaluate(([x, y]) => { const c = document.querySelector('[data-lab=preview] canvas'), scale = Number(c.dataset.scale); return Array.from(c.getContext('2d').getImageData(x * scale, y * scale, 1, 1).data); }, [x, y]);
const say = async (...steps) => { await page.evaluate(text => Lab.Turn.send({ text, images: [], target: null }), script(...steps)); };
const items = () => page.evaluate(() => JSON.parse(JSON.stringify(Lab.Turn.conversation.items)));
const PLAIN = "tooltip({border:9,frame_border:10,text:'&bPioche\\n&7rare'},(b,f)=>{b.rect(9,9,82,82,'#102030');f.rings(9,9,82,82,['#ffcc00'])})";
const frame = async () => {
	await page.waitForFunction(() => Texture.all.every(t => t.img.complete), null, { polling: 5 });
	await page.evaluate(() => new Promise(done => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 20)));
};

test('a new tooltip opens with plain pictures, the paint tools and a preview', async () => {
	await open({ type: 'tooltip' });
	assert.deepEqual(await sheets(), { background: [100, 100], frame: [100, 100] });
	assert.deepEqual(await page.evaluate(() => [Format.id, Modes.selected.id, Project.saved || Undo.history.length == 0]), ['lab_interface', 'paint', true]);
	await page.locator('[data-lab=preview] canvas').waitFor(); await frame();
	assert.equal((await seen(20, 14))[3], 255); assert.equal((await seen(0, 0))[3], 0);
	await page.locator('#uv_viewport').first().waitFor(); assert.equal(await page.evaluate(() => !!Interface.preview.querySelector('#uv_viewport')), true);
});
test('the preview fills its panel', async () => {
	await open({ type: 'gui', layout: 'chest_3' }); await frame();
	const [shown, room] = await page.evaluate(() => { const c = document.querySelector('[data-lab=preview] canvas'); return [c.getBoundingClientRect().width, c.parentElement.clientWidth - 16]; });
	assert.ok(shown > room * 0.6 && shown <= room + 0.5, `${shown} of ${room}`); await open({ type: 'tooltip' }); await frame();
});
test('Claude draws; one undo gives everything back', async () => {
	const before = [await info(), await pixel('background', 50, 50)];
	const r = await ok("mat('or','#d9a441','metal');" + PLAIN); assert.match(JSON.stringify(r), /48 x 44|x 44/);
	assert.deepEqual(await pixel('background', 50, 50), [16, 32, 48, 255]); assert.deepEqual(await pixel('frame', 50, 9), [255, 204, 0, 255]); assert.equal((await info()).tooltip.text, '&bPioche\n&7rare');
	await frame(); assert.deepEqual(await seen(9, 20), [255, 204, 0, 255]); assert.deepEqual(await seen(14, 30), [16, 32, 48, 255]);
	await page.evaluate(() => Undo.undo()); assert.deepEqual([await info(), await pixel('background', 50, 50)], before); await frame(); assert.notDeepEqual(await seen(9, 20), [255, 204, 0, 255]);
	await page.evaluate(() => Undo.redo()); assert.deepEqual(await pixel('frame', 50, 9), [255, 204, 0, 255]); assert.equal((await info()).tooltip.text, '&bPioche\n&7rare');
});
test('what the user paints shows in the preview, and edit keeps it', async () => {
	await page.evaluate(() => { const t = Texture.all.find(t => t.lab_sheet == 'background'); t.edit(canvas => { const c = canvas.getContext('2d'); c.fillStyle = '#ff00ff'; c.fillRect(9, 20, 4, 60); }, { edit_name: 'Pinceau' }); });
	await frame(); assert.deepEqual(await seen(10, 25), [255, 0, 255, 255]);
	await ok("edit('background',p=>p.rect(40,40,5,5,'#00ff00'))"); assert.deepEqual(await pixel('background', 10, 30), [255, 0, 255, 255]); assert.deepEqual(await pixel('background', 42, 42), [0, 255, 0, 255]);
	const bad = await draw("edit('gui',p=>{})"); assert.equal(bad.error, true); assert.match(bad.text, /There is no gui.*background, frame/); assert.match(bad.text, /draw\(\{fix/);
	const fixed = await page.evaluate(async () => { Lab.AiEdit.start('x'); try { return (await Lab.runTool('draw', { fix: [{ old: "'gui'", new: "'frame'" }] }, null)).isError ?? false; } finally { Lab.AiEdit.end(); } }); assert.equal(fixed, false);
});
test('with an area selected, nothing outside it changes', async () => {
	await page.evaluate(() => { const t = Texture.all.find(t => t.lab_sheet == 'background'); t.select(); t.selection.clear(); for (let y = 50; y < 60; y++) for (let x = 50; x < 70; x++) t.selection.set(x, y, 1); UVEditor.updateSelectionOutline(); });
	await el('chip').waitFor(); assert.match(await el('chip').innerText(), /fond.*20 × 10/i);
	const target = await page.evaluate(() => Lab.Chat.target());
	const state = await runTool(page, 'get_project', {}, target); assert.match(state.text, /selected.*background.*50.*50/s);
	await ok("edit('background',p=>p.fill('#ffffff'))", target); assert.deepEqual(await pixel('background', 55, 55), [255, 255, 255, 255]); assert.deepEqual(await pixel('background', 55, 60), [16, 32, 48, 255]); assert.deepEqual(await pixel('background', 49, 55), [16, 32, 48, 255]);
	const r = await draw("edit('frame',p=>p.fill('#ffffff'))", target); assert.equal(r.error, true); assert.match(r.text, /selected/);
	await page.evaluate(() => { Texture.selected.selection.clear(); UVEditor.updateSelectionOutline(); }); await el('chip').waitFor({ state: 'detached' });
});
test('looking shows a short and a long tooltip, or the window', async () => {
	const look = input => page.evaluate(async input => { const r = await Lab.runTool('look', input, null); return r.content.map(c => c.type == 'image' ? c.data.length > 500 : c.text); }, input);
	const r = await look({}); assert.equal(r.filter(v => v === true).length, 1);
	await ok("gui('furnace',{title:'Four'},p=>{p.fill('#404858');p.slots.forEach(s=>p.slot(s,'#202428'))})"); assert.deepEqual((await sheets()).gui, [256, 256]);
	assert.equal((await look({})).filter(v => v === true).length, 2);
	assert.equal((await runTool(page, 'build', { script: 'x' })).error, true, 'the tools for models are not offered here');
});
test('the item, its materials and its picture come along', async () => {
	await newProject(page, 'java_block'); await page.evaluate(() => { Project.name = 'pioche_saphir'; });
	const r = await runTool(page, 'build', { script: "mat('saphir','#2a5fd0','gem');mat('bois','#7a5230','planks');box('manche','bois',[8,0,8],[2,20,2]);box('tete','saphir',[8,18,8],[16,4,3]);display('tool')" }); assert.equal(r.error, false, r.text);
	await open({ type: 'tooltip' }, true);
	const made = await info(); assert.equal(made.item.name, 'pioche_saphir'); assert.match(made.item.picture, /^data:image\/png/); assert.match(made.tooltip.text, /pioche saphir/i);
	const corner = await page.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let k = 3; k < d.length; k += 4) if (d[k]) n++; return [d[3], n / (c.width * c.height)]; }, made.item.picture);
	assert.equal(corner[0], 0); assert.ok(corner[1] > 0.05 && corner[1] < 0.8, String(corner[1]));
	const { text } = await runTool(page, 'get_project', {}); assert.match(text, /pioche_saphir/); assert.match(text, /saphir \(gem #2a5fd0\)/);
	await ok("edit('frame',p=>p.use('saphir',0,0,6,6))");
	await ok("gui('chest_3',{title:'Coffre'},p=>{p.fill('#404858');p.slots.forEach(s=>p.slot(s,'#202428'))})"); await page.evaluate(() => Texture.all.find(t => t.lab_sheet == 'gui').select()); await frame();
	const slot = await page.evaluate(() => { const c = document.querySelector('[data-lab=preview] canvas'), s = Number(c.dataset.scale), d = c.getContext('2d').getImageData(8 * s, 18 * s, 16 * s, 16 * s).data; const all = new Set(); for (let i = 0; i < d.length; i += 4) all.add(d.slice(i, i + 3).join()); return all.size; }); assert.ok(slot > 8, 'the item is in the first slot');
});
test('"make it a tooltip" from a model opens the tab that goes with it', async () => {
	await newProject(page, 'java_block'); await page.evaluate(() => { Project.name = 'hache'; }); await runTool(page, 'build', { script: "box('a',mat('fer','#c0c0c8','metal'),[8,0,8],[4,12,2])" });
	const origin = await page.evaluate(() => [Project.uuid, ModelProject.all.length]);
	await say({ tool: 'new_model', input: { kind: 'interface', brief: 'sobre' }, report: true }, { tool: 'draw', input: { script: PLAIN } }, { tool: 'look', input: {} }, { echo: true });
	const [format, count] = await page.evaluate(() => [Format.id, ModelProject.all.length]); assert.deepEqual([format, count], ['lab_interface', origin[1] + 1]);
	assert.equal((await info()).item.name, 'hache'); assert.deepEqual(await pixel('frame', 50, 9), [255, 204, 0, 255]);
	const list = await items(); assert.deepEqual(list.filter(i => i.role == 'action').map(i => i.text), ['Tooltip dessiné', 'Résultat vérifié en image']);
	assert.match(list.at(-1).text, /sobre/); assert.match(list.at(-1).text, /"type":"image"/, 'Claude sees the item');
	const calls = (await fs.readFile(log, 'utf8')).trim().split('\n').map(JSON.parse); assert.match(calls.at(-1).system, /nine|corners/); assert.doesNotMatch(calls.at(-1).system, /k\.plant/); assert.ok(calls.at(-1).system.length < calls.at(-2).system.length / 1.5);
});
test('asked from the start screen, the empty project gives way to the interface', async () => {
	await page.evaluate(() => Interface.tab_bar.openNewTab()); const count = await page.evaluate(() => ModelProject.all.length);
	await el('input').fill(script({ tool: 'new_model', input: { kind: 'interface' } }, { tool: 'draw', input: { script: PLAIN } })); await el('input').press('Enter');
	await page.waitForFunction(() => Format.id == 'lab_interface' && Texture.all.length == 2 && !Lab.Turn.anyBusy, null, { polling: 20 });
	assert.equal(await page.evaluate(() => ModelProject.all.length), count + 1);
});
test('a chest shows its GUI without a mod, through its title', async () => {
	await open({ type: 'gui', layout: 'chest_3' }); await ok(`gui('chest_3',{title:'Caisse "rubis"',text_color:'#ffdd77'},p=>{p.fill('#404858');p.slots.forEach(s=>p.slot(s,'#202428'));p.erase(170,0,6,p.h)})`);
	const dir = path.join(lab.userData, 'coffre'); await fs.mkdir(dir); const write = (name = 'rubis') => page.evaluate(([dir, name]) => Lab.Interfaces.writePack(dir, { space: 'mon_serveur', name, item: 'stick' }), [dir, name]);
	const { gui_command, command } = await write(); assert.equal(command, null); assert.ok(gui_command.length <= 256, 'fits in the chat of the game');
	assert.match(gui_command, /^\/give @s barrel\[custom_name=\[.*font:"mon_serveur:rubis".*Caisse \\"rubis\\"/);
	const { providers: [space, picture] } = JSON.parse(await fs.readFile(path.join(dir, 'assets/mon_serveur/font/rubis.json'), 'utf8'));
	assert.deepEqual([picture.type, picture.file, picture.ascent, picture.height, picture.chars], ['bitmap', 'mon_serveur:font/rubis.png', 13, 168, ['\uE001']]);
	// The game moves on by the width that is drawn, plus one. The title then starts where it would without the picture.
	assert.equal(space.advances['\uE000'], -8); assert.equal(space.advances['\uE000'] + 171 + space.advances['\uE002'], 0);
	const size = await fs.readFile(path.join(dir, 'assets/mon_serveur/textures/font/rubis.png')); assert.deepEqual([size.readUInt32BE(16), size.readUInt32BE(20)], [176, 168]);
	await ok("gui('chest_6',{title:'Grand'},p=>p.fill('#404858'))"); assert.match((await write('grand')).gui_command, /^\/give @s chest\[.*\] 2$/);
	await ok("gui('anvil',{title:'Enclume'},p=>p.fill('#404858'))"); assert.equal((await write('enclume')).gui_command, null);
	await assert.rejects(fs.stat(path.join(dir, 'assets/mon_serveur/font/enclume.json')));
});
test('what sticks out of a chest is in the pack, at its place', async () => {
	await open({ type: 'gui', layout: 'chest_3' }); await ok("gui('chest_3',{title:'Coffre'},p=>{p.fill('#404858');p.rect(-10,-14,30,14,'#ff0000');p.rect(100,168,20,25,'#00ff00')})");
	const dir = path.join(lab.userData, 'depasse'); await fs.mkdir(dir); const { gui_command } = await page.evaluate(dir => Lab.Interfaces.writePack(dir, { space: 'mon_serveur', name: 'deborde', item: 'stick' }), dir); assert.match(gui_command, /barrel/);
	const { providers: [space, picture] } = JSON.parse(await fs.readFile(path.join(dir, 'assets/mon_serveur/font/deborde.json'), 'utf8'));
	assert.deepEqual([picture.ascent, picture.height], [13 + 14, 14 + 168 + 25]); assert.equal(space.advances['\uE000'], -18); assert.equal(-18 + 186 + 1 + space.advances['\uE002'], 0);
	const png = await fs.readFile(path.join(dir, 'assets/mon_serveur/textures/font/deborde.png')); assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [186, 207]);
	const layout = JSON.parse(await fs.readFile(path.join(dir, 'assets/mon_serveur/gui_layouts/deborde.json'), 'utf8')); assert.deepEqual([layout.width, layout.height, layout.window, layout.shown, layout.texture_size, layout.slots[0]], [176, 168, { x: 40, y: 44 }, [256, 256], [256, 256], { x: 8, y: 18, role: 'slot' }]);
	const { text } = await runTool(page, 'get_project', {}); assert.match(text, /40.*left and right.*44.*above and below/s); assert.match(text, /sticks out/);
	const preview = await page.evaluate(() => { const c = document.querySelector('[data-lab=preview] canvas'), s = Number(c.dataset.scale); return [c.width / s, c.height / s, document.querySelector('.lab_size span').textContent]; }); assert.deepEqual(preview.slice(0, 2), [186, 207]); assert.match(preview[2], /176 × 168.*186 × 207/);
});
test('an area of a GUI is told from the corner of the window', async () => {
	const { text } = await runTool(page, 'get_project', {}, { nodes: [], faces: {}, area: { sheet: 'gui', boxes: [[30, 30, 20, 10]] } }); assert.match(text, /x -10 to 9, y -14 to -5/);
});
test('tabs are named after what is in them', async () => {
	await open({}); assert.equal(await page.evaluate(() => Project.name), 'interface'); await ok(PLAIN); assert.equal(await page.evaluate(() => Project.name), 'Pioche (interface)');
	await ok("text('&aAutre')"); assert.equal(await page.evaluate(() => Project.name), 'Pioche (interface)', 'a name stays');
	await newProject(page, 'free'); const make = name => runTool(page, 'build', { name, script: "box('a',mat('m','#888'),[0,0,0],[2,2,2])" });
	assert.equal((await make('  Dague/empoisonnée\n')).error, false); assert.equal(await page.evaluate(() => Project.name), 'Dague empoisonnée');
	await make('Autre'); assert.equal(await page.evaluate(() => Project.name), 'Dague empoisonnée', 'the name of the user or of the first build stays');
});
test('a pack holds exactly what the preview shows', async () => {
	await open({ type: 'tooltip' }); await ok(PLAIN); await ok("gui('hopper',{title:'Tri'},p=>{p.fill('#404858');p.slots.forEach(s=>p.slot(s,'#202428'))})");
	const dir = path.join(lab.userData, 'pack'); await fs.mkdir(dir);
	const result = await page.evaluate(dir => Lab.Interfaces.writePack(dir, { space: 'mon_serveur', name: 'saphir', item: 'minecraft:diamond_pickaxe' }), dir);
	assert.match(result.command, /^\/give @s minecraft:diamond_pickaxe\[.*tooltip_style="mon_serveur:saphir"/);
	const at = file => path.join(dir, 'assets/mon_serveur/textures/gui', file), json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
	assert.deepEqual((await json(at('sprites/tooltip/saphir_background.png.mcmeta'))).gui.scaling, { type: 'nine_slice', width: 100, height: 100, border: 9 });
	assert.deepEqual((await json(at('sprites/tooltip/saphir_frame.png.mcmeta'))).gui.scaling, { type: 'nine_slice', width: 100, height: 100, border: 10, stretch_inner: true });
	const same = async (file, name) => page.evaluate(async ([data, name]) => { const i = new Image(); i.src = 'data:image/png;base64,' + data; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); const t = Texture.all.find(t => t.lab_sheet == name); return c.toDataURL() == t.canvas.toDataURL() && i.width == t.width; }, [(await fs.readFile(file)).toString('base64'), name]);
	for (const [file, name] of [['sprites/tooltip/saphir_background.png', 'background'], ['sprites/tooltip/saphir_frame.png', 'frame'], ['container/saphir.png', 'gui']]) assert.equal(await same(at(file), name), true, file);
	const slots = await json(path.join(dir, 'assets/mon_serveur/gui_layouts/saphir.json')); assert.deepEqual([slots.width, slots.height, slots.slots.length, slots.slots[0]], [176, 133, 5, { x: 44, y: 20, role: 'slot' }]);
	const meta = await json(path.join(dir, 'pack.mcmeta')); assert.ok(meta.pack.min_format <= 42 && meta.pack.max_format >= 104 && meta.pack.pack_format && meta.pack.supported_formats);
	await fs.writeFile(path.join(dir, 'pack.mcmeta'), '{"pack":{"description":"à moi","pack_format":70}}'); await page.evaluate(dir => Lab.Interfaces.writePack(dir, { space: 'mon_serveur', name: 'autre', item: 'stick' }), dir);
	assert.match(await fs.readFile(path.join(dir, 'pack.mcmeta'), 'utf8'), /à moi/);
	await assert.rejects(page.evaluate(dir => Lab.Interfaces.writePack(dir, { space: 'Mon Serveur', name: '../x', item: 'stick' }), dir), /minuscules/);
});
test('it comes back from its file as it was', async () => {
	const before = [await info(), await sheets(), await pixel('frame', 50, 9)], file = path.join(lab.userData, 'saphir.bbmodel');
	await page.evaluate(async file => { Codecs.project.write(Codecs.project.compile(), file); Project.saved = true; await Project.close(true); }, file);
	await page.evaluate(file => Blockbench.read([file], {}, files => loadModelFile(files[0])), file);
	await page.waitForFunction(() => Format.id == 'lab_interface' && Texture.all.length == 3 && Texture.all.every(t => t.img.complete && t.width > 16), null, { polling: 20 });
	assert.deepEqual([await info(), await sheets(), await pixel('frame', 50, 9)], before);
});
test('agents in a model and in an interface leave each other and the user alone', async () => {
	const flat = await open({ type: 'tooltip' }); await page.evaluate(() => { UVEditor.setZoom(3); UVEditor.vue.centerView(); });
	const place = () => page.evaluate(() => [Project.uuid, UVEditor.zoom, Math.round(UVEditor.vue.$refs.viewport.scrollLeft), !!Interface.preview.querySelector('#uv_viewport'), Texture.selected?.lab_sheet, document.querySelector('[data-lab=preview] canvas')?.width]);
	const start = (text) => page.evaluate(text => { (window.jobs ??= {})[Project.uuid] = Lab.Turn.send({ text, images: [], target: null }); return Project.uuid; }, text), done = id => page.evaluate(id => jobs[id], id), show = id => page.evaluate(id => { ModelProject.all.find(p => p.uuid == id).select(); }, id);
	await newProject(page, 'free'); const solid = await start(script({ wait: 400 }, { tool: 'build', input: { script: "box('a',mat('m','#888'),[0,0,0],[2,2,2])" } }, { tool: 'look', input: {} }));
	await show(flat); await page.waitForTimeout(150); const here = await place(); await done(solid); assert.deepEqual(await place(), here);
	await start(script({ wait: 400 }, { tool: 'draw', input: { script: PLAIN } }, { tool: 'look', input: {} })); await show(solid); await page.waitForTimeout(100);
	const view = () => page.evaluate(() => [Project.uuid, Modes.selected.id, Interface.preview.classList.contains('image_mode'), !!Panels.uv.node.querySelector('#uv_viewport'), Cube.all.length]); const there = await view(); assert.equal(there[2], false);
	await done(flat); assert.deepEqual(await view(), there);
	await show(flat); assert.deepEqual(await pixel('frame', 50, 9), [255, 204, 0, 255]);
});
test('the text of the preview is typed in the panel, and is undone like the rest', async () => {
	const field = page.locator('[data-lab=preview] textarea'); await field.fill('&6Titre\n&7Ligne une\n&7Ligne deux'); await field.press('Tab'); assert.match((await info()).tooltip.text, /Ligne deux/); await frame();
	const tall = await page.evaluate(() => { const c = document.querySelector('[data-lab=preview] canvas'); return c.height / c.dataset.scale; }); assert.equal(tall, 54);
	await page.evaluate(() => Undo.undo()); assert.doesNotMatch((await info()).tooltip.text, /Ligne deux/); await page.waitForFunction(() => !document.querySelector('[data-lab=preview] textarea').value.includes('Ligne deux'));
});
