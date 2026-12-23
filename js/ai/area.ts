/** Some pixels of a texture, selected with the paint tools: the only ones a message may change. */
import { AiEdit } from './ai_edit.ts';
import { facesShowing, setPixels } from './atlas.ts';
import { shortId, ToolError } from './nodes.ts';
import type { Pixels, Target } from './types.ts';

/** More pixels than this are seen on the picture only */
const MAX_TOLD = 1024;
const AROUND = 10;

export const findTexture = (uuid: string) => Texture.all.find(texture => texture.uuid == uuid) as Texture | undefined;
/** The pixels selected in the paint mode, unless that is all of them */
export function readPixels(): Pixels | null {
	const texture = Texture.selected as any, selection = texture?.selection;
	if (!Modes.paint || !selection?.is_custom || !texture.canvas) return null;
	const boxes = selection.toBoxes().map((box: number[]) => [...box]).filter(([, , w, h]: number[]) => w && h);
	return boxes.length ? { texture: texture.uuid, boxes } : null;
}
type Box = { x: number, y: number, w: number, h: number };
export function boundsOf({ boxes }: { boxes: number[][] }): Box {
	const [x, y, right, bottom] = [0, 1, 2, 3].map(i => i < 2 ? Math.min(...boxes.map(box => box[i])) : Math.max(...boxes.map(box => box[i - 2] + box[i])));
	return { x, y, w: right - x, h: bottom - y };
}
export const nameOfPixels = (pixels: Pixels) => `Zone de ${findTexture(pixels.texture)?.name ?? 'la texture'}`;

function read(pixels: Pixels): Box & { tex: Texture, data: Uint8ClampedArray } {
	const tex = findTexture(pixels.texture);
	if (!tex?.canvas) throw new ToolError('The texture of the selected area is gone.');
	const box = boundsOf(pixels);
	if (box.x < 0 || box.y < 0 || box.x + box.w > tex.canvas.width || box.y + box.h > tex.canvas.height) throw new ToolError('The texture changed its size: the selected area is no longer there.');
	return { ...box, tex, data: tex.ctx.getImageData(box.x, box.y, box.w, box.h).data };
}
const inside = ({ boxes }: Pixels) => (x: number, y: number) => boxes.some(([a, b, w, h]) => x >= a && y >= b && x < a + w && y < b + h);

/** What a script starts from */
export function pixelsFor(target: Target | null) {
	if (!target?.pixels) return undefined;
	const { w, h, data } = read(target.pixels);
	return { w, h, data };
}

export function describeArea(pixels: Pixels): string[] {
	const { x, y, w, h, tex, data } = read(pixels), shown = facesShowing(tex, pixels.boxes), has = inside(pixels);
	const lines = [
		'', `The user selected an area of the texture "${tex.name}" (${tex.canvas.width} x ${tex.canvas.height}): ${pixels.boxes.slice(0, 12).map(([a, b, c, d]) => `x ${a} to ${a + c - 1}, y ${b} to ${b + d - 1}`).join('; ')}${pixels.boxes.length > 12 ? '…' : ''}.`,
		'You may only change these pixels, with a build whose script calls retouch and nothing else that builds:',
		`retouch(p => {...})   p is this area as it is now, ${w} x ${h}, from its own top left corner. px, rect, line, disc, erase, get, each, use, tone and noise work as in paint(); mat and pix are there too. The editor keeps everything outside.`,
		'Go on in the light, the tones and the pixel size of what is around it. Change only what was asked.',
		shown.length ? `Shown by: ${shown.slice(0, 12).map(({ cube, face, note }) => `${face} of "${cube.name}" ${shortId(cube)}${note}`).join(', ')}${shown.length > 12 ? ` and ${shown.length - 12} more` : ''}.` : 'No face shows these pixels.',
	];
	if (shown.length > 1) lines.push('All of these change together: tell the user in a few words.');
	if (w * h <= MAX_TOLD) {
		const names = new Map<string, string>(), letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', rows: string[] = [];
		for (let j = 0; j < h; j++) {
			let row = '';
			for (let i = 0; i < w; i++) {
				const at = (j * w + i) * 4;
				if (!has(x + i, y + j)) { row += '_'; continue; }
				if (!data[at + 3]) { row += '.'; continue; }
				const hex = '#' + [0, 1, 2, ...(data[at + 3] < 255 ? [3] : [])].map(k => data[at + k].toString(16).padStart(2, '0')).join('');
				if (!names.has(hex)) names.set(hex, letters[names.size] ?? '?');
				row += names.get(hex);
			}
			rows.push(row);
		}
		if (names.size <= letters.length) lines.push(`Its pixels now (. see-through, _ not selected), ${[...names].map(([hex, letter]) => `${letter} ${hex}`).join(', ')}:`, ...rows);
	}
	return lines;
}

