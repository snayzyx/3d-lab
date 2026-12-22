import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });

/** Share of the image that is reddish, and whether it touches the border. */
const redness = png => page.evaluate(async png => {
	const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
	const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
	const d = x.getImageData(0, 0, c.width, c.height).data; let red = 0, edge = false;
	for (let i = 0; i < d.length; i += 4) if (d[i] > 60 && d[i] > d[i + 1] * 2 && d[i] > d[i + 2] * 2) { red++; const p = i / 4, px = p % c.width, py = Math.floor(p / c.width); if (!px || !py || px == c.width - 1 || py == c.height - 1) edge = true; }
	return { share: red / (c.width * c.height), edge, size: [c.width, c.height] };
}, png);
const look = (input = {}) => page.evaluate(async input => { Lab.AiEdit.start('x'); try { return await Lab.runTool('look', input, null); } finally { Lab.AiEdit.end(); } }, input);
const cube = (from, to, color = '#ff0000') => page.evaluate(async ([from, to, color]) => { Lab.AiEdit.start('x'); await Lab.runTool('create', { cubes: [{ name: 'c', from, to, color }] }, null); Lab.AiEdit.end(); }, [from, to, color]);

for (const [from, to] of [[[0, 0, 0], [1, 1, 1]], [[-32, 0, -32], [32, 64, 32]], [[100, 50, -80], [102, 90, -78]]]) {
	test(`frames a part from ${from} to ${to}`, async () => {
		await newProject(page, 'bedrock');
		await cube(from, to);
		const images = (await look({ views: ['iso', 'front', 'top'] })).content.filter(c => c.type == 'image');
		assert.equal(images.length, 3);
		for (const image of images) {
			const { share, edge, size } = await redness(image.data);
			assert.ok(share > 0.02 && share < 0.9, `share ${share}`);
			assert.equal(edge, false);
			assert.deepEqual(size, [512, 512]);
		}
	});
}
test('each view shows its own side', async () => {
	await newProject(page, 'bedrock');
	await page.evaluate(async () => { Lab.AiEdit.start('x'); await Lab.runTool('create', { cubes: [{ name: 'c', from: [0, 0, 0], to: [4, 4, 4], color: '#0000ff', faces: { north: '#ff0000' } }] }, null); Lab.AiEdit.end(); });
	const { content } = await look({ views: ['front', 'back', 'left', 'right', 'top', 'bottom'] });
	const images = content.filter(c => c.type == 'image');
	assert.equal(images.length, 6);
	const shares = []; for (const image of images) shares.push((await redness(image.data)).share > 0.05);
	assert.deepEqual(shares, [true, false, false, false, false, false]);
});
test('the view, selection and grid of the user stay as they are', async () => {
	const state = () => page.evaluate(() => JSON.stringify([Preview.selected.camera.position, Preview.selected.controls.target, Preview.selected.isOrtho, Outliner.selected.map(e => e.uuid), three_grid.visible, String(Canvas.scene.background?.getHexString?.() ?? Canvas.scene.background)]));
	await page.evaluate(() => Cube.all[0].select());
	const start = await state();
	await look();
	assert.equal(await state(), start);
});
test('nothing to see and unknown views are explained', async () => {
	await newProject(page, 'bedrock');
	assert.equal((await look()).isError, true);
	await cube([0, 0, 0], [1, 1, 1]);
	assert.equal((await look({ views: ['dessous'] })).isError, true);
});
