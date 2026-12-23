/**
 * Runs Claude's scripts away from the editor: a worker inside a sandboxed frame of its own origin.
 * The frame has no Node, and its content policy blocks every request. A script that hangs is dropped with its frame.
 */
// @ts-ignore built as text by build.js
import worker_source from './worker.js?worker';

const TIME_LIMIT = 10000;
const START_LIMIT = 30000;
const POLICY = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:";
/** Starts the worker, and finds the line of a mistake that stops a script from being read at all */
const FRAME = `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="${POLICY}"><script>
const load = text => new Worker(URL.createObjectURL(new Blob([text], {type: 'text/javascript'})));
onmessage = ({data, ports}) => {
	if (data.check !== undefined) {
		const worker = load('if (0) {}\\n' + data.check);
		worker.onerror = event => { event.preventDefault(); ports[0].postMessage(event.lineno - 1); worker.terminate(); };
		return;
	}
	// Without a name that holds on to it, the browser may throw the worker away while it starts
	self.studio = load(data.source);
	self.studio.postMessage(0, ports);
};
parent.postMessage('open', '*');
</script>`;

export class ScriptError extends Error {}

/** Whether what a build script answers touches anything besides chosen pixels or keys */
export const changesParts = (plan: any): boolean => [plan.groups, plan.cubes, plan.removes, plan.repainted, plan.animations, plan.retimes, Object.keys(plan.display)].some(list => list.length) || !!plan.display_preset;

type Waiting = Map<number, (answer: any) => void>;
interface Room { frame: HTMLIFrameElement, waiting: Waiting, port: MessagePort | null, ready: Promise<boolean>, close(): void }
/** One for each project: what the script of one agent defines does not reach the others */
const rooms = new Map<string, Room>();
let counter = 0;

/** Starts the sandbox if it is not there yet. Worth calling ahead of time: the first start can take a few seconds on a busy computer. */
export function warmUp(key = ''): Room {
	if (rooms.has(key)) return rooms.get(key);
	const frame = document.createElement('iframe');
	const waiting: Waiting = new Map();
	let settle: (ready: boolean) => void;
	const made: Room = { frame, waiting, port: null, ready: new Promise(resolve => { settle = resolve; }), close: () => {
		window.removeEventListener('message', onMessage);
		made.port?.close();
		frame.remove();
		settle(false);
	} };
	// The frame speaks first: a message sent before its page is there would be lost
	const onMessage = ({ source, data }: MessageEvent) => {
		if (source !== frame.contentWindow || data !== 'open' || made.port) return;
		const { port1, port2 } = new MessageChannel();
		made.port = port1;
		port1.onmessage = ({ data }) => {
			if (data === 'ready') return settle(true);
			waiting.get(data?.id)?.(data);
			waiting.delete(data?.id);
		};
		frame.contentWindow.postMessage({ source: worker_source }, '*', [port2]);
	};
	window.addEventListener('message', onMessage);
	frame.setAttribute('sandbox', 'allow-scripts');
	// One invisible pixel. The browser puts frames that are not displayed at all to sleep, and scripts then start late or never
	frame.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
	frame.tabIndex = -1;
	frame.setAttribute('aria-hidden', 'true');
	frame.srcdoc = FRAME;
	document.body.append(frame);
	rooms.set(key, made);
	return made;
}

/** Forgets everything earlier scripts left behind, and stops one that is still running. */
export function resetSandbox(key = '', reason = 'The user stopped this request.') {
	const current = rooms.get(key);
	if (!current) return;
	rooms.delete(key);
	current.close();
	for (const answer of current.waiting.values()) answer({ error: { message: reason } });
	current.waiting.clear();
}

function findLine(frame: HTMLIFrameElement, script: string): Promise<number | null> {
	return new Promise(resolve => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = ({ data }) => resolve(data);
		setTimeout(resolve, 500, null);
		frame.contentWindow.postMessage({ check: script }, '*', [port2]);
	});
}

export async function runInSandbox(key: string, task: string, input: any): Promise<any> {
	const own = warmUp(key);
	const id = ++counter;
	const answer: any = await new Promise(resolve => {
		let timer = setTimeout(() => resetSandbox(key, 'The script could not start. Try once more.'), START_LIMIT);
		own.waiting.set(id, value => {
			clearTimeout(timer);
			resolve(value);
		});
		own.ready.then(ready => {
			if (!ready || rooms.get(key) != own) return;
			// Only the script's own time counts, not the start
			clearTimeout(timer);
			timer = setTimeout(() => resetSandbox(key, `The script ran for more than ${TIME_LIMIT / 1000} seconds. Look for an endless loop, or build less at once.`), TIME_LIMIT);
			own.port.postMessage({ id, task, input });
		});
	});
	if (!answer.error) return answer.result;
	const line = answer.error.line ?? (answer.error.syntax && await findLine(own.frame, input.script));
	throw new ScriptError(`${line ? `Line ${line}: ` : ''}${answer.error.message}`);
}
