import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { launchApp, newProject, snapshot, fakeClaude, script, scriptFor } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(fakeClaude()); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });

const send = (text, options = {}) => page.evaluate(([text, options]) => Lab.Turn.send({ text, images: [], target: null, ...options }), [text, options]);
const make = spec => ({ tool: 'build', input: { script: scriptFor(spec).script } });
const cube = name => make({ cubes: [{ name, from: [0, 0, 0], to: [2, 2, 2] }] });
const until = condition => page.waitForFunction(condition, null, { timeout: 8000, polling: 20 });
const names = () => page.evaluate(() => Cube.all.map(c => c.name));
const items = () => page.evaluate(() => JSON.parse(JSON.stringify(Lab.Turn.conversation.items)));

test('one message with several tools is one undo step', async () => {
	await newProject(page, 'java_block', '26.3');
	const start = await snapshot(page);
	const history = await page.evaluate(() => Undo.history.length);
	await send(script({ text: 'Voici.' }, cube('a'), cube('b'), cube('c')));
	assert.deepEqual(await names(), ['a', 'b', 'c']);
	assert.equal(await page.evaluate(() => Undo.history.length), history + 1);
	await page.evaluate(() => Undo.undo());
	const end = await snapshot(page);
	assert.deepEqual(end.elements, start.elements); assert.deepEqual(end.textures, start.textures);
	const roles = (await items()).map(i => i.role);
	assert.deepEqual(roles, ['user', 'claude', 'action', 'action', 'action']);
});
test('an answer without changes adds no undo step', async () => {
	const history = await page.evaluate(() => Undo.history.length);
	await send(script({ text: 'Bonjour' }));
	assert.equal(await page.evaluate(() => Undo.history.length), history);
	assert.equal((await items()).at(-1).text, 'Bonjour');
});
test('stop keeps what is done, in one undo step', async () => {
	await newProject(page, 'java_block', '26.3');
	const turn = send(script(cube('kept'), { wait: 6000 }, cube('never')));
	await until(() => Cube.all.length == 1);
	const start = Date.now();
	await page.evaluate(() => Lab.Turn.stop());
	await turn;
	assert.ok(Date.now() - start < 2000);
	assert.deepEqual(await names(), ['kept']);
	assert.equal(await page.evaluate(() => Lab.Turn.busy || Lab.AiEdit.active || !!Project.locked), false);
	await page.evaluate(() => Undo.undo());
	assert.deepEqual(await names(), []);
});
test('a crash in the middle leaves a usable editor and a clear message', async () => {
	await send(script(cube('x'), { tool: 'get_project', crash_during: true }));
	assert.deepEqual(await names(), ['x']);
	const last = (await items()).at(-1);
	assert.equal(last.role, 'notice'); assert.equal(last.retry, true);
	await page.evaluate(() => { BarItems.add_cube.click(); Undo.undo(); Undo.undo(); });
	assert.deepEqual(await names(), []);
	await send(script({ text: 'de retour' }));
	assert.equal((await items()).at(-1).text, 'de retour');
});
test('the target is the one at sending time, and Claude is told about it', async () => {
	await newProject(page, 'java_block', '26.3');
	await send(script(make({ cubes: [{ name: 'lame', from: [0, 0, 0], to: [2, 2, 2] }, { name: 'garde', from: [4, 0, 0], to: [6, 2, 2] }] })));
	const [blade, guard] = await page.evaluate(() => Cube.all.map(c => c.uuid));
	const target = { nodes: [blade], faces: {} };
	const turn = page.evaluate(async ([text, target, guard]) => { const done = Lab.Turn.send({ text, images: [], target }); target.nodes[0] = guard; await done; },
		[script({ echo: true }, { tool: 'update', input: { items: [{ id: guard.slice(0, 8), move: [0, 1, 0] }] }, report: true }, { tool: 'update', input: { items: [{ id: blade.slice(0, 8), move: [0, 1, 0] }] } }), target, guard]);
	await turn;
	assert.deepEqual(await page.evaluate(() => Cube.all.map(c => c.from[1])), [1, 0]);
	const told = (await items()).filter(i => i.role == 'claude').map(i => i.text).join('');
	assert.match(told, /only change these/); assert.ok(told.includes(blade.slice(0, 8))); assert.match(told, /outside the user's selection/);
});
test('redo asks for a new version of the selection', async () => {
	const blade = await page.evaluate(() => Cube.all[0].uuid);
	await send('', { redo: true, target: { nodes: [blade], faces: {} } });
	const user = (await items()).filter(i => i.role == 'user').at(-1);
	assert.equal(user.redo, true); assert.deepEqual(user.targets, ['lame']);
});
test('at most four looks per message', async () => {
	const start = (await items()).length;
	await send(script(...[1, 2, 3, 4, 5].map(() => ({ tool: 'look', input: { views: ['front'] }, report: true }))));
	const text = (await items()).slice(start).filter(i => i.role == 'claude').map(i => i.text).join('');
	assert.match(text, /isError/); assert.match(text, /looked four times/);
	assert.equal(text.match(/"image"/g).length, 4);
});
test('a look that shows nothing does not count', async () => {
	await newProject(page, 'free');
	const look = { tool: 'look', input: { views: ['front'] }, report: true };
	await send(script(look, look, { tool: 'look', input: { part: 'rien' } }, cube('a'), look, look, look, look));
	assert.equal((await items()).filter(i => i.role == 'claude').map(i => i.text).join('').match(/"image"/g).length, 4);
});
test('a request goes on in its project, whatever the user opens meanwhile', async () => {
	await newProject(page, 'free');
	const leave = kind => page.evaluate(kind => {
		if (kind == 'none') Interface.tab_bar.openNewTab();
		else ModelProject.all.find(p => p != Project).select();
		return Project ? Project.uuid : null;
	}, kind);
	const mine = await page.evaluate(() => Project.uuid);
	for (const kind of ['none', 'other']) {
		await page.evaluate(id => ModelProject.all.find(p => p.uuid == id).select(), mine);
		const count = (await names()).length, history = await page.evaluate(() => Undo.history.length);
		const turn = send(script(cube('a'), { wait: 600 }, cube('b'), { text: 'Fini.' }));
		await page.waitForFunction(count => Cube.all.length == count + 1, count);
		const there = await leave(kind);
		await turn;
		assert.equal(await page.evaluate(() => Project ? Project.uuid : null), there);
		await page.evaluate(id => ModelProject.all.find(p => p.uuid == id).select(), mine);
		assert.equal((await names()).length, count + 2);
		assert.equal(await page.evaluate(() => Undo.history.length), history + 1);
		assert.equal((await items()).at(-1).text, 'Fini.');
	}
});
test('images are passed on', async () => {
	await send(script({ echo: true }), { images: [{ data: 'QUJD', mimeType: 'image/png' }] });
	assert.match((await items()).at(-1).text, /"media_type":"image\/png","data":"QUJD"/);
});
test('other tabs and new projects stay available; closing the project asks first', async () => {
	await newProject(page, 'bedrock');
	const [mine, count] = await page.evaluate(() => [Project.uuid, ModelProject.all.length]);
	const turn = send(script({ wait: 6000 }));
	await until(() => Lab.Turn.busy);
	assert.equal(await page.evaluate(() => { const other = ModelProject.all[0]; other.select(); return Project == other; }), true);
	await newProject(page, 'free');
	assert.equal(await page.evaluate(() => ModelProject.all.length), count + 1);
	await page.evaluate(() => Project.close(true));
	await page.evaluate(id => ModelProject.all.find(p => p.uuid == id).select(), mine);
	// keep working
	const refused = page.evaluate(() => Project.close(true));
	await page.locator('dialog#lab_stop_confirm').waitFor();
	await page.locator('dialog#lab_stop_confirm button').nth(1).click();
	assert.equal(await refused, false);
	assert.equal(await page.evaluate(() => Lab.Turn.busy), true);
	// stop and close
	const closed = page.evaluate(() => Project.close(true));
	await page.locator('dialog#lab_stop_confirm').waitFor();
	await page.locator('dialog#lab_stop_confirm button').nth(0).click();
	assert.equal(await closed, true);
	await turn;
	assert.equal(await page.evaluate(() => ModelProject.all.length), count - 1);
});
test('a conversation comes back with its file, and is not stored in the file', async () => {
	await newProject(page, 'bedrock');
	await send(script({ text: 'mémorable' }));
	const file = path.join(lab.userData, 'modèle.bbmodel');
	await page.evaluate(async file => { Project.save_path = file; Codecs.project.write(Codecs.project.compile(), file); await Lab.Conversations.settled(); await Project.close(true); }, file);
	assert.doesNotMatch(await fs.readFile(file, 'utf8'), /mémorable|SCRIPT/);
	await page.evaluate(file => Blockbench.read([file], {}, files => loadModelFile(files[0])), file);
	await until(() => Lab.Turn.conversation?.items.length);
	assert.equal((await items()).at(-1).text, 'mémorable');
	assert.equal(await page.evaluate(() => Lab.Turn.conversation.session_id), 'fake-session');
	await page.evaluate(() => Lab.Turn.clear());
	assert.deepEqual(await items(), []);
	assert.equal(await page.evaluate(() => Lab.Turn.conversation.session_id), null);
});

test('a part replaced by delete then create stays in its group and stays selected', async () => {
	await newProject(page, 'bedrock');
	await send(script(make({ groups: [{ key: 'g', name: 'epee' }], cubes: [{ name: 'lame', parent: 'g', from: [0, 0, 0], to: [2, 9, 2] }, { name: 'garde', parent: 'g', from: [4, 0, 0], to: [6, 2, 2] }] })));
	const blade = await page.evaluate(() => { Cube.all[0].select(); return Cube.all[0].uuid; });
	await send(script({ tool: 'delete', input: { ids: [blade] } }, cube('lame neuve')), { redo: true, target: { nodes: [blade], faces: {} } });
	assert.deepEqual(await page.evaluate(() => Cube.all.map(c => [c.name, c.parent.name ?? 'root'])), [['garde', 'epee'], ['lame neuve', 'epee']]);
	await until(() => document.querySelector('[data-ai=chip]')?.innerText.trim() == 'lame neuve');
	assert.deepEqual(await page.evaluate(() => Lab.Chat.target().nodes.map(id => OutlinerNode.uuids[id].name)), ['lame neuve']);
});
test('the user can convert the format meanwhile: Claude hears about it and goes on', async () => {
	await newProject(page, 'bedrock');
	const turn = send(script(cube('a'), { wait: 600 }, { ...cube('b'), report: true }));
	await until(() => Cube.all.length == 1);
	await page.evaluate(() => { Formats.free.convertTo(); });
	await turn;
	assert.deepEqual([await page.evaluate(() => Format.id), await names()], ['free', ['a', 'b']]);
	assert.match((await items()).filter(i => i.role == 'claude').map(i => i.text).join(''), /by hand.*converted to free/);
	await page.evaluate(() => Undo.undo());
	assert.deepEqual(await names(), ['a']);
});
test('Claude works and looks in edit mode, and the user keeps theirs', async () => {
	await newProject(page, 'java_block', '26.3');
	await page.evaluate(() => { Modes.options.display.select(); window.modes = []; Blockbench.on('finished_edit', window.note_mode = () => modes.push(Modes.selected.id)); });
	await send(script(cube('a')));
	assert.deepEqual(await page.evaluate(() => { Blockbench.removeListener('finished_edit', note_mode); return [modes, Modes.selected.id]; }), [['edit'], 'display']);
});
test('the computer stays awake while Claude works, and only then', async () => {
	const awake = () => lab.app.evaluate(({ powerSaveBlocker }) => Array.from({ length: 200 }, (_, id) => powerSaveBlocker.isStarted(id)).filter(Boolean).length);
	await newProject(page, 'java_block', '26.3');
	assert.equal(await awake(), 0);
	const turn = send(script({ wait: 60000 }));
	await until(() => Lab.Turn.busy); await new Promise(resolve => setTimeout(resolve, 600));
	assert.equal(await awake(), 1);
	await page.evaluate(() => Lab.Turn.stop()); await turn;
	assert.equal(await awake(), 0);
	await send(script(cube('a')));
	assert.equal(await awake(), 0);
});
