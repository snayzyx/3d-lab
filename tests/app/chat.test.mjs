import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject, fakeClaude, script } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(fakeClaude()); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });
const el = name => page.locator(`#ai_chat [data-ai="${name}"]`);
const say = async text => { await el('input').fill(text); await el('input').press('Enter'); };
const idle = () => page.waitForFunction(() => !Lab.Turn.busy, null, { polling: 20 });
const chips = () => el('chip').allInnerTexts().then(list => list.map(t => t.trim()));
const TWO = script({ tool: 'create', input: { groups: [{ key: 'g', name: 'arme' }], cubes: [{ name: 'lame', parent: 'g', from: [0, 0, 0], to: [4, 12, 4], color: '#88ccff' }, { name: 'garde', from: [12, 0, 12], to: [16, 2, 16] }] } });

test('the start screen offers a format, and a version for Java only', async () => {
	assert.ok(await el('panel').isVisible());
	await el('format').selectOption('java_block');
	assert.ok(await el('version').isVisible());
	await el('version').selectOption('1.21.6');
	await el('format').selectOption('bedrock');
	assert.equal(await el('version').isVisible(), false);
	await el('format').selectOption('java_block');
	await say(TWO); await idle();
	assert.deepEqual(await page.evaluate(() => [Format.id, Project.java_block_version, Cube.all.length]), ['java_block', '1.21.6', 2]);
	assert.equal(await el('format').isVisible(), false);
	assert.match(await el('messages').innerText(), /lame/);
});
test('the selection shows as chips that can be set aside', async () => {
	assert.equal(await el('redo').isDisabled(), true);
	await page.evaluate(() => Cube.all[0].select());
	await el('chip').first().waitFor();
	assert.deepEqual(await chips(), ['lame']);
	assert.equal(await el('redo').isDisabled(), false);
	await page.evaluate(() => Group.all[0].select());
	await page.waitForFunction(() => document.querySelector('[data-ai=chip]')?.innerText.trim() == 'arme');
	assert.deepEqual(await chips(), ['arme']);
	await el('chip').locator('button').click();
	assert.deepEqual(await chips(), []);
	assert.equal(await page.evaluate(() => Group.all[0].selected), true);
	assert.equal(await el('redo').isDisabled(), true);
});
test('a click in the 3D view targets the cube, or its face when asked', async () => {
	await page.evaluate(() => { unselectAllElements(); Preview.selected.loadAnglePreset(DefaultCameraPresets.find(p => p.id == 'south')); });
	await page.waitForTimeout(250);
	const spot = await page.evaluate(() => { const p = Preview.selected, v = new THREE.Vector3(2, 6, 4); Cube.all[0].mesh.parent.localToWorld(v); v.project(p.camera); const r = p.canvas.getBoundingClientRect(); return [r.x + (v.x + 1) / 2 * r.width, r.y + (1 - v.y) / 2 * r.height]; });
	await page.mouse.click(...spot);
	await el('chip').first().waitFor();
	assert.deepEqual(await chips(), ['lame']);
	assert.deepEqual(await page.evaluate(() => Lab.Chat.target()), { nodes: [await page.evaluate(() => Cube.all[0].uuid)], faces: {} });
	await el('face-mode').click();
	await page.mouse.click(...spot);
	await page.waitForFunction(() => /lame.*sud/.test(document.querySelector('[data-ai=chip]')?.innerText));
	const target = await page.evaluate(() => Lab.Chat.target());
	assert.deepEqual(Object.values(target.faces), [['south']]);
	assert.equal(await page.evaluate(() => { const row = document.querySelector('.ai_chips'); return row.scrollHeight > row.clientHeight; }), false, 'chip cut off');
	await el('face-mode').click();
	assert.equal(await page.evaluate(() => Transformer.visible), true);
	assert.deepEqual(await chips(), ['lame']);
});
test('Enter sends, Shift+Enter makes a new line, nothing is sent when empty', async () => {
	const count = () => el('user').count();
	const start = await count();
	await el('input').fill(''); await el('input').press('Enter');
	await el('input').fill('un'); await el('input').press('Shift+Enter'); await el('input').pressSequentially('deux');
	assert.equal(await el('input').inputValue(), 'un\ndeux');
	assert.equal(await count(), start);
});
test('editor shortcuts stay out of the text box', async () => {
	await page.evaluate(() => Cube.all[0].select());
	await el('input').fill('ab'); await el('input').press('Delete'); await el('input').press('Backspace');
	assert.equal(await page.evaluate(() => Cube.all.length), 2);
});
test('Ctrl+Z right after a message undoes it, even from the text box', async () => {
	await el('input').fill('');
	await say(script({ tool: 'create', input: { cubes: [{ name: 'extra', from: [0, 0, 0], to: [1, 1, 1] }] } })); await idle();
	assert.equal(await page.evaluate(() => Cube.all.length), 3);
	await el('input').press('Control+z');
	assert.equal(await page.evaluate(() => Cube.all.length), 2);
	await el('input').fill('texte'); await el('input').press('Control+z');
	assert.equal(await page.evaluate(() => Cube.all.length), 2);
});
test('while Claude works: stop is offered, editing is blocked, the camera is free', async () => {
	await page.evaluate(() => Preview.selected.loadAnglePreset(DefaultCameraPresets[0]));
	await say(script({ wait: 6000 }));
	await el('stop').waitFor();
	assert.equal(await page.evaluate(() => document.body.classList.contains('ai-busy')), true);
	assert.equal(await page.evaluate(() => Transformer.visible), false);
	const box = await page.locator('#preview canvas').first().boundingBox();
	const camera = () => page.evaluate(() => Preview.selected.camera.position.toArray().join());
	const before = await camera();
	await page.mouse.move(box.x + 60, box.y + 60); await page.mouse.down(); await page.mouse.move(box.x + 160, box.y + 90, { steps: 4 }); await page.mouse.up();
	await page.waitForTimeout(80);
	assert.notEqual(await camera(), before);
	await el('stop').click(); await idle();
	assert.equal(await page.evaluate(() => document.body.classList.contains('ai-busy')), false);
	assert.match(await el('messages').innerText(), /Arrêté/);
});
test('a double click on send does not stop Claude; after stop the keyboard stays in the chat', async () => {
	await el('input').fill(script({ wait: 6000 }));
	await el('send').dblclick({ delay: 10 });
	await page.waitForTimeout(150);
	assert.deepEqual(await page.evaluate(() => { const { busy } = Lab.Turn; return [busy, document.querySelector('[data-ai=stop]').disabled]; }), [true, false]);
	await page.waitForTimeout(500);
	await el('stop').click(); await idle();
	assert.equal(await page.evaluate(() => document.activeElement.dataset.ai), 'input');
	assert.ok(await el('retry').isVisible(), 'nothing was done, so the message can be sent again');
});
test('text from Claude is formatted but never run as HTML', async () => {
	await say(script({ text: '**gras** <img src=x onerror="window.hacked=1"><script>window.hacked=1</script> <a href="file:///c:/">x</a>' })); await idle();
	await page.waitForTimeout(50);
	const last = el('claude').last();
	assert.equal(await last.locator('strong').innerText(), 'gras');
	assert.equal(await last.locator('img, script, a').count(), 0);
	assert.equal(await page.evaluate(() => window.hacked), undefined);
});
test('a pasted picture goes with the message', async () => {
	await page.evaluate(async () => {
		const c = document.createElement('canvas'); c.width = 3000; c.height = 1500; c.getContext('2d').fillRect(0, 0, 9, 9);
		const blob = await new Promise(r => c.toBlob(r)); const data = new DataTransfer(); data.items.add(new File([blob], 'ref.png', { type: 'image/png' }));
		document.querySelector('[data-ai=input]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
	});
	await el('image').waitFor();
	await say(script({ echo: true })); await idle();
	assert.equal(await el('image').count(), 0);
	assert.match(await page.evaluate(() => Lab.Turn.conversation.items.at(-1).text), /"type":"image"/);
	const width = await page.evaluate(async () => { const { data, media_type } = JSON.parse(Lab.Turn.conversation.items.at(-1).text).find(p => p.type == 'image').source; const i = new Image(); i.src = `data:${media_type};base64,${data}`; await i.decode(); return i.width; });
	assert.ok(width <= 1568, String(width));
});
test('model and effort are remembered and used', async () => {
	await el('settings').click();
	await el('model').selectOption('sonnet'); await el('effort').selectOption('low');
	assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('lab_chat_settings'))), { model: 'sonnet', effort: 'low' });
	await el('settings').click();
});
test('the column can be folded and comes back', async () => {
	const width = () => page.evaluate(() => Preview.selected.canvas.clientWidth);
	const before = await width();
	await el('fold').click();
	assert.equal(await el('input').isVisible(), false);
	await page.waitForTimeout(100);
	assert.ok(await width() > before);
	await page.locator('#ai_chat_open').click();
	assert.ok(await el('input').isVisible());
});
test('clear explanations when Claude Code cannot be used', async () => {
	await say(script({ fail: 'Not logged in · Please run /login', auth: true })); await idle();
	assert.match(await el('notice').last().innerText(), /connect/i);
	const other = await launchApp({ env: { LAB_CLAUDE_COMMAND: 'null' } });
	try {
		await other.page.locator('[data-ai=input]').fill('bonjour'); await other.page.locator('[data-ai=input]').press('Enter');
		await other.page.locator('[data-ai=notice]').waitFor();
		assert.match(await other.page.locator('[data-ai=notice]').innerText(), /Claude Code n.est pas installé/);
		await other.page.evaluate(() => BarItems.add_cube.click());
		assert.equal(await other.page.evaluate(() => Cube.all.length), 1);
	} finally { await other.close(); }
});
