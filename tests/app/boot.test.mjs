import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { launchApp, newProject, ROOT } from './harness.mjs';

let lab;
before(async () => { lab = await launchApp(); });
after(() => lab?.close());

test('the app has its own identity', async () => {
	assert.equal(await lab.app.evaluate(({ app }) => app.getName()), '3D-Lab');
	assert.match(await lab.page.title(), /3D-Lab/);
	const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
	assert.equal(pkg.build.appId, 'fr.3dlab.editor');
	assert.equal(pkg.build.productName, '3D-Lab');
	assert.equal(pkg.license, 'GPL-3.0-or-later');
	assert.match(JSON.stringify(pkg), /JannisX11/);
});

test('it never claims Blockbench files nor updates itself into Blockbench', async () => {
	const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
	assert.equal(pkg.build.fileAssociations, undefined);
	assert.equal(pkg.build.publish, null);
	assert.equal(pkg.dependencies['electron-updater'], undefined);
	assert.doesNotMatch(await readFile(path.join(ROOT, 'electron/main.js'), 'utf8'), /autoUpdater/);
});

test('the default profile is separate from Blockbench', async () => {
	const base = await lab.app.evaluate(({ app }) => app.getPath('appData') + '|' + app.getName());
	assert.ok(base.endsWith('|3D-Lab'));
});

test('manual editing and undo still work', async () => {
	await newProject(lab.page, 'java_block');
	const counts = await lab.page.evaluate(() => {
		BarItems.add_cube.click();
		const added = Cube.all.length;
		Undo.undo();
		return [added, Cube.all.length];
	});
	assert.deepEqual(counts, [1, 0]);
	assert.deepEqual(lab.errors, []);
});
