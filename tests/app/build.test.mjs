/** The build tool: scripts, their isolation, and what they leave in the project. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { launchApp, newProject, runTool, snapshot } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });
const build = (script, target) => runTool(page, 'build', { script }, target);
const ok = async (script, target) => { const r = await build(script, target); assert.equal(r.error, false, r.text); return r.data; };
/** A value a script can read, brought out through the name of a part */
const seen = async expression => { await newProject(page, 'free'); await ok(`box('v:'+(()=>{try{return ${expression}}catch(e){return 'ERR'}})(),mat('m','#fff'),[0,0,0],[1,1,1])`); return page.evaluate(() => Cube.all[0].name.slice(2)); };
const CREATURE = `detail(2);mat('peau','#5a8f3c','scales');mat('fer','#9098a8','metal');mat('oeil','#ffcc00');
group('corps',[0,8,0],()=>{box('torse','peau',[0,0,0],[8,6,12]);box('collier','fer',[0,1,-6],[9,2,1],{faces:{north:'oeil'}});
mirror(s=>group('patte',[4,1,0],[0,0,20],()=>{bar('os','peau',[0,0,0],[2,-6,0],2);group('pied',[2,-6,0],()=>box('griffe','fer',[0,-2,0],[3,2,3]))}));
ring(4,'y',i=>box('pointe','fer',[3,6,0],[1,2,1],{rot:[0,45,0]}))});
anim('marche',1,k=>{k.rot('patte_*',(t,i)=>[sin(t*TAU+i*PI)*25,0,0]);k.pos('corps',{0:[0,0,0],.5:[0,1,0],1:[0,0,0]})})`;

for (const format of ['bedrock', 'free', 'modded_entity']) {
	test(`${format}: a creature with bones, materials and an animation, in one undo step`, async () => {
		await newProject(page, format);
		const start = await snapshot(page);
		const data = await ok(CREATURE.replace(/\[0,0,20\]/, format == 'modded_entity' ? '[0,0,20]' : '[0,0,20]'));
		assert.equal(data.animations, 'marche'); assert.equal(data.check, undefined, 'every part touches another');
		const made = await page.evaluate(() => ({
			cubes: Cube.all.length, groups: Group.all.map(g => [g.name, g.parent.name ?? 'root', ...g.rotation]),
			bare: Cube.all.filter(c => Object.values(c.faces).some(f => !f.getTexture())).length,
			bones: Animation.all[0].animators && Object.values(Animation.all[0].animators).map(a => [a.name, a.keyframes.length]),
			uneven: Cube.all.filter(c => Format.integer_size && [0, 1, 2].some(i => (c.to[i] - c.from[i]) % 1)).length,
		}));
		assert.equal(made.cubes, 10); assert.equal(made.bare, 0); assert.equal(made.uneven, 0);
		assert.deepEqual(made.groups, [['corps', 'root', 0, 0, 0], ['patte_R', 'corps', 0, 0, 20], ['pied_R', 'patte_R', 0, 0, 0], ['patte_L', 'corps', 0, 0, -20], ['pied_L', 'patte_L', 0, 0, 0]]);
		assert.deepEqual(made.bones.map(b => b[0]).sort(), ['corps', 'patte_L', 'patte_R']);
		await page.evaluate(() => Undo.undo());
		const end = await snapshot(page);
		for (const key of ['elements', 'groups', 'textures', 'outliner', 'animations']) assert.deepEqual(end[key] ?? [], start[key] ?? [], key);
		await page.evaluate(() => Undo.redo()); await page.waitForTimeout(100);
		assert.deepEqual(await page.evaluate(() => [Cube.all.length, Animation.all.length]), [10, 1]);
	});
}
for (const [version, angle] of [['1.9.0', 22.5], ['1.21.6', 30], ['1.21.11', 60], ['26.3', 60]]) {
	test(`java_block ${version}: an item with display settings that exports as it looks`, async () => {
		await newProject(page, 'java_block', version);
		const start = await snapshot(page);
		await ok(`mat('b','#88aacc');mat('g','#553311');group('épée',[8,0,8],()=>{box('manche','g',[0,0,0],[2,6,2]);box('lame','b',[0,6,0],[3,14,1],{rot:[0,0,${angle}],pivot:[0,6,0]})});display('tool')`);
		const out = await page.evaluate(() => { const m = JSON.parse(Codecs.java_block.compile()); return { n: m.elements.length, missing: JSON.stringify(m).includes('#missing'), slots: Object.keys(m.display ?? {}).length }; });
		assert.deepEqual(out, { n: 2, missing: false, slots: 8 });
		await page.evaluate(() => Undo.undo());
		assert.deepEqual((await snapshot(page)).display ?? {}, start.display ?? {}, 'the display settings come back too');
		if (version == '1.21.6') assert.match((await build(`box('a',mat('m','#fff'),[8,0,8],[1,1,1],{rot:[10,20,0]})`)).text, /"a".*one axis/);
	});
}

