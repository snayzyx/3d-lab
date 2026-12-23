/** Messages to Claude, from sending to the history entry they leave. Each project has its own agent; they work side by side. */
import { Vue } from '../lib/libs';
import { currentwindow, ipcRenderer } from '../native_apis';
import { describeStyle, setStyle, Styles } from './styles/library.ts';
import { describeAction, describeBuild, describeDrawing } from './actions.ts';
import { AiEdit } from './ai_edit.ts';
import { findTexture, nameOfPixels, pictureOfArea } from './area.ts';
import { keysAreThere, nameOfKeys } from './keys.ts';
import { Conversations, type Conversation, type Item } from './conversations.ts';
import { describeKind, isUndecided, startProject } from './kind.ts';
import { describeInterface, FLAT_TOOLS } from './interface/draw.ts';
import { getInfo, isInterface, linkTo, openInterface, SHEETS, type Link } from './interface/project.ts';
import { FLAT_PROMPT } from './interface/prompt.ts';
import { outcomeOf, selectNodes, stepOf, toggleStep, type Outcome } from './outcome.ts';
import { REDO, SYSTEM_PROMPT } from './prompt.ts';
import { ToolError } from './nodes.ts';
import { getProject, parentOf, runTool, TOOLS } from './tools.ts';
import { forgetScript } from './build.ts';
import { resetSandbox, warmUp } from './studio/sandbox.ts';
import { isVisiting, setupVisits, visit } from './visits.ts';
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
	/** Id of the style to follow */
	style?: string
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

/** What the chat shows of one project */
interface View {
	busy: boolean
	stopping: boolean
	activity: string
	conversation: Conversation | null
	/** When Claude began, in ms */
	since: number
	/** Messages written meanwhile. They leave one by one when Claude is done. */
	waiting: Request[]
	/** Those that did not leave, for the text box */
	returned: Request[]
	/** What the last message changed */
	outcome: Outcome | null
}
const blank = (): View => ({ busy: false, stopping: false, activity: '', conversation: null, since: 0, waiting: [], returned: [], outcome: null });

/** Everything the chat shows. `now` is about the open project. */
export const state = Vue.observable({
	now: blank(),
	/** Empty: what Claude Code uses by default */
	settings: readSettings(),
});

export function saveSettings() {
	localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
}

const refusal = (text: string): ToolResult => ({ isError: true, content: [{ type: 'text', text }] });
const nameOf = (project: ModelProject) => (project as any).getDisplayName(false) || 'ton modèle';

/** The agent of one project. */
class Agent {
	/** Names it in the main process */
	id = guid();
	view: View = Vue.observable(blank());
	running: Promise<void> | null = null;
	last: Request | null = null;
	/** Set when the request goes on in a new project */
	moving: { brief: string, link: Link | null, flat: boolean } | null = null;
	/** The history entry of the last message, when it has just one */
	entry: any = null;

	/** The style this conversation has seen */
	private told: string | null = null;
	private looks = 0;
	private new_paragraph = false;
	private target: Target | null = null;
	private finish: ((event: AiEvent) => void) | null = null;
	private queue: Promise<void> = Promise.resolve();
	private seen: any = null;
	/** What the connection in the main process was opened for */
	private link: { session: string, settings: string, flat: boolean } | null = null;

	constructor(public project: ModelProject) {}

	private open = <T>(work: () => T): Promise<T> => {
		const { view } = this;
		let before: string = null;
		const timer = setTimeout(() => {
			if (!view.busy || view.stopping) return;
			before = view.activity;
			view.activity = 'Claude attend que tu aies fini';
		}, 1200);
		const start = () => { clearTimeout(timer); if (before !== null) view.activity = before; };
		return visit(this.project, () => { start(); return work(); }).finally(start);
	};

