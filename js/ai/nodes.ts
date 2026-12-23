/** Finding and checking parts of the project, shared by every tool. */
import { checkScope, type ScopeAction } from './scope.ts';
import type { FaceKey, Target } from './types.ts';

export type Vec = [number, number, number];
export type Node = Group | OutlinerElement;
/** A mistake Claude can correct. Its message goes back to Claude. */
export class ToolError extends Error {}

export const MAX_COORDINATE = 4096;

export const allNodes = () => [...Group.all, ...Outliner.elements] as Node[];
export const parentUuid = (node: Node) => node.parent instanceof OutlinerNode ? node.parent.uuid : null;
export const parentOf = (uuid: string) => {
	const node = OutlinerNode.uuids[uuid] as Node;
	return node ? parentUuid(node) : null;
};
export const round = (list: ArrayLike<number>) => Array.from(list, n => Math.round(n * 1000) / 1000);
export const shortId = (node: { uuid: string }) => node.uuid.slice(0, 8);
export const modelCenter = () => Format.centered_grid ? 0 : 8;
export const isGroup = (node: any): node is Group => node instanceof Group;
export const isCube = (node: any): node is Cube => node instanceof Cube;

export function withContent(node: Node): Node[] {
	return [node, ...(isGroup(node) ? node.children.flatMap(child => withContent(child as Node)) : [])];
}

export function findNode(id: unknown): Node {
	if (typeof id != 'string' || id.length < 6) throw new ToolError(`"${id}" is not an id. Use the ids from get_project.`);
	const found = allNodes().filter(node => node.uuid.startsWith(id));
	if (!found.length) throw new ToolError(`No part has the id "${id}". It may have been removed; call get_project.`);
	if (found.length > 1) throw new ToolError(`The id "${id}" matches several parts; give more characters.`);
	return found[0];
}

export function readVec(value: unknown, what: string): Vec {
	if (!Array.isArray(value) || value.length != 3 || !value.every(n => typeof n == 'number' && Number.isFinite(n) && Math.abs(n) <= MAX_COORDINATE)) {
		throw new ToolError(`${what} must be three numbers between -${MAX_COORDINATE} and ${MAX_COORDINATE}.`);
	}
	return round(value) as Vec;
}

export interface CubeShape { from: Vec, to: Vec, origin: Vec, rotation: Vec, inflate: number }

export function checkCube(shape: CubeShape, what: string, cube?: Cube) {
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

export function checkGroupRotation(rotation: Vec, what: string) {
	if (!Format.bone_rig && rotation.some(n => n)) throw new ToolError(`${what}: groups cannot rotate in this format, the export would lose it. Rotate the cubes instead.`);
}

/** Refuses locked parts and anything outside what the user targeted. */
export function guard(target: Target | null, action: ScopeAction, node: Node | null, face?: FaceKey) {
	for (let at: any = node; at instanceof OutlinerNode; at = at.parent) {
		if ((at as any).locked) throw new ToolError(`"${(at as any).name}" is locked by the user. Leave it as it is and tell them.`);
	}
	const refusal = checkScope(target, parentOf, action, node?.uuid ?? null, face);
	if (refusal) throw new ToolError(node ? `"${node.name}": ${refusal}` : refusal);
}

/** The parts that go with these ids, each once, if they may be deleted */
export function findRemovable(ids: string[], target: Target | null): Node[] {
	const nodes = [...new Set<Node>(ids.map(findNode))];
	for (const node of nodes) {
		guard(target, 'delete', node);
		const locked = withContent(node).find((part: any) => part.locked);
		if (locked) throw new ToolError(`"${locked.name}" is locked by the user. Leave it as it is and tell them.`);
	}
	return nodes;
}

export function readParent(value: string, what: string): Group | null {
	if (value == 'root') return null;
	const parent = findNode(value);
	if (!isGroup(parent)) throw new ToolError(`${what}: the parent must be a group.`);
	return parent;
}

/** Where new parts go when Claude does not say: inside a targeted group, or beside the targeted part. */
export function defaultParent(target: Target | null): Group | null {
	const first = target?.nodes.map(uuid => OutlinerNode.uuids[uuid] as Node).find(node => node);
	if (!first) return Group.all.find(group => target?.beside?.includes(group.uuid)) ?? null;
	return isGroup(first) ? first : first.parent instanceof Group ? first.parent : null;
}

/** Parts made by Claude belong to what it may change for the rest of the turn. */
export function adopt(target: Target | null, nodes: Node[]) {
	if (target) target.nodes.push(...nodes.map(node => node.uuid));
}

export function refresh(nodes: Node[]) {
	const elements = nodes.filter(node => !isGroup(node)) as OutlinerElement[];
	Canvas.updateAllBones();
	Canvas.updateView({ elements, element_aspects: { transform: true, geometry: true, faces: true, uv: true }, selection: true });
}

