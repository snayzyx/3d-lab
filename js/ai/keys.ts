/** Some keys of an animation, selected on the timeline: the only ones a message may change. */
import { AiEdit } from './ai_edit.ts';
import { ToolError } from './nodes.ts';
import type { Keys, Target } from './types.ts';

/** More keys than this are not all written out */
const MAX_TOLD = 400;
/** Closer than this, two keys are at the same time */
const SAME = 0.0005;
const EASES: Record<string, string> = { smooth: 'catmullrom', linear: 'linear', step: 'step', bezier: 'bezier' };
const AXES = ['x', 'y', 'z'];
const round = (n: number) => Math.round(n * 1000) / 1000;
const comma = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

type Value = (number | string)[];
interface Told { id?: string, t: number, v: Value, ease: string, jump?: Value }
interface Track { group: string, channel: string, i: number, from: number, to: number, before: Told | null, after: Told | null, keys: Told[] }

const all = (): any[] => (window as any).Animation.all;
const animationOf = (keys: Keys) => all().find(a => a.uuid == keys.animation);
const shortName = (name: string) => name.startsWith('animation.') ? name.split('.').pop() : name;
const sorted = (list: any[]) => list.slice().sort((a, b) => a.time - b.time);
const isThere = (key: any) => !!key.animator?.[key.channel]?.includes(key);

/** Keys the editor selected because the user had just made them: that is no choice yet */
let fresh = new WeakSet<object>();
export function setupKeys() {
	const { prototype } = (window as any).GeneralAnimator, create = prototype.createKeyframe;
	prototype.createKeyframe = function (...args: any[]) {
		const key = create.apply(this, args);
		if (key) fresh.add(key);
		return key;
	};
	document.addEventListener('pointerdown', event => {
		if ((event.target as HTMLElement).closest?.('#timeline_body')) fresh = new WeakSet();
	}, true);
}

/** The keys selected on the timeline */
export function readKeys(): Keys | null {
	const animation = (window as any).Animation.selected;
	if (!Modes.animate || !animation) return null;
	const chosen = Timeline.selected.filter((key: any) => key.transform && key.animator.animation == animation && OutlinerNode.uuids[key.animator.uuid] && isThere(key)) as any[];
	if (!chosen.length || chosen.every(key => fresh.has(key))) return null;
	const tracks = new Map<string, Keys['tracks'][number]>();
	for (const key of sorted(chosen)) {
		const { uuid } = key.animator, name = uuid + key.channel;
		if (!tracks.has(name)) tracks.set(name, { group: uuid, channel: key.channel, ids: [] });
		tracks.get(name).ids.push(key.uuid);
	}
	return { animation: animation.uuid, tracks: [...tracks.values()] };
}
export const signKeys = (keys: Keys) => keys.tracks.flatMap(track => track.ids).join();
export function nameOfKeys(keys: Keys): string {
	const count = keys.tracks.reduce((sum, track) => sum + track.ids.length, 0);
	return `${count} ${count > 1 ? 'clés' : 'clé'} de ${shortName(animationOf(keys)?.name ?? "l'animation")}`;
}
export function labelOfKeys(keys: Keys): string {
	const groups = [...new Set(keys.tracks.map(track => track.group))], times = read(keys).tracks.flatMap(track => track.keys.map(key => key.t)), [from, to] = [Math.min(...times), Math.max(...times)];
	return `${nameOfKeys(keys)}, ${groups.length > 1 ? `${groups.length} os` : OutlinerNode.uuids[groups[0]].name}, ${from == to ? '' : comma(from) + '–'}${comma(to)} s`;
}
export const keysAreThere = (keys: Keys) => !!animationOf(keys) && keys.tracks.some(track => find(keys, track)?.some((key: any) => track.ids.includes(key.uuid)));

const find = (keys: Keys, track: Keys['tracks'][number]): any[] | undefined => OutlinerNode.uuids[track.group] && animationOf(keys)?.animators[track.group]?.[track.channel];
const valueOf = (point: any): Value => AXES.map(axis => point[axis] !== '' && Number.isFinite(Number(point[axis])) ? round(Number(point[axis])) : String(point[axis]));
function tell(key: any): Told {
	const [first, second] = key.data_points;
	return { id: key.uuid, t: round(key.time), v: valueOf(first), ease: Object.keys(EASES).find(name => EASES[name] == key.interpolation) ?? 'linear', ...(second ? { jump: valueOf(second) } : {}) };
}

