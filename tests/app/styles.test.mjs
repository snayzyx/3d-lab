/** The style library: a model the user likes, kept to make others that match it. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchApp, newProject, runTool, fakeClaude, script } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(fakeClaude()); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });
const el = name => page.locator(`#ai_chat [data-ai="${name}"]`);
const until = (fn, arg) => page.waitForFunction(fn, arg, { polling: 20 });
const idle = () => until(() => !Lab.Turn.busy);
const say = async text => { await el('input').fill(text); await el('input').press('Enter'); };
const pick = async id => { await el('style').getByRole('combobox').click(); await el('style').locator(`[data-value="${id}"]`).click(); };
const fresh = async (format = 'free') => { await newProject(page, format); await until(() => !!Lab.Turn.conversation); };
const shown = () => el('style').locator('button > span').innerText().then(t => t.trim());
const last = role => page.evaluate(role => Lab.Turn.conversation.items.findLast(i => i.role == role)?.text, role);
const ECHO = script({ echo: true });
const ids = () => page.evaluate(() => Lab.Styles.all().map(s => s.id));
const crate = async () => { await fresh(); const r = await runTool(page, 'build', { script: `detail(2); mat('or_rubis','#d4a017','metal'); mat('velours','#7a1030','cloth'); box('caisse','or_rubis',[0,0,0],[12,8,10]); box('liseré','velours',[0,8,0],[12.4,1,10.4]); box('serrure','or_rubis',[0,3,-5.5],[2,3,1],{rot:[0,0,45]})` }); assert.equal(r.error, false, r.text); await page.evaluate(() => { Project.name = 'coffre_rubis'; }); };

test('a model is kept as a style, with its picture, materials and measures', async () => {
	await crate();
	await pick('+save');
	const dialog = page.locator('dialog#lab_save_style'); await dialog.waitFor();
	assert.equal(await page.evaluate(() => Dialog.open.getFormResult().name), 'Coffre rubis');
	await page.evaluate(() => Dialog.open.confirm());
	await until(() => Lab.Styles.all().length == 1);
	const [style] = await page.evaluate(() => Lab.Styles.all());
	assert.equal(style.name, 'Coffre rubis'); assert.match(style.picture, /^data:image\/png;base64,.{500}/);
	assert.deepEqual(Object.keys(style.materials).sort(), ['or_rubis', 'velours']); assert.equal(style.detail, 2);
	assert.match(style.measures, /3 boxes/); assert.ok(style.colors.length >= 2);
	assert.equal((await fs.readdir(path.join(lab.userData, 'styles'))).length, 1);
	assert.equal(await page.evaluate(() => Project.saved), false, 'the model itself did not change or get saved');
});
test('a request with a style gives Claude the picture and the materials, once per conversation', async () => {
	await fresh(); const [id] = await ids();
	assert.equal(await shown(), 'Style');
	await pick(id);
	assert.match(await el('style').getByRole('combobox').innerText(), /Coffre rubis/);
	await say('Une épée ' + ECHO); await idle();
	const first = await last('claude');
	assert.match(first, /<style name=\\"Coffre rubis\\">/); assert.match(first, /"type":"image"/); assert.match(first, /3 boxes/);
	assert.match(first, /or_rubis \(metal #d4a017\)/); assert.match(await el('user').last().innerText(), /Style : Coffre rubis/);
	await say('Plus longue ' + ECHO); await idle();
	const second = await page.evaluate(() => Lab.Turn.conversation.items.findLast(i => i.role == 'claude').text);
	assert.doesNotMatch(second, /"type":"image"/); assert.match(second, /or_rubis \(metal #d4a017\)/);
	await el('new').click(); await until(() => !Lab.Turn.conversation.items.length);
	await say('Une hache ' + ECHO); await idle();
	assert.match(await last('claude'), /"type":"image"/, 'a new conversation has not seen it');
});
test('its materials and level of detail work in the new model, which then owns them', async () => {
	await fresh(); await pick((await ids())[0]);
	await say(script({ tool: 'build', input: { script: "box('garde','or_rubis',[0,0,0],[6,2,2])" } })); await idle();
	assert.deepEqual(await page.evaluate(() => [Cube.all.length, Object.keys(Project.lab_materials), Project.lab_detail]), [1, ['or_rubis'], 2]);
	const w = await page.evaluate(() => { const c = Cube.all[0], uv = c.faces.north.uv, t = c.faces.north.getTexture(); return Math.abs(uv[2] - uv[0]) * t.width / t.getUVWidth(); });
	assert.equal(w, 12);
	await pick('');
	await say('Suite ' + ECHO); await idle();
	assert.match(await last('claude'), /or_rubis/); assert.doesNotMatch(await last('claude'), /velours/); assert.match(await last('claude'), /no longer applies/);
});
test('writing the name of a style is enough', async () => {
	await fresh();
	await say('Une pioche dans le style du coffre RUBIS ' + ECHO); await idle();
	assert.match(await last('claude'), /<style name=\\"Coffre rubis\\">/);
	assert.match(await el('style').getByRole('combobox').innerText(), /Coffre rubis/);
	await fresh();
	await say('Un coffre rubis ' + ECHO); await idle();
	assert.doesNotMatch(await last('claude'), /<style/, 'naming the thing is not asking for its style');
});
test('the style chosen on the start screen goes along with the first message', async () => {
	await page.evaluate(() => { Interface.tab_bar.openNewTab(); });
	await until(() => !Project);
	await pick((await ids())[0]); await say('Un bouclier ' + ECHO); await idle();
	assert.match(await last('claude'), /<style name/);
	assert.match(await el('style').getByRole('combobox').innerText(), /Coffre rubis/);
	await fresh();
	assert.equal(await shown(), 'Style', 'each tab has its own');
});
test('a model made elsewhere becomes a style too, from its texture', async () => {
	await fresh();
	await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#aa3344'; x.fillRect(0, 0, 32, 32); const t = new Texture({ name: 'main.png' }).fromDataURL(c.toDataURL()).add(false); BarItems.add_cube.click(); Cube.all[0].applyTexture(t, true); });
	await until(() => Texture.all[0]?.width == 32);
	const style = await page.evaluate(() => Lab.Styles.save('Ancien'));
	assert.deepEqual(style.materials, {}); assert.match(style.texture, /^data:image\/png/); assert.match(style.colors[0], /^#[ab]/);
	await fresh(); await pick(style.id); await say(ECHO); await idle();
	assert.equal((await last('claude')).match(/"type":"image"/g).length, 2);
});
test('an interface takes a style as well', async () => {
	await page.evaluate(() => Lab.Interfaces.open({}, null)); await until(() => !!Lab.Turn.conversation);
	await pick((await page.evaluate(() => Lab.Styles.all().find(s => s.name == 'Coffre rubis').id)));
	await say(script({ echo: true }, { tool: 'draw', input: { script: "gui('chest_3',{title:'x'},p=>{p.use('or_rubis')})" } })); await idle();
	assert.match(await page.evaluate(() => JSON.stringify(Lab.Turn.conversation.items)), /or_rubis \(metal #d4a017\)/);
	assert.ok(await page.evaluate(() => !!Texture.all.find(t => t.lab_sheet == 'gui')), await page.evaluate(() => JSON.stringify(Lab.Turn.conversation.items.slice(-2))));
	assert.equal(await el('style').locator('[data-value="+save"]').count(), 0, 'only a model can be saved');
});
test('styles are renamed, deleted and still there after a restart', async () => {
	await fresh(); await pick('+manage');
	const dialog = page.locator('dialog#lab_styles'); await dialog.waitFor();
	const row = dialog.locator('[data-ai=style-row]'); assert.equal(await row.count(), 2);
	const input = dialog.locator('[data-ai=style-row] input').first(); const before = await input.inputValue();
	await input.fill('Rubis royal'); await input.press('Tab');
	await dialog.locator('[data-ai=style-delete]').nth(1).click();
	await until(() => Lab.Styles.all().length == 1);
	assert.deepEqual(await page.evaluate(() => Lab.Styles.all().map(s => s.name)), ['Rubis royal'], before);
	await page.evaluate(() => Dialog.open.close());
	const { userData } = lab, errors = lab.errors; await lab.close({ keep: true }); assert.deepEqual(errors, []);
	lab = await launchApp({ ...fakeClaude(), userData }); page = lab.page;
	assert.deepEqual(await page.evaluate(() => Lab.Styles.all().map(s => s.name)), ['Rubis royal']);
	await fs.writeFile(path.join(userData, 'styles', 'casse.json'), '{pas du json');
	await page.evaluate(() => Lab.Styles.reload()); assert.equal((await ids()).length, 1, 'a damaged file is skipped');
});
