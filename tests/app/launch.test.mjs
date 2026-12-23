/** "Tester en jeu" opens Minecraft by itself, in a world made for it. A stand-in for Java notes how it was started. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { launchApp, newProject, runTool, fakeClaude } from './harness.mjs';

let lab, page, root, appdata, calls;
const put = async (file, text = '') => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, text); };
/** A jar with one file, like the ends of a real one */
function jar(name, text) {
	const packed = zlib.deflateRawSync(text), head = Buffer.alloc(30), entry = Buffer.alloc(46), end = Buffer.alloc(22), id = Buffer.from(name);
	head.writeUInt32LE(0x04034b50); head.writeUInt16LE(8, 8); head.writeUInt16LE(id.length, 26);
	entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt16LE(id.length, 28);
	const body = Buffer.concat([head, id, packed]), list = Buffer.concat([entry, id]);
	end.writeUInt32LE(0x06054b50); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(body.length, 16);
	return Buffer.concat([body, list, end]);
}
const LIBS = [{ name: 'org.joml:joml:1.10' }, { name: 'org.lwjgl:lwjgl:3.4:natives-windows' }, { name: 'org.lwjgl:lwjgl:3.4:natives-windows-arm64' }, { name: 'ca.weblite:bridge:1.1', rules: [{ action: 'allow', os: { name: 'osx' } }] }, { name: 'net.fabricmc:fabric-loader:0.20' }];
async function version(id, data, java, { libraries = LIBS, stable = true } = {}) {
	const meta = path.join(appdata, 'ModrinthApp/meta');
	await put(path.join(meta, `versions/${id}-0.20/${id}-0.20.json`), JSON.stringify({ id: `${id}-0.20`, assetIndex: { id: String(data) }, libraries, arguments: { jvm: ['-XX:Special=1', '-cp', '${classpath}'] } }));
	await put(path.join(meta, `versions/${id}-0.20/${id}-0.20.jar`), jar('version.json', JSON.stringify({ id, world_version: data, java_version: java, stable })));
	await put(path.join(meta, `assets/indexes/${data}.json`), '{}');
}
const java = async major => { const home = path.join(appdata, `ModrinthApp/meta/java_versions/jre${major}`); await put(path.join(home, 'release'), `JAVA_VERSION="${major}.0.3"\n`); await put(path.join(home, 'bin/javaw.exe')); };
before(async () => {
	root = await fs.mkdtemp(path.join(os.tmpdir(), '3d-lab-launch-')); appdata = path.join(root, 'roaming'); calls = path.join(root, 'calls.jsonl');
	for (const file of ['org/joml/joml/1.10/joml-1.10.jar', 'org/lwjgl/lwjgl/3.4/lwjgl-3.4-natives-windows.jar']) await put(path.join(appdata, 'ModrinthApp/meta/libraries', file));
	await java(21); await java(25);
	await version('1.21.11', 4671, 21); await version('26.3', 5023, 25); await version('26.4-snap', 5100, 25, { stable: false }); await version('26.5', 5200, 25, { libraries: [{ name: 'a.b:missing:1' }] });
	await put(path.join(appdata, 'ModrinthApp/profiles/Perso/options.txt'), 'version:5023\nlang:fr_be\nkey_key.forward:key.keyboard.z\nfullscreen:true\nresourcePacks:["vanilla"]\n');
	await put(path.join(root, 'java.mjs'), `import fs from 'node:fs'; const mode = fs.readFileSync(${JSON.stringify(path.join(root, 'mode'))}, 'utf8'); fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }) + '\\n'); if (mode == 'crash') { console.log('Pilote graphique trop ancien'); process.exit(1); } if (mode == 'open') { const wait = setInterval(() => { if (fs.readFileSync(${JSON.stringify(path.join(root, 'mode'))}, 'utf8') != 'open') { clearInterval(wait); } }, 30); }`);
	await mode('close');
	lab = await launchApp(fakeClaude()); page = lab.page;
	await page.evaluate(places => { Object.assign(Lab.InGame.places, places); }, { appdata, home: path.join(root, 'home'), local: path.join(root, 'local'), programs: path.join(root, 'programs'), java: [process.execPath, path.join(root, 'java.mjs')] });
});
after(async () => { await mode('close'); assert.deepEqual(lab.errors, []); await lab.close(); await new Promise(r => setTimeout(r, 200)); await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
const mode = value => fs.writeFile(path.join(root, 'mode'), value);
const started = async () => (await fs.readFile(calls, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(JSON.parse);
const until = async (fn, what) => { for (let i = 0; i < 150; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 30)); } assert.fail(what); };
const home = (version = '26.3') => path.join(lab.userData, 'minecraft', version);
const pack = (file, version) => fs.readFile(path.join(home(version), 'saves/3D-Lab/datapacks/3dlab/data', file), 'utf8');
const show = (name, version) => pack(`3dlab/function/${name}.mcfunction`, version);
const toast = text => page.waitForFunction(text => [...document.querySelectorAll('.toast_notification')].some(t => new RegExp(text).test(t.innerText)), text, { polling: 20 });
const button = page => page.locator('#lab_in_game_open');
const sword = async (name = 'Épée de glace') => { await newProject(page, 'java_block', '26.3'); const r = await runTool(page, 'build', { script: "box('lame',mat('glace','#88ccff'),[8,2,8],[2,14,2])" }); assert.equal(r.error, false, r.text); await page.evaluate(name => { Project.name = name; }, name); };
const play = options => page.evaluate(options => { try { return Lab.InGame.play(Lab.InGame.findRuntimes()[0], { name: 'essai', item: 'stick', ...options }, () => {}); } catch (e) { return { error: e.message }; } }, options);
const closed = async count => { await until(async () => (await started()).length >= count, 'not started'); await new Promise(r => setTimeout(r, 150)); };

test('finds the versions that are complete, the newest first, with the Java each needs', async () => {
	const found = await page.evaluate(() => Lab.InGame.findRuntimes());
	assert.deepEqual(found.map(r => [r.version, r.data, r.java.match(/jre\d+/)[0], r.switches]), [['26.3', 5023, 'jre25', ['-XX:Special=1']], ['1.21.11', 4671, 'jre21', ['-XX:Special=1']]]);
	assert.deepEqual(found[0].libraries.map(l => path.basename(l)), ['joml-1.10.jar', 'lwjgl-3.4-natives-windows.jar'], 'without the mod loader and what is for other computers');
});
test('one click opens the game in its world, with the item in hand', async () => {
	await mode('open'); await sword(); await button(page).click(); await toast('Minecraft 26\\.3 démarre');
	assert.equal(await page.evaluate(() => !!Dialog.open), false, 'no question');
	await until(async () => (await started()).length == 1, 'not started');
	const [{ cwd, args }] = await started(), value = key => args[args.indexOf(key) + 1];
	assert.equal(path.resolve(cwd), path.resolve(home())); assert.deepEqual([value('--gameDir'), value('--quickPlaySingleplayer'), value('--assetIndex'), args.includes('net.minecraft.client.main.Main')], [home(), '3D-Lab', '5023', true]);
	const options = await fs.readFile(path.join(home(), 'options.txt'), 'utf8'); assert.match(options, /^key_key\.forward:key\.keyboard\.z$/m); assert.match(options, /^lang:fr_be$/m); assert.match(options, /^resourcePacks:\["vanilla","file\/3D-Lab"\]$/m); assert.doesNotMatch(options, /fullscreen/);
	const level = zlib.gunzipSync(await fs.readFile(path.join(home(), 'saves/3D-Lab/level.dat'))); assert.equal(level.readInt32BE(level.indexOf('DataVersion') + 11), 5023);
	await fs.access(path.join(home(), 'saves/3D-Lab/data/minecraft/world_gen_settings.dat'));
	assert.match(await show('hand'), /^item replace entity @s hotbar\.0 with diamond_sword\[item_model="3dlab:epee_de_glace"/); assert.match(await show('front'), /summon item_display 0\.5 .*Tags:\["3dlab"\].*3dlab:epee_de_glace/);
	assert.equal(await fs.readFile(path.join(appdata, 'ModrinthApp/profiles/Perso/options.txt'), 'utf8'), 'version:5023\nlang:fr_be\nkey_key.forward:key.keyboard.z\nfullscreen:true\nresourcePacks:["vanilla"]\n', 'the user\'s own game is not touched');
});
test('while it is open, a click brings it up to date', async () => {
	const before = await show('tick'); await page.evaluate(() => { Cube.all[0].name = 'autre'; }); await button(page).click(); await toast('F3 \\+ T'); assert.equal(await show('tick'), before);
	await sword('Hache'); await button(page).click(); await toast('/reload'); assert.notEqual(await show('tick'), before); assert.match(await show('hand'), /diamond_axe/);
	assert.equal((await started()).length, 1); await mode('close'); await new Promise(r => setTimeout(r, 200));
});
test('a game that does not start says why', async () => {
	await mode('crash'); await button(page).click();
	await page.waitForFunction(() => /Pilote graphique trop ancien/.test(document.querySelector('dialog')?.innerText ?? ''), null, { polling: 20 }); await page.evaluate(() => Dialog.open.close()); await mode('close');
});
test('a window opens from a block in front of the player', async () => {
	const count = (await started()).length; await page.evaluate(() => Lab.Interfaces.open({ type: 'gui', layout: 'chest_3' }, null)); let done = await play({ name: 'coffre' }); assert.equal(done.error, undefined, done.error);
	assert.match(await show('front'), /setblock 0 -59 3 barrel\[facing=north\]\{CustomName:\[\{text:"\\uE000/); await closed(count + 1);
	await page.evaluate(() => Lab.Interfaces.open({ type: 'gui', layout: 'furnace' }, null)); await runTool(page, 'draw', { script: "edit('gui',p=>p.rect(-9,0,5,5,'#ff0000'))" }); done = await play({ name: 'four' });
	const taken = path.join(home(), 'resourcepacks/3D-Lab/assets/minecraft/textures/gui/container/furnace.png'), png = await fs.readFile(taken); assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [256, 256]); assert.match(done.warning, /dépasse/); assert.match(await show('front'), /furnace\[facing=north\]/); await closed(count + 2);
	await page.evaluate(() => Lab.Interfaces.open({ type: 'tooltip' }, null)); done = await play({ name: 'bulle' }); assert.match(await show('hand'), /stick\[tooltip_style="3dlab:bulle"\]/); await assert.rejects(fs.access(taken), 'the furnace looks normal again'); await closed(count + 3);
	await page.evaluate(() => Lab.Interfaces.open({ type: 'gui', layout: 'free' }, null)); assert.match((await play({ name: 'libre' })).error, /mod/);
});
test('a free model is shown as it stands, at its size', async () => {
	const count = (await started()).length; await newProject(page, 'free');
	const r = await runTool(page, 'build', { script: "mat('a','#c04040');group('corps',[0,0,0],()=>{box('tronc','a',[0,0,0],[30,60,20]);group('bras',[20,40,0],[0,0,30],()=>{box('main','a',[4,-20,0],[6,30,6],{rot:[20,0,0]})})})" }); assert.equal(r.error, false, r.text);
	const done = await play({ name: 'geant' }); assert.equal(done.error, undefined, done.error); await closed(count + 1);
	const model = JSON.parse(await fs.readFile(path.join(home(), 'resourcepacks/3D-Lab/assets/3dlab/models/item/geant.json'), 'utf8')); assert.equal(model.elements.length, 2);
	for (const e of model.elements) for (const n of [...e.from, ...e.to]) assert.ok(n >= -16 && n <= 32, String(n));
	const k = Number((await show('front')).match(/scale:\[([\d.]+)f/)[1]), size = i => (model.elements[0].to[i] - model.elements[0].from[i]) * k; assert.deepEqual([0, 1, 2].map(i => Math.round(size(i))), [30, 60, 20]);
	/** Corners as the game turns them, against the ones on screen */
	const off = await page.evaluate(({ elements, k }) => { Project.model_3d.updateMatrixWorld(true); const base = Project.model_3d.matrixWorld.clone().invert(); const corners = Cube.all.map(c => { const m = base.clone().multiply(c.mesh.matrixWorld), o = c.origin; return [c.from, c.to].map(p => new THREE.Vector3(p[0] - o[0], p[1] - o[1], p[2] - o[2]).applyMatrix4(m)); }); const made = elements.map(e => { const { x = 0, y = 0, z = 0, origin = [0, 0, 0] } = e.rotation ?? {}, r = Math.PI / 180, o = new THREE.Vector3(...origin); return [e.from, e.to].map(p => new THREE.Vector3(...p).sub(o).applyEuler(new THREE.Euler(x * r, y * r, z * r, 'ZYX')).add(o).multiplyScalar(k)); }); const shift = corners[0][0].clone().sub(made[0][0]); return Math.max(...corners.flatMap((pair, i) => pair.map((p, j) => p.distanceTo(made[i][j].clone().add(shift))))); }, { elements: model.elements, k }); assert.ok(off < 0.05, String(off));
	for (const f of Object.values(model.elements[0].faces)) { assert.ok(f.uv.every(n => n >= 0 && n <= 16)); assert.ok(model.textures[f.texture.slice(1)]); }
});
test('the settings lead to the user\'s own game, and that is kept', async () => {
	await sword('Dague'); await page.evaluate(() => Lab.InGame.ask()); const dialog = page.locator('dialog#lab_in_game'); await dialog.waitFor();
	assert.equal(await page.evaluate(() => Dialog.open.getFormResult().game), 'test:26.3');
	const count = (await started()).length, own = path.join(appdata, 'ModrinthApp/profiles/Perso');
	await page.evaluate(own => { Dialog.open.setFormValues({ game: own }); Dialog.open.confirm(); }, own); await page.locator('dialog#lab_in_game_done').waitFor(); await page.evaluate(() => Dialog.open.close());
	await fs.access(path.join(own, 'resourcepacks/3D-Lab/pack.mcmeta')); await button(page).click(); await toast('Mis à jour dans « Perso'); assert.equal((await started()).length, count);
	await sword('Lance'); await button(page).click(); await page.locator('dialog#lab_in_game').waitFor(); assert.equal(await page.evaluate(() => Dialog.open.getFormResult().game), own, 'the next project starts from the last choice'); 
	await page.evaluate(() => { Dialog.open.setFormValues({ game: 'test:1.21.11' }); Dialog.open.confirm(); }); await closed(count + 1); assert.match((await started()).at(-1).cwd, /1\.21\.11$/);
	const level = zlib.gunzipSync(await fs.readFile(path.join(home('1.21.11'), 'saves/3D-Lab/level.dat'))); assert.ok(level.includes('WorldGenSettings'));
});