function read(keys: Keys): { animation: any, tracks: Track[] } {
	const animation = animationOf(keys);
	if (!animation) throw new ToolError('The animation of the selected keys is gone.');
	const tracks = keys.tracks.map((track, i) => {
		const there = sorted(find(keys, track) ?? []), chosen = there.filter(key => track.ids.includes(key.uuid));
		if (track.ids.length && !chosen.length) return null; // removed by the user meanwhile
		const [first, last] = chosen.length ? [chosen[0].time, chosen.at(-1).time] : track.gap;
		const before = there.filter(key => !chosen.includes(key) && key.time <= first).at(-1), after = there.find(key => !chosen.includes(key) && key.time >= last);
		return {
			group: OutlinerNode.uuids[track.group].name, channel: track.channel, i, from: before ? round(before.time) : 0, to: after ? round(after.time) : animation.length,
			before: before ? tell(before) : null, after: after ? tell(after) : null, keys: chosen.map(tell),
		};
	}).filter(Boolean);
	if (!tracks.length) throw new ToolError('The selected keys are gone.');
	return { animation, tracks };
}

/** What a script starts from */
export function keysFor(target: Target | null) {
	if (!target?.keys) return undefined;
	const { animation, tracks } = read(target.keys);
	return { seconds: animation.length, tracks };
}

const show = ({ t, v, jump }: Told) => `${t} [${v.join(',')}]${jump ? ` then at once [${jump.join(',')}]` : ''}`;
export function describeKeys(keys: Keys): string[] {
	const { animation, tracks } = read(keys), total = tracks.reduce((sum, track) => sum + track.keys.length, 0);
	const ends = animation.loop == 'loop' && tracks.some(({ keys }) => keys.some(({ t }) => t == 0 || t == round(animation.length)));
	return [
		'', `The user selected keys of the animation "${animation.name}" (${animation.length} s, ${animation.loop}).`,
		'You may only change these, with a build whose script calls rekey and nothing else that builds:',
		"rekey((keys, track) => [...])   called once for each line below. keys are [{t, v, ease}]: t in seconds, v is [x,y,z], ease 'smooth' | 'linear' | 'step' | 'bezier'. track is {group, channel, from, to}. Return the new list: keys can change, move, go or be added, between the two that stay on both sides. {...k, v} keeps what else a key has.",
		`All other keys and the length stay as they are, so the movement has to pass smoothly from and to them. Change only what was asked.${ends ? ' It loops: the first and the last key of a line must stay the same.' : ''}`,
		...tracks.map(({ group, channel, before, after, keys }) => {
			const step = Math.max(1, Math.ceil(keys.length / Math.max(6, MAX_TOLD * keys.length / total))), some = keys.filter((_, n) => n % step == 0 || n == keys.length - 1);
			const eases = [...new Set(keys.map(key => key.ease))], one = eases.length == 1;
			return `${group} ${channel}: ${before ? `after ${show(before)} | ` : ''}${some.map(key => show(key) + (one ? '' : ` ${key.ease}`)).join(', ')}${one ? ` (${eases[0]})` : ''}${step > 1 ? ` (${keys.length} keys, some shown)` : ''}${after ? ` | before ${show(after)}` : ''}`;
		}),
	];
}

