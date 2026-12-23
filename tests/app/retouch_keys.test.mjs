/** Precise retouches: some keys of an animation, selected on the timeline. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject, runTool, fakeClaude, script } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(fakeClaude()); page = lab.page; });
after(async () => { await lab.close(); assert.deepEqual(lab.errors, []); });

const chips = () => page.locator('[data-ai=chip]').allInnerTexts().then(list => list.map(t => t.trim()));
/** A walk of two seconds: an arm with five keys, a body with two */
const walk = () => page.evaluate(() => {
	window.newProject(Formats.free); Project.name = 'essai';
	const bras = new Group({ name: 'bras' }).init(), corps = new Group({ name: 'corps' }).init(); for (const g of [bras, corps]) new Cube({ from: [0, 0, 0], to: [1, 1, 1] }).addTo(g).init();
	const an = new Animation({ name: 'marche', length: 2, loop: 'loop' }).add(false);
	for (const [time, x] of [[0, 0], [0.5, 20], [1, 0], [1.5, -20], [2, 0]]) an.getBoneAnimator(bras).addKeyframe({ channel: 'rotation', time, interpolation: 'catmullrom', data_points: [{ x, y: 0, z: 0 }] });
	for (const [time, y] of [[0, 0], [1, 3]]) an.getBoneAnimator(corps).addKeyframe({ channel: 'position', time, data_points: [{ x: 0, y, z: 0 }] });
	Modes.options.animate.select(); an.select(); for (const g of [bras, corps]) an.getBoneAnimator(g).addToTimeline(); Undo.history.empty(); Undo.index = 0;
});
const keysOf = (group = 'bras', channel = 'rotation') => page.evaluate(([group, channel]) => { const an = Animation.all[0], g = Group.all.find(g => g.name == group); return an.animators[g.uuid][channel].slice().sort((a, b) => a.time - b.time).map(k => [Math.round(k.time * 1000) / 1000, ...['x', 'y', 'z'].map(a => { const v = k.data_points[0][a]; return isNaN(v) ? v : Number(v); }), k.interpolation]); }, [group, channel]);
/** Selects keys like the mouse does, and gives what the message is about */
const pick = (group, times, channel = 'rotation', more = false) => page.evaluate(([group, times, channel, more]) => {
	const g = Group.all.find(g => g.name == group), keys = Animation.all[0].animators[g.uuid][channel].filter(k => times.includes(k.time)); if (!more) { Timeline.selected.forEach(k => k.selected = false); Timeline.selected.empty(); }
	for (const k of keys) { k.selected = true; Timeline.selected.push(k); } updateKeyframeSelection();
}, [group, times, channel, more]).then(() => page.waitForTimeout(60)).then(() => page.evaluate(() => Lab.Chat.target()));

