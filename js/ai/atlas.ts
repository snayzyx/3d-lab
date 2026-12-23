/**
 * Puts pictures on cubes, stored in real textures so they survive export.
 * Equal pictures share their pixels. Pixels of other parts, and anything the user painted, are never touched.
 */
import { PixelGrid } from './packing.ts';
import { FACES, type FaceKey } from './types.ts';

const ATLAS_NAME = '3d-lab.png';
const START_SIZE = 64;
const MAX_SIZE = 2048;

export interface Picture { w: number, h: number, frames: number, speed?: number, data: Uint8ClampedArray[] }
export interface PictureJob {
	cube: Cube
	/** Index of the picture of each face. Null hides the face, and a face left out keeps its look. */
	faces: Partial<Record<FaceKey, number | null>>
}
type Rect = { x: number, y: number, w: number, h: number };

/** Pixels per UV unit. */
const scaleOf = (tex: Texture) => [tex.canvas.width / tex.getUVWidth(), tex.canvas.height / tex.getUVHeight()];

/** Faces of a flat part that have no width or height are never seen. */
function hasSurface(cube: Cube, face: FaceKey): boolean {
	const [w, h, d] = [0, 1, 2].map(i => cube.to[i] - cube.from[i] + cube.inflate * 2);
	const [a, b] = { north: [w, h], south: [w, h], east: [d, h], west: [d, h], up: [w, d], down: [w, d] }[face];
	return a > 0 && b > 0;
}

function usesTexture(cube: Cube, face: FaceKey, tex: Texture): boolean {
	const value = cube.faces[face].texture;
	if (value === null) return false;
	return value === tex.uuid || (Format.single_texture && !!cube.faces[face].getTexture());
}

/** Where each face sits in a box UV net, in pixels. Mirrors Cube's own updateUV. */
function netRects(cube: Cube, tex: Texture): Record<FaceKey, Rect> {
	let [w, h, d] = cube.size(undefined, cube.box_uv && Format.box_uv_float_size != true) as number[];
	// Per-face UV: one pixel per unit, in whole pixels so that neighbouring faces never share one
	if (!cube.box_uv) [w, h, d] = [w, h, d].map(n => Math.ceil(n - 1e-6));
	const rects = {
		east: { x: 0, y: d, w: d, h }, north: { x: d, y: d, w, h },
		west: { x: d + w, y: d, w: d, h }, south: { x: d * 2 + w, y: d, w, h },
		up: { x: d, y: 0, w, h: d }, down: { x: d + w, y: 0, w, h: d },
	};
	if (cube.mirror_uv) [rects.east, rects.west] = [rects.west, rects.east];
	if (cube.box_uv) {
		const [sx, sy] = scaleOf(tex);
		for (const r of Object.values(rects)) { r.x *= sx; r.w *= sx; r.y *= sy; r.h *= sy; }
	}
	return rects;
}

/** Pixel area a face shows, or null when the face shows nothing or has no surface. */
function faceRect(cube: Cube, face: FaceKey, tex: Texture): Rect | null {
	if (!usesTexture(cube, face, tex) || !hasSurface(cube, face)) return null;
	const [sx, sy] = scaleOf(tex);
	if (cube.box_uv) {
		const r = netRects(cube, tex)[face];
		return { x: r.x + cube.uv_offset[0] * sx, y: r.y + cube.uv_offset[1] * sy, w: r.w, h: r.h };
	}
	const [x1, y1, x2, y2] = cube.faces[face].uv;
	return { x: Math.min(x1, x2) * sx, y: Math.min(y1, y2) * sy, w: Math.abs(x2 - x1) * sx, h: Math.abs(y2 - y1) * sy };
}

/** Pixels touched by an area, at least one. */
function pixels(r: Rect): Rect {
	const x = Math.floor(r.x + 1e-6), y = Math.floor(r.y + 1e-6);
	return { x, y, w: Math.max(1, Math.ceil(r.x + r.w - 1e-6) - x), h: Math.max(1, Math.ceil(r.y + r.h - 1e-6) - y) };
}

