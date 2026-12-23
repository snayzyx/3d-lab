/** Applies what a build script asks for: checks everything first, then changes the project in one step. */
import { borrowed, materialsAtHand, wantedDetail } from './styles/library.ts';
import { AiEdit } from './ai_edit.ts';
import { applyRetouch, pixelsFor } from './area.ts';
import { applyRekey, keysFor } from './keys.ts';
import { chooseKind } from './kind.ts';
// @ts-ignore not typed upstream
import { display_presets } from '../display_mode/display_mode';
import { applyPictures, fixedDensity, Leftovers, projectDetail, showsPicture, type Picture, type PictureJob } from './atlas.ts';
import { checkRetime, describeLost, findAnimation as search, rememberMovement, retime, returnMovement, trimAnimations } from './movement.ts';
import { cleanName, toNodeName } from './names.ts';
import { runInSandbox } from './studio/sandbox.ts';
import type { Steps } from './visits.ts';
import { adopt, checkCube, checkGroupRotation, defaultParent, findNode, guard, isCube, isGroup, modelCenter, refresh, shortId, ToolError, withContent, type Node } from './nodes.ts';
import { FACES, type FaceKey, type Target } from './types.ts';

const MAX_SCRIPT = 200000;
const MAX_TRIES = 3;

/** What Claude used stays with the project, so that a later message can use it again without describing it. */
export function setupBuild() {
	new Property(Cube, 'string', 'lab_material');
	// Written only when used; the condition alone would also keep them from being read again
	new Property(ModelProject, 'object', 'lab_materials', {
		exposed: false, condition: () => Object.keys(Project?.lab_materials ?? {}).length > 0,
		merge(instance, data) {
			if (!isRecord(data.lab_materials)) return;
			instance.lab_materials = Object.fromEntries(Object.entries(structuredClone(data.lab_materials)).filter(([, m]) => isRecord(m)));
		},
	});
	new Property(ModelProject, 'number', 'lab_detail', {
		exposed: false, condition: () => !!Project?.lab_detail,
		merge(instance, data) { if (data.lab_detail >= 0.5 && data.lab_detail <= 8) instance.lab_detail = data.lab_detail; },
	});
	Blockbench.on('create_undo_save', ({ save, aspects }: any) => {
		if (aspects.lab) save.lab = JSON.parse(JSON.stringify({ materials: Project.lab_materials ?? {}, detail: Project.lab_detail ?? 0 }));
	});
	Blockbench.on('load_undo_save', ({ save }: any) => {
		if (!save.lab) return;
		Project.lab_materials = JSON.parse(JSON.stringify(save.lab.materials));
		Project.lab_detail = save.lab.detail;
		if (save.animations) trimAnimations(save.animations);
	});
}
const isRecord = (value: any) => !!value && typeof value == 'object' && !Array.isArray(value);

/** `copper`, or `copper|north:eye,up:gold` when some faces differ */
export function writeMaterial(material: string, faces: Partial<Record<FaceKey, string>>): string {
	const other = FACES.filter(face => faces[face] && faces[face] != material);
	return material + (other.length ? '|' + other.map(face => `${face}:${faces[face]}`).join() : '');
}
export function readMaterial(cube: any): { material: string, faces: Partial<Record<FaceKey, string>> } | null {
	if (!cube.lab_material) return null;
	const [material, rest] = cube.lab_material.split('|');
	return { material, faces: Object.fromEntries((rest?.split(',') ?? []).map((part: string) => part.split(':'))) };
}

function describeNodes() {
	const base = new THREE.Matrix4().copy((Project as any).model_3d.matrixWorld).invert();
	(Project as any).model_3d.updateMatrixWorld(true);
	return [...Group.all, ...Outliner.elements].filter(node => isGroup(node) || isCube(node)).map((node: any) => {
		const parent = node.parent instanceof Group ? node.parent.uuid : null;
		const world = new THREE.Matrix4().multiplyMatrices(base, node.mesh.matrixWorld);
		const e = world.elements, m = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
		if (isGroup(node)) return { id: node.uuid, name: node.name, group: true, parent, origin: node.origin.slice(), rotation: node.rotation.slice(), m, at: [e[12], e[13], e[14]] };
		const middle = new THREE.Vector3(...[0, 1, 2].map(i => (node.from[i] + node.to[i]) / 2 - node.origin[i]) as [number, number, number]).applyMatrix4(world);
		return {
			id: node.uuid, name: node.name, parent, from: node.from.slice(), to: node.to.slice(),
			off: FACES.filter(face => node.faces[face].texture === null),
			world: { m, at: middle.toArray(), half: [0, 1, 2].map(i => (node.to[i] - node.from[i]) / 2 + node.inflate) },
		};
	});
}