/** The area with a line around it, and what is next to it on the texture */
export function pictureOfArea(pixels: Pixels): string {
	const { x, y, w, h, tex } = read(pixels);
	const left = Math.max(0, x - AROUND), top = Math.max(0, y - AROUND), wide = Math.min(tex.canvas.width, x + w + AROUND) - left, high = Math.min(tex.canvas.height, y + h + AROUND) - top;
	const scale = Math.max(1, Math.min(24, Math.floor(640 / Math.max(wide, high)))), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
	canvas.width = wide * scale; canvas.height = high * scale;
	ctx.fillStyle = '#8a93a3'; ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(tex.canvas, left, top, wide, high, 0, 0, canvas.width, canvas.height);
	ctx.fillStyle = '#ff2bd6';
	const thick = Math.max(1, Math.round(scale / 6));
	for (const [x0, y0, x1, y1] of edgesOf(pixels)) ctx.fillRect((x0 - left) * scale - (x0 == x1 ? thick / 2 : 0), (y0 - top) * scale - (y0 == y1 ? thick / 2 : 0), Math.max(thick, (x1 - x0) * scale), Math.max(thick, (y1 - y0) * scale));
	return canvas.toDataURL('image/png').split(',')[1];
}

/** The lines around the selected pixels, in pixels of the texture */
export function edgesOf(pixels: { boxes: number[][] }): number[][] {
	const { x, y, w, h } = boundsOf(pixels), out: number[][] = [], mask = new Uint8Array((w + 2) * (h + 2)), at = (i: number, j: number) => mask[(j - y + 1) * (w + 2) + i - x + 1];
	for (const [a, b, c, d] of pixels.boxes) for (let j = b; j < b + d; j++) mask.fill(1, (j - y + 1) * (w + 2) + a - x + 1, (j - y + 1) * (w + 2) + a - x + 1 + c);
	for (let j = y; j <= y + h; j++) for (let i = x, start = -1; i <= x + w; i++) {
		const edge = i < x + w && at(i, j) != at(i, j - 1);
		if (edge && start < 0) start = i;
		if (!edge && start >= 0) { out.push([start, j, i, j]); start = -1; }
	}
	for (let i = x; i <= x + w; i++) for (let j = y, start = -1; j <= y + h; j++) {
		const edge = j < y + h && at(i, j) != at(i - 1, j);
		if (edge && start < 0) start = j;
		if (!edge && start >= 0) { out.push([i, start, i, j]); start = -1; }
	}
	return out;
}

/** Puts what the script drew on the texture. `before` is what the script started from: what the user painted since stays. */
export function applyRetouch(target: Target, plan: any, before: { w: number, h: number, data: Uint8ClampedArray }) {
	const made = plan.retouched;
	if (!made || !(made.data instanceof Uint8ClampedArray) || made.data.length != before.data.length) throw new ToolError('The user selected an area of a texture: draw on it with retouch(p => {...}).');
	if (plan.groups.length || plan.cubes.length || plan.removes.length || plan.repainted.length || plan.animations.length || plan.retimes.length || Object.keys(plan.display).length || plan.display_preset) throw new ToolError('The user selected an area of a texture: only retouch(p => {...}) may change something.');
	const { x, y, w, h, tex, data } = read(target.pixels), has = inside(target.pixels), drawn: { x: number, y: number, color: Uint8ClampedArray }[] = [];
	let lost = 0;
	for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
		const at = (j * w + i) * 4, same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a[at] == b[at] && a[at + 1] == b[at + 1] && a[at + 2] == b[at + 2] && a[at + 3] == b[at + 3];
		if (same(made.data, before.data) || !same(data, before.data)) continue;
		if (has(x + i, y + j)) drawn.push({ x: x + i, y: y + j, color: made.data.subarray(at, at + 4) });
		else lost++;
	}
	if (!drawn.length) throw new ToolError(lost ? 'Everything was drawn outside the selected pixels (_ in the picture above).' : 'The script changed no pixel of the area.');
	return AiEdit.mutate(() => {
		setPixels(tex, drawn);
		return { retouched: `${drawn.length} pixels` };
	});
}