	private async answer(name: string, input: any): Promise<ToolResult> {
		const { view } = this;
		if (!view.busy || view.stopping) return refusal('The user stopped this request. Nothing was changed.');
		if (name == 'look' && this.looks >= MAX_LOOKS) return refusal('You already looked four times for this message. Finish now, and tell the user what you would still improve.');
		if (name == 'new_model') return this.open(() => this.moveOut(input));
		const { conversation } = view;
		this.new_paragraph = true;
		// A call that waits for a good moment may outlive its request
		const open = <T>(work: () => T) => this.open(() => {
			if (view.stopping) throw new ToolError('The user stopped this request.');
			return work();
		});
		let done: string, undecided = false, by_hand: string[] | null = null;
		const result = await runTool(name, input, this.target, (work => open(() => {
			if (done === undefined) {
				const words = describeAction(name, input);
				done = words.done;
				view.activity = words.doing;
				undecided = isUndecided();
				by_hand = this.seen && AiEdit.doneSince(this.seen);
			}
			const answer = work();
			if (undecided && !isUndecided() && name == 'build') conversation.items.push({ role: 'action', text: describeKind() });
			this.seen = AiEdit.mark();
			return answer;
		})) as any);
		if (name == 'look' && !result.isError) this.looks++;
		// Claude corrects refused calls by itself; the user only sees what happened
		if (done && !result.isError) conversation.items.push({ role: 'action', text: name == 'build' ? describeBuild((result.content[0] as any).text) : name == 'draw' ? describeDrawing((result.content[0] as any).text) : done });
		view.activity = '';
		if (by_hand) result.content.push({ type: 'text', text: `Before this, the user changed the model by hand: ${by_hand.slice(-12).join(', ')}. That is their work: keep it. Call get_project if it matters for what you do next.` });
		return result;
	}

	/** Another model is wanted: ends this request here, `send` takes it up again in a new project. */
	private moveOut(input: any): ToolResult {
		const flat = input?.kind == 'interface', here = isInterface();
		if (flat && here && !AiEdit.changed && !getInfo().tooltip && !getInfo().gui) return refusal('This tab is empty: draw here.');
		// The item of an interface is often made in the same message
		if (here || !flat) {
			if (this.target) return refusal(`The user selected ${here ? 'an area of this picture' : 'parts of this model'}: the request is about ${here ? 'it' : 'them'}.`);
			if (AiEdit.changed) return refusal('You already changed this project for this message. Finish here.');
			if (!here && !Outliner.root.length) return refusal('This project is empty: build here.');
		}
		this.moving = { brief: typeof input?.brief == 'string' ? input.brief : '', flat, link: flat && (here || Outliner.root.length) ? linkTo(Project as ModelProject) : null };
		this.view.stopping = true;
		return { content: [{ type: 'text', text: 'The request goes on in the new project.' }] };
	}

	onCall(id: string, name: string, input: any) {
		this.queue = this.queue.then(async () => {
			const result = await this.answer(name, input).catch(error => refusal(String(error?.message ?? error)));
			ipcRenderer.send('ai:tool-result', { agent: this.id, id, result });
			if (this.moving) ipcRenderer.send('ai:stop', this.id);
		});
	}

	onEvent(message: AiEvent) {
		const { view } = this, { conversation } = view;
		if (!view.busy || !conversation) return;
		if (message.type == 'session') {
			conversation.session_id = message.id;
			if (this.link) this.link.session = message.id;
		} else if (message.type == 'text') {
			const last = conversation.items.at(-1);
			if (last?.role == 'claude') last.text += (this.new_paragraph ? '\n\n' : '') + message.delta;
			else if (message.delta.trim()) conversation.items.push({ role: 'claude', text: message.delta });
			this.new_paragraph = false;
		} else if (message.type == 'preparing') {
			view.activity = describeAction(message.name, {}).doing;
		} else if (message.type == 'done' || message.type == 'unavailable') {
			this.finish?.(message);
		}
	}

	private async connect(conversation: Conversation) {
		const settings = JSON.stringify(state.settings), flat = isInterface(this.project);
		if (this.link && this.link.flat == flat && this.link.session == conversation.session_id && this.link.settings == settings) return;
		this.link = null;
		await ipcRenderer.invoke('ai:start', {
			agent: this.id,
			tools: flat ? FLAT_TOOLS : TOOLS,
			systemPrompt: flat ? FLAT_PROMPT : SYSTEM_PROMPT,
			resume: conversation.session_id,
			model: state.settings.model,
			effort: state.settings.effort,
		});
		this.link = { session: conversation.session_id, settings, flat };
	}

	private setBusy(busy: boolean) {
		const { view, project } = this;
		view.busy = busy;
		view.since = Date.now();
		view.stopping = false;
		view.activity = '';
		(project as any).ai_state = busy ? 'working' : Project == project ? '' : 'done';
	}
	/** For the user who is in another tab, or in another program */
	private announce(ok: boolean) {
		const { project } = this;
		if (!ModelProject.all.includes(project)) return;
		const title = ok ? 'Claude a fini' : "Claude n'a pas pu finir";
		if (Project != project) Blockbench.showQuickMessage(`${title} : ${nameOf(project)}`, 2500);
		if (document.hasFocus()) return;
		currentwindow.flashFrame(true);
		const notification = new Notification(title, { body: nameOf(project) });
		notification.onclick = () => {
			if (currentwindow.isMinimized()) currentwindow.restore();
			currentwindow.focus();
			if (ModelProject.all.includes(project) && Project != project) project.select();
		};
	}

