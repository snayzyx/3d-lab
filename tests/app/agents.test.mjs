/** Several agents at once, and an editor that stays free while they work. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject, fakeClaude, script, scriptFor } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(fakeClaude()); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });

const el = name => page.locator(`#ai_chat [data-ai="${name}"]`);
const make = spec => ({ tool: 'build', input: { script: scriptFor(spec).script } });
const cube = (name, y = 0) => make({ cubes: [{ name, from: [0, y, 0], to: [2, y + 2, 2] }] });
const until = (condition, arg) => page.waitForFunction(condition, arg, { timeout: 8000, polling: 20 });
/** Starts a request in the open project and does not wait for it */
const start = (...steps) => page.evaluate(text => { const project = Project; (window.jobs ??= {})[project.uuid] = Lab.Turn.send({ text, images: [], target: null }); return project.uuid; }, script(...steps));
const finish = id => page.evaluate(id => window.jobs[id], id);
const open = async format => { await newProject(page, format); return page.evaluate(() => Project.uuid); };
const show = id => page.evaluate(id => ModelProject.all.find(p => p.uuid == id).select(), id);
const current = () => page.evaluate(() => Project && Project.uuid);
const inside = id => page.evaluate(id => { const p = ModelProject.all.find(p => p.uuid == id); return { cubes: p.elements.map(e => e.name), undo: p.undo.history.map(e => e.action), items: JSON.parse(JSON.stringify(Lab.Conversations.peek(p)?.items ?? [])) }; }, id);
const said = async id => (await inside(id)).items.filter(i => i.role == 'claude').map(i => i.text).join('');
/** What the user would have seen, frame by frame */
const watch = () => page.evaluate(() => { window.seen = new Set(); window.watching = true; const look = () => { seen.add([Project && Project.uuid, Modes.selected.id, document.querySelector('.project_tab.selected label:not(.project_tab_session_badge)')?.textContent.trim()].join('|')); if (watching) requestAnimationFrame(look); }; look(); });
const frames = () => page.evaluate(() => { watching = false; return [...seen]; });

