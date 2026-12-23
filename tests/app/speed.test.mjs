import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { launchApp, newProject, ROOT, runTool } from './harness.mjs';

let lab, page;
before(async () => {
	lab = await launchApp(); page = lab.page;
	await newProject(page, 'free');
	await runTool(page, 'build', { script: "group('a',[0,0,0],()=>box('b',mat('m','#c04040'),[0,0,0],[8,8,8]));anim('idle',1,'loop',k=>k.rot('a',{0:[0,0,0],1:[0,90,0]}))" });
	await page.evaluate(() => {
		window.drawn = 0;
		const render = Preview.prototype.render;
		Preview.prototype.render = function () { drawn++; return render.apply(this, arguments); };
	});
});
after(() => lab?.close());

/** Pictures of the 3D view drawn in half a second */
const drawings = () => page.evaluate(async () => { drawn = 0; await new Promise(done => setTimeout(done, 500)); return drawn; });
const calm = () => page.waitForTimeout(1300);

test('a still model is hardly redrawn', async () => {
	await calm();
	const count = await drawings();
	assert.ok(count >= 2 && count <= 8, `${count} drawings`);
});

test('the view is smooth again as soon as something moves', async () => {
	await calm();
	const box = await page.locator('#preview canvas').first().boundingBox();
	await page.mouse.move(box.x + 50, box.y + 50);
	assert.ok(await drawings() > 15, 'mouse over the view');
	await calm();
	await page.evaluate(() => { Modes.options.animate.select(); Animation.all[0].select(); Timeline.start(); });
	await calm();
	assert.ok(await drawings() > 15, 'animation');
	await page.evaluate(() => { Timeline.pause(); Modes.options.edit.select(); });
	await calm();
	await page.evaluate(() => { let i = 0; const timer = setInterval(() => { Preview.selected.camera.position.x += 0.1; if (++i > 60) clearInterval(timer); }, 10); });
	assert.ok(await drawings() > 15, 'camera moved by something else than the mouse');
});

test('a change nobody announced still shows at once', async () => {
	await calm();
	const waited = await page.evaluate(async () => {
		Cube.all[0].mesh.position.x += 1; drawn = 0;
		const start = performance.now();
		while (!drawn) await new Promise(done => setTimeout(done, 5));
		return performance.now() - start;
	});
	assert.ok(waited < 250, `${waited} ms`);
});

test('a selection made by a script is taken into account at rest', async () => {
	await calm();
	await page.evaluate(() => { unselectAllElements(); Cube.all[0].select(); });
	await page.waitForFunction(() => Outliner.selected.length === 1 && !TickUpdates.selection, null, { timeout: 500 });
});

test('a plugin that follows every picture gets them all', async () => {
	await page.evaluate(() => { window.follower = Blockbench.on('render_frame', () => {}); });
	await calm();
	assert.ok(await drawings() > 15);
	await page.evaluate(() => follower.delete());
});

test('nothing is drawn behind the start screen', async () => {
	await page.evaluate(() => { Project.saved = true; Project.close(true); });
	await calm();
	assert.equal(await drawings(), 0);
});

test('the start carries one language, and no network connection', async () => {
	const bundle = await readFile(path.join(ROOT, 'dist/bundle.js'), 'utf8');
	assert.ok(!bundle.includes('Abbrechen') && !bundle.includes('Annulla'));
	const codes = (await readdir(path.join(ROOT, 'lang'))).map(name => name.replace('.json', ''));
	assert.deepEqual(await page.evaluate(() => Object.keys(Language.options).sort()), codes.sort());
	await page.addInitScript(() => { window.connections = 0; window.RTCPeerConnection = class extends RTCPeerConnection { constructor(...args) { super(...args); connections++; } }; });
	const restart = async code => {
		await page.evaluate(code => { settings.language.set(code); Settings.save(); Blockbench.setup_successful = false; Blockbench.reload(); }, code).catch(() => {});
		await page.waitForFunction(() => window.Blockbench?.setup_successful === true, null, { timeout: 20000 });
		return page.evaluate(() => [Language.code, tl('dialog.cancel'), connections]);
	};
	assert.deepEqual(await restart('de'), ['de', 'Abbrechen', 0]);
	assert.deepEqual(await restart('fr'), ['fr', 'Annuler', 0]);
	assert.deepEqual(lab.errors, []);
});

test('a shared session still finds what it needs', async () => {
	const made = await page.evaluate(async () => {
		newProject(Formats.free);
		// Nothing goes out: the server never answers
		window.fetch = () => new Promise(() => {});
		BarItems.edit_session.click();
		Dialog.open.close(1);
		const session = Project.EditSession;
		while (!session.peer) await new Promise(done => setTimeout(done, 5));
		const kind = [typeof session.peer.connect, typeof session.peer.on];
		session.peer.destroy();
		return kind;
	});
	assert.deepEqual(made, ['function', 'function']);
});
