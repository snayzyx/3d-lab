/** The tools Claude gets, and the only code through which it touches the project. */
import { materialsAtHand } from './styles/library.ts';
import { AiEdit } from './ai_edit.ts';
import { describeArea } from './area.ts';
import { describeKeys } from './keys.ts';
import { applyPictures, copyFaces, Leftovers, plainColor, projectDetail } from './atlas.ts';
import { build, readMaterial, repaintFor, writeMaterial } from './build.ts';
import { FLAT_HANDLERS, FLAT_TOOLS } from './interface/draw.ts';
import { isInterface } from './interface/project.ts';
import { describeKinds, isUndecided } from './kind.ts';
import { describeLost, readAnimation, rememberMovement } from './movement.ts';
import { renderViews, VIEWS, type ViewAngle } from './look.ts';
import { toNodeName } from './names.ts';
import { adopt, checkCube, checkGroupRotation, findNode, guard, isCube, isGroup, modelCenter, parentUuid, readParent, readVec, refresh, round, shortId, ToolError, withContent, type CubeShape, type Node, type Vec } from './nodes.ts';
import { follow, type Steps } from './visits.ts';
import { FACES, type FaceKey, type Target, type ToolDef, type ToolResult } from './types.ts';

const MAX_ITEMS = 400;
const MAX_LISTED = 90;
const AXES = ['x', 'y', 'z'] as const;

