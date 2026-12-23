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
	await page.evaluate(places => { localStorage.setItem('lab_minecraft_agreed', '1'); Object.assign(Lab.InGame.places, places); }, { appdata, home: path.join(root, 'home'), local: path.join(root, 'local'), programs: path.join(root, 'programs'), java: [process.execPath, path.join(root, 'java.mjs')] });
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
test('a game chosen when the button could not open one yet does not keep the test world from opening', async () => {
	const own = path.join(appdata, 'ModrinthApp/profiles/Perso'), count = (await started()).length;
	await page.evaluate(own => { const choice = { folder: own, name: 'golem', item: 'stick', enable: true }; localStorage.setItem('lab_in_game', JSON.stringify({ folder: own, enable: true, projects: { [Project.uuid]: choice, [Project.save_path || Project.export_path || Project.uuid]: choice } })); localStorage.removeItem('lab_test_game'); }, own);
	await mode('close'); await new Promise(r => setTimeout(r, 200)); await mode('open'); await button(page).click(); await until(async () => (await started()).length == count + 1, 'not started');
	assert.equal(path.resolve((await started()).at(-1).cwd), path.resolve(home())); assert.equal(await page.evaluate(() => !!Dialog.open), false); await assert.rejects(fs.access(path.join(own, 'resourcepacks/3D-Lab')));
});
test('while it is open, a click brings it up to date', async () => {
	const count = (await started()).length;
	const before = await show('tick'); await page.evaluate(() => { Cube.all[0].name = 'autre'; }); await button(page).click(); await toast('F3 \\+ T'); assert.equal(await show('tick'), before);
	await sword('Hache'); await button(page).click(); await toast('/reload'); assert.notEqual(await show('tick'), before); assert.match(await show('hand'), /diamond_axe/);
	assert.equal((await started()).length, count); await mode('close'); await new Promise(r => setTimeout(r, 200));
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
	await sword('Lance'); await button(page).click(); await closed(count + 1); assert.equal(path.resolve((await started()).at(-1).cwd), path.resolve(home()), 'the choice is for that project only');
	await page.evaluate(() => Lab.InGame.ask()); await dialog.waitFor(); assert.equal(await page.evaluate(() => Dialog.open.getFormResult().game), 'test:26.3');
	await page.evaluate(() => { Dialog.open.setFormValues({ game: 'test:1.21.11' }); Dialog.open.confirm(); }); await closed(count + 2); assert.match((await started()).at(-1).cwd, /1\.21\.11$/);
	const level = zlib.gunzipSync(await fs.readFile(path.join(home('1.21.11'), 'saves/3D-Lab/level.dat'))); assert.ok(level.includes('WorldGenSettings'));
});

