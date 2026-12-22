import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject, snapshot } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(); page = lab.page; });
after(() => lab?.close());
beforeEach(() => newProject(page, 'bedrock'));

const buildSeed = () => page.evaluate(() => {
	const group = new Group({ name: 'seed' }).init();
	const cube = new Cube({ name: 'old', from: [1, 0, 1], to: [3, 2, 3] }).addTo(group).init();
	const animation = new Animation({ name: 'idle', length: 1 }).add(false);
	animation.getBoneAnimator(group).addKeyframe({ channel: 'rotation', time: 0, data_points: [{ x: 10, y: 0, z: 0 }] });
	Canvas.updateAll();
	return { group: group.uuid, cube: cube.uuid };
});

test('several changes make one history entry that undoes and redoes exactly', async () => {
	const seed = await buildSeed();
	const start = await snapshot(page);
	const added = await page.evaluate(({ cube }) => {
		const { AiEdit } = window.Lab;
		const before = Undo.history.length;
		AiEdit.start('Claude');
		AiEdit.mutate(() => { const g = new Group({ name: 'arm' }).init(); new Cube({ name: 'a', from: [0, 0, 0], to: [2, 2, 2] }).addTo(g).init(); });
		AiEdit.mutate(() => { new Texture({ name: 't', width: 16, height: 16 }).fromDataURL(document.createElement('canvas').toDataURL()).add(false); });
		AiEdit.mutate(() => { OutlinerNode.uuids[cube].remove(); });
		const created = AiEdit.end();
		return { entries: Undo.history.length - before, created };
	}, seed);
	assert.deepEqual(added, { entries: 1, created: true });
	await page.waitForTimeout(100);
	const end = await snapshot(page);
	assert.notDeepEqual(end, start);
	await page.evaluate(() => Undo.undo());
	assert.deepEqual(await snapshot(page), start);
	await page.evaluate(() => Undo.redo());
	await page.waitForTimeout(100);
	assert.deepEqual(await snapshot(page), end);
});

test('removing an animated group is undone with its animation', async () => {
	const seed = await buildSeed();
	const start = await snapshot(page);
	await page.evaluate(({ group }) => {
		const { AiEdit } = window.Lab;
		AiEdit.start('Claude');
		AiEdit.mutate(() => OutlinerNode.uuids[group].remove(false));
		AiEdit.end();
	}, seed);
	assert.equal(await page.evaluate(() => Group.all.length), 0);
	await page.evaluate(() => Undo.undo());
	assert.deepEqual(await snapshot(page), start);
});

test('a session without changes leaves no history entry', async () => {
	const result = await page.evaluate(() => {
		const { AiEdit } = window.Lab;
		const before = Undo.history.length;
		AiEdit.start('Claude');
		return [AiEdit.end(), Undo.history.length - before, AiEdit.active, !!Undo.current_save];
	});
	assert.deepEqual(result, [false, 0, false, false]);
});

test('manual edits, undo and redo are refused during a session, and work again after', async () => {
	const result = await page.evaluate(() => {
		const { AiEdit } = window.Lab;
		BarItems.add_cube.click();
		AiEdit.start('Claude');
		let refused = false;
		try { BarItems.add_cube.click(); } catch (err) { refused = true; }
		Undo.undo();
		const during = Cube.all.length;
		AiEdit.end();
		Undo.undo();
		return { refused, during, after: Cube.all.length };
	});
	assert.deepEqual(result, { refused: true, during: 1, after: 0 });
});

test('a change that throws keeps the session usable and closable', async () => {
	const result = await page.evaluate(() => {
		const { AiEdit } = window.Lab;
		AiEdit.start('Claude');
		let message;
		try { AiEdit.mutate(() => { throw new Error('boom'); }); } catch (err) { message = err.message; }
		AiEdit.end();
		BarItems.add_cube.click();
		return [message, AiEdit.active, Cube.all.length];
	});
	assert.deepEqual(result, ['boom', false, 1]);
});

test('mirror modeling never touches the other side', async () => {
	const names = await page.evaluate(() => {
		const { AiEdit } = window.Lab;
		BarItems.mirror_modeling.set(true);
		AiEdit.start('Claude');
		AiEdit.mutate(() => { new Cube({ name: 'left', from: [3, 0, 0], to: [5, 2, 2] }).init(); });
		AiEdit.end();
		BarItems.mirror_modeling.set(false);
		return Cube.all.map(c => c.name);
	});
	assert.deepEqual(names, ['left']);
});
