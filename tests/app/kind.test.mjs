/** Claude chooses the kind of project, and opens another one for another model. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject, fakeClaude, script } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(fakeClaude()); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });
const el = name => page.locator(`#ai_chat [data-ai="${name}"]`);
const idle = () => page.waitForFunction(() => !Lab.Turn.busy, null, { polling: 20 });
const say = async (...steps) => { await el('input').fill(script(...steps)); await el('input').press('Enter'); await idle(); };
const build = (code, rest = {}) => ({ tool: 'build', report: true, input: { script: `mat('m','#888');${code}`, ...rest } });
const BOX = "box('a','m',[0,0,0],[2,2,2])";
const leave = () => page.evaluate(() => { Interface.tab_bar.openNewTab(); });
const now = () => page.evaluate(() => ({ format: Format.id, cubes: Cube.all.map(c => c.name), box_uv: Project.box_uv, center: Format.centered_grid, projects: ModelProject.all.length }));
const items = () => page.evaluate(() => JSON.parse(JSON.stringify(Lab.Turn.conversation.items)));

test('each kind can be chosen with the first build', async () => {
	for (const format of ['free', 'bedrock', 'modded_entity', 'java_block']) {
		await leave();
		await say(build(BOX, { format }));
		const state = await now();
		assert.equal(state.format, format); assert.deepEqual(state.cubes, ['a']);
		await page.evaluate(() => Undo.undo()); assert.equal((await now()).cubes.length, 0);
		await page.evaluate(() => Undo.redo()); assert.equal((await now()).cubes.length, 1);
	}
	assert.ok(await page.evaluate(() => ModelProject.all.filter(p => p.format.id == 'bedrock').every(p => p.BedrockEntityManager)));
});
test('a choice made after nothing was built replaces the one before', async () => {
	await leave();
	await say(build('nimporte()', { format: 'java_block' }), build(BOX, { format: 'bedrock' }));
	assert.equal((await now()).format, 'bedrock');
	assert.equal((await items()).filter(i => /Type choisi/.test(i.text)).length, 1, 'only the choice that counts is told');
	await page.evaluate(() => Undo.undo());
	await say(build(BOX, { format: 'free' }));
	assert.deepEqual([(await now()).format, (await now()).cubes.length], ['free', 1]);
});
test('without a choice, the script tells', async () => {
	await leave(); await say(build(BOX)); assert.equal((await now()).format, 'free');
	await leave(); await say(build(BOX + ";display('tool')")); assert.equal((await now()).format, 'java_block');
});
test('Claude is told about the kinds only while there is a choice', async () => {
	await leave(); await say({ echo: true });
	assert.match((await items()).at(-1).text, /Format: not chosen yet.*java_block.*free.*bedrock.*modded_entity/s);
	await say(build(BOX, { format: 'free' })); await say({ echo: true });
	assert.doesNotMatch((await items()).at(-1).text, /not chosen yet/);
	assert.equal(await page.evaluate(() => 'lab_undecided' in Codecs.project.compile({ raw: true })), false);
});
test('a project the user opened keeps its kind', async () => {
	await newProject(page, 'bedrock');
	await say(build(BOX, { format: 'java_block' }));
	assert.equal((await now()).format, 'bedrock');
	assert.match((await items()).map(i => i.text).join(), /already bedrock/);
	assert.deepEqual((await now()).cubes, []);
	await say(build(BOX, { format: 'bedrock' })); assert.deepEqual((await now()).cubes, ['a']);
	await leave(); await say(build(BOX, { format: 'nimporte' }));
	assert.match((await items()).map(i => i.text).join(), /java_block, free, bedrock or modded_entity/);
});
test('another model gets its own project, with the same message', async () => {
	await leave(); await say(build("box('robot','m',[0,0,0],[2,2,2])", { format: 'free' }));
	const before = await now();
	// The stand-in plays the same script twice: the second time, the project is new
	await say({ tool: 'new_model', report: true, input: { brief: 'même gris que le robot' } }, build("box('epee','m',[8,0,8],[1,9,1])", { format: 'java_block' }), { echo: true });
	await page.waitForFunction(() => Cube.all[0]?.name == 'epee' && !Lab.Turn.busy, null, { polling: 20 });
	const state = await now();
	assert.deepEqual([state.format, state.cubes, state.projects], ['java_block', ['epee'], before.projects + 1]);
	const list = await items();
	assert.equal(list[0].role, 'user'); assert.equal(list.filter(i => i.role == 'user').length, 1);
	assert.match(list.at(-1).text, /même gris que le robot/);
	const old = await page.evaluate(() => { const p = ModelProject.all.at(-2); return [p.elements.map(e => e.name), JSON.parse(JSON.stringify(Lab.Conversations.peek(p).items)).at(-1), p.locked]; });
	assert.deepEqual(old[0], ['robot']); assert.equal(old[1].role, 'notice'); assert.match(old[1].text, /autre onglet/); assert.ok(!old[2]);
});
test('no new project after a change, for a selection, or in an empty one', async () => {
	const count = (await now()).projects;
	await say(build(BOX.replace("'a'", "'b'")), { tool: 'new_model', report: true, input: {} });
	assert.match((await items()).map(i => i.text).join(), /already changed/);
	await page.evaluate(() => Cube.all[0].select()); await el('chip').first().waitFor();
	await say({ tool: 'new_model', report: true, input: {} });
	assert.match((await items()).map(i => i.text).join(), /selected/);
	assert.equal((await now()).projects, count);
	await leave(); await say({ tool: 'new_model', report: true, input: {} });
	assert.match((await items()).map(i => i.text).join(), /is empty/);
	assert.equal((await now()).projects, count + 1);
});