	/** When Claude replaced the selected parts, the new ones take over the selection. Otherwise the next message would cover the whole project. */
	private followReplacements(before: Target) {
		if (!before.nodes.length || before.nodes.some(uuid => OutlinerNode.uuids[uuid])) return;
		const made = this.target.nodes.filter(uuid => OutlinerNode.uuids[uuid]);
		const top = made.filter(uuid => !made.includes(parentOf(uuid)));
		for (const { target } of this.view.waiting) {
			if (target?.nodes.length && target.nodes.every(uuid => before.nodes.includes(uuid))) Object.assign(target, { nodes: top, faces: {} });
		}
		if (!Outliner.selected.length && !(Group.multi_selected as Group[]).length) selectNodes(top);
	}

	/** The outcome is told in the conversation. Returns whether waiting messages may leave. */
	async run(request: Request, repeated: boolean): Promise<boolean> {
		const { project, view } = this;
		this.setBusy(true);
		this.last = request;
		this.looks = 0;
		this.moving = null;
		this.seen = null;
		this.entry = view.outcome = null;
		forgetScript(project);
		warmUp(project.uuid);
		let end: AiEvent, conversation: Conversation;
		try {
			conversation = view.conversation = await Conversations.load(project);
			let gone = false;
			const style = Styles.get(request.style);
			const content = await this.open(() => {
				setStyle(project, style);
				AiEdit.end(); // left open by a failure
				AiEdit.start(`Claude : ${request.redo ? 'refaire' : request.text.replace(/\s+/g, ' ').slice(0, 40) || 'image'}`);
				this.seen = AiEdit.mark();
				const target = this.target = request.target && JSON.parse(JSON.stringify(request.target)) as Target;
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
						...(style ? { style: style.name } : {}),
						...(request.images?.length ? { thumbs: request.images.map(image => image.thumb).filter(Boolean) } : {}),
					});
				}
				gone = target && !target.nodes.length && !target.area && !(target.pixels && findTexture(target.pixels.texture)) && !(target.keys && keysAreThere(target.keys));
				return gone ? null : [...describeStyle(style, conversation.session_id ? this.told : null), ...compose(request, target, !conversation.session_id)];
			});
			Conversations.save(project);
			if (gone) {
				// Going on would hand Claude the whole project instead
				conversation.items.push({ role: 'notice', text: "Ce que tu avais sélectionné n'existe plus. Sélectionne autre chose et renvoie ta demande." });
				return false;
			}
			const ended = new Promise<AiEvent>(resolve => { this.finish = resolve; });
			await this.connect(conversation);
			if (view.stopping) end = { type: 'done', ok: false, stopped: true };
			else {
				let refused = await ipcRenderer.invoke('ai:send', { agent: this.id, content });
				if (refused == 'closed') {
					this.link = null;
					await this.connect(conversation);
					refused = await ipcRenderer.invoke('ai:send', { agent: this.id, content });
				}
				if (refused) end = { type: 'done', ok: false, stopped: false, error: "Claude travaille déjà sur quatre projets, c'est le maximum. Attends que l'un d'eux soit fini, puis réessaie." };
				else {
					if (view.stopping) ipcRenderer.send('ai:stop', this.id); // asked while the message was leaving
					end = await ended;
				}
			}
			await this.queue;
			if (end.type == 'unavailable') this.link = null;
		} catch (error) {
			console.error('[3D-Lab]', error);
			this.link = null;
			end = { type: 'done', ok: false, stopped: false, error: String((error as Error)?.message ?? error) };
		} finally {
			this.finish = null;
			resetSandbox(project.uuid); // what one message defined does not leak into the next
			const one_step = AiEdit.isOneStep(project), entries = AiEdit.entries(project), changed = AiEdit.end(project);
			if (changed && request.target) await this.open(() => this.followReplacements(request.target)).catch(() => {});
			if (changed && ModelProject.all.includes(project)) {
				view.outcome = outcomeOf(project, entries);
				this.entry = one_step ? entries[0] : null;
			}
			if (conversation) {
				if (end?.type == 'done' && end.usage) conversation.items.push({ role: 'usage', text: '', usage: end.usage, seconds: Math.round((Date.now() - view.since) / 1000) });
				const notice = end && noticeFor(end, changed, one_step, !!this.moving);
				if (notice) conversation.items.push(notice);
				Conversations.save(project);
			}
			const ok = end?.type == 'done' && end.ok, stopped = end?.type == 'done' && end.stopped;
			this.setBusy(false);
			this.told = ok ? Styles.get(request.style)?.id ?? null : null;
			if (!ok && !this.moving) view.returned.push(...view.waiting.splice(0));
			if (!this.moving && !stopped && !view.waiting.length) this.announce(ok);
		}
		return !this.moving && end?.type == 'done' && end.ok;
	}

	async stop() {
		if (!this.view.busy) return;
		this.moving = null;
		if (!this.view.stopping) {
			this.view.stopping = true;
			resetSandbox(this.project.uuid);
			ipcRenderer.send('ai:stop', this.id);
		}
		await this.running;
	}
	async clear() {
		if (this.view.busy) return;
		this.link = null;
		this.entry = this.view.outcome = null;
		this.told = null;
		Conversations.clear(this.project);
		await Promise.all([ipcRenderer.invoke('ai:close', this.id), Conversations.settled()]);
	}
}

