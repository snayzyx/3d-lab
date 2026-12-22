/** One message to Claude, from sending to the single history entry it leaves. */
import { Vue } from '../lib/libs';
import { ipcRenderer } from '../native_apis';
import { describeAction, describeBuild } from './actions.ts';
import { AiEdit } from './ai_edit.ts';
import { Conversations, type Conversation, type Item } from './conversations.ts';
import { describeKind, isUndecided, startProject } from './kind.ts';
import { REDO, SYSTEM_PROMPT } from './prompt.ts';
import { getProject, parentOf, runTool, TOOLS } from './tools.ts';
import { forgetScript } from './build.ts';
import { resetSandbox, warmUp } from './studio/sandbox.ts';
import type { AiEvent, Target, ToolResult } from './types.ts';

export interface AttachedImage {
	data: string
	mimeType: string
	thumb?: string
}
export interface Request {
	text: string
	images?: AttachedImage[]
	/** Null for the whole project */
	target: Target | null
	redo?: boolean
	/** What Claude noted for itself when it moved the request to a new project */
	brief?: string
}

const MAX_LOOKS = 4;
const MAX_STATE_LINES = 260;
const SETTINGS_KEY = 'lab_chat_settings';
/** What the first version of the chat stored */
const OLD_MODELS: Record<string, string> = { fable: 'claude-fable-5-2', opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5' };

function readSettings(): { model: string, effort: string } {
	try {
		const { model, effort } = JSON.parse(localStorage.getItem(SETTINGS_KEY));
		return { model: OLD_MODELS[model] ?? String(model ?? ''), effort: String(effort ?? '') };
	} catch {
		return { model: '', effort: '' };
	}
}

/** Everything the chat shows. */
export const state = Vue.observable({
	busy: false,
	stopping: false,
	activity: '',
	conversation: null as Conversation | null,
	/** Empty: what Claude Code uses by default */
	settings: readSettings(),
});

export function saveSettings() {
	localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
}

/** The project the request is about */
let working: ModelProject | null = null;
let looks = 0;
let new_paragraph = false;
/** Set when the request goes on in a new project */
let moving: { brief: string } | null = null;
let target: Target | null = null;
let running: Promise<void> | null = null;
let finish: ((event: AiEvent) => void) | null = null;
let tool_queue: Promise<void> = Promise.resolve();
/** What the connection in the main process was opened for */
let link: { conversation: Conversation, session: string, settings: string } | null = null;
const last_requests = new WeakMap<Conversation, Request>();

const refusal = (text: string): ToolResult => ({ isError: true, content: [{ type: 'text', text }] });

async function answerTool(name: string, input: any): Promise<ToolResult> {
	if (!state.busy || state.stopping) return refusal('The user stopped this request. Nothing was changed.');
	if (!returnToWork()) return refusal('The project was closed.');
	if (name == 'look' && looks >= MAX_LOOKS) return refusal('You already looked four times for this message. Finish now, and tell the user what you would still improve.');
	if (name == 'new_model') return moveOut(input);
	const { conversation } = state;
	new_paragraph = true;
	const { doing, done } = describeAction(name, input);
	state.activity = doing;
	const undecided = isUndecided();
	const result = await runTool(name, input, target);
	if (name == 'look' && !result.isError) looks++;
	if (undecided && name == 'build' && !result.isError) conversation.items.push({ role: 'action', text: describeKind() });
	// Claude corrects refused calls by itself; the user only sees what happened
	if (done && !result.isError) conversation.items.push({ role: 'action', text: name == 'build' ? describeBuild((result.content[0] as any).text) : done });
	state.activity = '';
	return result;
}

/** The request goes on in its own project, whatever put it away meanwhile. */
function returnToWork(): boolean {
	if (!working || Project == working) return !!working;
	if (!ModelProject.all.includes(working)) return false;
	console.warn('[3D-Lab] The project of the request was put away. Taking it back.');
	if (Project) Project.locked = false;
	working.locked = false;
	try { return working.select(); } finally { working.locked = true; }
}

/** Another model is wanted: ends this request here, `send` takes it up again in a new project. */
function moveOut(input: any): ToolResult {
	if (target) return refusal('The user selected parts of this model: the request is about them.');
	if (AiEdit.changed) return refusal('You already changed this project for this message. Finish here.');
	if (!Outliner.root.length) return refusal('This project is empty: build here.');
	moving = { brief: typeof input?.brief == 'string' ? input.brief : '' };
	state.stopping = true;
	return { content: [{ type: 'text', text: 'The request goes on in the new project.' }] };
}

ipcRenderer.on('ai:tool-call', (event, { id, name, input }) => {
	tool_queue = tool_queue.then(async () => {
		const result = await answerTool(name, input).catch(error => refusal(String(error)));
		ipcRenderer.send('ai:tool-result', { id, result });
		if (moving) ipcRenderer.send('ai:stop');
	});
});
ipcRenderer.on('ai:event', (event, message: AiEvent) => {
	const { conversation } = state;
	if (!state.busy || !conversation) return;
	if (message.type == 'session') {
		conversation.session_id = link.session = message.id;
	} else if (message.type == 'text') {
		const last = conversation.items.at(-1);
		if (last?.role == 'claude') last.text += (new_paragraph ? '\n\n' : '') + message.delta;
		else if (message.delta.trim()) conversation.items.push({ role: 'claude', text: message.delta });
		new_paragraph = false;
	} else if (message.type == 'preparing') {
		state.activity = describeAction(message.name, {}).doing;
	} else if (message.type == 'done' || message.type == 'unavailable') {
		finish?.(message);
	}
});

async function connect(conversation: Conversation) {
	const settings = JSON.stringify(state.settings);
	if (link?.conversation == conversation && link.session == conversation.session_id && link.settings == settings) return;
	link = null;
	await ipcRenderer.invoke('ai:start', {
		tools: TOOLS,
		systemPrompt: SYSTEM_PROMPT,
		resume: conversation.session_id,
		model: state.settings.model,
		effort: state.settings.effort,
	});
	link = { conversation, session: conversation.session_id, settings };
}

/** The request as Claude gets it, with the project as it is right now. */
function compose(request: Request): object[] {
	let project = getProject(target);
	const lines = project.split('\n');
	if (lines.length > MAX_STATE_LINES) {
		const start = lines.indexOf('Parts:');
		project = [...lines.slice(0, start), `The model has ${lines.length - start - 1} parts. Call get_project to list them.`].join('\n');
	}
	const text = [request.redo ? REDO : '', request.text].filter(Boolean).join('\n\n');
	return [
		{ type: 'text', text: `<project>\n${project}\n</project>` },
		...(request.images ?? []).map(({ data, mimeType }) => ({ type: 'image', source: { type: 'base64', media_type: mimeType, data } })),
		{ type: 'text', text: text || 'See the picture.' },
		...(request.brief ? [{ type: 'text', text: `Your notes from the project the user was in before: ${request.brief}` }] : []),
	];
}

/** What to tell the user at the end, if anything. */
function noticeFor(event: AiEvent, changed: boolean): Item | null {
	const kept = changed ? " Ce qui est déjà fait est gardé, et Ctrl+Z l'annule d'un coup." : '';
	if (event.type == 'unavailable') {
		if (event.reason == 'missing') return { role: 'notice', retry: true, text: "Claude Code n'est pas installé sur cet ordinateur. Installe-le depuis claude.com/claude-code, puis réessaie." };
		if (event.reason == 'logged_out') return { role: 'notice', retry: true, text: "Claude Code n'est pas connecté à ton compte. Ouvre un terminal, tape « claude », connecte-toi avec /login, puis réessaie." };
		return { role: 'notice', retry: true, text: `Claude Code s'est arrêté tout seul (${event.detail}).${kept}` };
	}
	if (moving) return { role: 'notice', text: 'La suite est dans un autre onglet, avec le nouveau modèle.' };
	if (event.type != 'done' || event.ok) return null;
	if (event.stopped) return { role: 'notice', retry: !changed, text: `Arrêté.${kept}` };
	return { role: 'notice', retry: true, text: event.error || "Claude n'a pas pu répondre." };
}

function setBusy(project: ModelProject, busy: boolean) {
	state.busy = busy;
	state.stopping = false;
	state.activity = '';
	project.locked = busy;
	document.body.classList.toggle('ai-busy', busy);
	Transformer.updateSelection(); // hides the arrows, or brings them back
}

function targetNames(target: Target | null): string[] {
	return target?.nodes.map(uuid => OutlinerNode.uuids[uuid]?.name).filter(Boolean) ?? [];
}

/** When Claude replaced the selected parts, the new ones take over the selection. Otherwise the next message would cover the whole project. */
function selectReplacements(before: Target | null) {
	if (!before || before.nodes.some(uuid => OutlinerNode.uuids[uuid])) return;
	const made = target.nodes.filter(uuid => OutlinerNode.uuids[uuid]);
	for (const uuid of made) {
		if (made.includes(parentOf(uuid))) continue;
		const node = OutlinerNode.uuids[uuid] as any;
		if (node instanceof Group) node.multiSelect();
		else node.markAsSelected();
	}
	updateSelection();
}

async function run(request: Request, repeated: boolean) {
	const project = working = Project as ModelProject;
	setBusy(project, true);
	forgetScript();
	looks = 0;
	moving = null;
	warmUp();
	let end: AiEvent;
	try {
		// Claude builds the model at rest: the other modes pose it or put a player around it
		if (!Modes.edit) (Modes.options.edit as Mode)?.select();
		// Blockbench drops an unfinished edit when the next one starts; so do we
		delete Undo.current_save;
		Undo.closeAmendEditMenu();
		AiEdit.start(`Claude : ${request.redo ? 'refaire' : request.text.replace(/\s+/g, ' ').slice(0, 40) || 'image'}`);

		const conversation = state.conversation = await Conversations.load(project);
		last_requests.set(conversation, request);
		target = request.target && JSON.parse(JSON.stringify(request.target));
		if (target) {
			target.nodes = target.nodes.filter(uuid => OutlinerNode.uuids[uuid]);
			target.beside = target.nodes.filter(uuid => !target.faces[uuid]?.length).map(parentOf);
		}
		if (repeated) {
			if (conversation.items.at(-1)?.role == 'notice') conversation.items.pop();
		} else {
			conversation.items.push({
				role: 'user',
				text: request.text,
				...(target ? { targets: targetNames(target) } : {}),
				...(request.redo ? { redo: true } : {}),
				...(request.images?.length ? { thumbs: request.images.map(image => image.thumb).filter(Boolean) } : {}),
			});
		}
		Conversations.save(project);
		if (target && !target.nodes.length) {
			// Going on would hand Claude the whole project instead
			conversation.items.push({ role: 'notice', text: "Ce que tu avais sélectionné n'existe plus. Sélectionne autre chose et renvoie ta demande." });
			return;
		}

		const content = compose(request);
		const ended = new Promise<AiEvent>(resolve => { finish = resolve; });
		await connect(conversation);
		if (state.stopping) end = { type: 'done', ok: false, stopped: true };
		else {
			let refused = await ipcRenderer.invoke('ai:send', content);
			if (refused == 'closed') {
				link = null;
				await connect(conversation);
				refused = await ipcRenderer.invoke('ai:send', content);
			}
			if (refused) end = { type: 'done', ok: false, stopped: false, error: 'Claude travaille déjà dans une autre fenêtre de 3D-Lab. Attends la fin, puis réessaie.' };
			else {
				if (state.stopping) ipcRenderer.send('ai:stop'); // asked while the message was leaving
				end = await ended;
			}
		}
		await tool_queue;
		if (end.type == 'unavailable') link = null;
	} catch (error) {
		console.error('[3D-Lab]', error);
		link = null;
		end = { type: 'done', ok: false, stopped: false, error: String((error as Error)?.message ?? error) };
	} finally {
		finish = null;
		resetSandbox(); // what one message defined does not leak into the next
		let changed = false;
		try {
			returnToWork();
			changed = AiEdit.end();
			if (changed) selectReplacements(request.target);
		} finally {
			working = null;
			setBusy(project, false);
			if (end?.type == 'done' && end.usage) state.conversation?.items.push({ role: 'usage', text: '', usage: end.usage });
			const notice = end && noticeFor(end, changed);
			if (notice) state.conversation?.items.push(notice);
			Conversations.save(project);
		}
	}
}

export const Turn = {
	get busy() { return state.busy; },
	get conversation() { return state.conversation; },

	/** Resolves when Claude is done, whatever the outcome. The target is the one given now. */
	async send(request: Request, repeated = false) {
		if (state.busy || !Project) return;
		running = (async () => {
			await run({ ...request, target: request.target && JSON.parse(JSON.stringify(request.target)) }, repeated);
			if (!moving) return;
			const { brief } = moving;
			moving = null;
			if (startProject()) await run({ ...request, target: null, redo: false, brief }, false);
		})();
		await running;
	},
	/** Keeps what is already done. */
	async stop() {
		if (!state.busy) return;
		moving = null;
		if (!state.stopping) {
			state.stopping = true;
			resetSandbox();
			ipcRenderer.send('ai:stop');
		}
		await running;
	},
	canRetry() {
		return !!state.conversation && last_requests.has(state.conversation);
	},
	async retry() {
		if (Turn.canRetry()) await Turn.send(last_requests.get(state.conversation), true);
	},
	/** Starts an empty conversation. The model does not change. */
	async clear() {
		if (state.busy || !Project) return;
		link = null;
		Conversations.clear(Project);
		await Promise.all([ipcRenderer.invoke('ai:close'), Conversations.settled()]);
	},
};

/** Asks before closing a project Claude is working on. Returns whether it may close. */
export function confirmStop(project: ModelProject): Promise<boolean> {
	if (!state.busy || project != Project) return Promise.resolve(!project.locked);
	if (Dialog.open?.id == 'lab_stop_confirm') return Promise.resolve(false);
	return new Promise(resolve => {
		new Dialog({
			id: 'lab_stop_confirm',
			title: 'Claude travaille encore',
			lines: ['Fermer ce projet arrête Claude.'],
			buttons: ['Arrêter et fermer', 'Continuer'],
			onButton(button) {
				if (button != 0) return resolve(false);
				Turn.stop().then(() => resolve(true));
			},
		}).show();
	});
}

function followProject() {
	if (state.busy) return; // the request keeps its own conversation
	state.conversation = Conversations.peek(Project);
	const project = Project;
	// A file being opened gets its path right after its project is selected
	if (project) setTimeout(async () => {
		const conversation = await Conversations.load(project);
		if (Project == project) state.conversation = conversation;
	}, 0);
}

export function setupTurns() {
	Blockbench.on('select_project', followProject);
	Blockbench.on('unselect_project select_no_project', ({ project }: { project?: ModelProject } = {}) => {
		if (!state.busy) state.conversation = null;
		else if (project && project == working) console.warn('[3D-Lab] Left the project of the request:', new Error().stack);
	});
	Blockbench.on('saved_state_changed', ({ project, saved }: { project: ModelProject, saved: boolean }) => {
		if (saved) Conversations.save(project);
	});
}
