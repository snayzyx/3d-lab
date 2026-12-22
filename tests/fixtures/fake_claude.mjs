// Stands in for the `claude` program. A user message holding `SCRIPT:<base64 json>` says what to do.
import fs from 'node:fs';
const args = process.argv.slice(2);
const value = name => args[args.indexOf(name) + 1];
const out = event => process.stdout.write(JSON.stringify(event) + '\n');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const resumed = args.includes('--resume') ? value('--resume') : null;
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, system: fs.readFileSync(value('--system-prompt-file'), 'utf8') }) + '\n');
if (resumed == 'gone') {
	process.stderr.write('No conversation found with session ID: gone\n');
	out({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['No conversation found with session ID: gone'] });
	process.exit(1);
}
const { url, headers } = Object.values(JSON.parse(fs.readFileSync(value('--mcp-config'), 'utf8')).mcpServers)[0];
const session_id = resumed ?? 'fake-session';
let abort = null, deaf = false, id = 0;

async function play(steps, message) {
	let stopped = false, usage;
	const stop = new Promise(resolve => { abort = () => { stopped = true; resolve('stop'); }; });
	out({ type: 'system', subtype: 'init', session_id });
	for (const step of steps) {
		if (stopped) break;
		if (step.text) for (const part of step.text.match(/.{1,4}/gsu)) out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: part } } });
		if (step.split) { const line = JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: step.split } } }) + '\n'; process.stdout.write(line.slice(0, 30)); await sleep(30); process.stdout.write(line.slice(30)); }
		if (step.echo) out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: JSON.stringify(message) } } });
		if (step.wait) await Promise.race([sleep(step.wait), stop]);
		if (step.deaf) deaf = true;
		if (step.crash) { process.stderr.write('boom'); process.exit(3); }
		if (step.tool) {
			out({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', name: 'mcp__lab__' + step.tool, input: {} } } });
			if (step.slow_writing) await Promise.race([sleep(step.slow_writing), stop]);
			out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__lab__' + step.tool, input: step.input ?? {} }] } });
			const call = fetch(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name: step.tool, arguments: step.input ?? {} } }) }).then(r => r.json());
			if (step.crash_during) { await sleep(20); process.exit(3); }
			const answer = await Promise.race([call, stop]);
			if (step.report) out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: JSON.stringify(answer.result) } } });
		}
		if (step.usage) usage = step.usage;
		if (step.fail) {
			if (step.auth) out({ type: 'assistant', error: 'authentication_failed', message: { content: [{ type: 'text', text: step.fail }] } });
			out({ type: 'result', subtype: 'success', is_error: true, result: step.fail, terminal_reason: 'api_error' });
			return;
		}
	}
	abort = null;
	out(stopped ? { type: 'result', subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_tools', usage } : { type: 'result', subtype: 'success', is_error: false, result: '', usage });
}

let buffer = '';
process.stdin.on('data', chunk => {
	buffer += chunk;
	for (let i; (i = buffer.indexOf('\n')) >= 0;) {
		const message = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1);
		if (message.type == 'control_request') { if (!deaf) abort?.(); continue; }
		const script = JSON.stringify(message).match(/SCRIPT:([A-Za-z0-9+/=]+)/);
		play(script ? JSON.parse(Buffer.from(script[1], 'base64')) : [{ text: 'ok' }], message.message.content);
	}
});
process.stdin.on('end', () => process.exit(0));
