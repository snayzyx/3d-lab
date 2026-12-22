/** What one message changed, so that the user can look at it, play it, or take it back. */

export interface Outcome {
	/** Uuids of the changed parts, a group standing for its content. Empty when that is the whole model. */
	nodes: string[]
	animations: { uuid: string, name: string }[]
}

/** A new texture layout moves the faces of every cube: that is no change to the part. Its material is. */
const NO_CHANGE = new Set(['faces', 'uv_offset', 'selected', 'isOpen', 'saved']);
const print = (value: any) => JSON.stringify(value, (key, inner) => NO_CHANGE.has(key) ? undefined : inner);
const groupsOf = (save: any) => Object.fromEntries((save.groups ?? []).map(({ uuid, name, origin, rotation, visibility }: any) => [uuid, { name, origin, rotation, visibility }]));

function changed(before: Record<string, any> = {}, after: Record<string, any> = {}): string[] {
	return Object.keys(after).filter(uuid => !before[uuid] || print(before[uuid]) != print(after[uuid]));
}

export function outcomeOf(project: ModelProject, entries: any[]): Outcome {
	const parts = new Set(entries.flatMap(({ before, post }) => [...changed(before.elements, post.elements), ...changed(groupsOf(before), groupsOf(post))]));
	const moves = new Set(entries.flatMap(({ before, post }) => changed(before.animations, post.animations)));
	const { elements, groups, animations } = project as any;
	const inside = (node: any): boolean => !!node.parent?.uuid && (parts.has(node.parent.uuid) || inside(node.parent));
	const whole = elements.every((element: any) => parts.has(element.uuid) || inside(element));
	return {
		nodes: whole ? [] : [...groups, ...elements].filter(node => parts.has(node.uuid) && !inside(node)).map(node => node.uuid),
		animations: animations.filter((animation: any) => moves.has(animation.uuid)).map(({ uuid, name }: any) => ({ uuid, name })),
	};
}

const existing = (nodes: string[]) => nodes.filter(uuid => OutlinerNode.uuids[uuid]);
export const canShow = (outcome: Outcome) => existing(outcome.nodes).length > 0;

export function selectNodes(nodes: string[]) {
	for (const uuid of existing(nodes)) {
		const node = OutlinerNode.uuids[uuid] as any;
		if (node instanceof Group) node.multiSelect();
		else node.markAsSelected();
	}
	updateSelection();
}

/** Selects the parts and brings them to the middle of the view. */
export function show(outcome: Outcome) {
	if (!Modes.edit && !Modes.paint) (Modes.options.edit as Mode).select();
	unselectAllElements();
	selectNodes(outcome.nodes);
	Prop.active_panel = 'preview'; // over the UV editor it would move that one
	(BarItems.focus_on_selection as Action).click({} as any);
}

export function play(uuid: string) {
	// @ts-ignore Blockbench's Animation, not the DOM one
	const animation = window.Animation.all.find(({ uuid: id }: any) => id == uuid);
	if (!animation) return;
	(Modes.options.animate as Mode).select();
	animation.select();
	Timeline.setTime(0);
	if (!Timeline.playing) Timeline.start();
}

/** Whether the entry is the next one to undo or to redo. Changes of the selection do not count. */
export function stepOf(entry: any): 'undo' | 'redo' | null {
	if (!Project || !entry) return null;
	const { index, history } = (Project as any).undo, at = history.indexOf(entry);
	if (at < 0 || !history.slice(Math.min(at + 1, index), Math.max(at, index)).every((e: any) => e.type == 'selection')) return null;
	return at < index ? 'undo' : 'redo';
}
/** Undoes the entry, or does it again. */
export function toggleStep(entry: any) {
	const step = stepOf(entry);
	for (let i = 0; step && stepOf(entry) == step && i < 100; i++) step == 'undo' ? Undo.undo() : Undo.redo();
}