function toHex(data: Uint8ClampedArray, i: number): string {
	const hex = [data[i], data[i + 1], data[i + 2], data[i + 3]].map(n => n.toString(16).padStart(2, '0')).join('');
	return '#' + (hex.endsWith('ff') ? hex.slice(0, 6) : hex);
}

/** The single colour a face shows, or null when it has none or several. */
export function plainColor(cube: Cube, face: FaceKey): string | null {
	const tex = cube.faces[face].getTexture() as Texture;
	if (!tex?.canvas) return null;
	const rect = faceRect(cube, face, tex);
	if (!rect) return null;
	const p = pixels(rect);
	if (p.x < 0 || p.y < 0 || p.x + p.w > tex.canvas.width || p.y + p.h > tex.canvas.height) return null;
	const { data } = tex.ctx.getImageData(p.x, p.y, p.w, p.h);
	for (let i = 4; i < data.length; i += 4) {
		if (data[i] != data[0] || data[i + 1] != data[1] || data[i + 2] != data[2] || data[i + 3] != data[3]) return null;
	}
	return toHex(data, 0);
}

/** Pixels per unit a box UV cube has to use here, or null when it is free */
export function fixedDensity(): number | null {
	if (!Format.box_uv || Format.optional_box_uv) return null;
	const tex = Texture.getDefault() as Texture;
	return tex ? scaleOf(tex)[0] : null;
}

/** Pixels per unit of what is already painted, by Claude or by the user. Null when nothing is. */
export function projectDetail(): number | null {
	const fixed = fixedDensity();
	if (fixed || Project.lab_detail) return fixed ?? Project.lab_detail;
	const counts = new Map<number, number>();
	for (const cube of Cube.all as Cube[]) for (const face of ['north', 'east', 'up'] as FaceKey[]) {
		const tex = cube.faces[face].getTexture() as Texture, rect = tex?.canvas && faceRect(cube, face, tex);
		if (!rect?.w || !rect.h) continue;
		const [w, h, d] = [0, 1, 2].map(i => cube.to[i] - cube.from[i]);
		const [a, b] = { north: [w, h], east: [d, h], up: [w, d] }[face as 'north' | 'east' | 'up'];
		if (!a || !b) continue;
		const n = Math.round(Math.sqrt(rect.w * rect.h / (a * b)) * 2) / 2;
		counts.set(n, (counts.get(n) ?? 0) + 1);
	}
	const [most] = [...counts].sort((x, y) => y[1] - x[1])[0] ?? [];
	return most ? Math.max(0.5, Math.min(8, most)) : null;
}

function getAtlas(density: number): Texture {
	let tex: Texture = Format.single_texture
		? Texture.getDefault() as Texture
		: Texture.all.find(t => t.name == ATLAS_NAME && !(t.frameCount > 1));
	if (tex) {
		if (tex.frameCount > 1) throw new Error('This texture is animated, nothing can be added to it.');
		return tex;
	}
	const alone = !Texture.all.length;
	if (alone && !Format.per_texture_uv_size) {
		Project.texture_width = Project.texture_height = START_SIZE;
	}
	tex = new Texture({ name: ATLAS_NAME, uv_width: START_SIZE, uv_height: START_SIZE });
	tex.internal = true;
	// A box UV net counts in whole units, so finer pictures need more pixels per unit
	const size = START_SIZE * (Format.box_uv && !Format.optional_box_uv ? density : 1);
	tex.canvas.width = tex.canvas.height = tex.width = tex.height = size;
	tex.source = tex.canvas.toDataURL();
	tex.updateImageFromCanvas();
	tex.add(false);
	return tex;
}

function resizeCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
	const copy = document.createElement('canvas');
	copy.width = canvas.width; copy.height = canvas.height;
	copy.getContext('2d').drawImage(canvas, 0, 0);
	canvas.width = width; canvas.height = height;
	canvas.getContext('2d').drawImage(copy, 0, 0);
}