test('a script reaches nothing outside itself', async () => {
	for (const name of ['process', 'require', 'module', 'window', 'document', 'parent', 'top', 'localStorage', 'Blockbench', 'Project', 'electron']) assert.equal(await seen(`typeof ${name}`), 'undefined', name);
	assert.match(await seen(`(()=>{localStorage;})()`), /ERR/);
	assert.equal(await seen(`(()=>{importScripts('data:text/javascript,1');return 'loaded'})()`), 'ERR');
	let hits = 0;
	const server = http.createServer((req, res) => { hits++; res.setHeader('access-control-allow-origin', '*'); res.end('x'); });
	await new Promise(r => server.listen(0, '127.0.0.1', r));
	const url = `http://127.0.0.1:${server.address().port}/`;
	try {
		await build(`fetch('${url}').catch(()=>0);try{new WebSocket('${url.replace('http', 'ws')}')}catch{};try{const x=new XMLHttpRequest();x.open('GET','${url}',false);x.send()}catch{};try{new EventSource('${url}')}catch{};import('${url}').catch(()=>0);try{importScripts('${url}')}catch{};box('a',mat('m','#fff'),[0,0,0],[1,1,1])`);
		await page.waitForTimeout(400);
		assert.equal(hits, 0, 'no request may leave');
	} finally { server.close(); }
	assert.deepEqual(lab.errors.splice(0).filter(e => !/WebSocket|Content Security|Failed to fetch/i.test(e)), []);
});
test('hostile answers and polluted built-ins do not get through', async () => {
	await newProject(page, 'free');
	const start = await snapshot(page);
	await build(`Object.prototype.polluted=1;Array.prototype.map=()=>[];postMessage({id:1,result:{}});box('a',mat('m','#fff'),[0,0,0],[1,1,1])`);
	assert.equal(await page.evaluate(() => ({}).polluted), undefined);
	await page.evaluate(() => Lab.resetSandbox(Project.uuid));
	await newProject(page, 'free');
	assert.deepEqual((await snapshot(page)).elements, start.elements);
	await ok(`box('a',mat('m','#fff'),[0,0,0],[1,1,1])`);
});
test('an endless script is stopped, and the next one works', async () => {
	await newProject(page, 'free');
	const start = Date.now();
	const r = await page.evaluate(async () => { Lab.AiEdit.start('x'); const r = await Lab.runTool('build', { script: 'for(;;);' }, null); Lab.AiEdit.end(); return r; });
	assert.ok(r.isError); assert.match(r.content[0].text, /endless loop/); assert.ok(Date.now() - start < 12000);
	await ok(`box('a',mat('m','#fff'),[0,0,0],[1,1,1])`);
});
test('stopping frees a running script at once', async () => {
	const [text, ms] = await page.evaluate(async () => {
		Lab.AiEdit.start('x'); const start = performance.now();
		const job = Lab.runTool('build', { script: 'for(;;);' }, null); setTimeout(() => Lab.resetSandbox(Project.uuid), 200);
		const r = await job; Lab.AiEdit.end(); return [r.content[0].text, performance.now() - start];
	});
	assert.match(text, /stopped/); assert.ok(ms < 1500, `${ms} ms`);
});
test('mistakes come back with their line', async () => {
	await newProject(page, 'free');
	assert.match((await build(`mat('m','#fff');\n\nbox('a','n',[0,0,0],[1,1,1])`)).text, /Line 3:.*no material "n"/);
	assert.match((await build(`mat('m','#fff');\nbox('a','m',[0,0,0],[1,1,1]`)).text, /Line \d: SyntaxError/);
	assert.match((await build(`mat('m','#fff');\nnope()`)).text, /Line 2: ReferenceError/);
});
test('functions stay for the next build, materials stay with the file', async () => {
	await newProject(page, 'bedrock');
	await ok(`mat('or','#ffcc00','metal');paint('damier',p=>p.each((x,y)=>(x+y)%2?'#000000':'#ffffff'));var vis=x=>box('vis','or',[x,0,0],[1,1,1]);vis(0);box('d','damier',[1,0,0],[1,1,1])`);
	await ok(`vis(2)`);
	const file = path.join(lab.userData, 'garde.bbmodel');
	await page.evaluate(async file => { const { uuid } = Project; Project.save_path = file; Codecs.project.write(Codecs.project.compile(), file); Project.saved = true; await Project.close(true); Lab.resetSandbox(uuid); }, file);
	await page.evaluate(file => Blockbench.read([file], {}, files => loadModelFile(files[0])), file);
	await page.waitForFunction(() => Cube.all.length == 3);
	assert.match((await runTool(page, 'get_project', {})).text, /or \(metal #ffcc00\)/);
	await ok(`box('e','or',[4,0,0],[1,1,1]);box('f','damier',[5,0,0],[1,1,1])`);
	assert.equal(await page.evaluate(() => Cube.all.at(-1).faces.north.getTexture()?.name), '3d-lab.png');
});
test('removed parts give their pixels back', async () => {
	await newProject(page, 'free');
	const painted = () => page.evaluate(() => { const t = Texture.all[0], d = t.ctx.getImageData(0, 0, t.width, t.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return n; });
	await ok(`box('a',mat('m','#112233','metal'),[0,0,0],[8,8,8])`);
	const first = await painted();
	await ok(`box('b',mat('n','#aa2233','bricks'),[20,0,0],[8,8,8])`);
	assert.ok(await painted() > first);
	await ok(`remove('b')`);
	assert.equal(await painted(), first);
});
test('with a selection, an animation moves only the chosen bones and keeps the others', async () => {
	await newProject(page, 'bedrock');
	await ok(`mat('m','#fff');for(const n of ['bras','jambe'])group(n,[0,0,0],()=>box(n+'1','m',[0,0,0],[1,4,1]));anim('marche',1,k=>{k.rot('bras',{0:[0,0,0],.5:[9,0,0],1:[0,0,0]});k.rot('jambe',{0:[0,0,0],.5:[7,0,0],1:[0,0,0]})})`);
	const target = { nodes: [await page.evaluate(() => Group.all.find(g => g.name == 'bras').uuid)], faces: {} };
	const peaks = () => page.evaluate(() => Object.fromEntries(Object.values(Animation.all[0].animators).filter(a => a.keyframes.length).map(a => [a.name, Math.max(...a.keyframes.map(k => +k.data_points[0].x))])));
	const refused = await build(`anim('marche',1,k=>k.rot('*',{0:[0,0,0],.5:[30,0,0],1:[0,0,0]}))`, target);
	assert.equal(refused.error, true, refused.text); assert.match(refused.text, /jambe/);
	await ok(`anim('marche',1,k=>k.rot('bras',{0:[0,0,0],.5:[30,0,0],1:[0,0,0]}))`, target);
	assert.deepEqual(await peaks(), { bras: 30, jambe: 7 });
});
test('scripts start every time, also right after a stop and with memory being cleared', async () => {
	// Failed 22 times out of 24 while the frame was not displayed and nothing held on to its worker
	await newProject(page, 'bedrock');
	for (let i = 0; i < 25; i++) {
		const r = await Promise.race([
			runTool(page, 'build', { script: `mat('a','#888888');box('b${i}','a',[0,${i},0],[4,1,4],{loose:true})` }),
			new Promise(resolve => setTimeout(resolve, 5000, { error: true, text: `start ${i} hangs` })),
		]);
		assert.equal(r.error, false, r.text);
		await page.evaluate(() => { Lab.resetSandbox(Project.uuid); for (let i = 0; i < 100; i++) new Uint8Array(1e5); });
	}
});
test('every way to set how an item is shown', async () => {
	const shown = () => page.evaluate(() => Object.fromEntries(Object.entries(Project.display_settings).map(([slot, s]) => [slot, [s.rotation, s.translation, s.scale].map(v => v.map(n => Math.round(n * 1000) / 1000))])));
	for (const [call, slot, wanted] of [
		[`display('block')`, 'gui', [[30, -135, 0], [0, 0, 0], [0.625, 0.625, 0.625]]],
		[`display('item')`, 'ground', [[0, 0, 0], [0, 2, 0], [0.5, 0.5, 0.5]]],
		[`display('handheld')`, 'thirdperson_righthand', [[0, -90, 55], [0, 4, 0.5], [0.85, 0.85, 0.85]]],
		[`display('gui',{rot:[10,20,0],scale:0.5})`, 'gui', [[10, 20, 0], [0, 0, 0], [0.5, 0.5, 0.5]]],
		[`display({gui:{rotation:[10,20,0],translation:[0,1,0],scale:0.5}})`, 'gui', [[10, 20, 0], [0, 1, 0], [0.5, 0.5, 0.5]]],
	]) {
		await newProject(page, 'java_block', '1.21.6');
		const r = await build(`mat('a','#888888');box('b','a',[0,0,0],[4,4,4]);${call}`);
		assert.equal(r.error, false, `${call}: ${r.text}`); assert.deepEqual((await shown())[slot], wanted, call);
	}
	assert.match((await build(`display('chapeau')`)).text, /no display preset "chapeau"/);
	assert.match((await build(`display('chapeau',{rot:[0,0,0]})`)).text, /no display slot "chapeau"/);
});

test('planted feet stay in place when the editor plays the animation, on new bones and on those of the project', async () => {
	await newProject(page, 'free');
	await ok(`mat('m','#888');group('corps',[0,20,0],[0,15,0],()=>{box('bassin','m',[0,0,0],[10,6,6]);mirror(s=>group('cuisse',[3,0,0],[20,0,4],()=>{bar('c','m',[0,0,0],[0,-9,0],3);group('tibia',[0,-9,0],[-30,0,0],()=>{bar('t','m',[0,0,0],[0,-9,0],3);group('pied',[0,-9,0],[10,0,-4],()=>box('p','m',[0,-2,-1],[3,2,5]))})}))});
		anim('accroupi',1,k=>{k.pos('corps',{0:[0,0,0],.4:[1,-6,2],1:[0,0,0]});k.rot('corps',{0:[0,0,0],.5:[25,10,0],1:[0,0,0]});k.plant('pied_*')})`);
	await ok(`anim('repos',2,k=>{k.pos('corps',{0:[0,-3,0],.5:[0,-5,0],1:[0,-3,0]});k.plant('pied_*')})`);
	const drift = await page.evaluate(() => {
		const places = () => { Project.model_3d.updateMatrixWorld(true); return Group.all.filter(g => g.name.startsWith('pied')).flatMap(g => [[0, 0, 0], [0, -2, -4]].map(p => new THREE.Vector3(...p).applyMatrix4(g.mesh.matrixWorld))); };
		const rest = places(), out = {};
		Modes.options.animate.select();
		for (const animation of Animation.all) {
			animation.select(); let worst = 0;
			for (let i = 0; i <= 50; i++) { Timeline.setTime(animation.length * i / 50); Animator.preview(); places().forEach((p, n) => worst = Math.max(worst, p.distanceTo(rest[n]))); }
			out[animation.name] = worst;
		}
		Modes.options.edit.select();
		return out;
	});
	assert.deepEqual(Object.keys(drift), ['accroupi', 'repos']);
	for (const name in drift) assert.ok(drift[name] < 0.15, `${name}: ${drift[name]}`);
});
test('a failed script is corrected without sending it again', async () => {
	await newProject(page, 'free');
	const fix = (fix, more = {}) => runTool(page, 'build', { fix, ...more });
	assert.match((await fix([])).text, /script/, 'nothing to correct yet');
	const failed = await build("mat('m','#808080');\nbox('a','m',[0,0,0],[2,2,2]);\nbox('b','x',[0,2,0],[2,2,2]);");
	assert.match(failed.text, /Line 3/); assert.match(failed.text, /fix/);
	// A correction that does not fit changes neither the project nor the script
	assert.match((await fix([{ old: 'nowhere', new: '' }])).text, /nowhere/);
	assert.match((await fix([{ old: "'m',", new: '' }])).text, /2 times/);
	assert.match((await runTool(page, 'build', { script: 'x', fix: [] })).text, /either/i);
	const done = await fix([{ old: "'b','x'", new: "'b','m'" }]);
	assert.equal(done.error, false, done.text); assert.equal(done.data.boxes, 2);
	assert.match((await fix([])).text, /already/, 'its boxes would be there twice');
	// Only movement: it can be adjusted as often as needed
	await ok("group('g',[0,0,0],()=>box('c',mat('m','#808080'),[0,4,0],[2,2,2]));");
	await ok("anim('vole',1,k=>k.rot('g',{0:0,.5:[10,0,0],1:0}))");
	assert.equal((await fix([{ old: '[10,0,0]', new: '[30,0,0]' }])).error, false);
	assert.equal(await page.evaluate(() => Animation.all.length + ':' + Object.values(Animation.all[0].animators)[0].rotation[1].data_points[0].x), '1:30');
});
