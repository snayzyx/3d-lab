/** "Tester en jeu" on a computer without any Minecraft: 3D-Lab fetches its own. The servers and Java are stand-ins. */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchApp, newProject, runTool, fakeClaude } from './harness.mjs';
import { serveMinecraft } from '../fixtures/minecraft_server.mjs';

let lab, page, root, server, calls;
before(async () => {
	server = await serveMinecraft(); root = await fs.mkdtemp(path.join(os.tmpdir(), '3d-lab-portable-')); calls = path.join(root, 'calls.jsonl');
	await fs.writeFile(path.join(root, 'java.mjs'), `import fs from 'node:fs'; fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + '\\n');`);
	lab = await launchApp(fakeClaude({ LAB_MINECRAFT_SOURCES: JSON.stringify(server.sources) })); page = lab.page;
	await page.evaluate(places => { Object.assign(Lab.InGame.places, places); }, { appdata: path.join(root, 'roaming'), home: path.join(root, 'home'), local: path.join(root, 'local'), programs: path.join(root, 'programs'), java: [process.execPath, path.join(root, 'java.mjs')] });
	await newProject(page, 'free'); const r = await runTool(page, 'build', { script: "group('g',[0,0,0],()=>box('b',mat('a','#c04040'),[0,0,0],[8,8,8]));anim('marche',1,k=>k.rot('g',{0:[0,0,0],.5:[90,0,0],1:[0,0,0]}))" }); assert.equal(r.error, false, r.text); await page.evaluate(() => { Project.name = 'robot'; Undo.index; Blockbench.dispatchEvent('finished_edit', {}); });
});
after(async () => { await lab.close(); await server.close(); await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); assert.deepEqual(lab.errors, []); });
beforeEach(async () => { server.broken.clear(); await page.evaluate(() => { document.querySelectorAll('.toast_notification').forEach(t => t.remove()); while (Dialog.open) Dialog.open.close(); }); });
const started = async () => (await fs.readFile(calls, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(JSON.parse);
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 30)); } assert.fail(what); };
const toast = text => page.waitForFunction(text => [...document.querySelectorAll('.toast_notification')].some(t => new RegExp(text).test(t.innerText)), text, { polling: 20 });
const button = () => page.locator('#lab_in_game_open'), own = () => path.join(lab.userData, 'minecraft_portable');