const agents = new Map<ModelProject, Agent>();
function agentOf(project: ModelProject): Agent {
	if (!agents.has(project)) agents.set(project, new Agent(project));
	return agents.get(project);
}
const agentById = (id: string) => [...agents.values()].find(agent => agent.id == id);
const working = () => [...agents.values()].filter(agent => agent.view.busy);

ipcRenderer.on('ai:tool-call', (event, { agent, id, name, input }) => agentById(agent)?.onCall(id, name, input));
ipcRenderer.on('ai:event', (event, { agent, message }: { agent: string, message: AiEvent }) => agentById(agent)?.onEvent(message));

/** The request as Claude gets it, with the project as it is right now. */
function compose(request: Request, target: Target | null, first: boolean): object[] {
	const flat = isInterface(), item = flat && first ? getInfo().item?.picture : null;
	let project = flat ? describeInterface(target) : getProject(target);
	const lines = project.split('\n');
	if (lines.length > MAX_STATE_LINES) {
		const start = lines.indexOf('Parts:');
		project = [...lines.slice(0, start), `The model has ${lines.length - start - 1} parts. Call get_project to list them.`].join('\n');
	}
	const text = [request.redo ? REDO : '', request.text].filter(Boolean).join('\n\n');
	return [
		{ type: 'text', text: `<project>\n${project}\n</project>` },
		...(item ? [{ type: 'text', text: 'The item:' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: item.split(',')[1] } }] : []),
		...(target?.pixels ? [{ type: 'text', text: 'The area, with a pink line around it, and what is next to it on the texture:' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: pictureOfArea(target.pixels) } }] : []),
		...(request.images ?? []).map(({ data, mimeType }) => ({ type: 'image', source: { type: 'base64', media_type: mimeType, data } })),
		{ type: 'text', text: text || 'See the picture.' },
		...(request.brief ? [{ type: 'text', text: `Your notes from the project the user was in before: ${request.brief}` }] : []),
	];
}

