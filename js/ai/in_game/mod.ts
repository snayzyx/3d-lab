/** What the mod of 3D-Lab (folder `mod`) plays in the game: each bone as an item of its own, with where it is at every moment. */
import { fs, PathModule } from '../../native_apis';
import { cornersOf, makeFixed, shownCubes } from './fixed.ts';
import type { Runtime } from './runtimes.ts';
import { SPACE, writeFiles } from './send.ts';

const { join } = PathModule;
/** From here on the game is not scrambled, and one mod fits all versions */
const FIRST = '26.1', FPS = 20;
export const knowsMod = ({ version, fabric }: Runtime) => !!fabric && !!VersionUtil.compare(version, '>=', FIRST);

const stageOf = (folder: string) => join(folder, '3dlab', 'scene.json'), jarOf = (folder: string) => join(folder, 'mods', '3d-lab.jar');
/** Whether the open game was started with the mod */
export const hasMod = (folder: string) => fs.existsSync(stageOf(folder));
export function putMod(folder: string) {
	const jar = fs.readFileSync(decodeURIComponent(new URL('assets/3d-lab-mod.jar', document.baseURI).pathname).replace(/^\/(?=\w:)/, ''));
	fs.mkdirSync(join(folder, 'mods'), { recursive: true });
	fs.writeFileSync(jarOf(folder), jar);
}
export function leaveMod(folder: string) {
	for (const file of [stageOf(folder), jarOf(folder)]) fs.rmSync(file, { force: true });
}

const round = (n: number) => Math.round(n * 1e4) / 1e4 || 0;
/** Place in blocks, turn, size */
type Pose = number[];
function readPose(base: THREE.Matrix4, node: THREE.Object3D): Pose {
	const place = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
	base.clone().multiply(node.matrixWorld).decompose(place, turn, size);
	// Something shrunk to nothing has no turn
	if (size.toArray().some(n => Math.abs(n) < 1e-6)) turn.identity();
	return [...place.divideScalar(16).toArray(), ...turn.toArray(), ...size.toArray()].map(round);
}

interface Bone { name: string, node: THREE.Object3D, cubes: Cube[], parent: number }
function findBones(): Bone[] {
	const root = (Project as any).model_3d as THREE.Object3D, cubes = shownCubes(), groups = Group.all as Group[];
	const loose = cubes.filter(cube => !(cube.parent instanceof Group)), bones: Bone[] = loose.length ? [{ name: '', node: root, cubes: loose, parent: -1 }] : [], first = bones.length;
	for (const group of groups) bones.push({ name: group.name, node: (group as any).mesh, cubes: cubes.filter(cube => cube.parent == group), parent: group.parent instanceof Group ? first + groups.indexOf(group.parent) : -1 });
	return bones;
}
/** Every bone at 20 moments a second, exactly as the editor plays it. What never leaves its place is left out. */
function readAnimations(bones: Bone[], rest: Pose[], read: () => Pose[]) {
	if (!(Format as any).animation_mode) return [];
	const before = Timeline.time, same = (a: Pose, b: Pose) => a.every((n, i) => Math.abs(n - b[i]) < 1e-4);
	try {
		return ((Blockbench.Animation as any).all as any[]).map(animation => {
			const count = Math.ceil(animation.length * FPS - 1e-6) + 1, frames: Pose[][] = [];
			for (let i = 0; i < count; i++) {
				Timeline.time = Math.min(i / FPS, animation.length);
				Animator.showDefaultPose(true);
				Animator.stackAnimations([animation], false, {}, { effects: false } as any);
				frames.push(read());
			}
			const tracks = bones.map((_, bone) => {
				const poses = frames.map(frame => frame[bone]);
				if (!poses.every(pose => same(pose, poses[0]))) return poses.flat();
				return same(poses[0], rest[bone]) ? null : poses[0];
			});
			return { name: animation.name, length: animation.length, loop: animation.loop, count, tracks };
		});
	} finally {
		Timeline.time = before;
	}
}

interface Stage {
	name: string
	/** The model that has bones, the pictures it uses in the pack, and where it stands */
	moving?: { textures: Record<string, string>, at: number[], box: [number[], number[]] }
	/** A block or item of the game's own kind: one piece, the item as it is */
	still?: { at: number[], box: [number[], number[]] }
	/** The block that opens the window */
	gui: number[] | null
}
/** For the crosshair and the measures in the game */
const shapesOf = (cubes: Cube[], node: THREE.Object3D) => {
	const base = node.matrixWorld.clone().invert();
	return cubes.map(cube => ({ name: cube.name, corners: cornersOf(cube, base).flatMap(corner => corner.toArray()).map(n => Math.round(n * 1e3) / 1e3 || 0) }));
};
export function writeStage(folder: string, pack: string, { name, moving, still, gui }: Stage) {
	let bones: any[] = [], animations: any[] = [];
	if (still) {
		const root = (Project as any).model_3d as THREE.Object3D, cubes = shownCubes();
		root.updateMatrixWorld(true);
		bones = [{ name, parent: -1, cubes: cubes.length, rest: [-0.5, 0, -0.5, 0, 0, 0, 1, 1, 1, 1], shapes: shapesOf(cubes, root), model: `${SPACE}:${name}`, scale: 1, middle: [8, 8, 8] }];
	}
	if (moving) try {
		Animator.showDefaultPose(true);
		const root = (Project as any).model_3d as THREE.Object3D, found = findBones(), files: [string, string][] = [];
		const read = () => { root.updateMatrixWorld(true); const base = root.matrixWorld.clone().invert(); return found.map(({ node }) => readPose(base, node)); };
		const rest = read();
		bones = found.map(({ name: label, node, cubes, parent }, i) => {
			const bone = { name: label, parent, cubes: cubes.length, rest: rest[i] };
			if (!cubes.length) return bone;
			const { model, scale, middle } = makeFixed(cubes, node), id = `${name}_os/${i}`;
			model.textures = Object.fromEntries(Object.keys(model.textures).map(key => [key, moving.textures[key]]));
			model.textures.particle = moving.textures.particle;
			delete model.display;
			files.push([`assets/${SPACE}/models/item/${id}.json`, JSON.stringify(model)], [`assets/${SPACE}/items/${id}.json`, JSON.stringify({ model: { type: 'minecraft:model', model: `${SPACE}:item/${id}` } })]);
			return { ...bone, shapes: shapesOf(cubes, node), model: `${SPACE}:${id}`, scale, middle };
		});
		fs.rmSync(join(pack, 'assets', SPACE, 'models', 'item', `${name}_os`), { recursive: true, force: true });
		fs.rmSync(join(pack, 'assets', SPACE, 'items', `${name}_os`), { recursive: true, force: true });
		writeFiles(pack, files);
		animations = readAnimations(found, rest, read);
	} finally {
		Animator.showDefaultPose();
		if (Modes.animate) Animator.preview();
	}
	// The mod looks for a new stamp, so the file has to appear all at once and after everything else
	const file = stageOf(folder), stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
	fs.mkdirSync(PathModule.dirname(file), { recursive: true });
	fs.writeFileSync(file + '.new', JSON.stringify({ stamp, name, at: (moving ?? still)?.at ?? [0, 0, 0], bounds: (moving ?? still)?.box, bones, animations, gui }));
	fs.renameSync(file + '.new', file);
}
