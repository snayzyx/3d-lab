import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, makeParts, newProject, runTool, snapshot } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(); page = lab.page; await page.evaluate(() => { try { Lab.AiEdit.end(); } catch {} }); });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });

const run = (name, input, target) => runTool(page, name, input, target);
const make = (spec, target) => makeParts(page, spec, target);
const uuid = id => page.evaluate(id => [...Group.all, ...Outliner.elements].find(n => n.uuid.startsWith(id)).uuid, id);
const node = id => page.evaluate(id => { const n = [...Group.all, ...Outliner.elements].find(n => n.uuid.startsWith(id)); return n && { name: n.name, from: n.from?.slice(), to: n.to?.slice(), rotation: n.rotation?.slice(), origin: n.origin?.slice(), parent: n.parent?.name ?? 'root' }; }, id);

const SWORD = {
	groups: [{ key: 'sword', name: 'épée' }, { key: 'blade', name: 'lame longue', parent: 'sword', origin: [8, 6, 8] }],
	cubes: [
		{ key: 'edge', name: 'tranchant', parent: 'blade', from: [7, 6, 7.5], to: [9, 20, 8.5], color: '#9fe8ff' },
		{ key: 'guard', name: 'garde', parent: 'sword', from: [4, 5, 7], to: [12, 6, 9], color: '#335577' },
	],
};

for (const [format, version] of [['java_block', '1.9.0'], ['java_block', '1.21.6'], ['java_block', '1.21.11'], ['java_block', '26.3'], ['modded_entity'], ['bedrock'], ['free']]) {
	describe(`${format} ${version ?? ''}`, () => {
		const limited = ['1.9.0', '1.21.6'].includes(version);
		let ids;
		before(async () => {
			await newProject(page, format, version);
			const input = structuredClone(SWORD);
			if (format == 'modded_entity') input.cubes[0].from[2] = 7, input.cubes[0].to[2] = 8;
			const result = await make(input);
			assert.equal(result.error, false, result.text);
			ids = result.data.ids;
		});
		test('creates named, grouped parts', async () => {
			const strict = ['modded_entity', 'bedrock'].includes(format);
			assert.equal((await node(ids.blade)).name, strict ? 'lame_longue' : 'lame longue');
			assert.equal((await node(ids.blade)).parent, strict ? 'epee' : 'épée');
			assert.deepEqual((await node(ids.edge)).to.slice(0, 2), [9, 20]);
		});
		test('rotation limits follow the format and version', async () => {
			assert.equal((await run('update', { items: [{ id: ids.guard, rotation: [0, 30, 0] }] })).error, version == '1.9.0');
			assert.equal((await run('update', { items: [{ id: ids.guard, rotation: [10, 30, 0] }] })).error, limited);
			assert.equal((await run('update', { items: [{ id: ids.guard, rotation: [0, 60, 0] }] })).error, limited);
			assert.equal((await run('update', { items: [{ id: ids.guard, rotation: [0, 22.5, 0] }] })).error, false);
		});
		test('group rotation is refused where the export would lose it', async () => {
			assert.equal((await run('update', { items: [{ id: ids.blade, rotation: [0, 0, 15] }] })).error, format == 'java_block');
		});
		test('get_project reports ids, limits and names', async () => {
			const { text } = await run('get_project', {});
			for (const id of Object.values(ids)) assert.ok(text.includes(id.slice(0, 8)));
			if (limited) assert.match(text, /one axis/);
			if (format == 'java_block') assert.match(text, /-16.*32/);
		});
	});
}