const REKEY = 'The user selected keys of an animation: only rekey((keys, track) => [...]) may change something.';
/** Puts the keys of the script in place of the selected ones */
export function applyRekey(target: Target, plan: any) {
	if (plan.groups.length || plan.cubes.length || plan.removes.length || plan.repainted.length || plan.animations.length || plan.retimes.length || Object.keys(plan.display).length || plan.display_preset || !Array.isArray(plan.rekeyed)) throw new ToolError(REKEY);
	const { animation, tracks } = read(target.keys), jobs = tracks.map((track, n) => {
		const place = `${track.group} ${track.channel}`, goal = target.keys.tracks[track.i], there = find(target.keys, goal), used = new Set<string>();
		const number = (value: any, what: string) => {
			if (typeof value == 'number' && Number.isFinite(value)) return Math.round(value * 1e4) / 1e4;
			throw new ToolError(`${place}: ${what} has to be a number, got ${JSON.stringify(value)}.`);
		};
		const point = (value: any, what: string): Value => {
			if (typeof value == 'number') value = [value, value, value];
			if (!Array.isArray(value) || value.length != 3) throw new ToolError(`${place}: ${what} has to be [x, y, z], each a number.`);
			return value.map(part => typeof part == 'string' && part.trim() && part.length <= 500 ? part : number(part, what));
		};
		if (!Array.isArray(plan.rekeyed[n])) throw new ToolError(`${place}: rekey has to return the list of keys.`);
		const list = plan.rekeyed[n].map((item: any) => {
			const t = number(item?.t, 'the time t of a key'), old = there.find(key => key.uuid == item.id && goal.ids.includes(key.uuid));
			if (t < track.from || t > track.to || (track.before && t - track.from < SAME) || (track.after && track.to - t < SAME)) throw new ToolError(`${place}: a key at ${t} s is not between ${track.from} and ${track.to} s, where the keys that stay are.`);
			const ease = item.ease ?? 'smooth';
			if (!Object.hasOwn(EASES, ease)) throw new ToolError(`${place}: ease is 'smooth', 'linear', 'step' or 'bezier', got ${JSON.stringify(ease)}.`);
			const key = old && !used.has(old.uuid) ? old : null;
			if (key) used.add(key.uuid);
			return { key, like: old, t, v: point(item.v, 'v'), ease, jump: item.jump && point(item.jump, 'jump') };
		}).sort((a: any, b: any) => a.t - b.t);
		const stay = there.filter(key => !goal.ids.includes(key.uuid));
		list.forEach(({ t }: any, i: number) => {
			if (i && t - list[i - 1].t < SAME) throw new ToolError(`${place}: two keys at ${t} s.`);
			if (stay.some(key => Math.abs(key.time - t) < SAME)) throw new ToolError(`${place}: there is a key at ${t} s that stays.`);
		});
		const gone = there.filter(key => goal.ids.includes(key.uuid) && !used.has(key.uuid));
		const changed = list.filter(({ key, t, v, ease, jump }: any) => {
			const now = key && tell(key);
			return !now || now.t != round(t) || String(now.v) != String(v) || now.ease != ease || String(now.jump ?? '') != String(jump ?? '');
		});
		return { goal, animator: animation.animators[goal.group], list, changed, gone, first: track.keys[0]?.t ?? goal.gap?.[0], last: track.keys.at(-1)?.t ?? goal.gap?.[1] };
	});
	if (!jobs.some(({ changed, gone }) => changed.length || gone.length)) throw new ToolError('The script changed no key.');
	return AiEdit.mutate(() => {
		for (const { goal, animator, list, changed, gone, first, last } of jobs) {
			const selected = [...gone, ...list.map(({ key }: any) => key)].some(key => key && Timeline.selected.includes(key));
			for (const key of gone) key.remove();
			for (const item of changed) {
				const data = { time: item.t, interpolation: EASES[item.ease], data_points: [item.v, item.jump].filter(Boolean).map((v: Value) => ({ x: String(v[0]), y: String(v[1]), z: String(v[2]) })) };
				if (item.key) { item.key.extend(data); continue; }
				item.key = animator.addKeyframe({ ...(item.like?.getUndoCopy() ?? {}), channel: goal.channel, ...data });
				// So that the user can go on with the same stretch
				if (selected) { item.key.selected = true; Timeline.selected.push(item.key); }
			}
			goal.ids = list.map(({ key }: any) => key.uuid);
			goal.gap = [first, last];
		}
		if ((window as any).Animation.selected == animation && Modes.animate) Animator.preview();
		const spots = jobs.filter(({ changed, gone }) => changed.length || gone.length).map(({ goal, list }) => `${OutlinerNode.uuids[goal.group].name} ${goal.channel} (${list.length} keys)`);
		return { rekeyed: spots.slice(0, 20).join(', ') + (spots.length > 20 ? '…' : '') };
	});
}