const context = () => ({
	center: modelCenter(),
	bones: !!Format.bone_rig,
	wholeSizes: !!Format.integer_size,
	canAnimate: !!Format.animation_mode,
	canDisplay: !!Format.display_mode && Format.id == 'java_block',
	canAnimateTextures: !!Format.animated_textures && !Format.single_texture,
	density: projectDetail() ?? wantedDetail() ?? 1,
	fixedDensity: fixedDensity(),
});

interface BuildInput { script?: string, fix?: { old: string, new: string }[], format?: string, version?: string, name?: string }
/** The last script of the message in each project. Claude corrects it instead of writing it again. */
const scripts = new WeakMap<ModelProject, BuildInput & { built: boolean }>();
export const forgetScript = (project: ModelProject) => { scripts.delete(project); };

function corrected({ fix, format, version, name }: BuildInput): BuildInput {
	const last = scripts.get(Project as ModelProject);
	if (!last) throw new ToolError('There is no script to correct in this message yet. Send script.');
	if (last.built) throw new ToolError('That script already built its parts: they would be there twice. Send a new script with only what changes.');
	let { script } = last;
	for (const { old, new: text } of fix) {
		const count = old ? script.split(old).length - 1 : 0;
		if (count != 1) throw new ToolError(`fix: ${JSON.stringify(old.slice(0, 80))} is ${count ? `there ${count} times` : 'not'} in the script. \`old\` must be there exactly once. The script is unchanged.`);
		script = script.replace(old, () => text);
	}
	return { script, format: format ?? last.format, version: version ?? last.version, name: name ?? last.name };
}

export function build(input: BuildInput, target: Target | null): Steps<any> {
	return withScript('build', input, job => runScript(job, target), result => !!(result.boxes || result.groups));
}
/** Runs a script, or the last one with corrections. `once` tells whether running it again would make things twice. */
export function* withScript(tool: string, input: BuildInput, run: (job: BuildInput) => Steps<any>, once: (result: any) => boolean): Steps<any> {
	if ((input.script === undefined) == (input.fix === undefined)) throw new ToolError('Give either script or fix.');
	const job = input.fix ? corrected(input) : input;
	const last = { ...job, built: false };
	scripts.set(Project as ModelProject, last);
	try {
		if (typeof job.script != 'string' || !job.script.trim()) throw new ToolError('script is empty.');
		if (job.script.length > MAX_SCRIPT) throw new ToolError('This script is too long. Use loops and functions, or split it.');
		const result = yield* run(job);
		last.built = once(result);
		return result;
	} catch (error) {
		if (error instanceof ToolError) error.message += ` The script is kept: correct it with ${tool}({fix: [{old, new}]}) instead of sending it again.`;
		throw error;
	}
}