describe('selection and safety', () => {
	let ids;
	before(async () => { await newProject(page, 'java_block', '26.3'); ids = (await make(SWORD)).data.ids; });

	test('a neighbour of the target cannot change', async () => {
		const target = { nodes: [await uuid(ids.blade)], faces: {} };
		const start = await snapshot(page);
		for (const [tool, input] of [
			['update', { items: [{ id: ids.edge, to: [10, 20, 8.5] }, { id: ids.guard, to: [13, 6, 9] }] }],
			['delete', { ids: [ids.guard] }],
			['duplicate', { ids: [ids.guard] }],
			['build', { script: `repaint('${ids.guard}',mat('r','#ff0000'))` }], ['build', { script: `remove('${ids.guard}')` }],
			['build', { script: `anim('a',1,k=>k.rot('*',{0:[0,0,0],1:[0,9,0]}))` }],
		]) {
			const result = await run(tool, input, target);
			assert.equal(result.error, true, tool + ' ' + result.text);
			assert.deepEqual(await snapshot(page), start, tool);
		}
		const ok = await run('update', { items: [{ id: ids.edge, from: [6, 6, 7.5], to: [10, 20, 8.5] }] }, target);
		assert.equal(ok.error, false, ok.text);
	});
	test('parts created in a turn stay editable in that turn', async () => {
		const errors = await page.evaluate(async uuid => {
			const target = { nodes: [uuid], faces: {} };
			Lab.AiEdit.start('Claude');
			const made = await Lab.runTool('build', { script: `box('gemme',mat('g','#ff0000'),[8,21,8],[2,1,2])` }, target);
			const id = Cube.all.find(c => c.name == 'gemme').uuid;
			const moved = await Lab.runTool('update', { items: [{ id, move: [0, 1, 0] }] }, target);
			Lab.AiEdit.end();
			const gem = Cube.all.find(c => c.name == 'gemme');
			return [made.isError, moved.isError, gem.from[1], gem.parent.name];
		}, await uuid(ids.edge));
		assert.deepEqual(errors, [undefined, undefined, 22, 'lame longue']);
	});
	test('one bad item cancels the whole call', async () => {
		const start = await snapshot(page);
		const good = `mat('m','#ffffff');box('ok','m',[8,0,8],[1,1,1]);`;
		for (const rest of [
			`box('b','m',[0,null,0],[1,1,1])`, `box('b','m',[0,0,0],[-1,1,1])`, `box('b','m',[0,0,0],[1,1])`, `into('nope',()=>{})`,
			`box('b','m',[8,0,8],[80,1,1])`, `mat('n','bleu')`, `box('b','m',['a',0,0],[1,1,1])`, `box('b','inconnu',[8,0,8],[1,1,1])`, `box('b','m',[1e12,0,8],[1,1,1])`, `oups(`, `throw 1`,
		]) {
			const bad = good + rest;
			const result = await run('build', { script: bad });
			assert.equal(result.error, true, rest);
			assert.match(result.text, /Nothing was changed/);
			assert.deepEqual(await snapshot(page), start);
		}
		assert.equal((await run('update', { items: [{ id: ids.edge, move: [0, 1, 0] }, { id: 'ffffffff', move: [0, 1, 0] }] })).error, true);
		assert.deepEqual(await snapshot(page), start);
		assert.equal((await run('nope', {})).error, true);
	});
	test('a failure in the middle of a change restores the project', async () => {
		const start = await snapshot(page);
		const message = await page.evaluate(() => {
			Lab.AiEdit.start('Claude');
			try { Lab.AiEdit.mutate(() => { new Cube({ name: 'half' }).init(); Cube.all[0].from[0] = 1; throw new Error('boom'); }); } catch (err) { return err.message; } finally { Lab.AiEdit.end(); }
		});
		assert.equal(message, 'boom');
		assert.deepEqual(await snapshot(page), start);
	});
	test('a locked part is refused with an explanation', async () => {
		await page.evaluate(() => { Cube.all.find(c => c.name == 'garde').locked = true; });
		for (const [tool, input] of [['update', { items: [{ id: ids.guard, move: [0, 1, 0] }] }], ['delete', { ids: [ids.guard] }], ['delete', { ids: [ids.sword] }]]) {
			const result = await run(tool, input);
			assert.equal(result.error, true);
			assert.match(result.text, /locked/);
		}
		await page.evaluate(() => { Cube.all.find(c => c.name == 'garde').locked = false; });
	});
	test('mirrored duplicate is symmetric', async () => {
		const made = (await make({ cubes: [{ key: 'w', name: 'aile gauche', from: [1, 0, 2], to: [4, 1, 5], rotation: [0, 0, 20], origin: [4, 0, 2], color: '#ffffff' }] })).data.ids;
		const copy = await run('duplicate', { ids: [made.w], mirror: 'x', name: 'aile droite' });
		assert.equal(copy.error, false, copy.text);
		const c = await node(copy.data.ids[made.w.slice(0, 8)]), w = await node(made.w), near = (a, b) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < 0.002, `${a} / ${b}`));
		near(c.from, [16 - w.to[0], w.from[1], w.from[2]]); near(c.to, [16 - w.from[0], w.to[1], w.to[2]]); near(c.origin, [16 - w.origin[0], w.origin[1], w.origin[2]]);
		assert.deepEqual([w.rotation, c.rotation, c.name], [[0, 0, 20], [0, 0, -20], 'aile droite']);
	});
	test('moving and scaling a group carries its content', async () => {
		await newProject(page, 'bedrock');
		const made = (await make({ groups: [{ key: 'g', name: 'g', origin: [0, 0, 0] }], cubes: [{ key: 'c', name: 'c', parent: 'g', from: [0, 0, 0], to: [2, 2, 2] }] })).data.ids;
		await run('update', { items: [{ id: made.g, scale: [2, 1, 1], scale_center: [0, 0, 0] }] });
		await run('update', { items: [{ id: made.g, move: [0, 5, 0] }] });
		assert.deepEqual(await node(made.c).then(c => [c.from, c.to]), [[0, 5, 0], [4, 7, 2]]);
		assert.deepEqual((await node(made.g)).origin, [0, 5, 0]);
	});
	test('a group cannot be moved into itself', async () => {
		const made = (await make({ groups: [{ key: 'a', name: 'a' }, { key: 'b', name: 'b', parent: 'a' }] })).data.ids;
		assert.equal((await run('update', { items: [{ id: made.a, parent: made.b }] })).error, true);
	});
});

test('misplaced or absurd values are refused instead of ignored', async () => {
	await newProject(page, 'free');
	const { data } = await make({ cubes: [{ key: 'a', name: 'a', from: [0, 0, 0], to: [2, 2, 2] }] });
	const id = data.ids.a, before = await snapshot(page), history = await page.evaluate(() => Undo.history.length);
	for (const [tool, input, message] of [
		['update', { items: [{ id, color: '#ff0000' }] }, /repaint/],
		['update', { items: [] }, /empty/],
		['duplicate', { ids: [id], mirror: 'x', mirror_center: 'abc' }, /number/],
		['duplicate', { ids: [id], mirror: 'x', mirror_center: 1e12 }, /too far/],
		['update', { items: [{ id, scale: [4000, 1, 1], scale_center: [50, 0, 0] }] }, /too far/],
	]) {
		const result = await run(tool, input);
		assert.ok(result.error, JSON.stringify(input)); assert.match(result.text, message);
	}
	assert.deepEqual(await snapshot(page), before);
	assert.equal(await page.evaluate(() => Undo.history.length), history);
});
