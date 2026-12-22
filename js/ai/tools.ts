/** The tools Claude gets, and the only code through which it touches the project. */
import { AiEdit } from './ai_edit.ts';
import { COLOR_PATTERN, colorCubes, plainColor, type ColorJob } from './color.ts';
import { renderViews, VIEWS, type ViewAngle } from './look.ts';
import { toNodeName } from './names.ts';
import { checkScope, type ScopeAction } from './scope.ts';
import { FACES, type FaceKey, type Target, type ToolDef, type ToolResult } from './types.ts';

type Vec = [number, number, number];
type Node = Group | OutlinerElement;
/** A mistake Claude can correct. Its message goes back to Claude. */
class ToolError extends Error {}

const DEFAULT_COLOR = '#b4bac4';
const MAX_ITEMS = 400;
const MAX_COORDINATE = 4096;
const AXES = ['x', 'y', 'z'] as const;

const vec = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
const color = { type: 'string', description: '#rrggbb, or #rrggbbaa for see-through parts' };
const faceColors = { type: 'object', description: 'Colours for single faces', properties: Object.fromEntries(FACES.map(f => [f, color])), additionalProperties: false };
const object = (properties: object, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const list = (items: object) => ({ type: 'array', items, minItems: 1, maxItems: MAX_ITEMS });

export const TOOLS: ToolDef[] = [
	{
		name: 'get_project',
		description: 'Format, limits, coordinate system and the full tree of parts with their ids, as they are now. Each user message already comes with this, unless the model is big.',
		inputSchema: object({}),
	},
	{
		name: 'get_elements',
		description: 'Every detail of some parts, including the colour of each face.',
		inputSchema: object({ ids: list({ type: 'string' }) }, ['ids']),
	},
	{
		name: 'create',
		description: 'Adds groups and cubes in one go. `key` is a name you choose so that `parent` can point to a group of the same call. Coordinates are absolute, also inside groups. Returns the id of each key.',
		inputSchema: object({
			groups: list(object({ key: { type: 'string' }, name: { type: 'string' }, parent: { type: 'string', description: 'Key or id. Leave out for the top level.' }, origin: { ...vec, description: 'Pivot' }, rotation: vec }, ['key', 'name'])),
			cubes: list(object({
				key: { type: 'string' }, name: { type: 'string' }, parent: { type: 'string', description: 'Key or id of a group' },
				from: { ...vec, description: 'Lowest corner' }, to: { ...vec, description: 'Highest corner' },
				origin: { ...vec, description: 'Pivot of the rotation. Default: centre of the cube.' }, rotation: { ...vec, description: 'Degrees' },
				inflate: { type: 'number', description: 'Grows every side without moving the cube. Useful against flickering faces.' }, color, faces: faceColors,
			}, ['name', 'from', 'to'])),
		}),
	},
	{
		name: 'update',
		description: 'Changes parts. Only the given fields change. `move` and `scale` also apply to everything inside a group; use them instead of recomputing each cube.',
		inputSchema: object({
			items: list(object({
				id: { type: 'string' }, name: { type: 'string' }, parent: { type: 'string', description: 'Id of the new parent group, or "root"' },
				from: vec, to: vec, origin: vec, rotation: vec, inflate: { type: 'number' },
				move: vec, scale: { ...vec, description: 'Factor per axis' }, scale_center: { ...vec, description: 'Point that stays still. Default: centre of the part.' },
			}, ['id'])),
		}, ['items']),
	},
	{ name: 'delete', description: 'Removes parts. Removing a group removes its content.', inputSchema: object({ ids: list({ type: 'string' }) }, ['ids']) },
	{
		name: 'duplicate',
		description: 'Copies parts next to the original, with their content. With `mirror`, the copy is reflected across the model centre (or `mirror_center`). Returns old id to new id.',
		inputSchema: object({
			ids: list({ type: 'string' }), offset: vec, name: { type: 'string', description: 'Name of the copy, when copying one part' },
			mirror: { type: 'string', enum: [...AXES] }, mirror_center: { type: 'number' },
		}, ['ids']),
	},
	{
		name: 'set_color',
		description: 'Plain colours, for whole parts (`color`) or single faces (`faces`). A group colours everything inside it.',
		inputSchema: object({ items: list(object({ id: { type: 'string' }, color, faces: faceColors }, ['id'])) }, ['items']),
	},
	{
		name: 'look',
		description: 'Pictures of the whole model. Use it after building or a big change, to check the silhouette, gaps and colours.',
		inputSchema: object({ views: { type: 'array', items: { type: 'string', enum: Object.keys(VIEWS) }, minItems: 1, maxItems: 8, description: 'Default: iso and iso_back' } }),
	},
];

// Reading

const allNodes = () => [...Group.all, ...Outliner.elements] as Node[];
const parentUuid = (node: Node) => node.parent instanceof OutlinerNode ? node.parent.uuid : null;
export const parentOf = (uuid: string) => {
	const node = OutlinerNode.uuids[uuid] as Node;
	return node ? parentUuid(node) : null;
};
const round = (list: ArrayLike<number>) => Array.from(list, n => Math.round(n * 1000) / 1000);
export const shortId = (node: { uuid: string }) => node.uuid.slice(0, 8);
export const modelCenter = () => Format.centered_grid ? 0 : 8;
const isGroup = (node: any): node is Group => node instanceof Group;
const isCube = (node: any): node is Cube => node instanceof Cube;

function withContent(node: Node): Node[] {
	return [node, ...(isGroup(node) ? node.children.flatMap(child => withContent(child as Node)) : [])];
}

export function findNode(id: unknown): Node {
	if (typeof id != 'string' || id.length < 6) throw new ToolError(`"${id}" is not an id. Use the ids from get_project.`);
	const found = allNodes().filter(node => node.uuid.startsWith(id));
	if (!found.length) throw new ToolError(`No part has the id "${id}". It may have been removed; call get_project.`);
	if (found.length > 1) throw new ToolError(`The id "${id}" matches several parts; give more characters.`);
	return found[0];
}

function describeColor(cube: Cube): string {
	const colors = FACES.map(face => plainColor(cube, face));
	if (colors.every(c => c && c == colors[0])) return colors[0];
	return colors.some(c => c) || cube.faces.north.getTexture() ? 'mixed' : 'none';
}

function describeLimits(): string[] {
	const lines = [];
	const range = Format.cube_size_limiter?.coordinate_limits;
	if (range) lines.push(`Every cube must stay between ${range[0]} and ${range[1]} on each axis.`);
	if (Format.integer_size) lines.push('Cube sizes must be whole numbers.');
	if (!Format.rotate_cubes) lines.push('Cubes cannot be rotated.');
	else if (Format.rotation_snap) lines.push('A cube rotates around one axis only, by -45, -22.5, 0, 22.5 or 45 degrees.');
	else if (Format.rotation_limit) lines.push('A cube rotates around one axis only, between -45 and 45 degrees.');
	else lines.push('Cubes rotate freely.');
	lines.push(Format.bone_rig
		? 'Groups are bones: they can rotate around their origin, and carry their content.'
		: 'Groups only organise parts. They cannot rotate; rotate the cubes instead.');
	if (Format.node_name_regex) lines.push('Group names keep only letters without accents, digits and _.');
	return lines;
}

export function getProject(target: Target | null): string {
	const lines = [
		`Format: ${Format.name} (${Format.id})${Format.id == 'java_block' ? `, for Minecraft ${Project.java_block_version}` : ''}`,
		`Units: 16 = one Minecraft block. Y is up. The front of the model faces north (-Z). The centre is x=${modelCenter()}, z=${modelCenter()}, and the ground is y=0.`,
		...describeLimits(),
	];
	if (target) {
		lines.push('', 'The user selected (you may only change these):');
		for (const uuid of target.nodes) {
			const node = OutlinerNode.uuids[uuid] as Node;
			if (node) lines.push(`- ${shortId(node)} "${node.name}"${target.faces[uuid]?.length ? `, only the faces ${target.faces[uuid].join(', ')}` : ''}`);
		}
	}
	lines.push('', 'Parts:');
	let count = 0;
	const walk = (nodes: any[], depth: number) => {
		for (const node of nodes) {
			if (++count > 1500) return;
			const flags = (node.locked ? ' locked' : '') + (node.visibility === false ? ' hidden' : '');
			let line = `${'  '.repeat(depth)}${shortId(node)} "${node.name}"`;
			if (isCube(node)) {
				line += ` cube ${JSON.stringify(round(node.from))} to ${JSON.stringify(round(node.to))}`;
				if (node.rotation.some(n => n)) line += ` rotation ${JSON.stringify(round(node.rotation))} around ${JSON.stringify(round(node.origin))}`;
				if (node.inflate) line += ` inflate ${node.inflate}`;
				line += ` colour ${describeColor(node)}`;
			} else if (isGroup(node)) {
				line += ` group, origin ${JSON.stringify(round(node.origin))}`;
				if (node.rotation.some(n => n)) line += ` rotation ${JSON.stringify(round(node.rotation))}`;
			} else {
				line += ` ${node.type}`;
			}
			lines.push(line + flags);
			if (isGroup(node)) walk(node.children, depth + 1);
		}
	};
	walk(Outliner.root, 0);
	if (!count) lines.push('(empty)');
	if (count > 1500) lines.push('(more parts not shown)');
	return lines.join('\n');
}

function getElements({ ids }: any): string {
	return JSON.stringify(ids.map((id: string) => {
		const node = findNode(id) as any;
		return {
			id: shortId(node), name: node.name, type: node.type, parent: parentUuid(node)?.slice(0, 8) ?? 'root',
			...(node.from && { from: round(node.from), to: round(node.to), inflate: node.inflate }),
			...(node.origin && { origin: round(node.origin) }), ...(node.rotation && { rotation: round(node.rotation) }),
			...(isCube(node) && { faces: Object.fromEntries(FACES.map(face => [face, plainColor(node, face) ?? 'painted or none'])) }),
			...(isGroup(node) && { children: node.children.map(shortId) }),
		};
	}));
}

// Checking

function readVec(value: unknown, what: string): Vec {
	if (!Array.isArray(value) || value.length != 3 || !value.every(n => typeof n == 'number' && Number.isFinite(n) && Math.abs(n) <= MAX_COORDINATE)) {
		throw new ToolError(`${what} must be three numbers between -${MAX_COORDINATE} and ${MAX_COORDINATE}.`);
	}
	return round(value) as Vec;
}

function readColors(item: any, what: string): Pick<ColorJob, 'color' | 'faces'> {
	for (const value of [item.color, ...Object.values(item.faces ?? {})]) {
		if (value !== undefined && !COLOR_PATTERN.test(value as string)) throw new ToolError(`${what}: "${value}" is not a colour. Use #rrggbb.`);
	}
	for (const face in item.faces) {
		if (!FACES.includes(face as FaceKey)) throw new ToolError(`${what}: there is no face "${face}".`);
	}
	return { color: item.color, faces: item.faces };
}

interface CubeShape { from: Vec, to: Vec, origin: Vec, rotation: Vec, inflate: number }

function checkCube(shape: CubeShape, what: string, cube?: Cube) {
	const { from, to, rotation, inflate } = shape;
	if ([...from, ...to].some(n => !(Math.abs(n) <= MAX_COORDINATE))) throw new ToolError(`${what}: this puts it too far away or makes it too big.`);
	if (from.some((n, i) => n > to[i])) throw new ToolError(`${what}: "from" must be the lowest corner and "to" the highest.`);
	if (typeof inflate != 'number' || !Number.isFinite(inflate) || Math.abs(inflate) > 64) throw new ToolError(`${what}: inflate must be a small number.`);
	if (Format.integer_size && from.some((n, i) => Math.abs((to[i] - n) - Math.round(to[i] - n)) > 1e-3)) {
		throw new ToolError(`${what}: this format needs whole number sizes, got ${JSON.stringify(round(from.map((n, i) => to[i] - n)))}.`);
	}
	const used = rotation.filter(n => n);
	if (used.length && !Format.rotate_cubes) throw new ToolError(`${what}: cubes cannot be rotated in this format.`);
	if (Format.rotation_limit && (used.length > 1 || used.some(n => Math.abs(n) > 45))) {
		throw new ToolError(`${what}: here a cube rotates around one axis only, between -45 and 45 degrees.`);
	}
	if (Format.rotation_snap && used.some(n => n % 22.5)) throw new ToolError(`${what}: here cubes rotate in steps of 22.5 degrees.`);
	const range = Format.cube_size_limiter?.coordinate_limits;
	if (range) {
		if (from.some(n => n - inflate < range[0]) || to.some(n => n + inflate > range[1])) {
			throw new ToolError(`${what}: goes outside the allowed space of ${range[0]} to ${range[1]}.`);
		}
	} else if (cube && Format.cube_size_limiter?.test(cube, { from, to, inflate })) {
		throw new ToolError(`${what}: goes outside the space this format allows.`);
	}
}

function checkGroupRotation(rotation: Vec, what: string) {
	if (!Format.bone_rig && rotation.some(n => n)) throw new ToolError(`${what}: groups cannot rotate in this format, the export would lose it. Rotate the cubes instead.`);
}

/** Refuses locked parts and anything outside what the user targeted. */
function guard(target: Target | null, action: ScopeAction, node: Node | null, face?: FaceKey) {
	for (let at: any = node; at instanceof OutlinerNode; at = at.parent) {
		if ((at as any).locked) throw new ToolError(`"${(at as any).name}" is locked by the user. Leave it as it is and tell them.`);
	}
	const refusal = checkScope(target, parentOf, action, node?.uuid ?? null, face);
	if (refusal) throw new ToolError(node ? `"${node.name}": ${refusal}` : refusal);
}

function readParent(value: string, what: string): Group | null {
	if (value == 'root') return null;
	const parent = findNode(value);
	if (!isGroup(parent)) throw new ToolError(`${what}: the parent must be a group.`);
	return parent;
}

/** Where new parts go when Claude does not say: inside a targeted group, or beside the targeted part. */
function defaultParent(target: Target | null): Group | null {
	const first = target?.nodes.map(uuid => OutlinerNode.uuids[uuid] as Node).find(node => node);
	if (!first) return Group.all.find(group => target?.beside?.includes(group.uuid)) ?? null;
	return isGroup(first) ? first : first.parent instanceof Group ? first.parent : null;
}

const middle = (from: Vec, to: Vec) => round(from.map((n, i) => (n + to[i]) / 2)) as Vec;

/** Parts made by Claude belong to what it may change for the rest of the turn. */
function adopt(target: Target | null, nodes: Node[]) {
	if (target) target.nodes.push(...nodes.map(node => node.uuid));
}

// Changing: each function checks everything first, then changes everything in one step

function create({ groups = [], cubes = [] }: any, target: Target | null) {
	if (!groups.length && !cubes.length) throw new ToolError('Give at least one group or cube.');
	const keys = new Set<string>();
	const placed = (item: any, what: string) => {
		if (item.key !== undefined) {
			if (keys.has(item.key)) throw new ToolError(`The key "${item.key}" is used twice.`);
			keys.add(item.key);
		}
		const by_key = groups.find((g: any) => g.key === item.parent);
		if (by_key) {
			if (!keys.has(by_key.key) || by_key === item) throw new ToolError(`${what}: list the parent group "${item.parent}" before its content.`);
			return by_key.key as string;
		}
		const parent = item.parent === undefined ? defaultParent(target) : readParent(item.parent, what);
		guard(target, 'create', parent);
		return parent;
	};
	const group_plans = groups.map((item: any) => {
		const what = `Group "${item.name}"`;
		const plan = { item, parent: placed(item, what), origin: item.origin && readVec(item.origin, `${what}: origin`), rotation: readVec(item.rotation ?? [0, 0, 0], `${what}: rotation`) };
		checkGroupRotation(plan.rotation, what);
		return plan;
	});
	const cube_plans = cubes.map((item: any) => {
		const what = `Cube "${item.name}"`;
		const from = readVec(item.from, `${what}: from`), to = readVec(item.to, `${what}: to`);
		const shape: CubeShape = {
			from, to, inflate: item.inflate ?? 0,
			origin: item.origin ? readVec(item.origin, `${what}: origin`) : middle(from, to),
			rotation: readVec(item.rotation ?? [0, 0, 0], `${what}: rotation`),
		};
		checkCube(shape, what);
		const colors = readColors(item, what);
		return { item, shape, colors: { ...colors, color: colors.color ?? DEFAULT_COLOR }, parent: placed(item, what) };
	});

	return AiEdit.mutate(() => {
		const made: Record<string, Node> = {};
		const all: Node[] = [];
		const resolve = (parent: string | Group | null) => typeof parent == 'string' ? made[parent] : parent ?? 'root';
		for (const { item, parent, origin, rotation } of group_plans) {
			const center = modelCenter();
			const group = new Group({ name: toNodeName(item.name, Format.node_name_regex), origin: origin ?? [center, 0, center], rotation });
			group.addTo(resolve(parent)).init();
			group.createUniqueName();
			group.isOpen = true;
			made[item.key] = group;
			all.push(group);
		}
		const jobs: ColorJob[] = [];
		cube_plans.forEach(({ item, parent, shape, colors }: any) => {
			const cube = new Cube({ name: toNodeName(item.name), ...shape, autouv: 0 } as any);
			cube.addTo(resolve(parent)).init();
			if (item.key !== undefined) made[item.key] = cube;
			all.push(cube);
			jobs.push({ cube, ...colors });
		});
		colorCubes(jobs);
		refresh(all);
		adopt(target, all);
		return { ids: Object.fromEntries(Object.entries(made).map(([key, node]) => [key, shortId(node)])), created: all.length };
	});
}

function update({ items }: any, target: Target | null) {
	const seen = new Set<Node>();
	const plans = items.map((item: any) => {
		const node = findNode(item.id) as any;
		const what = `"${node.name}"`;
		if (seen.has(node)) throw new ToolError(`${what} is listed twice.`);
		seen.add(node);
		guard(target, 'shape', node);
		if (!isCube(node) && (item.from || item.to || item.inflate !== undefined)) throw new ToolError(`${what} is not a cube: use move or scale.`);

		let parent: Group | null | undefined;
		if (item.parent !== undefined) {
			parent = readParent(item.parent, what);
			guard(target, 'create', parent);
			if (parent && withContent(node).includes(parent)) throw new ToolError(`${what} cannot go inside itself.`);
		}
		const move = item.move ? readVec(item.move, `${what}: move`) : [0, 0, 0];
		const scale = item.scale ? readVec(item.scale, `${what}: scale`) : [1, 1, 1];
		if (scale.some(n => n <= 0)) throw new ToolError(`${what}: scale factors must be above 0.`);
		const parts = withContent(node) as any[];
		for (const part of parts) {
			if (part != node && part.locked) throw new ToolError(`"${part.name}" inside ${what} is locked by the user.`);
			if (!isCube(part) && !isGroup(part) && (item.move || item.scale)) throw new ToolError(`"${part.name}" (${part.type}) cannot be moved or scaled with this tool.`);
		}
		const inside = parts.filter(isCube);
		const center = item.scale_center ? readVec(item.scale_center, `${what}: scale_center`)
			: inside.length ? [0, 1, 2].map(i => (Math.min(...inside.map(c => c.from[i])) + Math.max(...inside.map(c => c.to[i]))) / 2)
			: [...node.origin];
		const place = (point: ArrayLike<number>) => round(Array.from(point, (n, i) => (n - center[i]) * scale[i] + center[i] + move[i])) as Vec;

		const changes = parts.map(part => {
			const own = part === node ? item : {};
			const name = `"${part.name}"`;
			if (isGroup(part)) {
				const rotation = own.rotation ? readVec(own.rotation, `${name}: rotation`) : round(part.rotation) as Vec;
				if (own.rotation) checkGroupRotation(rotation, name);
				return { part, data: { origin: place(own.origin ? readVec(own.origin, `${name}: origin`) : part.origin), rotation } };
			}
			if (!isCube(part)) return { part, data: {} };
			const from = place(own.from ? readVec(own.from, `${name}: from`) : part.from);
			let to = place(own.to ? readVec(own.to, `${name}: to`) : part.to);
			if (Format.integer_size && item.scale) to = to.map((n, i) => from[i] + Math.max(0, Math.round(n - from[i]))) as Vec;
			const shape: CubeShape = {
				from, to, inflate: own.inflate ?? part.inflate,
				origin: place(own.origin ? readVec(own.origin, `${name}: origin`) : part.origin),
				rotation: own.rotation ? readVec(own.rotation, `${name}: rotation`) : round(part.rotation) as Vec,
			};
			checkCube(shape, name, part);
			return { part, data: shape };
		});
		return { node, item, parent, changes };
	});

	return AiEdit.mutate(() => {
		const touched: Node[] = [];
		const jobs: ColorJob[] = [];
		for (const { node, item, parent, changes } of plans) {
			for (const { part, data } of changes) {
				if (isCube(part) && data.from) {
					const resized = [0, 1, 2].some(i => Math.abs((data.to[i] - data.from[i]) - (part.to[i] - part.from[i])) > 1e-6);
					const faces = resized && Object.fromEntries(FACES.map(face => [face, plainColor(part, face)]));
					part.extend(data);
					// A box UV follows the size, so a resized part would show its neighbours' pixels
					if (faces && Object.values(faces).every(c => c)) jobs.push({ cube: part, faces: faces as any });
				} else if (isGroup(part)) {
					part.extend(data);
				}
				touched.push(part);
			}
			if (item.name !== undefined) {
				node.name = toNodeName(item.name, isGroup(node) ? Format.node_name_regex : undefined);
				if (isGroup(node)) node.createUniqueName();
			}
			if (parent !== undefined) node.addTo(parent ?? 'root');
		}
		colorCubes(jobs);
		refresh(touched);
		return { updated: plans.length };
	});
}

function remove({ ids }: any, target: Target | null) {
	const nodes = [...new Set<Node>(ids.map(findNode))];
	for (const node of nodes) {
		guard(target, 'delete', node);
		const locked = withContent(node).find((part: any) => part.locked);
		if (locked) throw new ToolError(`"${locked.name}" is locked by the user. Leave it as it is and tell them.`);
	}
	return AiEdit.mutate(() => {
		for (const node of nodes) {
			if (OutlinerNode.uuids[node.uuid]) (node as any).remove(false);
		}
		Canvas.updateAllBones();
		updateSelection();
		return { deleted: nodes.length };
	});
}

function duplicate({ ids, offset, mirror, mirror_center, name }: any, target: Target | null) {
	const nodes = [...new Set<Node>(ids.map(findNode))];
	const shift = offset ? readVec(offset, 'offset') : [0, 0, 0];
	if (mirror !== undefined && !AXES.includes(mirror)) throw new ToolError('mirror must be x, y or z.');
	const axis = AXES.indexOf(mirror);
	const center = mirror_center ?? modelCenter();
	const place = (from: ArrayLike<number>, to: ArrayLike<number>, origin: ArrayLike<number>, rotation: ArrayLike<number>) => {
		const flip = (point: ArrayLike<number>) => Array.from(point, (n, i) => (i == axis ? 2 * center - n : n) + shift[i]);
		const a = flip(from), b = flip(to);
		return {
			from: round(a.map((n, i) => Math.min(n, b[i]))) as Vec, to: round(b.map((n, i) => Math.max(n, a[i]))) as Vec,
			origin: round(flip(origin)) as Vec, rotation: round(Array.from(rotation, (n, i) => axis == -1 || i == axis || !n ? n : -n)) as Vec,
		};
	};
	for (const node of nodes) {
		guard(target, 'delete', node); // a copy is only made of what may be changed
		guard(target, 'create', node.parent instanceof Group ? node.parent : null);
		for (const part of withContent(node) as any[]) {
			if (isCube(part)) checkCube({ ...place(part.from, part.to, part.origin, part.rotation), inflate: part.inflate }, `Copy of "${part.name}"`, part);
			else if (!isGroup(part)) throw new ToolError(`"${part.name}" (${part.type}) cannot be copied with this tool.`);
		}
	}
	return AiEdit.mutate(() => {
		const copies: Record<string, string> = {};
		const all: Node[] = [];
		const copy = (node: any, parent: any) => {
			const data = node.getUndoCopy ? node.getUndoCopy() : node.getChildlessCopy(false);
			delete data.uuid;
			let made: any;
			if (isGroup(node)) {
				made = new Group(data as any);
				Object.assign(made, { children: [] });
				const p = place(node.origin, node.origin, node.origin, node.rotation);
				made.extend({ origin: p.origin, rotation: p.rotation });
				made.addTo(parent).init();
				made.createUniqueName();
				made.isOpen = true;
				[...node.children].forEach(child => copy(child, made));
			} else {
				made = new Cube(data);
				made.extend(place(node.from, node.to, node.origin, node.rotation));
				made.addTo(parent).init();
			}
			copies[shortId(node)] = shortId(made);
			all.push(made);
			return made;
		};
		for (const node of nodes) {
			const made = copy(node, node.parent);
			if (name && nodes.length == 1) {
				made.name = toNodeName(name, isGroup(made) ? Format.node_name_regex : undefined);
				if (isGroup(made)) made.createUniqueName();
			}
		}
		refresh(all);
		adopt(target, all);
		return { ids: copies };
	});
}

function setColor({ items }: any, target: Target | null) {
	const jobs = new Map<Cube, ColorJob>();
	for (const item of items) {
		const node = findNode(item.id);
		const colors = readColors(item, `"${node.name}"`);
		if (!colors.color && !Object.keys(colors.faces ?? {}).length) throw new ToolError(`"${node.name}": give color or faces.`);
		const cubes = withContent(node).filter(isCube);
		if (!cubes.length) throw new ToolError(`"${node.name}" has no cube to colour.`);
		for (const cube of cubes) {
			if (colors.color) guard(target, 'color', cube);
			for (const face in colors.faces) guard(target, 'color', cube, face as FaceKey);
			const before = jobs.get(cube);
			jobs.set(cube, { cube, color: colors.color ?? before?.color, faces: { ...(colors.color ? {} : before?.faces), ...colors.faces } });
		}
	}
	return AiEdit.mutate(() => {
		colorCubes([...jobs.values()]);
		return { coloured: jobs.size };
	});
}

function look({ views = ['iso', 'iso_back'] }: { views?: ViewAngle[] }): ToolResult {
	const unknown = views.find(view => !VIEWS[view]);
	if (unknown !== undefined || !views.length) throw new ToolError(`Views are ${Object.keys(VIEWS).join(', ')}.`);
	const images = renderViews(views);
	if (!images) throw new ToolError('There is nothing visible to look at yet.');
	return { content: images.flatMap((data, i) => [
		{ type: 'text' as const, text: `${views[i]}: seen ${VIEWS[views[i]].label}` },
		{ type: 'image' as const, data, mimeType: 'image/png' },
	]) };
}

function refresh(nodes: Node[]) {
	const elements = nodes.filter(node => !isGroup(node)) as OutlinerElement[];
	Canvas.updateAllBones();
	Canvas.updateView({ elements, element_aspects: { transform: true, geometry: true, faces: true, uv: true }, selection: true });
}

const HANDLERS: Record<string, (input: any, target: Target | null) => any> = {
	get_project: (_, target) => getProject(target),
	get_elements: getElements,
	create, update, delete: remove, duplicate, set_color: setColor, look,
};

/** Checks an input against the schema Claude was given: a misplaced field must not be dropped in silence. */
function checkInput(tool: ToolDef, schema: any, value: any, at = '') {
	if (schema === vec) return; // readVec says it better
	const what = at ? `"${at}"` : 'The input';
	if (schema.type == 'object') {
		if (!value || typeof value != 'object' || Array.isArray(value)) throw new ToolError(`${what} must be an object.`);
		for (const key of schema.required ?? []) if (value[key] === undefined) throw new ToolError(`"${key}" is missing${at ? ` in ${at}` : ''}.`);
		for (const key in value) {
			const inner = schema.properties[key];
			if (inner) checkInput(tool, inner, value[key], at ? `${at}.${key}` : key);
			else if (tool.name == 'update' && ['color', 'faces'].includes(key)) throw new ToolError('update does not change colours. Use set_color.');
			else throw new ToolError(`"${key}" is not a parameter of ${tool.name}${at ? ` in ${at}` : ''}.`);
		}
	} else if (schema.type == 'array') {
		if (!Array.isArray(value)) throw new ToolError(`${what} must be a list.`);
		if (value.length > MAX_ITEMS) throw new ToolError(`At most ${MAX_ITEMS} items per call; split it.`);
		if (!value.length && !Array.isArray(schema.items.enum) && schema.minItems) throw new ToolError(`${what} is empty.`);
		value.forEach((item, i) => checkInput(tool, schema.items, item, `${at}[${i}]`));
	} else if (schema.type == 'number') {
		if (typeof value != 'number' || !Number.isFinite(value)) throw new ToolError(`${what} must be a number.`);
	}
}

export async function runTool(name: string, input: any, target: Target | null): Promise<ToolResult> {
	try {
		const tool = TOOLS.find(tool => tool.name == name);
		if (!tool) throw new ToolError(`There is no tool "${name}".`);
		if (!Project) throw new ToolError('No project is open.');
		input ??= {};
		checkInput(tool, tool.inputSchema, input);
		const result = await HANDLERS[name](input, target);
		if (result?.content) return result;
		return { content: [{ type: 'text', text: typeof result == 'string' ? result : JSON.stringify(result) }] };
	} catch (error) {
		if (!(error instanceof ToolError)) console.error('[3D-Lab]', name, error);
		return { isError: true, content: [{ type: 'text', text: `${(error as Error)?.message ?? error} Nothing was changed.` }] };
	}
}