test('the settings offer it, and say that it has to be fetched', async () => {
	await button().click({ button: 'right' }); await page.locator('dialog#lab_in_game').waitFor();
	assert.deepEqual(await page.evaluate(() => [Dialog.open.getFormResult().game, Dialog.open.form.form_config.game.options['test:26.3']]), ['test:26.3', 'Monde de test, 26.3 (à télécharger, 250 Mo)']); await page.evaluate(() => Dialog.open.cancel());
});
test('nothing is fetched before the user says they own the game and accept its terms, once', async () => {
	const ask = page.locator('dialog', { hasText: 'acheté Minecraft' }); await button().click(); await ask.waitFor(); assert.match(await ask.innerText(), /Mojang/); assert.match(await ask.innerText(), /250 Mo/);
	await page.evaluate(() => { window.opened = []; Blockbench.openLink = link => { opened.push(link); }; }); await ask.getByRole('button', { name: 'Lire les conditions' }).click(); assert.deepEqual(await page.evaluate(() => opened), ['https://www.minecraft.net/eula']); assert.ok(await ask.isVisible(), 'the question stays');
	await ask.getByRole('button', { name: 'Annuler' }).click(); await page.waitForTimeout(150); assert.deepEqual([server.asked.length, await page.evaluate(() => Lab.InGame.isBusy())], [0, false]);
	server.broken.set('/client.jar', 'hang'); await button().click(); await ask.getByRole('button', { name: /accepte/ }).click(); await toast('Minecraft se télécharge'); await page.evaluate(() => Lab.InGame.stop()); await page.waitForFunction(() => !Lab.InGame.isBusy());
});
test('while it comes, the button shows how far it is, and it can be stopped', async () => {
	server.broken.set('/client.jar', 'hang'); await button().click(); await toast('Minecraft se télécharge : \\d+ %'); await page.waitForFunction(() => /\d+ %/.test(document.getElementById('lab_in_game_open').title));
	const asked = server.asked.filter(u => u == '/game.json').length; await button().click(); await toast('se télécharge'); assert.equal(server.asked.filter(u => u == '/game.json').length, asked, 'one at a time'); assert.equal(await page.locator('.toast_notification').count(), 1);
	await page.locator('.toast_notification').click(); await page.locator('dialog', { hasText: 'Arrêter' }).waitFor(); await page.evaluate(() => Dialog.open.confirm(0)); await page.waitForFunction(() => /^Tester en jeu/.test(document.getElementById('lab_in_game_open').title));
	assert.equal((await started()).length, 0); assert.equal(await page.evaluate(() => !!Dialog.open), false, 'no complaint');
});
test('without a connection it says so, and what can be done', async () => {
	server.broken.set('/fabric.json', 'gone'); await button().click(); const box = page.locator('dialog', { hasText: "n'a pas pu être téléchargé" }); await box.waitFor({ timeout: 15000 }); assert.match(await box.innerText(), /connexion/); assert.match(await box.innerText(), /Réessayer/); assert.equal((await started()).length, 0);
});
test('one click fetches the game, then opens it with the mod and the model', async () => {
	await button().click(); await toast('Minecraft 26\\.3 démarre'); await until(async () => (await started()).length == 1, 'not started');
	const [args] = await started(), value = key => args[args.indexOf(key) + 1], home = path.join(lab.userData, 'minecraft/26.3');
	assert.ok(args.includes('net.fabricmc.loader.impl.launch.knot.KnotClient')); assert.equal(value('--assetsDir'), path.join(own(), 'assets')); assert.equal(value('--gameDir'), home); assert.ok(value('-cp').split(path.delimiter).every(file => file.startsWith(own()))); assert.match(value('-cp'), /fabric-loader-0\.20\.1\.jar/);
	assert.equal(await page.evaluate(() => Lab.InGame.findRuntimes()[0].java), path.join(own(), 'java_versions/java-runtime-epsilon/bin/javaw.exe'));
	await fs.access(path.join(home, 'mods/3d-lab.jar')); assert.equal(JSON.parse(await fs.readFile(path.join(home, '3dlab/scene.json'), 'utf8')).animations[0].name, 'marche');
	assert.equal(await page.evaluate(() => document.getElementById('lab_in_game_open').title), 'Tester en jeu (clic droit : réglages)');
});
test('the next click fetches nothing', async () => {
	await until(() => page.evaluate(() => !Lab.InGame.isBusy()), 'still busy'); await page.waitForTimeout(200); const asked = server.asked.length; await button().click(); await until(async () => (await started()).length == 2, 'not started'); assert.equal(server.asked.length, asked);
	await page.evaluate(() => Lab.InGame.ask()); assert.equal(await page.evaluate(() => Dialog.open.form.form_config.game.options['test:26.3']), 'Monde de test, 26.3');
});
test('when the user went on to something else meanwhile, it waits for a click', async () => {
	await fs.rm(own(), { recursive: true }); server.broken.set('/client.jar', 'hang'); const count = (await started()).length; await button().click(); await toast('se télécharge'); await newProject(page, 'free'); server.broken.clear();
	await page.evaluate(() => Lab.InGame.stop()); await page.waitForFunction(() => !Lab.InGame.isBusy()); await page.evaluate(() => { const [first] = ModelProject.all; first.select(); }); await button().waitFor(); await page.evaluate(() => { document.querySelector('#lab_in_game_open').click(); ModelProject.all[1].select(); }); await toast('Minecraft est prêt'); await page.waitForTimeout(200); assert.equal((await started()).length, count);
});