/** Doubles the shorter side. Existing parts keep showing the same pixels. */
function growAtlas(tex: Texture) {
	const axis = tex.canvas.width <= tex.canvas.height ? 0 : 1;
	const width = tex.canvas.width * (axis == 0 ? 2 : 1), height = tex.canvas.height * (axis == 1 ? 2 : 1);
	if (width > MAX_SIZE || height > MAX_SIZE) throw new Error(`The texture is full (${MAX_SIZE} pixels at most). Use fewer or smaller parts.`);

	if (Format.per_texture_uv_size) {
		if (axis == 0) tex.uv_width *= 2; else tex.uv_height *= 2;
	} else if (Texture.all.length == 1) {
		if (axis == 0) Project.texture_width *= 2; else Project.texture_height *= 2;
	} else {
		// Other textures share the project's UV size, so shrink this texture's UVs instead
		for (const cube of Cube.all as Cube[]) {
			const faces = FACES.filter(face => usesTexture(cube, face, tex));
			if (faces.length && cube.box_uv) throw new Error('The texture is full and cannot grow because other textures and box UV parts share its size.');
			for (const face of faces) {
				cube.faces[face].uv[axis] /= 2;
				cube.faces[face].uv[axis + 2] /= 2;
			}
		}
	}
	resizeCanvas(tex.canvas, width, height);
	tex.width = width; tex.height = height;
}

/** Marks every pixel shown by a part. `skip` faces do not count. */
function shownPixels(tex: Texture, skip: (cube: Cube, face: FaceKey) => boolean): PixelGrid {
	const { width, height } = tex.canvas;
	const grid = new PixelGrid(width, height);
	for (const cube of Cube.all as Cube[]) {
		for (const face of FACES) {
			const rect = !skip(cube, face) && faceRect(cube, face, tex);
			if (!rect) continue;
			const p = pixels(rect);
			grid.mark(p.x, p.y, p.w, p.h);
		}
	}
	const [sx, sy] = scaleOf(tex);
	for (const mesh of (window as any).Mesh.all) {
		for (const key in mesh.faces) {
			const points = Object.values(mesh.faces[key].uv) as number[][];
			if (!points.length) continue;
			const xs = points.map(p => p[0] * sx), ys = points.map(p => p[1] * sy);
			const x = Math.min(...xs), y = Math.min(...ys);
			grid.mark(x, y, Math.max(...xs) - x, Math.max(...ys) - y);
		}
	}
	return grid;
}

/** Calls `fn` for each run of pixels in the areas that `grid` says nobody shows. */
function eachUnused(areas: Rect[], grid: PixelGrid, fn: (x: number, y: number, w: number) => void) {
	for (const { x, y, w, h } of areas) {
		for (let row = Math.max(0, y); row < Math.min(grid.height, y + h); row++) {
			for (let start = Math.max(0, x), at = start; at <= Math.min(grid.width, x + w); at++) {
				if (at < Math.min(grid.width, x + w) && grid.isFree(at, row, 1, 1)) continue;
				if (at > start) fn(start, row, at - start);
				start = at + 1;
			}
		}
	}
}

const isOurs = (tex: Texture) => !!tex?.canvas && tex.name.startsWith(ATLAS_NAME.replace('.png', ''));

/** Wipes what removed or repainted faces leave behind, so that the texture does not fill up. Give it the areas shown before the change. */
export class Leftovers {
	private areas = new Map<Texture, Rect[]>();

