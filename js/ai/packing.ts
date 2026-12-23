/** Free space in a texture, one cell per pixel. */
export class PixelGrid {
	width: number
	height: number
	private used: Uint8Array

	constructor(width: number, height: number) {
		this.width = width;
		this.height = height;
		this.used = new Uint8Array(width * height);
	}
	/** Marks every pixel the area touches. */
	mark(x: number, y: number, w: number, h: number) {
		const x1 = Math.max(0, Math.floor(x)), x2 = Math.min(this.width, Math.ceil(x + w));
		const y1 = Math.max(0, Math.floor(y)), y2 = Math.min(this.height, Math.ceil(y + h));
		if (x2 <= x1) return;
		for (let row = y1; row < y2; row++) {
			this.used.fill(1, row * this.width + x1, row * this.width + x2);
		}
	}
	/** Marks what is not 0 in a picture of cells, from the top left */
	put(cells: Uint8Array, width: number) {
		for (let row = 0; row * width < cells.length; row++) this.used.set(cells.subarray(row * width, (row + 1) * width), row * this.width);
	}
	/** The other way round, for a picture of the same size */
	addTo(cells: Uint8Array) {
		for (let i = 0; i < cells.length; i++) cells[i] |= this.used[i];
	}
	isFree(x: number, y: number, w: number, h: number): boolean {
		return this.blockedAt(x, y, w, h) == -1;
	}
	/** First free area from the top left, or from a given row. Null when there is none. */
	find(w: number, h: number, from = 0): { x: number, y: number } | null {
		for (let y = from; y + h <= this.height; y++) {
			for (let x = 0; x + w <= this.width;) {
				const blocked = this.blockedAt(x, y, w, h);
				if (blocked == -1) return { x, y };
				x = blocked + 1;
			}
		}
		return null;
	}
	/** Column of the last used pixel on the first row that has one, or -1. */
	private blockedAt(x: number, y: number, w: number, h: number): number {
		for (let row = y; row < y + h; row++) {
			const start = row * this.width + x;
			const at = this.used.lastIndexOf(1, start + w - 1);
			if (at >= start) return at - row * this.width;
		}
		return -1;
	}
}