test('only the chosen keys change, in one step', async () => {
	await walk(); const target = await pick('bras', [0.5, 1]);
	const r = await runTool(page, 'build', { script: "rekey((keys,track)=>{if(keys.length!=2||track.group!='bras'||track.channel!='rotation'||keys[0].v[0]!==20||keys[0].t!==.5||keys[0].ease!='smooth')throw new Error(JSON.stringify([keys,track]));return keys.map(k=>({...k,v:[k.v[0]*2+1,0,5]}))})" }, target); assert.equal(r.error, false, r.text);
	assert.deepEqual(await keysOf(), [[0, 0, 0, 0, 'catmullrom'], [0.5, 41, 0, 5, 'catmullrom'], [1, 1, 0, 5, 'catmullrom'], [1.5, -20, 0, 0, 'catmullrom'], [2, 0, 0, 0, 'catmullrom']]); assert.deepEqual(await keysOf('corps', 'position'), [[0, 0, 0, 0, 'linear'], [1, 0, 3, 0, 'linear']]);
	assert.equal(await page.evaluate(() => Undo.history.length), 1); await page.evaluate(() => Undo.undo()); assert.deepEqual((await keysOf()).map(k => k[1]), [0, 20, 0, -20, 0]);
});
test('keys can be added, moved and dropped between the ones that stay, and stay selected', async () => {
	await walk(); const target = await pick('bras', [0.5, 1]);
	const r = await runTool(page, 'build', { script: "rekey(keys=>[{...keys[0],t:.7},{t:.9,v:[5,6,7],ease:'step'},{t:1.2,v:[1,1,1]}])" }, target); assert.equal(r.error, false, r.text);
	assert.deepEqual(await keysOf(), [[0, 0, 0, 0, 'catmullrom'], [0.7, 20, 0, 0, 'catmullrom'], [0.9, 5, 6, 7, 'step'], [1.2, 1, 1, 1, 'catmullrom'], [1.5, -20, 0, 0, 'catmullrom'], [2, 0, 0, 0, 'catmullrom']]);
	assert.deepEqual(await page.evaluate(() => [Timeline.selected.map(k => k.time).sort(), Timeline.selected.every(k => k.selected), Animation.all[0].length]), [[0.7, 0.9, 1.2], true, 2]);
	for (const [script, why] of [["rekey(keys=>[{t:1.5,v:[0,0,0]}])", /0 to 1\.5|between/], ["rekey(keys=>[{t:1.8,v:[0,0,0]}])", /between/], ["rekey(keys=>[{t:.5,v:[0,NaN,0]}])", /number/], ["rekey(keys=>keys)", /changed no/], ["rekey(keys=>keys.map(k=>({...k,v:[0,0,0]})));box('b',mat('m','#ffffff'),[0,0,0],[1,1,1])", /only rekey/], ["anim('marche',2,'loop',k=>k.rot('bras',{0:0,.5:[9,9,9],1:0}))", /rekey/], ["retime('marche',1)", /rekey/]]) { const before = await keysOf(), r = await runTool(page, 'build', { script }, await page.evaluate(() => Lab.Chat.target())); assert.equal(r.error, true, script); assert.match(r.text, why, script); assert.deepEqual(await keysOf(), before); }
	const none = await runTool(page, 'build', { script: 'rekey(keys=>keys)' }); assert.equal(none.error, true); assert.match(none.text, /selected/);
	assert.equal((await runTool(page, 'delete', { ids: ['bras'] }, target)).error, true);
});
test('several parts at once, twice in one message, the first and last moment included', async () => {
	await walk(); await pick('bras', [0, 2]); const target = await pick('corps', [1], 'position', true); assert.deepEqual(await chips(), ['3 clés de marche, 2 os, 0–2 s']);
	const r = await page.evaluate(async target => { Lab.AiEdit.start('Claude'); const out = []; for (const script of ["rekey((keys,t)=>t.group=='corps'?[{t:.8,v:[0,4,0]},{t:2,v:[0,0,0]}]:keys.map(k=>({...k,v:[3,0,0]})))", "rekey((keys,t)=>t.group=='corps'?keys.map(k=>({...k,v:[0,k.v[1]+1,0]})):keys)"]) out.push(await Lab.runTool('build', { script }, target)); Lab.AiEdit.end(); return out.map(o => [!!o.isError, o.content[0].text]); }, target); assert.deepEqual(r.map(x => x[0]), [false, false], JSON.stringify(r));
	assert.deepEqual((await keysOf()).map(k => k[1]), [3, 20, 0, -20, 3]); assert.deepEqual((await keysOf('corps', 'position')).map(k => [k[0], k[2]]), [[0, 0], [0.8, 5], [2, 1]]);
});
test('what a key has besides stays: curve handles, formulas, a jump', async () => {
	await walk(); await page.evaluate(() => { const g = Group.all[0], [, a, b] = Animation.all[0].animators[g.uuid].rotation; a.extend({ interpolation: 'bezier', bezier_left_time: [-0.2, -0.2, -0.2], bezier_right_value: [7, 0, 0] }); b.extend({ data_points: [{ x: 'math.sin(query.anim_time)', y: 0, z: 0 }, { x: 9, y: 9, z: 9 }] }); });
	const r = await runTool(page, 'build', { script: "rekey(keys=>keys.map(k=>({...k,v:[k.v[0],2,0]})))" }, await pick('bras', [0.5, 1])); assert.equal(r.error, false, r.text);
	assert.deepEqual(await page.evaluate(() => { const [, a, b] = Animation.all[0].animators[Group.all[0].uuid].rotation; return [a.interpolation, [...a.bezier_left_time], [...a.bezier_right_value], b.data_points.length, b.data_points[0].x, Number(b.data_points[0].y), Number(b.data_points[1].x)]; }), ['bezier', [-0.2, -0.2, -0.2], [7, 0, 0], 2, 'math.sin(query.anim_time)', 2, 9]);
});
test('Claude is told the keys, and what is on both sides', async () => {
	await walk(); await pick('bras', [0.5, 1]); assert.deepEqual(await chips(), ['2 clés de marche, bras, 0,5–1 s']);
	await page.evaluate(text => Lab.Turn.send({ text, images: [], target: Lab.Chat.target() }), script({ echo: true }));
	const items = await page.evaluate(() => JSON.parse(JSON.stringify(Lab.Turn.conversation.items))), told = items.filter(i => i.role == 'claude').map(i => i.text).join('');
	assert.match(told, /"marche/); assert.match(told, /rekey\(/); assert.match(told, /bras[^|]*rotation[^|]*0 \[0,0,0\]/); assert.match(told, /0\.5 \[20,0,0\]/); assert.match(told, /1\.5 \[-20,0,0\]/); assert.doesNotMatch(told, /retouch\(/); assert.deepEqual(items.find(i => i.role == 'user').targets, ['2 clés de marche']);
	await pick('bras', [1.5]); assert.deepEqual(await chips(), ['1 clé de marche, bras, 1,5 s']); await page.locator('[data-ai=chip] button').click(); assert.deepEqual(await chips(), []); await pick('bras', [1]); assert.deepEqual(await chips(), ['1 clé de marche, bras, 1 s']);
	await page.evaluate(() => Modes.options.edit.select()); await page.waitForTimeout(60); assert.equal((await chips()).filter(t => /clé/.test(t)).length, 0);
});
test('a key just made by hand is no choice, until it is clicked', async () => {
	await walk(); await page.evaluate(() => { Timeline.setTime(0.25); const g = Group.all[0]; g.select(); Animation.all[0].getBoneAnimator(g).createKeyframe({ x: 1, y: 2, z: 3 }, 0.25, 'rotation', true); updateKeyframeSelection(); }); await page.waitForTimeout(80);
	assert.equal(await page.evaluate(() => Timeline.selected.length), 1); assert.equal((await chips()).filter(t => /clé/.test(t)).length, 0);
	const id = await page.evaluate(() => Timeline.selected[0].uuid); await page.locator(`[id="${id}"]`).first().click(); await page.waitForTimeout(80); assert.deepEqual(await chips(), ['1 clé de marche, bras, 0,25 s']);
});
test('what the user does to the keys meanwhile counts', async () => {
	await walk(); const target = await pick('bras', [0.5, 1]);
	const r = await page.evaluate(async target => {
		Lab.AiEdit.start('Claude'); const answer = Lab.runTool('build', { script: "for(let i=0,t=Date.now();Date.now()-t<250;i++);rekey(keys=>keys.map(k=>({...k,v:[k.v[0]+1,0,0]})))" }, target); await new Promise(r => setTimeout(r, 60));
		const [, a, , b] = Animation.all[0].animators[Group.all[0].uuid].rotation; Undo.initEdit({ keyframes: [a, b] }); a.set('x', 50); b.set('x', -50); Undo.finishEdit('Clé'); const result = await answer; Lab.AiEdit.end(); return [!!result.isError, result.content[0].text];
	}, target); assert.equal(r[0], false, r[1]); assert.deepEqual((await keysOf()).map(k => k[1]), [0, 51, 1, -50, 0]);
});
test('with a real message, the same keys can be asked about again', async () => {
	await walk(); await pick('bras', [0.5, 1]);
	await page.evaluate(text => Lab.Turn.send({ text, images: [], target: Lab.Chat.target() }), script({ tool: 'build', input: { script: "rekey(keys=>[{...keys[0],v:[30,0,0]},{t:.75,v:[10,0,0]},keys[1]])" } }));
	await page.waitForTimeout(100); assert.deepEqual((await keysOf()).map(k => k[1]), [0, 30, 10, 0, -20, 0]); assert.equal(await page.evaluate(() => Modes.selected.id), 'animate'); assert.deepEqual(await chips(), ['3 clés de marche, bras, 0,5–1 s']);
	assert.ok(await page.evaluate(() => Lab.Turn.conversation.items.some(i => JSON.stringify(i).includes('Clés ajustées')))); await page.evaluate(() => Undo.undo()); await page.waitForTimeout(80); assert.deepEqual((await keysOf()).map(k => k[1]), [0, 20, 0, -20, 0]); await chips();
});