const vec = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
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
		description: 'Every detail of some parts, or the keys of an animation (of some groups only, with ids). Read an animation before changing one you did not write.',
		inputSchema: object({ ids: list({ type: 'string' }), animation: { type: 'string' } }),
	},
	{
		name: 'build',
		description: 'Runs a short JavaScript program that builds, paints, animates or replaces parts. The functions are in your instructions. All or nothing: if it fails, nothing changes. Functions and `var` you declare stay available for the next build of the same message.',
		inputSchema: object({
			script: { type: 'string' },
			fix: { ...list(object({ old: { type: 'string' }, new: { type: 'string' } }, ['old', 'new'])), minItems: 0, description: 'Instead of script: runs your last script of this message again with these replacements. `old` is an exact piece of it that occurs once. For a script that failed, or one that only animates or paints. [] runs it as it was.' },
			format: { type: 'string', enum: ['java_block', 'free', 'bedrock', 'modded_entity'], description: 'Only while the state says that no format is chosen' },
			version: { type: 'string' },
			name: { type: 'string', description: 'With the first build of a model without a name: what the user would call it, in their language' },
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
	{
		name: 'new_model',
		description: 'Opens a new empty project for the current request and carries on there; this conversation stays with this project. Two uses. kind "model": the user clearly wants a separate model while this project holds another one; not for additions, variants or changes to what is here; call it before anything else. kind "interface": the user wants a tooltip, a GUI, a menu or an inventory window, which are drawn in a tab of their own that gets the name, picture and materials of this model.',
		inputSchema: object({ kind: { type: 'string', enum: ['model', 'interface'], description: 'Default: model' }, brief: { type: 'string', description: 'What the new model must take from this project or conversation, if anything: palette, proportions, sizes, wishes.' } }),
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
		name: 'look',
		description: 'Pictures of the model. Give `part` to see one part up close, or `animation` with `times` to check poses.',
		inputSchema: object({
			views: { type: 'array', items: { type: 'string', enum: Object.keys(VIEWS) }, minItems: 1, maxItems: 4, description: 'Default: iso and iso_back' },
			part: { type: 'string', description: 'Id or name of a part to frame' },
			animation: { type: 'string', description: 'Name of an animation' },
			times: { type: 'array', items: { type: 'number' }, minItems: 1, maxItems: 4, description: 'From 0 (start) to 1 (end). One picture each, from the first view.' },
		}),
	},
];

// Reading

const describeLook = (cube: Cube): string => {
	const own = (cube as any).lab_material;
	if (own) return own;
	const colors = FACES.map(face => plainColor(cube, face));
	if (colors.every(c => c && c == colors[0])) return colors[0];
	return colors.some(c => c) || cube.faces.north.getTexture() ? 'painted' : 'no texture';
};

/** Materials Claude can use again, as short as possible */
function describeMaterials(): string {
	return Object.entries(materialsAtHand()).map(([name, m]: [string, any]) => m.kind ? `${name} (${m.kind} ${m.color})` : name).join(', ');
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
	const units = 'Units: 16 = one Minecraft block. Y is up. The front of the model faces north (-Z), and the ground is y=0.';
	if (isUndecided()) return [...describeKinds(), units, 'Parts:', '(empty)'].join('\n');
	const lines = [
		`Format: ${Format.name} (${Format.id})${Format.id == 'java_block' ? `, for Minecraft ${Project.java_block_version}` : ''}`,
		`${units} The centre is x=${modelCenter()}, z=${modelCenter()}.`,
		...describeLimits(),
	];
	if (target?.pixels) lines.push(...describeArea(target.pixels));
	else if (target?.keys) lines.push(...describeKeys(target.keys));
	else if (target) {
		lines.push('', 'The user selected (you may only change these):');
		for (const uuid of target.nodes) {
			const node = OutlinerNode.uuids[uuid] as Node;
			if (node) lines.push(`- ${shortId(node)} "${node.name}"${target.faces[uuid]?.length ? `, only the faces ${target.faces[uuid].join(', ')}` : ''}`);
		}
	}
	const detail = projectDetail();
	if (detail) lines.push('', `Pixels per unit so far: ${detail}`);
	const materials = describeMaterials();
	if (materials) lines.push('', `Materials you can use again: ${materials}`);
	if (Format.animation_mode && Blockbench.Animation.all.length) lines.push('', `Animations: ${Blockbench.Animation.all.map((a: any) => `${a.name} (${a.loop}, ${a.length} s)`).join(', ')}`);
	lines.push('', 'Parts:');
	let count = 0;
	const total = Outliner.elements.length + Group.all.length;
	// A big model is listed by group, except what the message is about
	const brief = total > MAX_LISTED;
	const chosen = (node: any): boolean => !!node && (target?.nodes.includes(node.uuid) || (node.parent instanceof Group && chosen(node.parent)));
	const walk = (nodes: any[], depth: number) => {
		for (const node of nodes) {
			if (++count > 1500) return;
			const flags = (node.locked ? ' locked' : '') + (node.visibility === false ? ' hidden' : '');
			const pad = '  '.repeat(depth);
			let line = `${pad}${shortId(node)} "${node.name}"`;
			if (isCube(node)) {
				if (brief && !chosen(node)) continue;
				line += ` cube ${JSON.stringify(round(node.from))} to ${JSON.stringify(round(node.to))}`;
				if (node.rotation.some(n => n)) line += ` rotation ${JSON.stringify(round(node.rotation))} around ${JSON.stringify(round(node.origin))}`;
				if (node.inflate) line += ` inflate ${node.inflate}`;
				line += ` ${describeLook(node)}`;
			} else if (isGroup(node)) {
				line += ` group, origin ${JSON.stringify(round(node.origin))}`;
				if (node.rotation.some(n => n)) line += ` rotation ${JSON.stringify(round(node.rotation))}`;
				if (brief && !chosen(node)) {
					const cubes = node.children.filter(isCube) as Cube[];
					if (cubes.length) line += `, ${cubes.length} cubes: ${[...new Set(cubes.map(cube => cube.name))].slice(0, 6).join(', ')}`;
				}
			} else {
				line += ` ${node.type}`;
			}
			lines.push(line + flags);
			if (isGroup(node)) walk(node.children, depth + 1);
		}
	};
	walk(Outliner.root, 0);
	if (brief) lines.push(`(${Cube.all.length} cubes in total. get_elements gives the details of the parts you name.)`);
	if (!count) lines.push('(empty)');
	if (count > 1500) lines.push('(more parts not shown)');
	return lines.join('\n');
}

function getElements({ ids, animation }: any): string {
	if (!ids && !animation) throw new ToolError('Give ids, or the name of an animation.');
	if (animation) return readAnimation(animation, ids ? ids.map(findNode).flatMap(withContent) : null);
	return JSON.stringify(ids.map((id: string) => {
		const node = findNode(id) as any;
		return {
			id: shortId(node), name: node.name, type: node.type, parent: parentUuid(node)?.slice(0, 8) ?? 'root',
			...(node.from && { from: round(node.from), to: round(node.to), inflate: node.inflate }),
			...(node.origin && { origin: round(node.origin) }), ...(node.rotation && { rotation: round(node.rotation) }),
			...(isCube(node) && { look: describeLook(node) }),
			...(isGroup(node) && { children: node.children.map((child: any) => isCube(child) ? { id: shortId(child), name: child.name, from: round(child.from), to: round(child.to), ...(child.rotation.some(n => n) && { rotation: round(child.rotation) }), look: describeLook(child) } : shortId(child)) }),
		};
	}));
}

// Checking

// Changing: each function checks everything first, then changes everything in one step

function* update({ items }: any, target: Target | null): Steps<any> {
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

	const resized = plans.flatMap(({ changes }: any) => changes).filter(({ part, data }: any) => isCube(part) && data.from
		&& [0, 1, 2].some(i => Math.abs((data.to[i] - data.from[i]) - (part.to[i] - part.from[i])) > 1e-6));
	const mark = AiEdit.mark();
	const look = resized.length ? yield* repaintFor(resized.map(({ part, data }: any) => ({ cube: part, from: data.from, to: data.to }))) : null;
	if (look && AiEdit.doneSince(mark)) return yield* update({ items }, target); // the user changed the model meanwhile

	// In the box layout the size decides where each face is in the texture
	const boxed = resized.map(({ part }: any) => part as Cube).filter((cube: Cube) => cube.box_uv && FACES.some(face => cube.faces[face].getTexture()));

	return AiEdit.mutate(() => {
		const touched: Node[] = [];
		const kept = new Map(boxed.map((cube: Cube) => [cube, copyFaces(cube)] as const));
		const jobs = [...look?.jobs ?? [], ...boxed.filter((cube: Cube) => !look?.jobs.some(job => job.cube == cube)).map((cube: Cube) => ({ cube, faces: {} }))];
		const leftovers = new Leftovers(jobs.map(job => job.cube), (cube, face) => cube.box_uv || jobs.find(job => job.cube == cube).faces[face] !== undefined);
		for (const { node, item, parent, changes } of plans) {
			for (const { part, data } of changes) {
				if (isGroup(part) || data.from) (part as any).extend(data);
				touched.push(part);
			}
			if (item.name !== undefined) {
				node.name = toNodeName(item.name, isGroup(node) ? Format.node_name_regex : undefined);
				if (isGroup(node)) node.createUniqueName();
			}
			if (parent !== undefined) node.addTo(parent ?? 'root');
		}
		if (jobs.length) applyPictures(jobs, look?.pictures ?? [], projectDetail() ?? 1, { kept, leftovers });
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
		const leftovers = new Leftovers(nodes.flatMap(withContent).filter(isCube));
		const lost = rememberMovement(nodes.flatMap(withContent));
		for (const node of nodes) {
			if (OutlinerNode.uuids[node.uuid]) (node as any).remove(false);
		}
		leftovers.wipe();
		Canvas.updateAllBones();
		updateSelection();
		const notes = describeLost(lost);
		return { deleted: nodes.length, ...(notes.length ? { check: notes.join(' ') } : {}) };
	});
}

/** Swaps and flips the pictures of the faces, as in a mirror. The shape is set apart. */
function mirrorLook(cube: Cube, axis: number) {
	const { name } = cube;
	const look = readMaterial(cube);
	(cube as any).flip(axis, 0);
	cube.name = name;
	if (!look) return;
	const pair = [['east', 'west'], ['up', 'down'], ['north', 'south']][axis] as FaceKey[];
	const other = (face: FaceKey) => pair.includes(face) ? pair[1 - pair.indexOf(face)] : face;
	(cube as any).lab_material = writeMaterial(look.material, Object.fromEntries(Object.entries(look.faces).map(([face, material]) => [other(face as FaceKey), material])));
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
				made.addTo(parent).init();
				if (axis >= 0) mirrorLook(made, axis);
				made.extend(place(node.from, node.to, node.origin, node.rotation));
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

function look({ views = ['iso', 'iso_back'], part, animation, times = [0, 0.5] }: { views?: ViewAngle[], part?: string, animation?: string, times?: number[] }): ToolResult {
	const unknown = views.find(view => !VIEWS[view]);
	if (unknown !== undefined || !views.length) throw new ToolError(`Views are ${Object.keys(VIEWS).join(', ')}.`);
	let focus: Node[];
	if (part !== undefined) {
		const named = [...Group.all, ...Outliner.elements].filter(node => node.name == part) as Node[];
		focus = (named.length ? named : [findNode(part)]).flatMap(withContent);
	}
	const show = (images: string[] | null, label: (i: number) => string): ToolResult => {
		if (!images) throw new ToolError('There is nothing visible to look at yet.');
		return { content: images.flatMap((data, i) => [{ type: 'text' as const, text: label(i) }, { type: 'image' as const, data, mimeType: 'image/png' }]) };
	};
	if (animation === undefined) return show(renderViews(views, { focus }), i => `${views[i]}: seen ${VIEWS[views[i]].label}`);

	const all = Format.animation_mode ? Blockbench.Animation.all as any[] : [];
	const found = all.find(a => a.name == animation) ?? all.find(a => a.name.endsWith('.' + animation));
	if (!found) throw new ToolError(`There is no animation "${animation}". Animations: ${all.map(a => a.name).join(', ') || 'none'}.`);
	const before = Timeline.time;
	try {
		// All pictures share one frame, or a jump would not show
		return show(times.flatMap(time => {
			Timeline.time = Math.max(0, Math.min(1, time)) * found.length;
			Animator.showDefaultPose(true);
			Animator.stackAnimations([found], false, {}, { effects: false });
			return renderViews([views[0]], { focus, margin: 1.3 }) ?? [];
		}), i => `${animation} at ${times[i]}`);
	} finally {
		Timeline.time = before;
		Animator.showDefaultPose();
	}
}

const HANDLERS: Record<string, (input: any, target: Target | null) => any> = {
	get_project: (_, target) => getProject(target),
	get_elements: getElements,
	build, update, delete: remove, duplicate, look,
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
			else if (tool.name == 'update' && ['color', 'faces', 'material'].includes(key)) throw new ToolError('update does not change materials. Use build with repaint().');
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

export { findNode, parentOf } from './nodes.ts';

/** `open` opens the project for each step. Without it, the open project is the one, and nothing else changes it. */
export async function runTool(name: string, input: any, target: Target | null, open: <R>(work: () => R) => R | Promise<R> = work => work()): Promise<ToolResult> {
	try {
		const result = await follow((function* (): Steps<any> {
			if (!Project) throw new ToolError('No project is open.');
			const flat = isInterface(), tool = (flat ? FLAT_TOOLS : TOOLS).find(tool => tool.name == name), handler = (flat ? FLAT_HANDLERS : HANDLERS)[name];
			if (!tool || !handler) throw new ToolError(`There is no tool "${name}".`);
			input ??= {};
			checkInput(tool, tool.inputSchema, input);
			const answer = handler(input, target);
			return answer?.[Symbol.iterator] && typeof answer != 'string' ? yield* answer : answer;
		})(), open);
		if (result?.content) return result;
		return { content: [{ type: 'text', text: typeof result == 'string' ? result : JSON.stringify(result) }] };
	} catch (error) {
		if (!(error instanceof ToolError)) console.error('[3D-Lab]', name, error);
		return { isError: true, content: [{ type: 'text', text: `${(error as Error)?.message ?? error} Nothing was changed.` }] };
	}
}