function* runScript({ script, format, version, name }: BuildInput, target: Target | null): Steps<any> {
	chooseKind(format, version, script);
	const room = Project.uuid;
	let plan: any, pixels: ReturnType<typeof pixelsFor>;
	for (let tries = 0, seen = null; !seen || (AiEdit.doneSince(seen) && tries < MAX_TRIES); tries++) {
		// Again when the user changed the model while the script ran: it measured what is no longer there
		seen = AiEdit.mark();
		// From the first try: what the user paints meanwhile is not for the script to cover
		pixels ??= pixelsFor(target);
		const input = { script, context: { ...context(), pixels, keys: keysFor(target), nodes: describeNodes(), materials: JSON.parse(JSON.stringify(materialsAtHand())) } };
		plan = yield () => runInSandbox(room, 'run', input).catch(error => { throw new ToolError(error.message); });
	}
	if (!AiEdit.active) throw new ToolError('This request is over.');
	if (pixels) return applyRetouch(target, plan, pixels);
	if (target?.keys) return applyRekey(target, plan);

	// The worker is not trusted: names and numbers are checked like any other input
	const keys = new Map<string, any>(plan.groups.map((group: any) => [group.key, group]));
	const outside = defaultParent(target);
	const parents = new Map<string | null, Group | null>();
	const resolveParent = (value: string | null) => {
		if (keys.has(value)) return value;
		if (!parents.has(value)) {
			const parent = value === null ? outside : findNode(value) as Group;
			if (parent && !isGroup(parent)) throw new ToolError(`"${parent.name}" is not a group.`);
			guard(target, 'create', parent);
			parents.set(value, parent);
		}
		return parents.get(value);
	};
	const groups = plan.groups.map((group: any) => {
		checkGroupRotation(group.rotation, `Group "${group.name}"`);
		return { ...group, parent: resolveParent(group.parent) };
	});
	const cubes = plan.cubes.map((cube: any) => {
		const shape = { from: cube.from, to: cube.to, origin: cube.origin, rotation: cube.rotation, inflate: cube.inflate };
		checkCube(shape, `"${cube.name}"`);
		return { ...cube, shape, parent: resolveParent(cube.parent) };
	});
	const removes = [...new Set<Node>(plan.removes.map(findNode))];
	for (const node of removes) {
		guard(target, 'delete', node);
		const locked = withContent(node).find((part: any) => part.locked);
		if (locked) throw new ToolError(`"${locked.name}" is locked by the user. Leave it as it is and tell them.`);
	}
	const repaints = plan.repainted.map((job: any) => {
		const cube = findNode(job.id) as Cube;
		const faces = FACES.filter(face => job.faces[face]);
		if (job.material) guard(target, 'color', cube);
		else for (const face of faces) guard(target, 'color', cube, face);
		return { cube, job, faces };
	});
	const animations = plan.animations;
	const retimes = plan.retimes.map((item: any) => checkRetime(item, target));
	if (target && (Object.keys(plan.display).length || plan.display_preset)) throw new ToolError('The user selected some parts: how the whole item is held stays as it is.');
	if (target) for (const animation of animations) {
		for (const { bone } of animation.tracks) if (!keys.has(bone)) guard(target, 'shape', findNode(bone));
		const before = findAnimation(animation.name);
		if (before && Math.abs(before.length - animation.length) > 0.01) throw new ToolError(`"${before.name}" lasts ${before.length} s and also moves parts outside the selection. Keep that length.`);
	}
	if (!groups.length && !cubes.length && !removes.length && !repaints.length && !animations.length && !retimes.length && !Object.keys(plan.display).length && !plan.display_preset) {
		throw new ToolError('The script built nothing. Call box, group, repaint, anim…');
	}

	const result = AiEdit.mutate(() => {
		const leftovers = removes.length ? new Leftovers(removes.flatMap(withContent).filter(isCube)) : null;
		const lost = rememberMovement(removes.flatMap(withContent));
		if (!Project.name && !(Project as any).geometry_name) Project.name = cleanName(name);
		for (const node of removes) if (OutlinerNode.uuids[node.uuid]) (node as any).remove(false);

		const made = new Map<string, Group>();
		const all: Node[] = [];
		const at = (parent: any) => made.get(parent) ?? (parent instanceof Group ? parent : 'root');
		const tops: string[] = [];
		for (const { key, name, parent, origin, rotation } of groups) {
			const group = new Group({ name: toNodeName(name, Format.node_name_regex), origin, rotation });
			group.addTo(at(parent)).init();
			group.createUniqueName();
			made.set(key, group);
			all.push(group);
			if (!keys.has(parent)) tops.push(`${group.name} ${shortId(group)}`);
		}
		const jobs: PictureJob[] = [];
		for (const { name, parent, shape, faces, light, shade, material } of cubes) {
			const data: any = { name: toNodeName(name), ...shape, autouv: 0, light_emission: Math.max(0, Math.min(15, Math.round(light))), shade: shade !== false };
			if (Format.optional_box_uv) data.box_uv = false;
			const cube = new Cube(data);
			cube.addTo(at(parent)).init();
			(cube as any).lab_material = writeMaterial(material, Object.fromEntries(FACES.map(face => [face, faces[face]?.material])));
			all.push(cube);
			jobs.push({ cube, faces: Object.fromEntries(FACES.map(face => [face, faces[face]?.picture ?? null])) as any });
		}
		for (const { cube, job, faces } of repaints) {
			jobs.push({ cube, faces: Object.fromEntries(faces.map((face: FaceKey) => [face, job.faces[face].picture])) });
			const before = readMaterial(cube);
			const now = Object.fromEntries(faces.map((face: FaceKey) => [face, job.faces[face].material]));
			(cube as any).lab_material = job.material ? job.material : before ? writeMaterial(before.material, { ...before.faces, ...now }) : '';
		}
		applyPictures(mergeJobs(jobs), plan.pictures as Picture[], plan.density);
		leftovers?.wipe();
		Project.lab_materials = { ...Project.lab_materials, ...borrowed(plan.painted), ...plan.materials };
		Project.lab_detail = plan.density;
		refresh(all);
		returnMovement([...made.values()]);
		retimes.forEach(retime);
		const notes = animations.flatMap((animation: any) => addAnimation(animation, made, !!target));
		notes.push(...describeLost(lost.filter(entry => !animations.some((a: any) => findAnimation(a.name)?.uuid == entry.animation))), ...plan.notes);
		applyDisplay(plan, cubes);
		adopt(target, all);
		return {
			boxes: cubes.length, total: Cube.all.length,
			...(tops.length ? { groups: tops.slice(0, 40).join(', ') } : {}),
			...(removes.length ? { removed: removes.length } : {}), ...(repaints.length ? { repainted: repaints.length } : {}),
			...(animations.length ? { animations: animations.map((a: any) => a.name).join(', ') } : {}),
			size: modelSize(),
			...(notes.length ? { check: notes.join(' ') } : {}),
		};
	});
	return result;
}

