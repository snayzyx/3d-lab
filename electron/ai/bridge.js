// 3D-Lab: links the windows to Claude. One connection per agent, a few of them at work at the same time.
import { app, ipcMain, net, powerSaveBlocker } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ClaudeCodeConnection, findClaude, readDefaults } from './claude_code.js';
import { ConversationStore } from './conversations.js';
import { install, OFFICIAL } from './minecraft.js';

const MAX_BUSY = 4;
/** Connections kept open for the next message. Each is a running program. */
const MAX_RESTING = 3;
/** By agent, in the order of their last message. @type {Map<string, {window: number, connection: ClaudeCodeConnection, calls: Map<string, Function>}>} */
const links = new Map();
const closing = new Set();
const watched = new WeakSet();
let cleaned = false;

const refusal = text => ({ isError: true, content: [{ type: 'text', text }] });

let blocker = null;
/** A long request must not be cut by the computer going to sleep on its own. The screen may still turn off. */
function updateAwake() {
	const busy = [...links.values()].some(link => link.connection.busy);
	if (busy && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
	else if (!busy && blocker !== null) {
		powerSaveBlocker.stop(blocker);
		blocker = null;
	}
}

function closeLink(id) {
	const link = links.get(id);
	if (!link) return Promise.resolve();
	links.delete(id);
	updateAwake();
	for (const answer of link.calls.values()) answer(refusal('The editor was closed.'));
	link.calls.clear();
	const done = link.connection.close().catch(error => console.error('[3D-Lab]', error)).finally(() => closing.delete(done));
	closing.add(done);
	return done;
}

function watch(contents) {
	if (watched.has(contents)) return;
	watched.add(contents);
	const { id } = contents;
	const closeAll = () => { for (const [agent, link] of [...links]) if (link.window == id) closeLink(agent); };
	contents.on('destroyed', closeAll);
	contents.on('render-process-gone', closeAll);
	contents.on('did-start-navigation', details => {
		if (details.isMainFrame && !details.isSameDocument) closeAll();
	});
}

/** The one download of Minecraft that goes on, for all windows */
let download = null;
function fetchMinecraft(seeds) {
	const control = new AbortController(), awake = powerSaveBlocker.start('prevent-app-suspension'), listeners = new Set();
	const { LAB_MINECRAFT_SOURCES: other } = process.env;
	const report = (done, total) => { for (const listener of listeners) if (!listener.isDestroyed()) listener.send('minecraft:progress', { done, total }); };
	const work = other == 'off' ? Promise.reject(new Error('off')) : install({
		folder: path.join(app.getPath('userData'), 'minecraft_portable'), seeds, signal: control.signal, report,
		sources: other ? JSON.parse(other) : OFFICIAL, ...(other ? { pause: 20 } : {}), fetch: (url, options) => net.fetch(url, options),
	});
	const finished = work.then(() => ({ ok: true }), error => {
		if (!control.signal.aborted && other != 'off') console.error('[3D-Lab]', error);
		return { ok: false, stopped: control.signal.aborted, error: error.message };
	}).finally(() => { powerSaveBlocker.stop(awake); download = null; });
	return { control, listeners, finished };
}

/** The variable lets the tests put a stand-in in Claude's place */
const claudeCommand = () => process.env.LAB_CLAUDE_COMMAND ? JSON.parse(process.env.LAB_CLAUDE_COMMAND) : findClaude();

export function setupBridge() {
	ipcMain.handle('minecraft:fetch', (event, seeds) => {
		download ??= fetchMinecraft(seeds);
		download.listeners.add(event.sender);
		return download.finished;
	});
	ipcMain.on('minecraft:stop', () => download?.control.abort());

	const work_dir = path.join(app.getPath('userData'), 'ai_session');
	const store = new ConversationStore(path.join(app.getPath('userData'), 'ai_conversations'));

	ipcMain.handle('ai:start', async (event, { agent, tools, systemPrompt, resume, model, effort }) => {
		const { sender } = event;
		watch(sender);
		await closeLink(agent);
		const resting = [...links].filter(([, link]) => !link.connection.busy);
		for (const [id] of resting.slice(0, Math.max(0, resting.length + 1 - MAX_RESTING))) closeLink(id);
		if (!cleaned) {
			// Left behind by a crash. Safe here: the profile belongs to one running app.
			cleaned = true;
			fs.rmSync(work_dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
		}
		fs.mkdirSync(work_dir, { recursive: true });
		const calls = new Map();
		const connection = new ClaudeCodeConnection({
			command: claudeCommand(),
			workDir: work_dir,
			onCall: (name, input) => new Promise(resolve => {
				if (sender.isDestroyed()) return resolve(refusal('The editor was closed.'));
				// A call can arrive after its request ended, when the next one has begun
				if (!connection.busy || connection.stopping) return resolve(refusal('This request is over. Nothing was changed.'));
				const id = randomUUID();
				calls.set(id, resolve);
				sender.send('ai:tool-call', { agent, id, name, input });
			}),
		});
		connection.on('event', message => {
			updateAwake();
			if (!sender.isDestroyed()) sender.send('ai:event', { agent, message });
		});
		links.set(agent, { window: sender.id, connection, calls });
		const defaults = readDefaults();
		await connection.start({ tools, systemPrompt, resume, model: model || defaults.model, effort: effort || defaults.effort });
	});
	ipcMain.handle('ai:defaults', () => readDefaults());
	ipcMain.handle('ai:installed', () => !!claudeCommand());
	/** Returns why the message was not sent, or null. */
	ipcMain.handle('ai:send', (event, { agent, content }) => {
		const link = links.get(agent);
		if (!link) return 'closed';
		if (link.connection.busy || [...links.values()].filter(link => link.connection.busy).length >= MAX_BUSY) return 'busy';
		links.delete(agent);
		links.set(agent, link);
		link.connection.send(content);
		updateAwake();
		return null;
	});
	ipcMain.on('ai:stop', (event, agent) => links.get(agent)?.connection.stop());
	ipcMain.handle('ai:close', (event, agent) => closeLink(agent));
	ipcMain.on('ai:tool-result', (event, { agent, id, result }) => {
		const calls = links.get(agent)?.calls;
		calls?.get(id)?.(result);
		calls?.delete(id);
	});

	ipcMain.handle('ai:conversation-load', (event, model_path) => store.load(model_path));
	ipcMain.handle('ai:conversation-save', (event, model_path, conversation) => store.save(model_path, conversation));

	app.on('will-quit', event => {
		if (!links.size && !closing.size) return;
		event.preventDefault();
		for (const id of [...links.keys()]) closeLink(id);
		Promise.all([...closing, store.settled()]).finally(() => app.quit());
	});
}
