/**
 * Plain colours, stored in a real texture so they survive export.
 * Each cube gets its own area, laid out like a box UV net, big enough to be painted on later.
 */
import { PixelGrid } from './packing.ts';
import { FACES, type FaceKey } from './types.ts';

const ATLAS_NAME = '3d-lab.png';
const START_SIZE = 64;
const MAX_SIZE = 1024;
export const COLOR_PATTERN = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i;

export interface ColorJob {
	cube: Cube
	color?: string
	faces?: Partial<Record<FaceKey, string>>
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

function getAtlas(): Texture {
	let tex: Texture = Format.single_texture
		? Texture.getDefault() as Texture
		: Texture.all.find(t => t.name == ATLAS_NAME);
	if (tex) {
		if (tex.frameCount > 1) throw new Error('This texture is animated, colours cannot be added to it.');
		return tex;
	}
	const alone = !Texture.all.length;
	if (alone && !Format.per_texture_uv_size) {
		Project.texture_width = Project.texture_height = START_SIZE;
	}
	tex = new Texture({ name: ATLAS_NAME, uv_width: START_SIZE, uv_height: START_SIZE });
	tex.internal = true;
	tex.canvas.width = tex.canvas.height = tex.width = tex.height = START_SIZE;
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

/** Marks every pixel shown by a part or already painted. `skip` faces do not count. */
function occupied(tex: Texture, skip: (cube: Cube, face: FaceKey) => boolean, painted: boolean): PixelGrid {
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
	if (painted) {
		const { data } = tex.ctx.getImageData(0, 0, width, height);
		for (let i = 0; i < width * height; i++) {
			if (data[i * 4 + 3]) grid.mark(i % width, Math.floor(i / width), 1, 1);
		}
	}
	return grid;
}

/** Colours cubes or single faces without changing what any other part shows. */
export function colorCubes(jobs: ColorJob[]) {
	if (!jobs.length) return;
	const tex = getAtlas();
	const wanted = new Map(jobs.map(job => {
		const colors: Partial<Record<FaceKey, string>> = {};
		for (const face of FACES) {
			const color = job.faces?.[face] ?? job.color;
			if (color) colors[face] = color;
		}
		return [job.cube, colors] as const;
	}));

	// Repaint in place when nothing else shows those pixels, otherwise move the part to a free area
	const inPlace = new Map<Cube, Partial<Record<FaceKey, Rect>>>();
	const toMove: Cube[] = [];
	const others = occupied(tex, (cube, face) => !!wanted.get(cube)?.[face], false);
	for (const [cube, colors] of wanted) {
		const faces = Object.keys(colors) as FaceKey[];
		const areas: Partial<Record<FaceKey, Rect>> = {};
		const own = new PixelGrid(tex.canvas.width, tex.canvas.height);
		const possible = faces.every(face => {
			if (!hasSurface(cube, face)) return true;
			const rect = faceRect(cube, face, tex);
			if (!rect) return false;
			const p = areas[face] = pixels(rect);
			if (p.x < 0 || p.y < 0 || p.x + p.w > tex.canvas.width || p.y + p.h > tex.canvas.height) return false;
			if (!others.isFree(p.x, p.y, p.w, p.h) || !own.isFree(p.x, p.y, p.w, p.h)) return false;
			own.mark(p.x, p.y, p.w, p.h);
			return true;
		});
		if (possible) {
			inPlace.set(cube, areas);
			for (const p of Object.values(areas)) others.mark(p.x, p.y, p.w, p.h);
		} else {
			toMove.push(cube);
		}
	}

	const paint: { canvas?: HTMLCanvasElement, rect: Rect, color?: string }[] = [];
	for (const [cube, areas] of inPlace) {
		for (const face in areas) paint.push({ rect: areas[face], color: wanted.get(cube)[face] });
	}

	if (toMove.length) {
		// Pixels of faces that keep their look, taken before anything moves
		const kept = new Map(toMove.map(cube => [cube, Object.fromEntries(FACES
			.filter(face => !wanted.get(cube)[face])
			.map(face => [face, copyFace(cube, face)])
			.filter(([, canvas]) => canvas))] as const));
		const leaving = new Set(toMove);
		let grid = occupied(tex, cube => leaving.has(cube), true);
		for (const cube of toMove) {
			const place = () => {
				const [sx, sy] = scaleOf(tex);
				const net = netRects(cube, tex);
				const rects = Object.values(net);
				return {
					sx, sy, net,
					w: Math.max(1, ...rects.map(r => Math.ceil(r.x + r.w - 1e-6))),
					h: Math.max(1, ...rects.map(r => Math.ceil(r.y + r.h - 1e-6))),
				};
			};
			let size = place(), spot = grid.find(size.w, size.h);
			while (!spot) {
				growAtlas(tex);
				grid = occupied(tex, other => leaving.has(other), true);
				for (const { rect } of paint) grid.mark(rect.x, rect.y, rect.w, rect.h);
				size = place();
				spot = grid.find(size.w, size.h);
			}
			grid.mark(spot.x, spot.y, size.w, size.h);
			leaving.delete(cube);
			// Box UV needs whole UV units; the scale is a whole number for textures made here
			if (cube.box_uv) cube.uv_offset.replace([spot.x / size.sx, spot.y / size.sy]);
			for (const face of FACES) {
				if (cube.faces[face].texture === null) continue;
				const r = size.net[face];
				cube.faces[face].texture = tex.uuid;
				if (!cube.box_uv) {
					cube.faces[face].uv.replace([(spot.x + r.x) / size.sx, (spot.y + r.y) / size.sy, (spot.x + r.x + r.w) / size.sx, (spot.y + r.y + r.h) / size.sy]);
					cube.faces[face].rotation = 0;
				}
				const rect = faceRect(cube, face, tex);
				if (rect) paint.push({ rect: pixels(rect), color: wanted.get(cube)[face], canvas: kept.get(cube)[face] });
			}
			cube.autouv = 0;
		}
	}

	const layered = tex.layers_enabled;
	let ctx = tex.ctx;
	if (layered) {
		let layer = tex.layers.find(l => l.name == '3D-Lab') as any;
		if (!layer) {
			layer = new (window as any).TextureLayer({ name: '3D-Lab' }, tex);
			layer.setSize(tex.width, tex.height);
			tex.layers.push(layer);
		}
		if (layer.canvas.width != tex.width || layer.canvas.height != tex.height) resizeCanvas(layer.canvas, tex.width, tex.height);
		ctx = layer.ctx;
	}
	for (const { rect, color, canvas } of paint) {
		if (!color && !canvas) continue;
		ctx.clearRect(rect.x, rect.y, rect.w, rect.h);
		if (color) {
			ctx.fillStyle = color;
			ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
		} else {
			ctx.imageSmoothingEnabled = false;
			ctx.drawImage(canvas, rect.x, rect.y, rect.w, rect.h);
		}
	}
	tex.updateChangesAfterEdit();
	Canvas.updateAllFaces();
	Canvas.updateAllUVs();
	UVEditor.vue.updateTexture();
}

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
