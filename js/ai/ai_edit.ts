/**
 * Groups what Claude changes for one message into a single history entry. When the user does something by hand
 * in between, that gets its own entry, and Claude goes on in a new one after it.
 */
import { forgetLost } from './movement.ts';

interface Session { label: string, changed: boolean, entry: any, since: number, entries: any[] }
type Mark = [number, number, any, string];
const sessions = new WeakMap<ModelProject, Session>();
const current = () => Project ? sessions.get(Project) : undefined;

function aspects(): any {
	return {
		elements: Outliner.elements.slice(),
		groups: Group.all.slice(),
		outliner: true,
		textures: Texture.all.slice(),
		bitmap: true,
		uv_mode: true,
		// @ts-ignore Blockbench's Animation, not the DOM one
		animations: window.Animation.all.slice(),
		...(Format.display_mode ? { display_slots: DisplayMode.slots } : {}),
		// Upstream would otherwise also edit the symmetric part, even outside the selection
		mirror_modeling: false,
		lab: true,
	};
}

/** All of it is about the open project. */
export const AiEdit = {
	get active() { return !!current(); },
	/** Whether this session has changed the project */
	get changed() { return !!current()?.changed; },
	/** When it began */
	get since() { return current()?.since ?? 0; },
	/** Its history entries so far */
	entries: (project: ModelProject): any[] => sessions.get(project)?.entries ?? [],
	/** Whether one undo takes back all of it */
	isOneStep(project: ModelProject) {
		const session = sessions.get(project), { index, history } = (project as any).undo;
		return session?.entries.length == 1 && history[index - 1] == session.entry;
	},

	start(label: string) {
		if (current()) throw new Error('A session is already open');
		sessions.set(Project as ModelProject, { label, changed: false, entry: null, since: performance.now(), entries: [] });
		forgetLost();
	},

	/** Runs `fn`, the only code that changes the project for Claude. Restores the project if it throws. */
	mutate<T>(fn: () => T): T {
		const session = current();
		if (!session) throw new Error('No open session');
		const undo = (Project as any).undo;
		const before = undo.current_save = new UndoSystem.save(aspects());
		let result: T;
		try {
			result = fn();
		} catch (error) {
			before.load(new UndoSystem.save(aspects()));
			delete undo.current_save;
			throw error;
		}
		if (session.entry && undo.index == undo.history.length && undo.history.at(-1) == session.entry) {
			delete undo.current_save;
			session.entry.post = new UndoSystem.save(aspects());
			Blockbench.dispatchEvent('finished_edit', { aspects: session.entry.post.aspects, message: session.label });
		} else {
			session.entry = undo.finishEdit(session.label, aspects());
			session.entries.push(session.entry);
		}
		session.changed = true;
		Project.saved = false;
		return result;
	},

	/** Closes the session. Returns whether it changed something. */
	end(project = Project as ModelProject): boolean {
		const session = project && sessions.get(project);
		if (!session) return false;
		sessions.delete(project);
		return session.changed;
	},

	/** Remembers where the history is */
	mark(): Mark {
		const { index, history } = (Project as any).undo;
		return [index, history.length, history[index - 1], Format.id];
	},
	/** What was done by hand since then, or null */
	doneSince([index, length, entry, format]: Mark): string[] | null {
		const undo = (Project as any).undo;
		if (Format.id != format) return [`converted to ${Format.id}`]; // this empties the history
		if (undo.index == index && undo.history.length == length && undo.history[index - 1] == entry) return null;
		const from = undo.history.indexOf(entry), own = current()?.entry;
		const done = undo.history.slice(from < 0 && entry ? 0 : from + 1, undo.index).filter((e: any) => e.type != 'selection' && e != own).map((e: any) => String(e.action));
		if (undo.index < index || (entry && from < 0)) done.unshift('undo');
		return done.length ? done : null;
	},
};