/** Fabric next to a version of the game, as the launcher leaves it */
const FABRIC = [...LIBS.slice(0, 4), { name: 'org.ow2.asm:asm:9.10' }, { name: 'net.fabricmc:fabric-loader:0.20.1' }, { name: 'net.fabricmc:sponge-mixin:0.17' }];
const scene = async () => JSON.parse(await fs.readFile(path.join(home('26.6'), '3dlab/scene.json'), 'utf8'));
const lines = (name, v) => show(name, v);
test('with Fabric at hand, the mod of 3D-Lab goes along by itself', async () => {
	for (const file of ['org/ow2/asm/asm/9.10/asm-9.10.jar', 'net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar', 'net/fabricmc/sponge-mixin/0.17/sponge-mixin-0.17.jar']) await put(path.join(appdata, 'ModrinthApp/meta/libraries', file));
	await version('26.6', 5300, 25); await version('26.6', 5300, 25, { libraries: FABRIC });
	const count = (await started()).length; await mode('open'); await newProject(page, 'free');
	const r = await runTool(page, 'build', { script: "mat('a','#c04040');group('corps',[0,8,0],()=>{box('tronc','a',[0,8,0],[70,60,20]);group('bras',[20,40,0],[0,0,30],()=>{box('main','a',[4,-20,0],[6,30,6],{rot:[20,0,0]})})});box('socle','a',[0,0,0],[30,2,30]);anim('marche',2,'loop',k=>{k.rot('bras',{0:[0,0,0],.5:[60,20,0],1:[0,0,0]});k.pos('corps',{0:[0,0,0],.3:[0,6,0],1:[0,0,0]});k.scale('corps',{0:[1,1,1],.5:[1.3,1.3,1.3],1:[1,1,1]})})" }); assert.equal(r.error, false, r.text);
	const done = await play({ name: 'geant' }); assert.equal(done.error, undefined, done.error); assert.equal(done.modded, true); await closed(count + 1);
	const { args } = (await started()).at(-1), jars = args[args.indexOf('-cp') + 1].split(path.delimiter).map(f => path.basename(f));
	assert.ok(args.includes('net.fabricmc.loader.impl.launch.knot.KnotClient')); assert.ok(!args.includes('net.minecraft.client.main.Main')); for (const name of ['fabric-loader-0.20.1.jar', 'sponge-mixin-0.17.jar', 'asm-9.10.jar']) assert.equal(jars.filter(j => j == name).length, 1, name);
	const mod = await fs.readFile(path.join(home('26.6'), 'mods/3d-lab.jar')); assert.ok(mod.includes('fabric.mod.json') && mod.includes('fr/dlab/'), 'the real mod');
	assert.doesNotMatch(await lines('front', '26.6'), /summon/, 'the mod puts the model there itself');
});
test('the game gets every bone with its movement, as the editor shows it', async () => {
	const { bones, animations } = await scene(); assert.deepEqual(bones.map(b => [b.name, b.cubes, b.parent]).sort(), [['', 1, -1], ['bras', 1, bones.findIndex(b => b.name == 'corps')], ['corps', 1, -1]].sort());
	assert.deepEqual(animations.map(a => [a.name, a.length, a.loop, a.count]), [['marche', 2, 'loop', 41]]); assert.equal(animations[0].tracks[bones.findIndex(b => !b.name)], null, 'what stays still weighs nothing');
	const models = await Promise.all(bones.map(async b => { const item = JSON.parse(await fs.readFile(path.join(home('26.6'), `resourcepacks/3D-Lab/assets/3dlab/items/${b.model.split(':')[1]}.json`), 'utf8')); return JSON.parse(await fs.readFile(path.join(home('26.6'), `resourcepacks/3D-Lab/assets/3dlab/models/${item.model.model.split(':')[1]}.json`), 'utf8')); }));
	for (const m of models) for (const e of m.elements) { for (const n of [...e.from, ...e.to]) assert.ok(n >= -16 && n <= 32, String(n)); for (const f of Object.values(e.faces)) assert.match(m.textures[f.texture.slice(1)], /^3dlab:item\/geant/); }
	const off = await page.evaluate(({ bones, animation, models }) => {
		const before = Timeline.time, r = Math.PI / 180; let worst = 0;
		for (const frame of [0, 7, 20, 33]) {
			Timeline.time = frame / 20; Animator.showDefaultPose(true); Animator.stackAnimations([Blockbench.Animation.all[0]], false, {}, { effects: false }); Project.model_3d.updateMatrixWorld(true);
			const base = Project.model_3d.matrixWorld.clone().invert();
			bones.forEach((bone, i) => { const track = animation.tracks[i], pose = !track ? bone.rest : track.length == 10 ? track : track.slice(frame * 10, frame * 10 + 10), world = new THREE.Matrix4().compose(new THREE.Vector3(...pose.slice(0, 3)).multiplyScalar(16), new THREE.Quaternion(...pose.slice(3, 7)), new THREE.Vector3(...pose.slice(7)));
				for (const e of models[i].elements) { const cube = Cube.all.find(c => c.name == e.name), real = base.clone().multiply(cube.mesh.matrixWorld), { x = 0, y = 0, z = 0, origin = [0, 0, 0] } = e.rotation ?? {}, o = new THREE.Vector3(...origin);
					for (const side of ['from', 'to']) { const seen = new THREE.Vector3(...cube[side].map((n, j) => n - cube.origin[j])).applyMatrix4(real), made = new THREE.Vector3(...e[side]).sub(o).applyEuler(new THREE.Euler(x * r, y * r, z * r, 'ZYX')).add(o).subScalar(8).multiplyScalar(bone.scale).add(new THREE.Vector3(...bone.middle)).applyMatrix4(world); worst = Math.max(worst, seen.distanceTo(made)); } } });
		}
		Timeline.time = before; Animator.showDefaultPose(); return worst;
	}, { bones, animation: animations[0], models }); assert.ok(off < 0.05, String(off));
});
test('the panel in the game gets every cube by its corners, and the size of the whole', async () => {
	const { bones, bounds } = await scene(), near = (a, b) => a.length == b.length && a.every((n, i) => Math.abs(n - b[i]) < 0.01);
	const real = await page.evaluate(() => {
		Animator.showDefaultPose(); Project.model_3d.updateMatrixWorld(true); const base = Project.model_3d.matrixWorld.clone().invert(), all = new THREE.Box3();
		const cubes = Object.fromEntries(Cube.all.map(c => { const node = c.parent instanceof Group ? c.parent.mesh : Project.model_3d, to = node.matrixWorld.clone().invert().multiply(c.mesh.matrixWorld), corners = []; for (let i = 0; i < 8; i++) { const p = new THREE.Vector3(...[1, 2, 4].map((bit, j) => (i & bit ? c.to[j] : c.from[j]) - c.origin[j])); all.expandByPoint(p.clone().applyMatrix4(c.mesh.matrixWorld).applyMatrix4(base)); corners.push(...p.applyMatrix4(to).toArray()); } return [c.name, corners]; }));
		return { cubes, bounds: [all.min.toArray(), all.max.toArray()] };
	});
	assert.deepEqual(bones.flatMap(b => b.shapes.map(s => s.name)).sort(), ['main', 'socle', 'tronc']); for (const { shapes } of bones) for (const s of shapes) assert.ok(near(s.corners, real.cubes[s.name]), s.name + JSON.stringify([s.corners, real.cubes[s.name]]));
	for (const side of [0, 1]) assert.ok(near(bounds[side], real.bounds[side]), JSON.stringify([bounds, real.bounds]));
});
test('the open game brings itself up to date', async () => {
	const { stamp } = await scene(), before = await lines('tick', '26.6'); await page.evaluate(() => { Texture.all[0].name = 'autre'; }); await play({ name: 'geant' });
	assert.notEqual((await scene()).stamp, stamp); assert.equal(await lines('tick', '26.6'), before, 'the player stays where they are');
	await page.evaluate(() => Lab.Interfaces.open({ type: 'gui', layout: 'chest_3' }, null)); await play({ name: 'coffre' }); const { bones, gui } = await scene(); assert.deepEqual([bones, gui], [[], [0, -59, 3]]); assert.match(await lines('show', '26.6'), /toute seule/);
	await page.evaluate(() => { newProject(Formats.java_block); new Texture({ name: 'a' }).fromDataURL(document.createElement('canvas').toDataURL()).add(false); new Cube({ name: 'pied', from: [4, 0, 4], to: [12, 6, 12] }).addTo().init().applyTexture(Texture.all[0], true); }); await play({ name: 'table' });
	const block = await scene(); assert.deepEqual(block.bones.map(b => [b.model, b.scale, b.middle, b.shapes.map(s => s.name)]), [['3dlab:table', 1, [8, 8, 8], ['pied']]], 'a block of the game can be examined too'); assert.deepEqual([block.bones[0].rest.slice(0, 3), block.bounds], [[-0.5, 0, -0.5], [[-4, 0, -4], [4, 6, 4]]]); assert.doesNotMatch(await lines('front', '26.6'), /summon/);
	await page.evaluate(() => localStorage.removeItem('lab_test_game')); await sword('Marteau'); await button(page).click(); await toast('tout seul');
	const count = (await started()).length; await page.evaluate(() => Lab.InGame.play(Lab.InGame.findRuntimes().find(r => r.version == '1.21.11'), { name: 'essai', item: 'stick' }, () => {})); await closed(count + 1); await mode('close'); await new Promise(r => setTimeout(r, 200));
});
test('without Fabric it still opens, and says so when there is something to animate', async () => {
	const count = (await started()).length; await newProject(page, 'free'); const r = await runTool(page, 'build', { script: "group('g',[0,0,0],()=>box('b',mat('a','#c04040'),[0,0,0],[8,8,8]));anim('marche',1,k=>k.rot('g',{0:[0,0,0],1:[90,0,0]}))" }); assert.equal(r.error, false, r.text);
	const done = await page.evaluate(() => Lab.InGame.play(Lab.InGame.findRuntimes().find(r => r.version == '26.3'), { name: 'essai', item: 'stick' }, () => {})); assert.equal(done.modded, false); await closed(count + 1);
	assert.match(await lines('front', '26.3'), /summon item_display/); assert.match(await lines('show', '26.3'), /Fabric/); await assert.rejects(fs.access(path.join(home('26.3'), 'mods/3d-lab.jar')));
});