/** What to tell the user at the end, if anything. */
function noticeFor(event: AiEvent, changed: boolean, one_step: boolean, moving: boolean): Item | null {
	const kept = !changed ? '' : one_step ? " Ce qui est déjà fait est gardé, et Ctrl+Z l'annule d'un coup." : ' Ce qui est déjà fait est gardé. Tu as aussi modifié le projet : Ctrl+Z revient étape par étape.';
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

function targetNames(target: Target | null): string[] {
	if (target?.area) return [`Zone ${SHEETS[target.area.sheet].of}`];
	if (target?.pixels) return [nameOfPixels(target.pixels)];
	if (target?.keys) return [nameOfKeys(target.keys)];
	return target?.nodes.map(uuid => OutlinerNode.uuids[uuid]?.name).filter(Boolean) ?? [];
}

/** Opens the project a request moves to. The user goes along only if they are still where they asked. */
async function openFor(origin: ModelProject, { flat, link }: { flat: boolean, link: Link | null }): Promise<ModelProject | null> {
	let made: ModelProject | null = null, unused = false;
	// Not in the middle of a stroke, even when the user stays where they are
	await visit(origin, () => {
		unused = isUndecided();
		if (flat ? openInterface({}, link) : startProject()) made = Project as ModelProject;
		if (made) origin.select();
	}).catch(error => console.warn('[3D-Lab]', error)); // closed meanwhile
	if (!made) return null;
	if (Project == origin) made.select();
	if (unused) {
		// The chat had opened it only to hold the request
		const at = Project as ModelProject;
		await origin.close(true);
		if (Project != at && ModelProject.all.includes(at)) at.select();
	}
	return made;
}

async function start(project: ModelProject, request: Request, repeated: boolean) {
	const agent = agentOf(project);
	request = { ...request, target: request.target && JSON.parse(JSON.stringify(request.target)) };
	const { view } = agent;
	if (view.busy) {
		view.waiting.push(request);
		return;
	}
	const job = (async () => {
		while (await agent.run(request, repeated) && view.waiting.length) {
			request = view.waiting.shift();
			repeated = false;
		}
		if (!agent.moving) return;
		const { moving } = agent, { brief } = moving;
		agent.moving = null;
		const next = await openFor(project, moving);
		if (!next) {
			view.returned.push(...view.waiting.splice(0));
			return;
		}
		agentOf(next).view.waiting.push(...view.waiting.splice(0).map(other => ({ ...other, target: null as Target, redo: false })));
		await start(next, { ...request, target: null, redo: false, brief }, false);
	})();
	agent.running = job;
	await job;
}

/** Without a project given, everything is about the open one. */
export const Turn = {
	get busy() { return !!Project && !!agents.get(Project)?.view.busy; },
	get anyBusy() { return working().length > 0; },
	isBusy: (project: ModelProject) => !!agents.get(project)?.view.busy,
	get conversation() { return state.now.conversation; },

	/** Resolves when Claude is done, whatever the outcome. The target is the one given now. While Claude works, the message waits its turn. */
	async send(request: Request, repeated = false) {
		if (Project) await start(Project, request, repeated);
	},
	/** Keeps what is already done. */
	async stop(project = Project as ModelProject) {
		await agents.get(project)?.stop();
	},
	/** Whether the last message can be undone or done again in one go */
	step: () => stepOf(Project && agents.get(Project)?.entry),
	toggleStep: () => toggleStep(Project && agents.get(Project)?.entry),
	canRetry: () => !!Project && !!agents.get(Project)?.last,
	async retry() {
		if (Turn.canRetry()) await Turn.send(agents.get(Project as ModelProject).last, true);
	},
	/** Starts an empty conversation. The model does not change. */
	async clear() {
		if (!Project) return;
		const agent = agentOf(Project);
		await agent.clear();
		agent.last = null;
	},
};

/** Asks before closing a project Claude is working on, or the window. Returns whether it may close. */
export function confirmStop(project?: ModelProject): Promise<boolean> {
	const list = project ? working().filter(agent => agent.project == project) : working();
	if (!list.length) return Promise.resolve(true);
	if (Dialog.open?.id == 'lab_stop_confirm') return Promise.resolve(false);
	return new Promise(resolve => {
		new Dialog({
			id: 'lab_stop_confirm',
			title: 'Claude travaille encore',
			lines: [project ? 'Fermer ce projet arrête Claude.' : `Claude travaille sur ${list.map(agent => `« ${nameOf(agent.project)} »`).join(', ')}. Fermer la fenêtre l'arrête.`],
			buttons: ['Arrêter et fermer', 'Continuer'],
			onButton(button) {
				if (button != 0) return resolve(false);
				Promise.all(list.map(agent => agent.stop())).then(() => resolve(true));
			},
		}).show();
	});
}

function followProject() {
	if (isVisiting()) return;
	const project = Project as ModelProject | 0;
	if (!project) {
		state.now = blank();
		return;
	}
	(project as any).ai_state = agentOf(project).view.busy ? 'working' : '';
	const { view } = agentOf(project);
	state.now = view;
	view.conversation = Conversations.peek(project) ?? view.conversation;
	// A file being opened gets its path right after its project is selected
	setTimeout(async () => { view.conversation = await Conversations.load(project); }, 0);
}

export function setupTurns() {
	setupVisits();
	Blockbench.on('select_project unselect_project select_no_project', followProject);
	Blockbench.on('close_project', ({ project }: { project: ModelProject }) => {
		const agent = agents.get(project);
		if (!agent) return;
		agents.delete(project);
		resetSandbox(project.uuid);
		ipcRenderer.invoke('ai:close', agent.id);
	});
	Blockbench.on('saved_state_changed', ({ project, saved }: { project: ModelProject, saved: boolean }) => {
		if (saved) Conversations.save(project);
	});
}