/** Several repaints of one cube in one script: the last one wins, face by face. */
function mergeJobs(jobs: PictureJob[]): PictureJob[] {
	const merged = new Map<Cube, PictureJob>();
	for (const job of jobs) {
		const before = merged.get(job.cube);
		if (before) Object.assign(before.faces, job.faces);
		else merged.set(job.cube, { cube: job.cube, faces: { ...job.faces } });
	}
	return [...merged.values()];
}

function modelSize(): string {
	const box = new THREE.Box3();
	for (const cube of Cube.all) if (cube.mesh?.geometry) box.expandByObject(cube.mesh);
	const size = box.getSize(new THREE.Vector3());
	return `${[size.x, size.y, size.z].map(n => Math.round(n * 10) / 10).join(' x ')}, lowest point y=${Math.round(box.min.y * 100) / 100}`;
}

const animationName = (name: string) => Format.id.startsWith('bedrock') && !name.includes('.') ? `animation.${toNodeName(Project.name || 'model', '\\w')}.${toNodeName(name, '\\w')}` : name;
const findAnimation = (name: string) => search(name, animationName(name));

/** Gives groups their movement. Sounds, marks and settings of an animation of that name stay. Returns remarks. */
function addAnimation({ name, length, loop, tracks, keep }: any, made: Map<string, Group>, scoped: boolean): string[] {
	const before = findAnimation(name);
	const animators: Record<string, any> = {};
	for (const { bone, channel, ease, keys } of tracks) {
		const group = made.get(bone) ?? findNode(bone) as Group;
		animators[group.uuid] ??= { name: group.name, type: 'bone', keyframes: [] };
		for (const [time, [x, y, z]] of keys) animators[group.uuid].keyframes.push({ channel, time, interpolation: ease, data_points: [{ x: String(x), y: String(y), z: String(z) }] });
	}
	if (!before) {
		new (window as any).Animation({ name: animationName(name), loop, length, snapping: 100, animators }).add(false);
		return [];
	}
	const still: string[] = [];
	for (const uuid of Object.keys(before.animators)) {
		if (uuid == 'effects' || (!animators[uuid] && (keep || scoped))) continue;
		if (!animators[uuid] && before.animators[uuid].keyframes.length) still.push(OutlinerNode.uuids[uuid]?.name ?? before.animators[uuid].name);
		before.removeAnimator(uuid);
	}
	before.extend({ length, ...(scoped ? {} : { loop }), animators });
	return still.length ? [`"${before.name}" no longer moves ${still.slice(0, 12).join(', ')}${still.length > 12 ? '…' : ''}: call k.keep() in it if they should go on as before.`] : [];
}

