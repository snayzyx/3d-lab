// 3D-Lab: the only file that knows Claude Code. An API connection could take its place.
import { spawn, execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import fs from 'node:fs';
import path from 'node:path';
import { startToolServer } from './tool_server.js';

const SERVER = 'lab';
const PREFIX = `mcp__${SERVER}__`;
const STOP_PATIENCE = 1500;
// Set by a Claude Code session 3D-Lab may have been launched from; they describe that session, not ours
const INHERITED = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_AGENT_SDK_VERSION|CLAUDE_CODE_(?!OAUTH_TOKEN$|USE_|GIT_BASH_PATH$|API_KEY).*)$/;

/** Command that starts Claude Code, or null when it is not installed. */
export function findClaude(env = process.env, home = env.USERPROFILE ?? env.HOME ?? '') {
	const names = process.platform == 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
	const folders = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);
	folders.push(path.join(home, '.local', 'bin'));
	for (const folder of folders) {
		for (const name of names) {
			const file = path.join(folder, name);
			if (fs.existsSync(file)) return [file];
		}
	}
	return null;
}

/** The model and effort the user chose in Claude Code. It runs here without its settings files, so these two are passed on. */
export function readDefaults(env = process.env, home = env.USERPROFILE ?? env.HOME ?? '') {
	try {
		const { model, effortLevel } = JSON.parse(fs.readFileSync(path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'settings.json'), 'utf8'));
		return { model: typeof model == 'string' ? model : null, effort: typeof effortLevel == 'string' ? effortLevel : null };
	} catch {
		return { model: null, effort: null };
	}
}

/** Tokens of one message. `cached` ones were read again from a cache, for a small part of the price. */
function readUsage(usage) {
	if (!usage?.output_tokens) return {};
	return { usage: { written: usage.output_tokens, read: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0), cached: usage.cache_read_input_tokens ?? 0 } };
}

/** Emits `event` with the AiEvent values described in js/ai/types.ts. */
export class ClaudeCodeConnection extends EventEmitter {
	/** @param {{command: string[]|null, workDir: string, onCall: Function}} options */
	constructor({ command, workDir, onCall }) {
		super();
		this.command = command;
		this.work_dir = workDir;
		this.onCall = onCall;
		this.process = null;
		this.busy = false;
	}

