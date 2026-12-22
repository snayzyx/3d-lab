/** Animations that are already there: read, kept when their groups are made again, made faster or slower. */
import { guard, isGroup, ToolError, type Node } from './nodes.ts';
import type { Target } from './types.ts';

const MAX_KEYS_READ = 600;
const all = (): any[] => (window as any).Animation.all;
const round = (n: number) => Math.round(n * 1000) / 1000;

/** Bedrock names carry the name of the model, which may have changed since */
export const findAnimation = (name: string, exact = name) => all().find(a => a.name == exact) ?? all().find(a => a.name.startsWith('animation.') && a.name.endsWith('.' + name));
export function needAnimation(name: unknown) {
	const found = typeof name == 'string' && findAnimation(name);
	if (!found) throw new ToolError(`There is no animation "${name}". Animations: ${all().map(a => a.name).join(', ') || 'none'}.`);
	return found;
}

interface Lost { group: string, uuid: string, animation: string, label: string, data: any }
/** Movement of groups removed since the message began, for each project */
const kept = new WeakMap<ModelProject, Lost[]>();
const missing = () => kept.get(Project as ModelProject) ?? [];
export const forgetLost = () => { kept.delete(Project as ModelProject); };

/** Call it before the groups go: the editor drops their movement with them. */
export function rememberMovement(nodes: Node[]): Lost[] {
	const found = nodes.filter(isGroup).flatMap(group => all().filter(a => a.animators[group.uuid]?.keyframes.length).map(a => {
		const data = a.animators[group.uuid].getUndoCopy({});
		for (const key of data.keyframes) delete key.uuid;
		return { group: group.name, uuid: group.uuid, animation: a.uuid, label: a.name, data };
	}));
	kept.set(Project as ModelProject, [...missing(), ...found]);
	return found;
}
/** A group made again under the same name moves like the one before. */
export function returnMovement(groups: Group[]) {
	kept.set(Project as ModelProject, missing().filter(entry => {
		if (OutlinerNode.uuids[entry.uuid]) return false; // the removal was taken back
		const animation = all().find(a => a.uuid == entry.animation), group = groups.find(g => g.name == entry.group);
		if (!animation || !group || animation.animators[group.uuid]?.keyframes.length) return true;
		animation.extend({ animators: { [group.uuid]: { ...entry.data, name: group.name } } });
		return false;
	}));
}
/** What is still missing of what was just removed */
export function describeLost(entries: Lost[]): string[] {
	const gone = entries.filter(entry => missing().includes(entry));
	if (!gone.length) return [];
	const names = [...new Set(gone.map(entry => entry.group))];
	return [`The movement of ${names.slice(0, 12).join(', ')}${names.length > 12 ? '…' : ''} in ${[...new Set(gone.map(entry => entry.label))].join(', ')} went away with ${names.length > 1 ? 'them' : 'it'}. A group made again under the same name in this message gets it back.`];
}

export function readAnimation(name: unknown, only: Node[] | null): string {
	const animation = needAnimation(name), groups: Record<string, any> = {};
	let count = 0;
	for (const [uuid, animator] of Object.entries(animation.animators) as [string, any][]) {
		if (!animator.keyframes.length || (only && !only.some(node => node.uuid == uuid))) continue;
		const channels: Record<string, any> = groups[OutlinerNode.uuids[uuid]?.name ?? animator.name] = {};
		for (const key of animator.keyframes.slice().sort((a: any, b: any) => a.time - b.time)) {
			count++;
			const [point] = key.data_points;
			(channels[key.channel] ??= {})[round(key.time / animation.length)] = 'x' in point ? ['x', 'y', 'z'].map(axis => Number.isFinite(Number(point[axis])) ? round(Number(point[axis])) : point[axis]) : point.effect || point.script || '';
		}
	}
	if (count > MAX_KEYS_READ) return JSON.stringify({ name: animation.name, seconds: animation.length, loop: animation.loop, keys: count, groups: Object.keys(groups), note: 'Too many keys to show: give the ids of some groups too.' });
	return JSON.stringify({ name: animation.name, seconds: animation.length, loop: animation.loop, groups });
}

export function checkRetime({ name, seconds }: any, target: Target | null) {
	const animation = needAnimation(name);
	if (!(seconds > 0 && seconds <= 120)) throw new ToolError(`retime("${name}"): the new length is in seconds, from 0 to 120.`);
	if (target) for (const uuid in animation.animators) if (animation.animators[uuid].keyframes.length && OutlinerNode.uuids[uuid]) guard(target, 'shape', OutlinerNode.uuids[uuid] as Node);
	return { animation, seconds };
}
export function retime({ animation, seconds }: { animation: any, seconds: number }) {
	const factor = seconds / animation.length;
	for (const uuid in animation.animators) for (const key of animation.animators[uuid].keyframes) key.time *= factor;
	for (const marker of animation.markers) marker.time *= factor;
	animation.setLength(seconds);
}

/** Undo puts back what an animation had, but leaves what it gained. This takes the rest away. */
export function trimAnimations(saved: Record<string, any>) {
	for (const uuid in saved) {
		const animation = all().find(a => a.uuid == uuid);
		if (!animation) continue;
		for (const key of Object.keys(animation.animators)) if (!saved[uuid].animators?.[key]) animation.removeAnimator(key);
		animation.markers.splice(0, Infinity, ...(saved[uuid].markers ?? []).map((marker: any) => new (window as any).TimelineMarker(marker)));
	}
}