/** Where a hand holds an upright tool, and how big it looks in each place */
function toolDisplay(cubes: any[]) {
	const all = [...Cube.all] as Cube[];
	const low = [0, 1, 2].map(i => Math.min(...all.map(c => c.from[i]))), high = [0, 1, 2].map(i => Math.max(...all.map(c => c.to[i])));
	const tall = high[1] - low[1], wide = Math.max(high[0] - low[0], high[2] - low[2]);
	const fit = Math.min(1.4, 38 / Math.max(tall, wide * 0.9));
	const grip = low[1] + tall * 0.24, middle = (low[1] + high[1]) / 2 - 8, side = (low[0] + high[0]) / 2 - 8;
	const third = 0.6 * fit, first = 0.5 * fit, gui = 0.533 * Math.min(1.3, 38 / Math.max(tall, wide));
	const lift = (8 - grip);
	const c = Math.cos(Math.PI / 4), turnX = side * c + middle * c, turnY = -side * c + middle * c;
	const round = (list: number[]) => list.map(n => Math.round(n * 1000) / 1000);
	const place = (rotation: number[], translation: number[], scale: number) => ({ rotation, translation: round(translation), scale: round([scale, scale, scale]) });
	return {
		thirdperson_righthand: place([0, -90, 10], [0, lift * third, -0.45], third), thirdperson_lefthand: place([0, 90, -10], [0, lift * third, -0.45], third),
		firstperson_righthand: place([0, -90, -20], [1.13, lift * first, 1.57], first), firstperson_lefthand: place([0, 90, 20], [1.13, lift * first, 1.57], first),
		ground: place([0, 0, 0], [0, 3, 0], 0.4 * fit), gui: place([15, -25, -45], [-turnX * gui, -turnY * gui, 0], gui),
		head: place([0, 180, 0], [0, 13, 7], 0.7 * fit), fixed: place([0, 180, 0], [side * gui, -middle * gui, 0], gui),
	};
}

function applyDisplay(plan: any, cubes: any[]) {
	const slots: Record<string, any> = {};
	if (plan.display_preset) {
		const preset = plan.display_preset == 'tool' ? toolDisplay(cubes) : display_presets.find((p: any) => p.id == plan.display_preset)?.areas;
		if (!preset) throw new ToolError(`There is no display preset "${plan.display_preset}". Use 'tool', 'block', 'item' or 'handheld'.`);
		Object.assign(slots, preset);
	}
	Object.assign(slots, plan.display);
	const known = (window as any).DisplayMode.slots as string[];
	for (const slot in slots) {
		if (!known.includes(slot)) throw new ToolError(`There is no display slot "${slot}". Slots: ${known.join(', ')}.`);
		Project.display_settings[slot] ??= new (window as any).DisplaySlot(slot);
		Project.display_settings[slot].extend(JSON.parse(JSON.stringify(slots[slot])));
	}
}

/** Pictures for cubes that change size and still look the way their material made them. Others keep theirs, stretched. */
export function* repaintFor(changes: { cube: Cube, from: number[], to: number[] }[]): Steps<{ jobs: PictureJob[], pictures: Picture[] } | null> {
	const materials = Project.lab_materials ?? {};
	const usable = changes.filter(({ cube }) => {
		const look = readMaterial(cube);
		return look && [look.material, ...Object.values(look.faces)].every(name => Object.hasOwn(materials, name));
	});
	if (!usable.length) return null;
	const { density, ...rest } = context();
	const node = (cube: Cube, from: ArrayLike<number>, to: ArrayLike<number>) => ({ id: cube.uuid, name: cube.name, from: Array.from(from), to: Array.from(to), off: FACES.filter(face => cube.faces[face].texture === null) });
	const input = (size: (change: { cube: Cube, from: number[], to: number[] }) => object) => ({
		jobs: usable.map(change => ({ node: size(change), ...readMaterial(change.cube) })),
		materials: JSON.parse(JSON.stringify(materials)), density, context: rest,
	});
	const room = Project.uuid, sizes = [input(({ cube }) => node(cube, cube.from, cube.to)), input(({ cube, from, to }) => node(cube, from, to))];
	const [old, { cubes, pictures }] = yield () => Promise.all(sizes.map(size => runInSandbox(room, 'repaint', size))).catch(error => { throw new ToolError(error.message); });
	return {
		pictures,
		jobs: usable.map(({ cube }, i) => {
			// A face the user painted on no longer looks like its material: it keeps its picture
			const untouched = FACES.filter(face => cubes[i].faces[face] && old.cubes[i].faces[face] && showsPicture(cube, face, old.pictures[old.cubes[i].faces[face].picture]));
			return { cube, faces: Object.fromEntries(untouched.map(face => [face, cubes[i].faces[face].picture])) };
		}),
	};
}
