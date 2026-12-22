/** Tooltips and GUIs: the rules of the game, and the drawing language. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLayout, LAYOUTS } from '../../js/ai/interface/layouts.js';
import { measure, nineSlice, readLines, renderGui, renderTooltip, tooltipSize } from '../../js/ai/interface/render.js';
import { createSheets } from '../../js/ai/studio/flat.js';

const sheet = (w, h, fn) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fn(x, y), (y * w + x) * 4); return { w, h, data }; };
const at = (p, x, y) => Array.from(p.data.subarray((y * p.w + x) * 4, (y * p.w + x) * 4 + 4));
/** Every pixel says where it came from */
const map = sheet(20, 20, (x, y) => [x, y, 7, 255]);
const run = (fn, context = {}) => { const s = createSheets(context); fn(s.api); return { ...s.finish(), used: [...s.used] }; };

test('nine slices: corners stay, the rest repeats or stretches', () => {
	const tiled = nineSlice(map, { border: 4 }, 50, 30);
	assert.deepEqual([tiled.w, tiled.h], [50, 30]);
	assert.deepEqual(at(tiled, 0, 0), [0, 0, 7, 255]); assert.deepEqual(at(tiled, 49, 29), [19, 19, 7, 255]); assert.deepEqual(at(tiled, 46, 1), [16, 1, 7, 255]);
	// 12 pixels between the borders, again and again
	assert.deepEqual([4, 15, 16, 28, 45].map(x => at(tiled, x, 0)[0]), [4, 15, 4, 4, 9]);
	const wide = nineSlice(map, { border: 4, stretch: true }, 32, 20);
	assert.deepEqual([4, 5, 6, 27].map(x => at(wide, x, 0)[0]), [4, 4, 5, 15]);
	assert.deepEqual([...nineSlice(map, { border: 4 }, 20, 20).data], [...map.data]);
});
test('nine slices: borders are cut when there is no room for them', () => {
	const small = nineSlice(map, { border: 9 }, 10, 12);
	assert.deepEqual([0, 4, 5, 9].map(x => at(small, x, 0)[0]), [0, 4, 15, 19]); assert.deepEqual([5, 6].map(y => at(small, 0, y)[1]), [5, 14]);
	const uneven = nineSlice(map, { border: [2, 3, 4, 5] }, 40, 40);
	assert.deepEqual([at(uneven, 1, 0)[0], at(uneven, 36, 0)[0], at(uneven, 0, 2)[1], at(uneven, 0, 35)[1]], [1, 16, 2, 15]);
});
test('text is as wide as in the game', () => {
	assert.equal(measure('Hello'), 6 + 6 + 3 + 3 + 6); assert.equal(measure('i l'), 2 + 4 + 3); assert.equal(measure('Été'), measure('Ete')); assert.equal(measure(''), 0);
	assert.equal(measure('&lab'), measure('ab') + 2, 'bold letters are one pixel wider');
	const [title, line] = readLines('&6Pioche\n§7de &csaphir');
	assert.deepEqual(title.map(r => [r.text, r.color]), [['Pioche', '#ffaa00']]); assert.deepEqual(line.map(r => [r.text, r.color]), [['de ', '#aaaaaa'], ['saphir', '#ff5555']]);
	assert.deepEqual(readLines('Toi & moi')[0].map(r => r.text), ['Toi & moi'], 'an & alone is only an &');
});
test('a tooltip leaves 12 pixels around its text, and grows with it', () => {
	assert.deepEqual(tooltipSize('Hello'), { w: 24 + 24, h: 8 + 24 }); assert.deepEqual(tooltipSize('Hello\ni'), { w: 48, h: 20 + 24 });
	const back = sheet(100, 100, (x, y) => x > 8 && y > 8 && x < 91 && y < 91 ? [20, 0, 20, 255] : [0, 0, 0, 0]), frame = sheet(100, 100, (x, y) => x == 9 || y == 9 ? [255, 0, 0, 255] : [0, 0, 0, 0]);
	const shown = renderTooltip({ background: back, frame, info: { text: '&fH\nWWWW', background: { border: 9 }, frame: { border: 10, stretch: true } } });
	assert.deepEqual([shown.w, shown.h], [24 + 24, 44]); assert.deepEqual(at(shown, 0, 0), [0, 0, 0, 0]); assert.deepEqual(at(shown, 9, 20), [255, 0, 0, 255]); assert.deepEqual(at(shown, 20, 30)[3], 255);
	assert.deepEqual(at(shown, 12, 12), [255, 255, 255, 255], 'the text starts 12 pixels in'); assert.deepEqual(at(shown, 13, 13), [63, 63, 63, 255], 'with its shadow');
});
test('layouts put the slots where the game does', () => {
	const chest = makeLayout('chest_3'); assert.deepEqual(chest.size, [176, 168]); assert.equal(chest.slots.length, 27 + 36);
	assert.deepEqual([chest.slots[0], chest.slots[26], chest.slots[27], chest.slots.at(-1)].map(s => [s.x, s.y]), [[8, 18], [152, 54], [8, 85], [152, 143]]);
	assert.deepEqual(makeLayout('chest_6').size, [176, 222]);
	const furnace = makeLayout('furnace'); assert.deepEqual(furnace.slots.slice(0, 3).map(s => [s.role, s.x, s.y, s.size]), [['input', 56, 17, 18], ['fuel', 56, 53, 18], ['result', 116, 35, 26]]);
	for (const id in LAYOUTS) for (const s of makeLayout(id).slots) { const [w, h] = makeLayout(id).size; assert.ok(s.x > 0 && s.y > 0 && s.x + 16 < w && s.y + 16 < h, id); }
	const own = makeLayout('free', { size: [200, 120], slots: [[10, 20], [40, 20, 26, 'result']], player: false }); assert.deepEqual(own.size, [200, 120]); assert.deepEqual(own.slots.map(s => [s.x, s.y, s.size, s.role]), [[10, 20, 18, 'slot'], [40, 20, 26, 'result']]);
	assert.equal(makeLayout('free', { size: [176, 200], slots: [] }).slots.length, 36, 'the inventory of the player sits at the bottom'); assert.equal(makeLayout('free', { size: [176, 200], slots: [] }).slots.at(-1).y, 176);
	assert.throws(() => makeLayout('coffre'), /chest_1/); assert.throws(() => makeLayout('free', { slots: [[500, 2]] }), /outside/);
});
test('a script draws a tooltip', () => {
	const plan = run(s => { s.mat('or', '#d9a441', 'metal'); s.tooltip({ border: 9, frame_border: 14, text: '&6Pioche\n&7rare' }, (back, frame) => {
		back.rect(9, 9, 82, 82, '#101020'); frame.rings(9, 9, 82, 82, ['#ffcc00', ['#ffffff', '#333333']]); frame.corners(6, c => c.rect(0, 0, 3, 1, '#00ff00')); frame.use('or', 40, 0, 4, 4); }); });
	const { background, frame } = plan.sheets; assert.deepEqual([background.w, frame.h], [100, 100]);
	assert.deepEqual(at(background, 50, 50), [16, 16, 32, 255]); assert.equal(at(background, 5, 5)[3], 0);
	assert.deepEqual(at(frame, 50, 9), [255, 204, 0, 255]); assert.deepEqual(at(frame, 50, 10), [255, 255, 255, 255]); assert.deepEqual(at(frame, 50, 89), [51, 51, 51, 255]);
	assert.deepEqual([[0, 0], [2, 0], [3, 0], [99, 0], [97, 0], [0, 99], [99, 99]].map(([x, y]) => at(frame, x, y)[1]), [255, 255, 0, 255, 255, 255, 255]);
	assert.deepEqual(plan.info.tooltip, { text: '&6Pioche\n&7rare', background: { border: 9, stretch: false }, frame: { border: 14, stretch: true } });
	assert.deepEqual(plan.used, ['or']);
});
test('edit starts from what is there and leaves the rest', () => {
	const info = { tooltip: { text: 'a', background: { border: 9, stretch: false }, frame: { border: 10, stretch: true } } };
	const plan = run(s => s.edit('frame', p => { p.px(1, 1, '#ffffff'); p.erase(5, 5, 2, 2); }), { info, sheets: { background: map, frame: map } });
	assert.deepEqual(Object.keys(plan.sheets), ['frame']); assert.deepEqual(at(plan.sheets.frame, 1, 1), [255, 255, 255, 255]); assert.equal(at(plan.sheets.frame, 6, 6)[3], 0); assert.deepEqual(at(plan.sheets.frame, 7, 7), [7, 7, 7, 255]);
	assert.deepEqual(plan.info.tooltip, info.tooltip); assert.equal(map.data[4 * 21], 1, 'the original is not touched');
	assert.throws(() => run(s => s.edit('gui', () => {})), /There is no gui/); assert.throws(() => run(() => {}), /drew nothing/);
	assert.equal(run(s => s.text('&cAutre'), { info, sheets: { background: map, frame: map } }).info.tooltip.text, '&cAutre');
});
test('a script draws a GUI with its slots', () => {
	const plan = run(s => s.gui('furnace', { title: 'Four de saphir' }, p => {
		assert.deepEqual([p.w, p.h, p.slots.length], [176, 166, 39]); p.fill('#303040'); p.slots.forEach(q => q.role == 'result' ? p.slot(q, '#ff0000') : p.slot(q, '#202020')); }));
	const { gui } = plan.sheets; assert.deepEqual([gui.w, gui.h], [256, 256]); assert.deepEqual(at(gui, 175, 165), [48, 48, 64, 255]); assert.equal(at(gui, 176, 10)[3], 0);
	assert.deepEqual(at(gui, 60, 20), [32, 32, 32, 255]); assert.notDeepEqual(at(gui, 55, 16), at(gui, 60, 20), 'the edge of a slot is one pixel outside its item');
	assert.deepEqual(at(gui, 124, 43), [255, 0, 0, 255]); assert.equal(plan.info.gui.title, 'Four de saphir'); assert.equal(plan.info.gui.layout, 'furnace');
	const shown = renderGui({ sheet: gui, info: plan.info.gui, item: sheet(32, 32, () => [1, 2, 3, 255]) }); assert.deepEqual([shown.w, shown.h], [176, 166]); assert.deepEqual(at(shown, 60, 20), [1, 2, 3, 255], 'the item lies in the first slot');
	assert.deepEqual(run(s => s.gui('free', { size: [300, 100], player: false }, p => p.fill('#ffffff'))).sheets.gui.w, 512);
});
test('what the game would spoil is told', () => {
	const notes = fn => run(s => s.tooltip({ border: 9, frame_border: 10, text: '&7Texte' }, fn)).notes.join(' ');
	const dark = (b, f) => { b.rect(9, 9, 82, 82, '#101020'); f.rings(9, 9, 82, 82, ['#ffcc00']); };
	assert.equal(notes(dark), '');
	assert.match(notes((b, f) => { dark(b, f); f.disc(50, 9, 3, '#ff0000'); }), /frame.*stretch.*corners/s);
	assert.match(notes((b, f) => { dark(b, f); b.rect(9, 9, 82, 82, '#a0a0a0'); }), /read/); assert.match(notes((b, f) => { f.rings(9, 9, 82, 82, ['#ffcc00']); b.erase(0, 0, 1, 1); }), /background is empty/);
});
test('slots that cannot exist are refused', () => {
	for (const slot of [[40, 40, -90], [40, 40, 'x'], [40, 40, 18.5], [40, 40, 18, 'boss']]) assert.throws(() => makeLayout('free', { size: [200, 200], slots: [slot] }), /slot/i);
	assert.equal(makeLayout('free', { size: [200, 200], slots: [[40, 40, 26, 'result']] }).slots[0].size, 26);
});
