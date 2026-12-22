/**
 * Lets Claude work on one project while the user is in another, or busy with the same one.
 * The editor knows only one open project. So for each step it goes to Claude's project, works, and comes back,
 * all in one go: the screen is not drawn in between, and nothing the user has open changes.
 */
import { ToolError } from './nodes.ts';

const POLL = 40;
/** After this long without the mouse or the keyboard, an edit still open was left behind, and a text field is only being looked at */
const QUIET = 1500;
/** Menus and the like do not hold Claude longer than this */
const PATIENCE = 15000;

let pressed = false;
let last_input = 0;
let visiting = false;
let line: Promise<unknown> = Promise.resolve();

export function setupVisits() {
	const note = (event: Event) => {
		last_input = performance.now();
		if (event instanceof PointerEvent) pressed = event.type != 'pointercancel' && event.buttons > 0;
	};
	for (const type of ['pointerdown', 'pointerup', 'pointercancel']) window.addEventListener(type, note, true);
	window.addEventListener('pointermove', event => {
		if (event.buttons) last_input = performance.now();
		else pressed = false; // released outside the window
	}, true);
	window.addEventListener('blur', () => { pressed = false; });
	window.addEventListener('keydown', event => {
		if (!(event.target as HTMLElement)?.closest?.('#ai_chat')) note(event);
	}, true);
}

/** Whether the user has used the mouse or the keyboard in the editor since then */
export const touchedSince = (time: number) => last_input > time;

/** Whether the editor is on such a trip right now. What happens then does not concern the user. */
export const isVisiting = () => visiting;

function isCalm(project: ModelProject, since: number): boolean {
	if (pressed) return false;
	// A window such as brightness and contrast holds an edit until it is confirmed or cancelled
	if (Dialog.open && (project as any).undo.current_save) return false;
	const now = performance.now(), quiet = now - last_input > QUIET;
	const open = [Project, project].some(p => p && (p as any).undo.current_save);
	// `since` covers an edit that was opened without the mouse or the keyboard
	if (open && !(quiet && now - since > QUIET)) return false;
	if (now - since > PATIENCE) return true;
	const field = document.activeElement as HTMLElement;
	const typing = field && !field.closest('#ai_chat') && (field.isContentEditable || field.matches('input, textarea'));
	return !(typing && !quiet) && !(Project && (Project as any).undo.amend_edit_menu);
}

/** Puts the model at rest, and returns how to put back the mode the user had. */
function rest(): () => void {
	const mode = Modes.selected as Mode;
	if (!mode || ['edit', 'paint'].includes(mode.id) || !Condition((Modes.options.edit as Mode)?.condition)) return () => {};
	const time = Timeline.time;
	(Modes.options.edit as Mode).select();
	return () => {
		mode.select();
		if (mode.id != 'animate') return;
		Timeline.setTime(time);
		Animator.preview();
	};
}

function goHome() {
	const bar = Interface.tab_bar as any;
	bar.new_tab.visible = true;
	bar.new_tab.select();
	(window as any).selectNoProject();
}

function trip<T>(project: ModelProject, work: () => T): T {
	if (!ModelProject.all.includes(project)) throw new ToolError('The project was closed.');
	const from = Project as ModelProject | 0;
	const playing = !!from && Timeline.playing, focus = document.activeElement as HTMLElement;
	visiting = true;
	try {
		if (playing) Timeline.pause();
		if (from != project) project.select();
		if (Project != project) throw new ToolError('The project cannot be opened right now.');
		// An edit left behind would swallow the next one
		delete (project as any).undo.current_save;
		const back = rest();
		try { return work(); } finally { back(); }
	} finally {
		if (Project != from) {
			if (from) from.select();
			else goHome();
		}
		if (playing) Timeline.start();
		if (focus != document.activeElement && focus?.isConnected && focus != document.body) focus.focus({ preventScroll: true });
		visiting = false;
	}
}

/** Waits for a good moment, then runs `work`, which must not wait for anything, with `project` open. */
export function visit<T>(project: ModelProject, work: () => T): Promise<T> {
	const turn = line.then(async () => {
		const since = performance.now();
		while (ModelProject.all.includes(project) && !isCalm(project, since)) await new Promise(resolve => setTimeout(resolve, POLL));
		return trip(project, work);
	});
	line = turn.catch(() => {});
	return turn;
}

/** Work that needs something slow in the middle yields it as a function. The project is only open between those. */
export type Steps<T> = Generator<() => Promise<any>, T, any>;

/** `open` runs each step with the right project open */
export async function follow<T>(steps: Steps<T>, open: <R>(work: () => R) => R | Promise<R>): Promise<T> {
	let next = () => steps.next();
	for (;;) {
		const { done, value } = await open(next);
		if (done) return value as T;
		try {
			const answer = await (value as () => Promise<any>)();
			next = () => steps.next(answer);
		} catch (error) {
			next = () => steps.throw(error);
		}
	}
}