test('two agents work at the same time, each in its own tab, and the user sees none of it', async () => {
	const a = await open('free'); await start(cube('a1'), { wait: 300 }, cube('a2', 4), { wait: 300 }, cube('a3', 8), { text: 'Fini A.' });
	const b = await open('java_block'); await start(cube('b1'), { wait: 200 }, cube('b2', 4), { wait: 300 }, { text: 'Fini B.' });
	const mine = await open('bedrock');
	await page.evaluate(() => { BarItems.add_cube.click(); Cube.all[0].name = 'à moi'; Preview.selected.camera.position.set(11, 22, 33); });
	await watch();
	assert.deepEqual(await page.evaluate(ids => ids.map(id => Lab.Turn.isBusy(ModelProject.all.find(p => p.uuid == id))), [a, b, mine]), [true, true, false]);
	assert.equal(await page.locator('.project_tab.ai_working').count(), 2);
	await Promise.all([finish(a), finish(b)]);
	assert.equal((await frames()).length, 1, 'no frame shows another project');
	assert.deepEqual((await inside(a)).cubes, ['a1', 'a2', 'a3']); assert.deepEqual((await inside(b)).cubes, ['b1', 'b2']); assert.deepEqual((await inside(mine)).cubes, ['à moi']);
	assert.equal((await inside(a)).undo.length, 1); assert.equal((await inside(b)).undo.length, 1);
	assert.equal(await said(a), 'Fini A.'); assert.equal(await said(b), 'Fini B.');
	assert.equal(await current(), mine);
	const [camera, selected] = await page.evaluate(() => [Preview.selected.camera.position.toArray().map(Math.round), Cube.selected.map(c => c.name)]);
	assert.deepEqual([camera, selected], [[11, 22, 33], ['à moi']]);
	assert.equal(await page.locator('.project_tab.ai_working').count(), 0); assert.equal(await page.locator('.project_tab.ai_done').count(), 2);
	await show(a); await until(() => document.querySelectorAll('.project_tab.ai_done').length == 1);
	await page.evaluate(() => Undo.undo()); assert.deepEqual((await inside(a)).cubes, []);
});
test('the user changes the same model by hand while Claude works', async () => {
	const id = await open('free'); await start(cube('a'), { wait: 700 }, cube('b', 4), { tool: 'get_project', report: true }, cube('c', 8));
	await until(() => Cube.all.length == 1);
	await page.evaluate(() => { Undo.initEdit({ elements: [Cube.all[0]] }); Cube.all[0].from[0] = -5; Undo.finishEdit('Étirer'); });
	await finish(id);
	assert.deepEqual((await inside(id)).cubes, ['a', 'b', 'c']);
	assert.equal(await page.evaluate(() => Cube.all[0].from[0]), -5);
	const { undo } = await inside(id); assert.equal(undo.length, 3); assert.equal(undo[1], 'Étirer');
	// Claude first, then the hand, each on its own
	assert.deepEqual(await page.evaluate(() => { Undo.undo(); const one = [Cube.all.length, Cube.all[0].from[0]]; Undo.undo(); return [...one, Cube.all[0].from[0]]; }), [1, -5, 0]);
	await page.evaluate(() => { Undo.redo(); Undo.redo(); });
});
test('Claude hears about what the user did meanwhile', async () => {
	const id = await open('free'); await start(cube('a'), { wait: 600 }, { ...cube('b', 4), report: true }, { ...cube('c', 8), report: true });
	await until(() => Cube.all.length == 1);
	await page.evaluate(() => { Undo.initEdit({ elements: [Cube.all[0]] }); Cube.all[0].from[0] = -5; Undo.finishEdit('Étirer'); });
	await finish(id);
	const text = await said(id); assert.match(text, /by hand.*Étirer/); assert.equal(text.match(/by hand/g).length, 1);
});
test('undoing Claude while it works is possible, and it goes on from there', async () => {
	const id = await open('free'); await start(cube('a'), { wait: 600 }, cube('b', 4));
	await until(() => Cube.all.length == 1); await page.evaluate(() => Undo.undo()); await finish(id);
	assert.deepEqual((await inside(id)).cubes, ['b']);
	await page.evaluate(() => Undo.undo()); assert.deepEqual((await inside(id)).cubes, []);
});
test('Claude waits for the hand to be done: a button held down, an edit in progress, a name being typed', async () => {
	const id = await open('free'); const box = await page.locator('#preview canvas').first().boundingBox();
	await start({ wait: 250 }, cube('a'), { wait: 50 }, cube('b', 4));
	await page.mouse.move(box.x + 60, box.y + 60); await page.mouse.down(); await page.waitForTimeout(900);
	assert.deepEqual((await inside(id)).cubes, []);
	await page.mouse.up(); await finish(id); assert.deepEqual((await inside(id)).cubes, ['a', 'b']);
	await start({ wait: 200 }, cube('c', 8));
	await page.evaluate(() => { Undo.initEdit({ elements: [Cube.all[0]] }); Cube.all[0].from[0] = -3; }); await page.waitForTimeout(700);
	assert.equal((await inside(id)).cubes.length, 2);
	await page.evaluate(() => Undo.finishEdit('Main')); await finish(id);
	assert.deepEqual([(await inside(id)).cubes.length, await page.evaluate(() => Cube.all[0].from[0])], [3, -3]);
	// An edit that somebody forgot does not hold Claude for ever
	await page.evaluate(() => { Undo.initEdit({ elements: [Cube.all[0]] }); }); await start(cube('d', 12)); await finish(id);
	assert.equal((await inside(id)).cubes.length, 4);
});
test('a script that ran on an older state of the model runs again', async () => {
	const id = await open('free'); await page.evaluate(() => { new Group({ name: 'g', origin: [0, 0, 0] }).init(); });
	const slow = `var end=Date.now()+700;while(Date.now()<end);mat('m','#808080');into('g',()=>box('a','m',[0,0,0],[2,2,2]))`;
	await start({ tool: 'build', input: { script: slow } });
	await page.waitForTimeout(350);
	await page.evaluate(() => { const g = Group.all[0]; Undo.initEdit({ group: g, outliner: true }); g.origin = [10, 0, 0]; Undo.finishEdit('Pivot'); Canvas.updateAllBones([g]); });
	await finish(id);
	assert.deepEqual(await page.evaluate(() => Cube.all[0].from), [9, 0, -1]);
});
test('the start screen, a mode, a pose and an animation that plays all come back', async () => {
	const a = await open('free'); await start({ wait: 500 }, cube('a'), { wait: 500 }, cube('b', 4), { wait: 700 }, cube('c', 8), { tool: 'look', input: {} });
	await page.evaluate(() => Interface.tab_bar.openNewTab());
	const home = () => page.evaluate(() => [!!Project, getComputedStyle(document.querySelector('#start_screen')).display, Interface.tab_bar.new_tab.visible, Interface.tab_bar.new_tab.selected]);
	const before = await home(); assert.deepEqual(before, [false, 'block', true, true]);
	await until(id => ModelProject.all.find(p => p.uuid == id).elements.length == 1, a); assert.deepEqual(await home(), before);
	const mine = await open('free');
	await page.evaluate(() => {
		const g = new Group({ name: 'g' }).init(); new Cube({ from: [0, 0, 0], to: [1, 1, 1] }).addTo(g).init();
		const an = new Animation({ name: 'idle', length: 4, loop: 'loop' }).add(false); for (const [time, x] of [[0, 0], [4, 80]]) an.getBoneAnimator(g).addKeyframe({ channel: 'rotation', time, data_points: [{ x, y: 0, z: 0 }] });
		Modes.options.animate.select(); an.select(); Timeline.setTime(0.5); Animator.preview(); Timeline.start();
	});
	await finish(a);
	const [mode, playing, time, x] = await page.evaluate(() => [Modes.selected.id, Timeline.playing, Timeline.time, Group.all[0].mesh.rotation.x]);
	assert.deepEqual([mode, playing, await current()], ['animate', true, mine]); assert.ok(time > 0.6, `${time}`); assert.ok(Math.abs(x) > 0.1);
	assert.equal((await inside(a)).cubes.length, 3);
	await page.evaluate(() => Timeline.pause());
	// In the same project: built at rest, then the pose comes back
	await page.evaluate(() => { Timeline.setTime(2); Animator.preview(); }); await start({ tool: 'build', input: { script: "mat('m','#808080');into('g',()=>box('z','m',[3,0,0],[1,1,1]))" } }); await finish(mine);
	const [m, t, pose, from] = await page.evaluate(() => [Modes.selected.id, Timeline.time, Group.all[0].mesh.rotation.x, Cube.all.find(c => c.name == 'z').from]);
	assert.deepEqual([m, t, from], ['animate', 2, [2.5, 0, -0.5]]); assert.ok(Math.abs(Math.abs(pose) - 40 * Math.PI / 180) < 0.02);
});
test('closing a tab where Claude works asks first, wherever the user is', async () => {
	const a = await open('free'); await start(cube('a'), { wait: 20000 }); const mine = await open('free');
	const close = () => page.evaluate(id => { window.gone = ModelProject.all.find(p => p.uuid == id).close(true); }, a);
	await close(); await page.locator('dialog#lab_stop_confirm').waitFor(); await page.locator('dialog#lab_stop_confirm button').nth(1).click();
	assert.equal(await page.evaluate(() => window.gone), false); assert.equal(await current(), mine);
	await close(); await page.locator('dialog#lab_stop_confirm').waitFor(); await page.locator('dialog#lab_stop_confirm button').nth(0).click();
	assert.equal(await page.evaluate(() => window.gone), true);
	assert.ok(!await page.evaluate(id => ModelProject.all.some(p => p.uuid == id), a)); assert.equal(await current(), mine);
	assert.equal(await page.evaluate(() => Lab.Turn.anyBusy), false);
});
test('closing the window names every project where Claude works', async () => {
	const a = await open('free'); await page.evaluate(() => { Project.name = 'robot'; }); await start({ wait: 20000 });
	const b = await open('free'); await page.evaluate(() => { Project.name = 'hache'; }); await start({ wait: 20000 });
	const close = () => lab.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
	await close(); const dialog = page.locator('dialog#lab_stop_confirm'); await dialog.waitFor();
	assert.match(await dialog.innerText(), /« robot », « hache »/); await dialog.locator('button').nth(1).click();
	assert.deepEqual(await page.evaluate(ids => ids.map(id => Lab.Turn.isBusy(ModelProject.all.find(p => p.uuid == id))), [a, b]), [true, true]);
	await page.evaluate(ids => Promise.all(ids.map(id => Lab.Turn.stop(ModelProject.all.find(p => p.uuid == id)))), [a, b]);
	assert.equal(await page.evaluate(() => Lab.Turn.anyBusy), false);
});
test('another model opened by Claude does not take the user away from where they are', async () => {
	await open('free'); await start(cube('robot')); const a = await current(); await finish(a);
	await start({ wait: 400 }, { tool: 'new_model', input: {} }, cube('epee')); const mine = await open('bedrock'); const count = await page.evaluate(() => ModelProject.all.length);
	await finish(a);
	assert.equal(await current(), mine); assert.equal(await page.evaluate(() => ModelProject.all.length), count + 1);
	assert.deepEqual(await page.evaluate(() => ModelProject.all.at(-1).elements.map(e => e.name)), ['epee']);
});
test('each tab keeps what was being written, and its own stop button', async () => {
	const a = await open('free'); await el('input').fill('pour le robot');
	const b = await open('free'); await page.waitForTimeout(50); assert.equal(await el('input').inputValue(), ''); await el('input').fill('pour la hache');
	await show(a); await until(() => document.querySelector('[data-ai=input]').value == 'pour le robot');
	await start({ wait: 20000 }); await el('stop').waitFor();
	await show(b); await el('send').waitFor(); assert.equal(await el('input').inputValue(), 'pour la hache'); assert.equal(await el('status').count(), 0);
	await show(a); await el('stop').click(); await finish(a); await el('send').waitFor();
});
test('a fifth agent is told to wait', async () => {
	const ids = []; for (let i = 0; i < 5; i++) { ids.push(await open('free')); await start({ wait: 1500 }, cube('x')); }
	await Promise.all(ids.map(finish));
	const ends = await Promise.all(ids.map(inside));
	assert.deepEqual(ends.map(e => e.cubes.length), [1, 1, 1, 1, 0]);
	assert.match(ends[4].items.at(-1).text, /quatre/); assert.equal(ends[4].items.at(-1).retry, true);
});