	constructor(cubes: Cube[], face_filter: (cube: Cube, face: FaceKey) => boolean = () => true) {
		for (const cube of cubes) for (const face of FACES) {
			const tex = cube.faces[face].getTexture() as Texture;
			const rect = isOurs(tex) && !(tex.frameCount > 1) && face_filter(cube, face) && faceRect(cube, face, tex);
			if (!rect) continue;
			if (!this.areas.has(tex)) this.areas.set(tex, []);
			this.areas.get(tex).push(pixels(rect));
		}
	}
	areasOf(tex: Texture) {
		return this.areas.get(tex) ?? [];
	}
	/** Call it once the cubes are gone or show something else. */
	wipe() {
		for (const [tex, areas] of this.areas) {
			if (!Texture.all.includes(tex)) continue;
			const ctx = paintingLayer(tex);
			eachUnused(areas, shownPixels(tex, () => false), (x, y, w) => ctx.clearRect(x, y, w, 1));
			tex.updateChangesAfterEdit();
		}
		for (const tex of Texture.all.filter(t => isOurs(t) && t.frameCount > 1)) {
			if (!Cube.all.some((cube: Cube) => FACES.some(face => usesTexture(cube, face, tex)))) tex.remove(true);
		}
	}
}

function paintingLayer(tex: Texture): CanvasRenderingContext2D {
	if (!tex.layers_enabled) return tex.ctx;
	let layer = tex.layers.find(l => l.name == '3D-Lab') as any;
	if (!layer) {
		layer = new (window as any).TextureLayer({ name: '3D-Lab' }, tex);
		layer.setSize(tex.width, tex.height);
		tex.layers.push(layer);
	}
	if (layer.canvas.width != tex.width || layer.canvas.height != tex.height) resizeCanvas(layer.canvas, tex.width, tex.height);
	return layer.ctx;
}

/** The faces that show some of these pixels, and how the picture lies on them */
export function facesShowing(tex: Texture, boxes: number[][]): { cube: Cube, face: FaceKey, note: string }[] {
	return (Cube.all as Cube[]).flatMap(cube => FACES.flatMap(face => {
		const rect = faceRect(cube, face, tex);
		if (!rect || !boxes.some(([x, y, w, h]) => x < rect.x + rect.w - 1e-6 && y < rect.y + rect.h - 1e-6 && x + w > rect.x + 1e-6 && y + h > rect.y + 1e-6)) return [];
		const { uv, rotation } = cube.faces[face], [flat, upside] = cube.box_uv ? [cube.mirror_uv, false] : [uv[0] > uv[2], uv[1] > uv[3]];
		const notes = [flat && 'mirrored left to right', upside && 'upside down', rotation && `turned ${rotation} degrees`].filter(Boolean);
		return [{ cube, face, note: notes.length ? ` (${notes.join(', ')})` : '' }];
	}));
}
/** Changes single pixels. A see-through one is so in every layer. */
export function setPixels(tex: Texture, pixels: { x: number, y: number, color: Uint8ClampedArray }[]) {
	const ctx = paintingLayer(tex), layers = tex.layers_enabled ? tex.layers.filter(layer => (layer as any).ctx && (layer as any).ctx != ctx) as any[] : [];
	for (const { x, y, color } of pixels) {
		if (color[3] < 255) for (const layer of layers) layer.ctx.clearRect(x - layer.offset[0], y - layer.offset[1], 1, 1);
		ctx.putImageData(new ImageData(new Uint8ClampedArray(color), 1, 1), x, y);
	}
	tex.updateChangesAfterEdit();
	UVEditor.vue.updateTexture();
}

function toCanvas(data: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = w; canvas.height = h;
	canvas.getContext('2d').putImageData(new ImageData(data as any, w, h), 0, 0);
	return canvas;
}
/** The look of a face that moves without being repainted */
function copyFace(cube: Cube, face: FaceKey): HTMLCanvasElement | null {
	const tex = cube.faces[face].getTexture() as Texture;
	const rect = tex?.canvas && faceRect(cube, face, tex);
	if (!rect) return null;
	const p = pixels(rect);
	const canvas = document.createElement('canvas');
	canvas.width = p.w; canvas.height = p.h;
	canvas.getContext('2d').drawImage(tex.canvas, p.x, p.y, p.w, p.h, 0, 0, p.w, p.h);
	return canvas;
}

export const copyFaces = (cube: Cube): Partial<Record<FaceKey, HTMLCanvasElement | null>> => Object.fromEntries(FACES.map(face => [face, copyFace(cube, face)]));

