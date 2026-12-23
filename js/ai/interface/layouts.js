/** Where the game puts the slots of its windows. A place is the corner of the item, 16 x 16; the slot drawn around it is 18, or 26 for a result. */
const grid = (x, y, columns, rows, role = 'slot') => Array.from({ length: columns * rows }, (_, i) => [x + i % columns * 18, y + Math.floor(i / columns) * 18, 18, role]);

const chest = rows => ({ name: `Coffre, ${rows} rangée${rows > 1 ? 's' : ''}`, size: [176, 114 + rows * 18], slots: grid(8, 18, 9, rows), inventory: 31 + rows * 18 });
/** The menus that write their title at 8, 6, whatever its length: there it can draw the whole window, without a mod */
export const TITLED = /^(chest_\d|hopper)$/;
const ROLES = ['slot', 'input', 'fuel', 'result'];
export const LAYOUTS = {
	chest_1: chest(1), chest_2: chest(2), chest_3: chest(3), chest_4: chest(4), chest_5: chest(5), chest_6: chest(6),
	dispenser: { name: 'Distributeur', size: [176, 166], slots: grid(62, 17, 3, 3), center: true },
	hopper: { name: 'Entonnoir', size: [176, 133], slots: grid(44, 20, 5, 1), inventory: 51 },
	crafting: { name: 'Établi', size: [176, 166], slots: [...grid(30, 17, 3, 3), [124, 35, 26, 'result']], title: [29, 6] },
	furnace: { name: 'Four', size: [176, 166], slots: [[56, 17, 18, 'input'], [56, 53, 18, 'fuel'], [116, 35, 26, 'result']], center: true },
	anvil: { name: 'Enclume', size: [176, 166], slots: [[27, 47, 18, 'input'], [76, 47, 18, 'input'], [134, 47, 18, 'result']], title: [60, 6] },
	free: { name: 'Cases libres', size: [176, 166], slots: [] },
};

/** Least room around a window */
const MARGIN = 16;
/** The side of the picture of a window, and where the window lies in it: in the middle, so that it can stick out all around */
export function centerIn([w, h]) {
	const side = Math.min(1024, Math.max(256, 2 ** Math.ceil(Math.log2(Math.max(w, h) + MARGIN * 2))));
	return { side, origin: [(side - w) >> 1, (side - h) >> 1] };
}
/** Where a window lies in its picture, and how much of the picture, from its corner, the game shows. Without `origin` it is only the window, in the corner. */
export function placeOf(gui) {
	const { size: [w, h] } = makeLayout(gui.layout, gui), [x, y] = gui.origin ?? [0, 0];
	return { x, y, w, h, shown: gui.origin ? [x * 2 + w + w % 2, y * 2 + h + h % 2] : [w, h] };
}

/**
 * @param {{size?: number[], slots?: any[][], player?: boolean}} options only for `free`, except player
 * @returns the window, the slots with those of the player last, and where the texts go
 */
export function makeLayout(id, { size, slots, player = true } = {}) {
	const known = Object.hasOwn(LAYOUTS, id) && LAYOUTS[id];
	if (!known) throw new Error(`There is no layout "${id}". Layouts: ${Object.keys(LAYOUTS).join(', ')}.`);
	if (id != 'free' && (size || slots)) throw new Error(`The slots of ${id} are where the game puts them. Use 'free' for other sizes or places.`);
	const [w, h] = size ?? known.size;
	if (![w, h].every(n => Number.isInteger(n) && n >= 24 && n <= 1024)) throw new Error('size is [width, height], whole numbers from 24 to 1024.');
	const top = player ? known.inventory ?? h - 82 : null, left = Math.round((w - 160) / 2);
	const own = (slots ?? known.slots).map(slot => {
		if (!Array.isArray(slot) || !Number.isInteger(slot[0]) || !Number.isInteger(slot[1])) throw new Error('A slot is [x, y], [x, y, size] or [x, y, size, role], in whole pixels.');
		const [, , size = 18, role = 'slot'] = slot;
		if (!Number.isInteger(size) || size < 16 || size > 64) throw new Error('The size of a slot is a whole number from 16 to 64. Usual: 18, or 26 for a result.');
		if (!ROLES.includes(role)) throw new Error(`The role of a slot is one of ${ROLES.join(', ')}.`);
		return [slot[0], slot[1], slot[2] ?? 18, slot[3] ?? 'slot'];
	});
	const all = [...own, ...(player ? [...grid(left, top, 9, 3, 'player'), ...grid(left, top + 58, 9, 1, 'player')] : [])].map(([x, y, size, role]) => ({ x, y, size, role }));
	const lost = all.find(({ x, y, size }) => { const edge = (size - 16) / 2; return x < edge || y < edge || x + 16 + edge > w || y + 16 + edge > h; });
	if (lost) throw new Error(`The slot at ${lost.x}, ${lost.y} is outside the window of ${w} x ${h}.`);
	return { id, size: [w, h], slots: all, title: known.title ?? [left, 6], center: !!known.center, label: player ? [left, id == 'free' ? top - 12 : h - 94] : null };
}
