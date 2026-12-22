import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PixelGrid } from '../../js/ai/packing.ts';

test('200 areas never overlap and never leave the grid', () => {
	const grid = new PixelGrid(256, 256);
	const seen = new Uint8Array(256 * 256);
	for (let i = 0; i < 200; i++) {
		const w = 1 + (i * 7) % 23, h = 1 + (i * 5) % 11;
		const spot = grid.find(w, h)!;
		assert.ok(spot, `area ${i}`);
		grid.mark(spot.x, spot.y, w, h);
		for (let y = spot.y; y < spot.y + h; y++) for (let x = spot.x; x < spot.x + w; x++) {
			assert.ok(x < 256 && y < 256);
			assert.equal(seen[y * 256 + x]++, 0);
		}
	}
});
test('marked pixels are avoided, a full grid answers null', () => {
	const grid = new PixelGrid(8, 8);
	grid.mark(0, 0, 8, 4);
	assert.deepEqual(grid.find(8, 4), { x: 0, y: 4 });
	assert.equal(grid.find(8, 5), null);
	assert.equal(grid.find(9, 1), null);
});
test('marks outside the grid are clipped', () => {
	const grid = new PixelGrid(4, 4);
	grid.mark(-2, -2, 3.5, 3.5);
	assert.deepEqual(grid.find(4, 2), { x: 0, y: 2 });
});