	async start({ tools, systemPrompt, resume = null, model, effort }) {
		this.session_id = resume;
		this.model = model;
		this.effort = effort;
		this.server = await startToolServer({ tools, onCall: this.onCall });
		this.folder = path.join(this.work_dir, randomUUID());
		fs.mkdirSync(this.folder, { recursive: true });
		this.config_file = path.join(this.folder, 'tools.json');
		this.prompt_file = path.join(this.folder, 'prompt.txt');
		// In files rather than on the command line, which other programs can read
		fs.writeFileSync(this.config_file, JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: this.server.url, headers: { Authorization: 'Bearer ' + this.server.token } } } }), { mode: 0o600 });
		fs.writeFileSync(this.prompt_file, systemPrompt);
	}

	send(content) {
		if (this.busy) throw new Error('Claude is already working');
		this.busy = true;
		this.stopping = false;
		this.signed_out = false;
		this.last_content = content;
		if (!this.process) this.#spawn();
		this.#write({ type: 'user', message: { role: 'user', content } });
	}

	stop() {
		if (!this.busy || this.stopping) return;
		this.stopping = true;
		this.#write({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } });
		this.stop_timer = setTimeout(() => {
			this.#kill();
			this.#finish({ type: 'done', ok: false, stopped: true });
		}, STOP_PATIENCE);
	}

	async close() {
		clearTimeout(this.stop_timer);
		this.busy = false;
		await this.#kill();
		await this.server?.close();
		if (this.folder) fs.rmSync(this.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
		this.folder = this.server = null;
	}

	#spawn() {
		if (!this.command) return setImmediate(() => this.#finish({ type: 'unavailable', reason: 'missing', detail: '' }));
		const args = [
			...this.command.slice(1),
			'-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
			'--tools', '', '--allowedTools', PREFIX + '*',
			'--strict-mcp-config', '--mcp-config', this.config_file,
			'--setting-sources', '', '--disable-slash-commands',
			'--system-prompt-file', this.prompt_file,
			...(this.model ? ['--model', this.model] : []),
			...(this.effort ? ['--effort', this.effort] : []),
			...(this.session_id ? ['--resume', this.session_id] : []),
		];
		// Claude Code files its conversations by folder, so this one must not change between launches
		const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !INHERITED.test(key)));
		const program = this.command[0];
		const script = /\.cmd$/i.test(program); // a .cmd needs a shell, and quotes around each argument
		const child = this.process = script
			? spawn(`"${program}"`, args.map(arg => `"${arg}"`), { cwd: this.work_dir, env, windowsHide: true, shell: true })
			: spawn(program, args, { cwd: this.work_dir, env, windowsHide: true });

		let buffer = '', errors = '';
		const decoder = new StringDecoder('utf8');
		child.stdout.on('data', chunk => {
			buffer += decoder.write(chunk);
			for (let end; (end = buffer.indexOf('\n')) >= 0;) {
				const line = buffer.slice(0, end).trim();
				buffer = buffer.slice(end + 1);
				if (!line || this.process != child) continue;
				let message;
				try { message = JSON.parse(line); } catch { continue; }
				this.#read(message);
			}
		});
		child.stderr.on('data', chunk => { errors = (errors + chunk).slice(-2000); });
		child.stdin.on('error', () => {}); // the exit is reported below
		child.on('error', error => {
			if (this.process != child) return;
			this.process = null;
			this.#finish({ type: 'unavailable', reason: error.code == 'ENOENT' ? 'missing' : 'crashed', detail: error.message });
		});
		child.on('close', code => {
			if (this.process != child) return;
			this.process = null;
			this.#finish(this.stopping
				? { type: 'done', ok: false, stopped: true }
				: { type: 'unavailable', reason: 'crashed', detail: errors.trim() || `code ${code}` });
		});
	}

	#read(message) {
		if (message.type == 'system' && message.subtype == 'init') {
			if (this.announced != message.session_id) this.emit('event', { type: 'session', id: message.session_id });
			this.session_id = this.announced = message.session_id;
		} else if (message.type == 'stream_event') {
			const { delta, content_block: block } = message.event;
			if (block?.type == 'tool_use') this.emit('event', { type: 'preparing', name: block.name.replace(PREFIX, '') });
			if (delta?.type == 'text_delta' && !message.parent_tool_use_id) this.emit('event', { type: 'text', delta: delta.text });
		} else if (message.type == 'assistant') {
			if (/^authentication/.test(message.error ?? '')) this.signed_out = true;
			for (const block of message.message?.content ?? []) {
				if (block.type != 'tool_use') continue;
				this.emit('event', { type: 'tool', name: block.name.replace(PREFIX, ''), input: block.input });
			}
		} else if (message.type == 'result') {
			const usage = readUsage(message.usage);
			const error = message.result || message.errors?.join('\n') || message.subtype;
			if (this.stopping) this.#finish({ type: 'done', ok: false, stopped: true, ...usage });
			else if (!message.is_error) this.#finish({ type: 'done', ok: true, stopped: false, ...usage });
			else if (/No conversation found/.test(error) && this.session_id) {
				// Claude Code cleans up old conversations: carry on in a new one
				this.#kill();
				this.session_id = this.announced = null;
				this.#spawn();
				this.#write({ type: 'user', message: { role: 'user', content: this.last_content } });
			} else if (this.signed_out) this.#finish({ type: 'unavailable', reason: 'logged_out', detail: error });
			else this.#finish({ type: 'done', ok: false, stopped: false, error, ...usage });
		}
	}

	/** Reports the end of a message, once. */
	#finish(event) {
		clearTimeout(this.stop_timer);
		if (!this.busy) return;
		this.busy = false;
		// Signing in happens in another program; a fresh start is needed to notice it
		if (event.reason == 'logged_out') this.#kill();
		this.emit('event', event);
	}

	#write(message) {
		if (this.process?.stdin.writable) this.process.stdin.write(JSON.stringify(message) + '\n');
	}

	#kill() {
		const child = this.process;
		this.process = null;
		if (!child?.pid || child.exitCode !== null) return Promise.resolve();
		const gone = new Promise(resolve => {
			child.once('close', resolve);
			setTimeout(resolve, 2000).unref();
		});
		child.stdin.destroy();
		if (process.platform == 'win32') execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
		else child.kill('SIGKILL');
		return gone;
	}
}