/** Whether a face still shows exactly this picture */
export function showsPicture(cube: Cube, face: FaceKey, picture: Picture): boolean {
	if (picture.frames > 1) return true;
	const canvas = copyFace(cube, face);
	if (canvas?.width != picture.w || canvas.height != picture.h) return false;
	const { data } = canvas.getContext('2d').getImageData(0, 0, picture.w, picture.h);
	const own = picture.data[0];
	// See-through pixels lose a little precision when a canvas stores them
	for (let i = 0; i < own.length; i += 4) {
		if (Math.abs(data[i + 3] - own[i + 3]) > 1) return false;
		if (own[i + 3] == 255 && (data[i] != own[i] || data[i + 1] != own[i + 1] || data[i + 2] != own[i + 2])) return false;
	}
	return true;
}

interface Block {
	w: number, h: number
	x?: number, y?: number
	draw(ctx: CanvasRenderingContext2D): void
	/** Tells the cubes where their pictures are, once the texture has its final size */
	link(sx: number, sy: number): void
}

/** Gives each block a free place in the texture, growing it when needed. */
function placeBlocks(tex: Texture, blocks: Block[], freed: Rect[], skip: (cube: Cube, face: FaceKey) => boolean) {
	const shown = shownPixels(tex, skip);
	const { width, height } = tex.canvas;
	// Anything painted stays, except what only the changing faces were showing
	const kept = new Uint8Array(width * height);
	const { data } = tex.ctx.getImageData(0, 0, width, height);
	for (let i = 0; i < kept.length; i++) kept[i] = data[i * 4 + 3] ? 1 : 0;
	eachUnused(freed, shown, (x, y, w) => kept.fill(0, y * width + x, y * width + x + w));
	for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (!shown.isFree(x, y, 1, 1)) kept[y * width + x] = 1;

	let taken = 0;
	for (const n of kept) taken += n;
	const wanted = blocks.reduce((sum, block) => sum + block.w * block.h, 0) + taken;
	const widest = Math.max(...blocks.map(block => block.w)), highest = Math.max(...blocks.map(block => block.h));
	while (tex.canvas.width * tex.canvas.height < wanted * 1.04 || tex.canvas.width < widest || tex.canvas.height < highest) growAtlas(tex);

	const order = blocks.slice().sort((a, b) => b.h - a.h || b.w - a.w);
	const makeGrid = () => {
		const grid = new PixelGrid(tex.canvas.width, tex.canvas.height);
		for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (kept[y * width + x]) grid.mark(x, y, 1, 1);
		for (const block of order) if (block.x !== undefined) grid.mark(block.x, block.y, block.w, block.h);
		return grid;
	};
	let grid = makeGrid();
	let from = 0, last: Block;
	for (const block of order) {
		// A block of the same size as the last one cannot fit any higher
		if (last?.w != block.w || last?.h != block.h) from = 0;
		let spot;
		while (!(spot = grid.find(block.w, block.h, from))) {
			growAtlas(tex);
			grid = makeGrid();
			from = 0;
		}
		Object.assign(block, spot);
		grid.mark(spot.x, spot.y, block.w, block.h);
		from = spot.y;
		last = block;
	}
}

/** Where one texture covers the whole model, parts without one would turn invisible. They get the plain colour they had in the view. */
function keepBareCubes(jobs: PictureJob[], pictures: Picture[], density: number) {
	const known = new Set(jobs.map(job => job.cube));
	for (const cube of Cube.all as Cube[]) {
		if (known.has(cube)) continue;
		const { pastel } = markerColors[cube.color % markerColors.length];
		const color = [1, 3, 5].map(i => parseInt(pastel.slice(i, i + 2), 16));
		const [w, h, d] = [0, 1, 2].map(i => Math.max(1, Math.round((cube.to[i] - cube.from[i]) * density)));
		const faces: PictureJob['faces'] = {};
		for (const face of FACES) {
			const [a, b] = { north: [w, h], south: [w, h], east: [d, h], west: [d, h], up: [w, d], down: [w, d] }[face];
			const data = new Uint8ClampedArray(a * b * 4);
			for (let i = 0; i < data.length; i += 4) data.set([...color, 255], i);
			// A picture of its own for each face, so that the user can paint them one by one
			faces[face] = pictures.push({ w: a, h: b, frames: 1, data: [data] }) - 1;
		}
		jobs.push({ cube, faces });
	}
}

