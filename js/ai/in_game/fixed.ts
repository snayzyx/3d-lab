/** Any model as an item of the game: every cube where it stands on screen, bones and pose included. The game knows cubes turned freely since 1.21.11. */

export const FREE_TURNS = '1.21.11';
/** An element of the game lies between -16 and 32 */
const REACH = 48, MIDDLE = 8;
const FACES = ['north', 'east', 'south', 'west', 'up', 'down'] as const;
const round = (n: number, by = 1e5) => Math.round(n * by) / by || 0;

export interface Fixed {
	model: any
	textures: Map<string, Texture>
	/** How much larger than the item the model is */
	scale: number
	/** From the floor to the middle of the item, and front to back, both in blocks */
	lift: number
	depth: number
	height: number
	/** What the middle of the item is, in the units of the model */
	middle: number[]
	/** Its lowest and highest corners there */
	box: [number[], number[]]
}
export const shownCubes = () => (Cube.all as Cube[]).filter(cube => cube.visibility !== false && cube.export !== false);

/** Its eight corners as they stand where `base` leads: x, then y, then z goes from one side to the other */
export function cornersOf(cube: Cube, base: THREE.Matrix4): THREE.Vector3[] {
	const world = base.clone().multiply(cube.mesh.matrixWorld), inflate = cube.inflate || 0;
	return Array.from({ length: 8 }, (_, corner) => new THREE.Vector3(...[1, 2, 4].map((bit, i) => (corner & bit ? cube.to[i] + inflate : cube.from[i] - inflate) - cube.origin[i]) as [number, number, number]).applyMatrix4(world));
}

/** `cubes` as they stand in `within`: the whole model, or a bone of it */
export function makeFixed(cubes = shownCubes(), within: THREE.Object3D = (Project as any).model_3d): Fixed {
	((Project as any).model_3d as THREE.Object3D).updateMatrixWorld(true);
	const base = within.matrixWorld.clone().invert(), textures = new Map<string, Texture>(), all = new THREE.Box3(), seen = new THREE.Box3();
	const parts = cubes.map(cube => {
		const place = new THREE.Vector3(), turn = new THREE.Quaternion(), grown = new THREE.Vector3();
		const world = base.clone().multiply(cube.mesh.matrixWorld);
		world.decompose(place, turn, grown);
		const { x, y, z } = new THREE.Euler().setFromQuaternion(turn, 'ZYX'), inflate = cube.inflate || 0, size = grown.toArray();
		const [from, to] = [cube.from, cube.to].map((corner, side) => corner.map((n, i) => (n + (side ? inflate : -inflate) - cube.origin[i]) * size[i] + place.getComponent(i)));
		const low = from.map((n, i) => Math.min(n, to[i])), high = from.map((n, i) => Math.max(n, to[i]));
		all.expandByPoint(new THREE.Vector3(...low)).expandByPoint(new THREE.Vector3(...high));
		for (const corner of cornersOf(cube, base)) seen.expandByPoint(corner);
		return { cube, place, turn: [x, y, z].map(angle => angle * 180 / Math.PI), low, high };
	});
	const size = all.getSize(new THREE.Vector3()), scale = Math.max(1, Math.max(size.x, size.y, size.z) / REACH), middle = all.getCenter(new THREE.Vector3()).toArray();
	const inside = (corner: number[]) => corner.map((n, i) => round((n - middle[i]) / scale + MIDDLE));
	const elements = parts.map(({ cube, place, turn, low, high }) => {
		const faces: Record<string, any> = {};
		let bright = (cube as any).light_emission || 0;
		for (const name of FACES) {
			const face = cube.faces[name], texture = face.texture ? face.getTexture() : null;
			if (!texture) continue;
			const key = String(Texture.all.indexOf(texture)), [w, h] = [texture.getUVWidth(), texture.getUVHeight()];
			textures.set(key, texture);
			if ((texture as any).render_mode == 'emissive') bright = 15;
			faces[name] = { uv: face.uv.map((n, i) => round(Math.max(0, Math.min(16, n * 16 / (i % 2 ? h : w))))), ...(face.rotation ? { rotation: face.rotation } : {}), texture: '#' + key };
		}
		return { name: cube.name, from: inside(low), to: inside(high), ...(turn.some(angle => Math.abs(angle) > 1e-4) ? { rotation: { x: round(turn[0]), y: round(turn[1]), z: round(turn[2]), origin: inside(place.toArray()) } } : {}), ...(bright ? { light_emission: bright } : {}), faces };
	}).filter(element => Object.keys(element.faces).length);
	// In the hand and in the inventory it is as large as a block
	const span = seen.getSize(new THREE.Vector3()), fit = 16 / Math.max(1, Math.max(span.x, span.y, span.z) / scale), hold = (k: number, rotation: number[], translation = [0, 0, 0]) => ({ rotation, translation, scale: Array(3).fill(round(Math.min(4, fit * k))) });
	const display = {
		gui: hold(0.75, [30, 225, 0]), ground: hold(0.4, [0, 0, 0], [0, 3, 0]), fixed: hold(0.8, [0, 180, 0]), head: hold(1, [0, 180, 0], [0, 14, 0]),
		thirdperson_righthand: hold(0.5, [75, 45, 0], [0, 2.5, 0]), thirdperson_lefthand: hold(0.5, [75, 45, 0], [0, 2.5, 0]), firstperson_righthand: hold(0.5, [0, 45, 0]), firstperson_lefthand: hold(0.5, [0, 225, 0]),
	};
	return { model: { textures: Object.fromEntries([...textures.keys()].map(key => [key, key])), elements, display }, textures, scale: round(scale), lift: round((middle[1] - seen.min.y) / 16), depth: span.z / 16, height: span.y / 16, middle: middle.map(n => round(n)), box: [seen.min.toArray(), seen.max.toArray()].map(corner => corner.map(n => round(n))) as [number[], number[]] };
}
