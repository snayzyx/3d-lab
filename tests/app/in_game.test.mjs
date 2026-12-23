/** "Tester en jeu": finds the installed games, writes the item into a pack of its own, turns it on, and gives the command. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchApp, newProject, runTool, fakeClaude, script } from './harness.mjs';

let lab, page, root, appdata, home;
const profile = async (folder, { options, log, extra = {} } = {}) => {
	await fs.mkdir(path.join(folder, 'resourcepacks'), { recursive: true });
	if (options) await fs.writeFile(path.join(folder, 'options.txt'), options);
	if (log) { await fs.mkdir(path.join(folder, 'logs'), { recursive: true }); await fs.writeFile(path.join(folder, 'logs/latest.log'), log); }
	for (const [file, text] of Object.entries(extra)) { await fs.mkdir(path.dirname(path.join(folder, file)), { recursive: true }); await fs.writeFile(path.join(folder, file), text); }
	return folder;
};
const games = {};
before(async () => {
	root = await fs.mkdtemp(path.join(os.tmpdir(), '3d-lab-game-')); appdata = path.join(root, 'roaming'); home = path.join(root, 'home');
	games.new = await profile(path.join(appdata, 'ModrinthApp/profiles/Fabric 26.3'), { options: 'version:5023\r\nfov:0.5\r\nresourcePacks:["vanilla","file/Joli.zip"]\r\nincompatibleResourcePacks:[]\r\nlang:fr_fr\r\n', log: '[1] [main/INFO]: Loading Minecraft 26.3 with Fabric Loader 0.20.1\n' });
	games.old = await profile(path.join(appdata, 'PrismLauncher/instances/La Nuit/minecraft'));
	await fs.writeFile(path.join(appdata, 'PrismLauncher/instances/La Nuit/mmc-pack.json'), JSON.stringify({ components: [{ uid: 'net.minecraft', version: '1.21.1' }] }));
	games.plain = await profile(path.join(appdata, '.minecraft'), { options: 'version:4189\nresourcePacks:[]\n' });
	games.curse = await profile(path.join(home, 'curseforge/minecraft/Instances/Pack'), { options: 'version:3465\n' });
	await fs.mkdir(path.join(appdata, 'ModrinthApp/profiles/vide'), { recursive: true });
	lab = await launchApp(fakeClaude()); page = lab.page;
	await page.evaluate(places => { localStorage.setItem('lab_minecraft_agreed', '1'); Object.assign(Lab.InGame.places, places); }, { appdata, home, local: home, programs: home });
});
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); await fs.rm(root, { recursive: true, force: true }); });
const read = (game, file) => fs.readFile(path.join(games[game], 'resourcepacks/3D-Lab', file), 'utf8');
const json = async (game, file) => JSON.parse(await read(game, file));
const there = (game, file) => fs.access(path.join(games[game], 'resourcepacks/3D-Lab', file)).then(() => true, () => false);
const find = () => page.evaluate(() => Lab.InGame.findGames());
const send = (game, options) => page.evaluate(async ([folder, options]) => { try { return Lab.InGame.send(Lab.InGame.findGames().find(g => g.folder == folder), options); } catch (e) { return { error: e.message }; } }, [games[game], options]);
const sword = async (version = '26.3', extra = '') => { await newProject(page, 'java_block', version); const r = await runTool(page, 'build', { script: `mat('glace','#88ccff'); box('lame','glace',[8,2,8],[2,14,2]); box('garde','glace',[8,2,8],[8,2,2]); display('tool');${extra}` }); assert.equal(r.error, false, r.text); };

test('finds the games of the usual launchers, with their versions, the last played first', async () => {
	await fs.utimes(path.join(games.new, 'options.txt'), new Date(), new Date(Date.now() + 60000));
	const found = await find();
	assert.deepEqual(found.map(g => [g.folder, g.version]).sort(), [[games.new, '26.3'], [games.old, '1.21.1'], [games.plain, '1.21.4'], [games.curse, '1.20.1']].sort());
	assert.equal(found[0].folder, games.new);
	assert.equal(found.find(g => g.folder == games.old).name, 'La Nuit');
	assert.ok(!found.some(g => g.name == 'vide'), 'a folder that is not a game is left out');
});
test('a recent game: model, picture, item file and command', async () => {
	await sword();
	const done = await send('new', { name: 'epee_glace', item: 'diamond_sword', label: 'Épée de "glace"', enable: true });
	assert.equal(done.error, undefined, done.error);
	const model = await json('new', 'assets/3dlab/models/item/epee_glace.json');
	assert.equal(model.elements.length, 2); assert.ok(model.display.firstperson_righthand);
	const names = Object.values(model.textures); assert.ok(names.length >= 1);
	for (const name of names) { assert.match(name, /^3dlab:item\/epee_glace/); assert.ok(await there('new', `assets/3dlab/textures/${name.split(':')[1]}.png`)); }
	for (const e of model.elements) for (const f of Object.values(e.faces)) assert.ok(model.textures[f.texture.slice(1)]);
	assert.deepEqual(await json('new', 'assets/3dlab/items/epee_glace.json'), { model: { type: 'minecraft:model', model: '3dlab:item/epee_glace' } });
	assert.equal(done.give, String.raw`/give @s diamond_sword[item_model="3dlab:epee_glace",item_name="Épée de \"glace\""]`);
	assert.match(done.place, /^\/summon item_display ~ ~0\.5 ~ \{item:\{id:"minecraft:diamond_sword",count:1,components:\{"minecraft:item_model":"3dlab:epee_glace"\}\}\}$/);
	const { pack } = await json('new', 'pack.mcmeta'); assert.ok(pack.min_format <= 15 && pack.max_format >= 99);
	assert.equal(await there('new', 'assets/minecraft'), false);
});
test('the pack is turned on without touching the other settings', async () => {
	const text = await fs.readFile(path.join(games.new, 'options.txt'), 'utf8');
	assert.equal(text, 'version:5023\r\nfov:0.5\r\nresourcePacks:["vanilla","file/Joli.zip","file/3D-Lab"]\r\nincompatibleResourcePacks:[]\r\nlang:fr_fr\r\n');
	await send('new', { name: 'epee_glace', item: 'diamond_sword', enable: true });
	assert.equal(await fs.readFile(path.join(games.new, 'options.txt'), 'utf8'), text, 'only once');
	const before = await fs.readFile(path.join(games.plain, 'options.txt'), 'utf8');
	const done = await send('plain', { name: 'a', item: 'stick', enable: false });
	assert.equal(done.enabled, false); assert.equal(await fs.readFile(path.join(games.plain, 'options.txt'), 'utf8'), before);
	await fs.writeFile(path.join(games.plain, 'options.txt'), 'version:4189\nresourcePacks:[cassé\n');
	assert.equal((await send('plain', { name: 'a', item: 'stick', enable: true })).enabled, false);
	assert.match(await fs.readFile(path.join(games.plain, 'options.txt'), 'utf8'), /\[cassé\n/, 'never repaired blindly');
});
test('older games get what they understand', async () => {
	await sword('1.9.0');
	const four = await send('plain', { name: 'lame', item: 'diamond_sword', label: 'Lame' });
	assert.equal(four.give, `/give @s diamond_sword[item_model="3dlab:lame",item_name='"Lame"']`);
	const one = await send('old', { name: 'lame', item: 'diamond_sword' }), two = await send('old', { name: 'autre', item: 'diamond_sword' }), again = await send('old', { name: 'lame', item: 'diamond_sword' });
	assert.equal(one.give, '/give @s paper[custom_model_data=1]'); assert.equal(two.give, '/give @s paper[custom_model_data=2]'); assert.equal(again.give, one.give);
	const paper = await json('old', 'assets/minecraft/models/item/paper.json');
	assert.deepEqual(paper.overrides, [{ predicate: { custom_model_data: 1 }, model: '3dlab:item/lame' }, { predicate: { custom_model_data: 2 }, model: '3dlab:item/autre' }]);
	assert.equal(paper.textures.layer0, 'minecraft:item/paper');
	assert.equal((await send('curse', { name: 'lame', item: 'diamond_sword' })).give, '/give @s paper{CustomModelData:1}');
});
test('says when the model turns in ways this game cannot show', async () => {
	assert.equal((await send('old', { name: 'lame', item: 'stick' })).warning, null);
	await page.evaluate(() => { Cube.all[0].rotation = [0, 10, 0]; });
	assert.match((await send('old', { name: 'lame', item: 'stick' })).warning, /1\.21\.6/);
	await page.evaluate(() => { Cube.all[0].rotation = [10, 10, 0]; });
	assert.match((await send('old', { name: 'lame', item: 'stick' })).warning, /1\.21\.11/);
	assert.equal((await send('new', { name: 'lame', item: 'stick' })).warning, null);
});
test('an animated texture keeps moving', async () => {
	await newProject(page, 'java_block', '26.3');
	const r = await runTool(page, 'build', { script: `mat('feu','#ff8800','flame'); box('flamme','feu',[8,0,8],[4,4,4])` });
	await page.evaluate(() => { const t = Texture.all[0], c = document.createElement('canvas'); c.width = 16; c.height = 64; c.getContext('2d').fillRect(0, 0, 16, 64); t.uv_width = t.uv_height = 16; t.fromDataURL(c.toDataURL()); });
	await page.waitForFunction(() => Texture.all[0].frameCount == 4, null, { polling: 20 });
	await send('new', { name: 'flamme', item: 'stick' });
	const { textures } = await json('new', 'assets/3dlab/models/item/flamme.json');
	const metas = await Promise.all(Object.values(textures).map(t => there('new', `assets/3dlab/textures/${t.split(':')[1]}.png.mcmeta`)));
	assert.ok(metas.includes(true), r.text);
});
test('an item and its tooltip meet in one command, whichever goes first', async () => {
	await sword(); await page.evaluate(() => { Project.name = 'Dague'; });
	await page.evaluate(() => { const link = Lab.Interfaces.linkTo(Project); Lab.Interfaces.open({ type: 'tooltip' }, link); });
	const tip = await send('new', { name: 'dague', item: 'diamond_sword' });
	assert.equal(tip.give, '/give @s diamond_sword[tooltip_style="3dlab:dague"]');
	await page.evaluate(() => ModelProject.all.at(-2).select());
	assert.match((await send('new', { name: 'dague', item: 'diamond_sword' })).give, /item_model="3dlab:dague".*tooltip_style="3dlab:dague"/);
	await page.evaluate(() => ModelProject.all.at(-1).select());
	assert.match((await send('new', { name: 'dague', item: 'diamond_sword' })).give, /item_model="3dlab:dague".*tooltip_style="3dlab:dague"/);
	assert.match((await send('old', { name: 'dague', item: 'diamond_sword' })).error, /1\.21\.2/);
});
test('bad names and empty models are refused before anything is written', async () => {
	await newProject(page, 'java_block', '26.3');
	assert.match((await send('new', { name: 'vide', item: 'stick' })).error, /vide/);
	await sword();
	assert.match((await send('new', { name: '../x', item: 'stick' })).error, /minuscules/);
	assert.equal(await there('new', 'assets/3dlab/models/item/vide.json'), false);
});

test('the button: choose once, then one click updates', async () => {
	await fs.utimes(path.join(games.new, 'options.txt'), new Date(), new Date(Date.now() + 60000));
	await sword(); await page.evaluate(() => { Project.name = 'Pioche de Saphir'; });
	const button = page.locator('#lab_in_game_open');
	await button.waitFor(); await button.click({ button: 'right' });
	const dialog = page.locator('dialog#lab_in_game'); await dialog.waitFor();
	assert.equal(await page.evaluate(() => Dialog.open.getFormResult().game), 'test:26.3');
	assert.deepEqual(await page.evaluate(game => { Dialog.open.setFormValues({ game }); const f = Dialog.open.getFormResult(); return [f.game, f.name, f.item, f.enable]; }, games.new), [games.new, 'pioche_de_saphir', 'diamond_pickaxe', true]);
	assert.match(await dialog.innerText(), /Fabric 26\.3/);
	await page.evaluate(() => Dialog.open.confirm());
	const result = page.locator('dialog#lab_in_game_done'); await result.waitFor();
	assert.match(await result.innerText(), /F3 \+ T/);
	assert.ok(await page.evaluate(() => [...document.querySelectorAll('dialog#lab_in_game_done input')].some(i => i.value.startsWith('/give @s diamond_pickaxe['))));
	await page.evaluate(() => Dialog.open.close());
	const file = path.join(games.new, 'resourcepacks/3D-Lab/assets/3dlab/models/item/pioche_de_saphir.json');
	await fs.rm(file); await page.evaluate(() => { Cube.all[0].name = 'manche'; });
	await button.click();
	await page.waitForFunction(() => /F3 \+ T/.test(document.querySelector('.toast_notification')?.innerText ?? ''), null, { polling: 20 });
	assert.equal(await page.evaluate(() => !!Dialog.open), false);
	assert.match(await fs.readFile(file, 'utf8'), /manche/);
});
test('the button is only there where it works, and under what Claude made', async () => {
	await newProject(page, 'free');
	await page.waitForFunction(() => !document.querySelector('#lab_in_game_open').offsetParent, null, { polling: 20 });
	await newProject(page, 'java_block', '26.3');
	await page.locator('#ai_chat [data-ai=input]').fill(script({ tool: 'build', input: { script: "box('a',mat('m','#888'),[8,0,8],[4,4,4])" } })); await page.locator('#ai_chat [data-ai=input]').press('Enter');
	await page.locator('#ai_chat [data-ai=try]').click();
	await page.locator('dialog', { hasText: "n'a pas pu être téléchargé" }).waitFor(); await page.evaluate(() => Dialog.open.close());
});
test('without any game found, a folder can be given', async () => {
	await sword(); await page.evaluate(() => { localStorage.removeItem('lab_test_game'); Object.assign(Lab.InGame.places, { appdata: 'Z:/rien', home: 'Z:/rien' }); Lab.InGame.ask(); });
	await page.locator('dialog#lab_in_game').waitFor();
	await page.evaluate(() => Dialog.open.setFormValues({ game: 'other' }));
	const free = await profile(path.join(root, 'ailleurs'), { options: 'version:5023\n' });
	await page.evaluate(folder => { Dialog.open.setFormValues({ folder }); Dialog.open.confirm(); }, free);
	await page.locator('dialog#lab_in_game_done').waitFor(); await page.evaluate(() => Dialog.open.close());
	await fs.access(path.join(free, 'resourcepacks/3D-Lab/pack.mcmeta'));
	assert.match(await fs.readFile(path.join(free, 'options.txt'), 'utf8'), /resourcePacks:\["vanilla","file\/3D-Lab"\]/);
});
