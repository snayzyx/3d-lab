/** Everyday comfort: queueing, seeing and undoing what Claude did, recalling messages, the start screen. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchApp, newProject, fakeClaude, script } from './harness.mjs';

let lab, page;
before(async () => { lab = await launchApp(fakeClaude()); page = lab.page; });
after(async () => { assert.deepEqual(lab.errors, []); await lab.close(); });
const el = name => page.locator(`#ai_chat [data-ai="${name}"]`);
const say = async text => { await el('input').fill(text); await el('input').press('Enter'); };
const until = (fn, arg) => page.waitForFunction(fn, arg, { polling: 20 });
const idle = () => until(() => !Lab.Turn.busy);
const names = () => page.evaluate(() => Cube.all.map(c => c.name));
const users = () => page.evaluate(() => Lab.Turn.conversation.items.filter(i => i.role == 'user').map(i => i.text));
const build = text => ({ tool: 'build', input: { script: text } });
const box = (name, x = 0) => build(`box('${name}',mat('m','#888888'),[${x},0,0],[2,2,2])`);
const fresh = async () => { await newProject(page, 'free'); await until(() => !!Lab.Turn.conversation); };

test('the start screen goes straight to the projects', async () => {
	assert.equal(await page.locator('#splash_screen').count(), 0);
	const top = await page.evaluate(() => [...document.querySelectorAll('#start_screen > content > section')][0].id);
	assert.equal(top, 'start_files');
	assert.ok(await page.locator('#start_screen [format=lab_interface], #start_screen [format=interface]').first().isVisible());
	assert.equal(await el('redo').count(), 0, 'nothing to redo without a model');
	assert.equal(await el('face-mode').count(), 0);
});

test('a message written while Claude works leaves when Claude is done', async () => {
	await fresh();
	await say(script(box('un'), { wait: 700 }));
	await el('stop').waitFor();
	assert.match(await el('input').getAttribute('placeholder'), /quand Claude aura fini/);
	const second = script(box('deux', 4)), third = script(box('trois', 8));
	await say(second); await say(third);
	assert.equal(await el('input').inputValue(), '');
	assert.equal(await el('waiting').count(), 2);
	assert.equal((await users()).length, 1, 'not sent yet');
	assert.ok(await el('stop').isVisible());
	await until(() => Cube.all.length == 3 && !Lab.Turn.busy);
	assert.deepEqual(await names(), ['un', 'deux', 'trois']);
	assert.deepEqual((await users()).slice(1), [second, third]);
	assert.equal(await el('waiting').count(), 0);
	assert.equal(await page.evaluate(() => Undo.history.length), 3, 'one step each');
});
test('a waiting message can be taken back, and Stop gives them all back instead of sending them', async () => {
	await fresh();
	await say(script({ wait: 20000 })); await el('stop').waitFor();
	await say('première'); await say('deuxième');
	await el('waiting').first().getByRole('button').click();
	assert.equal(await el('input').inputValue(), 'première');
	assert.equal(await el('waiting').count(), 1);
	await el('stop').click(); await idle();
	assert.equal(await el('waiting').count(), 0);
	assert.deepEqual((await el('input').inputValue()).split(/\n+/).sort(), ['deuxième', 'première']);
	assert.equal((await users()).length, 1);
	await el('input').fill('');
});
test('messages wait in their own tab, and come back to it when Claude fails', async () => {
	await fresh();
	await say(script({ wait: 500 }, { fail: 'panne' })); await el('stop').waitFor(); await say('la suite');
	assert.equal(await el('waiting').count(), 1); assert.equal(await el('input').inputValue(), '');
	const a = await page.evaluate(() => Project.uuid);
	await fresh();
	assert.equal(await el('waiting').count(), 0);
	await until(id => !Lab.Turn.isBusy(ModelProject.all.find(p => p.uuid == id)), a);
	assert.equal(await el('input').inputValue(), '');
	await page.evaluate(id => ModelProject.all.find(p => p.uuid == id).select(), a);
	await until(() => document.querySelector('[data-ai=input]').value == 'la suite');
	await el('input').fill('');
});
test('a waiting message about a selection follows it when Claude replaces the selected parts', async () => {
	await fresh();
	await say(script(box('vieux'))); await idle();
	await page.evaluate(() => Cube.all[0].select()); await el('chip').first().waitFor();
	const id = await page.evaluate(() => Cube.all[0].uuid);
	await say(script({ wait: 400 }, build(`remove('${id}'); box('neuf',mat('m','#888888'),[0,0,0],[3,3,3])`))); await el('stop').waitFor();
	await say(script({ echo: true }));
	await until(() => Lab.Turn.conversation.items.filter(i => i.role == 'user').length == 3 && !Lab.Turn.busy);
	assert.deepEqual(await names(), ['neuf']);
	const last = await page.evaluate(() => Lab.Turn.conversation.items.findLast(i => i.role == 'claude')?.text);
	assert.match(last, /neuf/); assert.doesNotMatch(JSON.stringify(await page.evaluate(() => Lab.Turn.conversation.items)), /n'existe plus/);
});

test('after a message: see what changed, undo it and redo it from the chat', async () => {
	await fresh();
	await say(script(box('socle'))); await idle();
	assert.equal(await el('see').count(), 0, 'the whole model is new: nothing to point at');
	await say(script(build(`group('tour',[0,0,0],()=>{box('mur',mat('m','#888888'),[9,0,0],[2,6,2]);box('toit',mat('m','#888888'),[9,6,0],[3,1,3])})`))); await idle();
	await page.evaluate(() => { unselectAllElements(); updateSelection(); });
	await el('see').click();
	assert.deepEqual(await page.evaluate(() => [Group.multi_selected.map(g => g.name), Outliner.selected.map(c => c.name).sort()]), [['tour'], ['mur', 'toit']]);
	await el('undo').click();
	assert.deepEqual(await names(), ['socle']);
	await el('redo-change').waitFor(); assert.equal(await el('see').count(), 0);
	await el('redo-change').click();
	assert.deepEqual((await names()).sort(), ['mur', 'socle', 'toit']);
	await page.evaluate(() => BarItems.add_cube.click());
	await until(() => !document.querySelector('[data-ai=undo]'));
	assert.equal(await el('see').count(), 1, 'still there to look at');
});
test('a repainted part counts as changed, an untouched one does not', async () => {
	await fresh();
	await say(script(box('a'), box('b', 6))); await idle();
	const id = await page.evaluate(() => Cube.all.find(c => c.name == 'b').uuid);
	await say(script(build(`repaint('${id}',mat('rouge','#ff0000'))`))); await idle();
	await el('see').click();
	assert.deepEqual(await page.evaluate(() => Outliner.selected.map(c => c.name)), ['b']);
});
test('a new animation can be played from the chat', async () => {
	await fresh();
	await say(script(build(`group('bras',[0,0,0],()=>box('os',mat('m','#888888'),[0,0,0],[2,6,2])); anim('salut',1,'loop',k=>{ k.rot('bras',{0:0,.5:[0,0,40],1:0}) })`))); await idle();
	const made = await page.evaluate(() => [Animation.all.map(a => a.name), Lab.Turn.conversation.items.map(i => i.text).join('|')]);
	assert.deepEqual(made[0], ['salut'], made[1]);
	await el('play').click();
	await until(() => Modes.animate && Animation.selected?.name == 'salut' && Timeline.playing);
	assert.match(await el('play').innerText(), /salut/);
	await page.evaluate(() => { Timeline.pause(); Modes.options.edit.select(); });
});

test('the time shows while Claude works and stays with the tokens', async () => {
	await fresh();
	await say(script({ wait: 1600 }, { text: 'ok', usage: { input_tokens: 1, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }));
	await until(() => /\b1 s/.test(document.querySelector('[data-ai=status]')?.innerText));
	await idle();
	assert.match(await el('usage').last().innerText(), /^[1-9] s · /);
});
test('the up arrow brings back the last messages, down goes forward', async () => {
	await fresh();
	await say('bleu\nfoncé'); await idle(); await say('rouge'); await idle();
	const value = () => el('input').inputValue();
	await el('input').press('ArrowUp'); assert.equal(await value(), 'rouge');
	await el('input').press('ArrowUp'); assert.equal(await value(), 'bleu\nfoncé');
	await el('input').press('ArrowUp'); assert.equal(await value(), 'bleu\nfoncé');
	await el('input').press('ArrowDown'); assert.equal(await value(), 'rouge');
	await el('input').press('ArrowDown'); assert.equal(await value(), '');
	await el('input').fill('en cours'); await el('input').press('ArrowUp'); assert.equal(await value(), 'en cours');
	await el('input').fill('');
});
test('Ctrl+K goes to the chat, even folded, and Escape back to the editor', async () => {
	assert.deepEqual(await page.evaluate(() => Object.values(BarItems).filter(i => i.keybind?.key == 75 && i.keybind.ctrl && !i.keybind.shift && !i.keybind.alt).map(i => i.id)), ['lab_chat']);
	const focused = () => page.evaluate(() => document.activeElement?.dataset?.ai);
	await page.evaluate(() => document.activeElement.blur());
	await page.keyboard.press('Control+k'); assert.equal(await focused(), 'input');
	await page.keyboard.press('Escape'); assert.notEqual(await focused(), 'input');
	await el('fold').click(); await page.evaluate(() => document.activeElement.blur());
	await page.keyboard.press('Control+k');
	await until(() => document.activeElement?.dataset?.ai == 'input'); assert.ok(await el('panel').isVisible());
});
test('a big selection stays short in the chat and is set aside in one click', async () => {
	await fresh();
	await say(script(build(`for(let i=0;i<9;i++) box('c'+i,mat('m','#888888'),[i*3,0,0],[2,2,2])`))); await idle();
	await page.evaluate(() => { Cube.all.forEach(c => c.markAsSelected()); updateSelection(); });
	await until(() => /et 5 de plus/.test(document.querySelector('.ai_chips')?.innerText));
	assert.equal(await el('chip').count(), 4);
	await el('clear-chips').click();
	assert.equal(await el('chip').count(), 0);
	assert.equal(await page.evaluate(() => Lab.Chat.target()), null);
	assert.equal(await page.evaluate(() => Outliner.selected.length), 9);
});
test('the examples suit what is open', async () => {
	const ideas = () => page.locator('.ai_empty button').allInnerTexts().then(t => t.join('|'));
	await fresh(); const empty = await ideas();
	await page.evaluate(() => { BarItems.add_cube.click(); });
	await until(before => document.querySelector('.ai_empty').innerText.length && [...document.querySelectorAll('.ai_empty button')].map(b => b.innerText).join('|') != before, empty);
	const edit = await ideas();
	await page.evaluate(() => Modes.options.animate.select());
	await until(before => [...document.querySelectorAll('.ai_empty button')].map(b => b.innerText).join('|') != before, edit);
	assert.match(await ideas(), /animation/i);
	await page.evaluate(() => Modes.options.edit.select());
});
test('a button goes back to the newest message after reading higher up', async () => {
	await fresh();
	await say(script({ text: 'ligne\n\n'.repeat(80) })); await idle();
	assert.equal(await el('bottom').count(), 0);
	await page.evaluate(() => { document.querySelector('[data-ai=messages]').scrollTop = 0; });
	await el('bottom').click();
	await until(() => { const m = document.querySelector('[data-ai=messages]'); return m.scrollHeight - m.scrollTop - m.clientHeight < 5; });
	await until(() => !document.querySelector('[data-ai=bottom]'));
});
test('Windows tells when Claude is done while the window is in the background', async () => {
	await fresh(); await page.evaluate(() => { Project.name = 'robot'; told.length = 0; document.hasFocus = () => true; });
	await say(script(box('a'))); await idle();
	assert.equal(await page.evaluate(() => told.length), 0, 'the user is looking');
	await page.evaluate(() => { document.hasFocus = () => false; });
	await say(script({ wait: 1500 })); await el('stop').waitFor(); await say(script(box('b', 5)));
	await until(() => Cube.all.length == 2 && !Lab.Turn.busy);
	assert.deepEqual(await page.evaluate(() => told.map(n => [n.title, n.body])), [['Claude a fini', 'robot']], 'once, at the very end');
	await say(script({ fail: 'panne' })); await idle();
	assert.match(await page.evaluate(() => told.at(-1).title), /pas pu/);
	const there = await page.evaluate(() => Project.uuid); await fresh();
	await page.evaluate(() => told.at(-1).onclick());
	assert.equal(await page.evaluate(() => Project.uuid), there);
	await page.evaluate(() => { delete document.hasFocus; });
});
