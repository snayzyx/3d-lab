/** The start screen, and the presentation shown the first time. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchApp, fakeClaude, ROOT } from './harness.mjs';

let lab, page, userData;
before(async () => {
	userData = await fs.mkdtemp(path.join(os.tmpdir(), '3d-lab-home-'));
	lab = await launchApp({ userData, intro: true, env: { LAB_CLAUDE_COMMAND: 'null' } }); page = lab.page;
});
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); await fs.rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
const tour = name => page.locator(`#lab_tour [data-tour="${name}"]`), home = name => page.locator(`#start_screen [data-home="${name}"]`);
const until = (fn, arg) => page.waitForFunction(fn, arg, { polling: 20 });
const step = () => page.evaluate(() => [...document.querySelectorAll('#lab_tour [data-tour=slot]')].findIndex(slot => slot.getAttribute('aria-current') == 'step') + 1);
const title = () => page.locator('#lab_tour h1').innerText();
const stage = fn => page.evaluate(fn);

test('the first time, the presentation covers the whole window', async () => {
	await page.locator('#lab_tour').waitFor();
	assert.equal(await tour('slot').count(), 6); assert.equal(await step(), 1);
	assert.equal(await page.evaluate(() => [[200, 300], [innerWidth - 60, innerHeight - 60]].every(([x, y]) => !!document.elementFromPoint(x, y).closest('#lab_tour'))), true, 'nothing else can be clicked');
	assert.equal(await page.evaluate(() => !!document.activeElement.closest('#lab_tour')), true, 'the keyboard is there too');
});
test('the robot is built cube by cube, and can be built again', async () => {
	await until(() => Lab.Tour.stage?.built == 267);
	await tour('again').click(); assert.ok(await stage(() => Lab.Tour.stage.built) < 267); await until(() => Lab.Tour.stage.built == 267);
});
test('the steps are reached with the buttons, the slots and the keyboard', async () => {
	const seen = new Set([await title()]);
	await tour('next').click(); assert.equal(await step(), 2); seen.add(await title());
	await tour('back').click(); assert.equal(await step(), 1); assert.equal(await tour('back').isVisible(), false, 'nothing before the first');
	await tour('slot').nth(3).click(); assert.equal(await step(), 4); seen.add(await title());
	await page.keyboard.press('5'); assert.equal(await step(), 5); seen.add(await title());
	await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); assert.equal(await step(), 3); seen.add(await title());
	await page.keyboard.press('ArrowRight'); assert.equal(await step(), 4);
	assert.equal(seen.size, 5);
	await page.keyboard.press('Control+n'); await page.keyboard.press('Control+k'); assert.deepEqual(await page.evaluate(() => [ModelProject.all.length, !!Dialog.open, !!document.activeElement.closest('#lab_tour')]), [0, false, true], 'the shortcuts of the editor wait');
});
test('retouching: a click picks one part, and the colour changes nothing else', async () => {
	await page.keyboard.press('2'); await until(() => Lab.Tour.stage.built == 267 && Lab.Tour.stage.still);
	const at = await stage(() => Lab.Tour.stage.whereIs('hache')); await page.mouse.click(at.x, at.y);
	await until(() => Lab.Tour.stage.picked == 'Hache'); assert.match(await tour('picked').innerText(), /Hache/);
	await tour('tint').first().click(); assert.deepEqual(await stage(() => Lab.Tour.stage.tinted), ['Hache']);
	await tour('reset').click(); assert.deepEqual(await stage(() => Lab.Tour.stage.tinted), []);
});
test('animations play when asked', async () => {
	await page.keyboard.press('3'); await tour('play').filter({ hasText: 'Attaque' }).click();
	assert.equal(await stage(() => Lab.Tour.stage.playing), 'attack'); const first = await stage(() => Lab.Tour.stage.poseOf('hache')); await page.waitForTimeout(400); assert.notDeepEqual(await stage(() => Lab.Tour.stage.poseOf('hache')), first);
});
test('interfaces are shown instead of the robot', async () => {
	await page.keyboard.press('4'); const picture = page.locator('#lab_tour .tour_interface img'); await until(() => { const img = document.querySelector('#lab_tour .tour_interface img'); return img?.complete && img.naturalWidth > 0; });
	const first = await picture.getAttribute('src'); await tour('interface').nth(1).click(); assert.notEqual(await picture.getAttribute('src'), first);
});
test('in game: the hitbox, the cubes and the pivots can be shown', async () => {
	await page.keyboard.press('5'); assert.deepEqual(await stage(() => Lab.Tour.stage.lines), ['hitbox']);
	await tour('lines').filter({ hasText: 'Pivots' }).click(); assert.deepEqual(await stage(() => Lab.Tour.stage.lines), ['hitbox', 'pivots']); await tour('lines').filter({ hasText: 'Hitbox' }).click(); assert.deepEqual(await stage(() => Lab.Tour.stage.lines), ['pivots']);
});
test('the last step has the settings, and says when Claude Code is missing', async () => {
	await page.keyboard.press('6'); await tour('claude').filter({ hasText: "n'est pas installé" }).waitFor();
	assert.equal(await tour('theme').filter({ hasText: 'Sombre' }).getAttribute('aria-pressed'), 'true', 'the theme in use is marked');
	await tour('theme').filter({ hasText: 'Clair' }).click(); assert.equal(await page.evaluate(() => CustomTheme.selected?.id ?? CustomTheme.data.id), 'default_light');
	await tour('theme').filter({ hasText: 'Sombre' }).click();
	assert.equal(await page.locator('#lab_tour .bb-select').count() >= 2, true, 'keyboard and language');
	await tour('next').click(); await page.locator('#lab_tour').waitFor({ state: 'detached' }); assert.ok(await home('describe').isVisible());
});

test('the start screen has nothing of the Blockbench community, and calls none of its servers', async () => {
	assert.equal(await page.locator('#start_screen').getByText(/discord|bluesky|wizard/i).count(), 0); assert.equal(await page.locator('#quick_setup, #splash_screen').count(), 0);
	const bundle = await fs.readFile(path.join(ROOT, 'dist/bundle.js'), 'utf8'); assert.doesNotMatch(bundle, /web\.blockbench\.net\/content/);
	assert.match(await page.locator('#start_screen').innerText(), /Blockbench/, 'who made the editor is still said');
});
test('describing goes to the chat, even a closed one', async () => {
	await page.evaluate(() => Lab.Chat.toggle()); assert.equal(await page.locator('#ai_chat').isVisible(), false);
	await home('describe').click(); await until(() => document.activeElement?.dataset.ai == 'input'); assert.ok(await page.locator('#ai_chat').isVisible());
});
test('without recent projects, there are examples to open', async () => {
	assert.equal(await home('example').count(), 3); assert.equal(await home('recent').count(), 0);
	await home('example').filter({ hasText: 'Robot' }).click(); await until(() => Project && Cube.all.length == 267);
	assert.deepEqual(await page.evaluate(() => [Project.name, Project.save_path, Animation.all.length, Texture.all.length, recent_projects.length, Project.saved]), ['Robot de guerre', '', 4, 1, 0, true]);
	await page.evaluate(() => Project.close(true)); await home('example').filter({ hasText: 'Coffre' }).click(); await until(() => Format?.id == 'lab_interface'); await page.evaluate(() => Project.close(true));
	await home('example').filter({ hasText: 'pée' }).click(); await until(() => Format?.id == 'java_block' && Cube.all.length); await page.evaluate(() => Project.close(true));
});
test('every kind of project starts with one click', async () => {
	const wanted = await page.evaluate(() => [...Object.values(Formats), ...Object.values(ModelLoader.loaders)].filter(f => f.show_on_start_screen != false).map(f => f.id).sort());
	assert.deepEqual((await page.locator('#start_screen [data-home=start]').evaluateAll(all => all.map(e => e.getAttribute('format')))).sort(), wanted);
	await page.locator('#start_screen [format=java_block]').click(); await until(() => Format?.id == 'java_block' && !Cube.all.length); await page.evaluate(() => { while (Dialog.open) Dialog.open.close(); return Project.close(true); });
	await page.locator('#start_screen [format=lab_interface]').click(); await until(() => !!Dialog.open); await page.evaluate(() => Dialog.open.cancel());
});
test('a plugin can still show its own page and its own section', async () => {
	await page.evaluate(() => StartScreen.vue.loadFormat(Formats.skin)); assert.ok(await home('page').isVisible()); assert.match(await home('page').innerText(), /Skin/); await home('page').getByRole('button', { name: /Fermer/ }).click(); assert.equal(await home('page').count(), 0);
	await page.evaluate(() => { window.section = StartScreen.addSection('essai', { text: [{ type: 'h2', text: 'Un plugin' }] }); }); assert.ok(await page.getByText('Un plugin').isVisible()); await page.evaluate(() => section.delete());
});
test('recent projects come first, can be searched, marked and opened', async () => {
	const files = [path.join(userData, 'golem.bbmodel'), path.join(userData, 'dague.bbmodel')], model = JSON.stringify({ meta: { format_version: '5.0', model_format: 'free', box_uv: false }, elements: [], outliner: [], textures: [] });
	for (const file of files) await fs.writeFile(file, model);
	await page.evaluate(files => { for (const path of files) addRecentProject({ name: path.split(/[\\/]/).pop(), path, icon: 'icon-blockbench_file' }); }, files);
	await until(() => document.querySelectorAll('#start_screen [data-home=recent]').length == 2); assert.equal(await home('example').count(), 0);
	assert.match(await home('recent').first().innerText(), /dague/);
	await home('search').fill('golem'); assert.equal(await home('recent').count(), 1); await home('search').fill('rien'); assert.match(await page.locator('#start_screen').innerText(), /Aucun projet/); await home('search').fill('');
	await home('favorite').nth(1).click(); assert.equal(await page.evaluate(() => recent_projects[0].name), 'golem.bbmodel');
	await home('recent').first().click(); await until(() => Project?.name == 'golem'); await page.evaluate(() => Project.close(true));
});
test('it is all there in a small window', async () => {
	await lab.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 640)); await page.waitForTimeout(150);
	const wide = () => page.evaluate(() => [...document.querySelectorAll('#start_screen, #lab_tour')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.id)); assert.deepEqual(await wide(), []);
	const [words, robot] = await page.evaluate(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector('.home_words h1')); return [range.getBoundingClientRect().right, document.querySelector('.home_robot').getBoundingClientRect().left]; }); assert.ok(words <= robot + 20, `the title (${words}) stays clear of the robot (${robot})`);
	await home('tour').click(); await page.locator('#lab_tour').waitFor(); assert.deepEqual(await wide(), []);
	for (const key of '123456') { await page.keyboard.press(key); await page.waitForTimeout(60); const lost = await page.evaluate(() => [...document.querySelectorAll('#lab_tour button')].filter(b => b.offsetParent && !b.closest('.tour_words')).map(b => b.getBoundingClientRect()).filter(r => r.bottom > innerHeight + 1 || r.right > innerWidth + 1).length); assert.equal(lost, 0, `step ${key}`); }
	await page.keyboard.press('Escape'); await page.locator('#lab_tour').waitFor({ state: 'detached' });
});
test('it is shown once, and stays within reach', async () => {
	await lab.close(); lab = await launchApp({ userData, intro: true, ...fakeClaude() }); page = lab.page; await home('describe').waitFor(); await page.waitForTimeout(200);
	assert.equal(await page.locator('#lab_tour').count(), 0);
	await page.evaluate(() => { newProject(Formats.free); BarItems.lab_tour.trigger(); }); await page.locator('#lab_tour').waitFor(); await page.keyboard.press('6'); await tour('claude').filter({ hasText: 'est prêt' }).waitFor();
	await page.keyboard.press('Escape'); await page.locator('#lab_tour').waitFor({ state: 'detached' }); assert.equal(await page.evaluate(() => ModelProject.all.length), 1);
});
