/** Files of Bedrock animations and animation controllers: what is written, and where. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchApp } from './harness.mjs';

let lab, page;
const pack = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-pack-'));
before(async () => { lab = await launchApp(); page = lab.page; });
after(async () => { await lab?.close(); fs.rmSync(pack, { recursive: true, force: true }); });

/** Project with one animation and one controller, neither saved. `asked` receives what the save dialog would get. */
const setUp = () => page.evaluate(pack => {
	setupProject(Formats.bedrock);
	Project.export_path = [pack, 'models', 'entity', 'cat.geo.json'].join(osfs);
	new Animation({ name: 'animation.cat.walk', length: 1 }).add(false);
	new AnimationController({ name: 'controller.animation.cat' }).add(false).states.length || AnimationController.all[0].addState?.('default');
	window.real_export ??= Blockbench.export;
	window.asked = [];
	Blockbench.export = (options, done) => { asked.push(options); options.custom_writer(options.content, window.chosen, done); };
}, pack);
const exported = (codec, chosen) => page.evaluate(([codec, chosen]) => {
	window.chosen = chosen;
	AnimationCodec.codecs[codec].exportFile('');
	const { startpath, name, content, type } = asked.at(-1);
	return { startpath, name, content: JSON.parse(content), type };
}, [codec, chosen]);
const until = async check => { for (let i = 0; i < 100; i++) { if (check()) return; await new Promise(done => setTimeout(done, 30)); } assert.fail('nothing was written'); };

test('A new animation file proposes the animations folder of the pack and holds the animations', async () => {
	await setUp();
	const file = path.join(pack, 'a.animation.json'), told = await exported('bedrock', file);
	assert.equal(told.startpath, path.join(pack, 'animations', 'cat.animation.json'));
	assert.deepEqual(Object.keys(told.content.animations), ['animation.cat.walk']);
	await until(() => fs.existsSync(file));
	assert.deepEqual(await page.evaluate(() => [Animation.all[0].path, Animation.all[0].saved]), [file, true]);
});

test('A new controller file holds the controllers, not the animations', async () => {
	await setUp();
	const file = path.join(pack, 'c.animation_controllers.json'), told = await exported('bedrock_animation_controller', file);
	assert.equal(told.startpath, path.join(pack, 'animation_controllers', 'cat.animation_controllers.json'));
	assert.deepEqual(Object.keys(told.content.animation_controllers), ['controller.animation.cat']);
	await until(() => fs.existsSync(file));
	assert.deepEqual(await page.evaluate(() => [AnimationController.all[0].path, AnimationController.all[0].saved]), [file, true]);
});

test('Deleting from the file leaves the rest of it alone', async () => {
	await setUp();
	const file = path.join(pack, 'two.animation.json');
	fs.writeFileSync(file, JSON.stringify({ format_version: '1.8.0', animations: { 'animation.cat.walk': {}, 'animation.cat.run': {} } }));
	await page.evaluate(file => {
		const animation = Animation.all[0]; animation.path = file; animation.saved = true;
		Undo.initEdit({ animations: [animation] }); animation.remove(false, false); Undo.finishEdit('Remove animation', { animations: [] });
		AnimationCodec.codecs.bedrock.deleteAnimationFromFile(animation);
	}, file);
	await until(() => !fs.readFileSync(file, 'utf8').includes('walk'));
	assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).animations), ['animation.cat.run']);
});