/** Shows pictures on faces, without changing what any other part shows. `before`: what cubes looked like, when their size has just changed. */
export function applyPictures(jobs: PictureJob[], pictures: Picture[], density: number, before?: { kept: Map<Cube, ReturnType<typeof copyFaces>>, leftovers: Leftovers }) {
	jobs = jobs.filter(job => Object.keys(job.faces).length || before?.kept.has(job.cube));
	if (!jobs.length) return;
	const wanted = new Map(jobs.map(job => [job.cube, job.faces] as const));
	const isStill = (index: number | null | undefined) => typeof index == 'number' && !(pictures[index].frames > 1);
	if (Format.single_texture && !Texture.all.length) keepBareCubes(jobs, pictures, density);
	const tex = getAtlas(density);
	const changes = (cube: Cube, face: FaceKey) => {
		const faces = wanted.get(cube);
		return !!faces && (cube.box_uv || faces[face] !== undefined);
	};
	const leftovers = before?.leftovers ?? new Leftovers([...wanted.keys()], changes);

	const blocks: Block[] = [];
	const shared = new Map<number, { faces: [Cube, FaceKey][] }>();
	const nets = new Map<string, Cube[]>();
	const drawn = new Map<number, HTMLCanvasElement>();
	const canvasOf = (index: number) => {
		if (!drawn.has(index)) drawn.set(index, toCanvas(pictures[index].data[0], pictures[index].w, pictures[index].h));
		return drawn.get(index);
	};
	for (const { cube, faces } of jobs) {
		if (cube.box_uv) {
			const kept = Object.fromEntries(FACES.filter(face => faces[face] === undefined).map(face => [face, before?.kept.get(cube)?.[face] ?? copyFace(cube, face)]));
			const net = netRects(cube, tex);
			const key = Object.keys(kept).length ? cube.uuid : JSON.stringify([net, faces]);
			if (nets.has(key)) {
				nets.get(key).push(cube);
				continue;
			}
			const cubes = [cube];
			nets.set(key, cubes);
			const rects = Object.values(net);
			const block: Block = {
				w: Math.max(1, ...rects.map(r => Math.ceil(r.x + r.w - 1e-6))), h: Math.max(1, ...rects.map(r => Math.ceil(r.y + r.h - 1e-6))),
				draw(ctx) {
					for (const face of FACES) {
						const image = isStill(faces[face]) ? canvasOf(faces[face]) : kept[face];
						const p = pixels(net[face]);
						if (image && net[face].w && net[face].h) ctx.drawImage(image, block.x + p.x, block.y + p.y, p.w, p.h);
					}
				},
				link(sx, sy) {
					for (const cube of cubes) {
						cube.uv_offset.replace([block.x / sx, block.y / sy]);
						for (const face of FACES) if (cube.faces[face].texture !== null) cube.faces[face].texture = tex.uuid;
					}
				},
			};
			blocks.push(block);
			continue;
		}
		for (const face of Object.keys(faces) as FaceKey[]) {
			const index = faces[face];
			if (index === null) cube.faces[face].extend({ texture: null });
			else if (isStill(index)) {
				if (!shared.has(index)) {
					const entry = { faces: [] as [Cube, FaceKey][] };
					shared.set(index, entry);
					const { w, h } = pictures[index];
					const block: Block = {
						w, h,
						draw: ctx => ctx.drawImage(canvasOf(index), block.x, block.y),
						link(sx, sy) {
							for (const [cube, face] of entry.faces) {
								cube.faces[face].texture = tex.uuid;
								cube.faces[face].uv.replace([block.x / sx, block.y / sy, (block.x + w) / sx, (block.y + h) / sy]);
								cube.faces[face].rotation = 0;
							}
						},
					};
					blocks.push(block);
				}
				shared.get(index).faces.push([cube, face]);
			}
		}
	}

	if (blocks.length) {
		placeBlocks(tex, blocks, leftovers.areasOf(tex), changes);
		const [sx, sy] = scaleOf(tex);
		for (const block of blocks) block.link(sx, sy);
		leftovers.wipe();
		const ctx = paintingLayer(tex);
		ctx.imageSmoothingEnabled = false;
		for (const block of blocks) {
			ctx.clearRect(block.x, block.y, block.w, block.h);
			block.draw(ctx);
		}
		tex.updateChangesAfterEdit();
	}
	applyAnimated(jobs, pictures);
	if (!blocks.length) leftovers.wipe();
	for (const { cube } of jobs) cube.autouv = 0;
	Canvas.updateAllFaces();
	Canvas.updateAllUVs();
	UVEditor.vue.updateTexture();
}

/** Moving pictures live in textures of their own, with the frames stacked as Minecraft wants them. */
function applyAnimated(jobs: PictureJob[], pictures: Picture[]) {
	const groups = new Map<string, Map<number, [Cube, FaceKey][]>>();
	for (const { cube, faces } of jobs) for (const face in faces) {
		const index = faces[face as FaceKey];
		if (typeof index != 'number' || !(pictures[index].frames > 1)) continue;
		const key = `${pictures[index].frames}/${pictures[index].speed}`;
		if (!groups.has(key)) groups.set(key, new Map());
		if (!groups.get(key).has(index)) groups.get(key).set(index, []);
		groups.get(key).get(index).push([cube, face as FaceKey]);
	}
	for (const uses of groups.values()) {
		const list = [...uses.keys()].sort((a, b) => pictures[b].h - pictures[a].h);
		const { frames, speed } = pictures[list[0]];
		const ratio = Format.per_texture_uv_size ? 1 : Project.texture_height / Project.texture_width;
		let width = 16, places: { x: number, y: number }[];
		for (; ; width *= 2) {
			if (width > MAX_SIZE || width * ratio * frames > 16384) throw new Error('The animated pictures are too big. Use fewer frames or a lower detail.');
			if (width * ratio < 1) continue;
			const grid = new PixelGrid(width, Math.round(width * ratio));
			places = [];
			for (const index of list) {
				const spot = grid.find(pictures[index].w, pictures[index].h);
				if (!spot) break;
				grid.mark(spot.x, spot.y, pictures[index].w, pictures[index].h);
				places.push(spot);
			}
			if (places.length == list.length) break;
		}
		const height = Math.round(width * ratio);
		let name = ATLAS_NAME.replace('.png', '_anim.png');
		for (let i = 2; Texture.all.some(t => t.name == name); i++) name = ATLAS_NAME.replace('.png', `_anim${i}.png`);
		const tex = new Texture({ name, uv_width: width, uv_height: height, frame_time: speed } as any);
		tex.internal = true;
		tex.canvas.width = tex.width = width;
		tex.canvas.height = tex.height = height * frames;
		list.forEach((index, i) => pictures[index].data.forEach((data, frame) => {
			tex.canvas.getContext('2d').drawImage(toCanvas(data, pictures[index].w, pictures[index].h), places[i].x, places[i].y + frame * height);
		}));
		tex.source = tex.canvas.toDataURL();
		tex.updateImageFromCanvas();
		tex.add(false);
		const sx = width / tex.getUVWidth(), sy = height / tex.getUVHeight();
		list.forEach((index, i) => {
			const { x, y } = places[i], { w, h } = pictures[index];
			for (const [cube, face] of uses.get(index)) {
				cube.faces[face].texture = tex.uuid;
				cube.faces[face].uv.replace([x / sx, y / sy, (x + w) / sx, (y + h) / sy]);
				cube.faces[face].rotation = 0;
			}
		});
	}
}
