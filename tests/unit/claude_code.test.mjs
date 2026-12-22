import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { ClaudeCodeConnection, findClaude } from '../../electron/ai/claude_code.js';

const FAKE = [process.execPath, path.resolve(import.meta.dirname, '../fixtures/fake_claude.mjs')];
let open = [];
afterEach(async () => { await Promise.all(open.map(c => c.close())); open = []; });

async function connect(options = {}, command = FAKE) {
	const calls = [], events = [], waiting = [];
	const work_dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lab claude é '));
	const connection = new ClaudeCodeConnection({ command, workDir: work_dir, onCall: async (name, input) => { calls.push([name, input]); if (name == 'slow') await new Promise(r => setTimeout(r, 5000).unref()); return { content: [{ type: 'text', text: 'fine' }] }; } });
	open.push(connection);
	connection.on('event', event => { events.push(event); waiting.splice(0).forEach(f => f()); });
	const until = async type => { while (!events.some(e => e.type == type)) await new Promise(r => waiting.push(r)); return events.find(e => e.type == type); };
	await connection.start({ tools: [{ name: 'slow', description: '', inputSchema: {} }], systemPrompt: 'Tu es "3D-Lab"\nligne 2', ...options });
	return { connection, calls, events, until, work_dir, text: () => events.filter(e => e.type == 'text').map(e => e.delta).join('') };
}
const script = (...steps) => [{ type: 'text', text: 'SCRIPT:' + Buffer.from(JSON.stringify(steps)).toString('base64') }];

test('streams text, even when a line arrives in two pieces', async () => {
	const c = await connect();
	c.connection.send(script({ text: 'Voilà une épée' }, { split: ' de glace' }));
	assert.deepEqual(await c.until('done'), { type: 'done', ok: true, stopped: false });
	assert.equal(c.text(), 'Voilà une épée de glace');
	assert.deepEqual(c.events[0], { type: 'session', id: 'fake-session' });
});
test('runs tools and reports them by their short name', async () => {
	const c = await connect();
	c.connection.send(script({ tool: 'create', input: { a: 1 } }));
	await c.until('done');
	assert.deepEqual(c.calls, [['create', { a: 1 }]]);
	assert.deepEqual(c.events.find(e => e.type == 'tool'), { type: 'tool', name: 'create', input: { a: 1 } });
});
test('tells which tool Claude is writing for, before the call is complete', async () => {
	const c = await connect();
	c.connection.send(script({ tool: 'build', input: {} })); await c.until('done');
	const kinds = c.events.map(e => e.type);
	assert.deepEqual(c.events.find(e => e.type == 'preparing'), { type: 'preparing', name: 'build' });
	assert.ok(kinds.indexOf('preparing') < kinds.indexOf('tool'));
});
test('passes on what a message used', async () => {
	const c = await connect();
	const usage = { input_tokens: 6, cache_creation_input_tokens: 6283, cache_read_input_tokens: 18803, output_tokens: 1350 };
	c.connection.send(script({ usage }));
	assert.deepEqual(await c.until('done'), { type: 'done', ok: true, stopped: false, usage: { written: 1350, read: 6289, cached: 18803 } });
	c.events.length = 0;
	c.connection.send(script({ usage }, { tool: 'slow' })); await c.until('tool'); c.connection.stop();
	assert.deepEqual((await c.until('done')).usage, { written: 1350, read: 6289, cached: 18803 }, 'also when stopped');
});
test('gives Claude nothing but the 3D tools', async () => {
	const log = path.join(os.tmpdir(), `lab-args-${process.pid}.log`);
	process.env.FAKE_LOG = log;
	const c = await connect({ model: 'opus', effort: 'high' });
	c.connection.send(script({ text: 'x' })); await c.until('done');
	delete process.env.FAKE_LOG;
	const { args, system } = JSON.parse(await fs.readFile(log, 'utf8')); await fs.rm(log);
	const value = name => args[args.indexOf(name) + 1];
	assert.equal(value('--tools'), ''); assert.equal(value('--setting-sources'), '');
	assert.ok(args.includes('--strict-mcp-config')); assert.ok(args.includes('--disable-slash-commands'));
	assert.equal(value('--allowedTools'), 'mcp__lab__*');
	assert.equal(value('--model'), 'opus'); assert.equal(value('--effort'), 'high');
	assert.equal(system, 'Tu es "3D-Lab"\nligne 2');
	assert.ok(!args.some(a => /Bearer|dangerously/i.test(a)), 'no secret on the command line');
});
test('stop is quick when Claude obeys, and the conversation goes on', async () => {
	const c = await connect();
	c.connection.send(script({ tool: 'slow' }));
	await c.until('tool');
	const start = Date.now();
	c.connection.stop();
	assert.deepEqual(await c.until('done'), { type: 'done', ok: false, stopped: true });
	assert.ok(Date.now() - start < 1000);
	c.events.length = 0;
	c.connection.send(script({ text: 'suite' })); await c.until('done');
	assert.equal(c.text(), 'suite');
});
test('stop still works within two seconds when Claude ignores it', async () => {
	const c = await connect();
	c.connection.send(script({ deaf: true }, { tool: 'slow' }));
	await c.until('tool');
	const start = Date.now();
	c.connection.stop();
	assert.deepEqual(await c.until('done'), { type: 'done', ok: false, stopped: true });
	assert.ok(Date.now() - start < 2000);
	assert.ok(!c.events.some(e => e.type == 'unavailable'));
	c.events.length = 0;
	c.connection.send(script({ text: 'suite' })); await c.until('done');
	assert.equal(c.text(), 'suite');
});
test('a crash is reported once and the next message starts again', async () => {
	const c = await connect();
	c.connection.send(script({ tool: 'slow', crash_during: true }));
	const event = await c.until('unavailable');
	assert.equal(event.reason, 'crashed');
	assert.equal(c.events.filter(e => e.type == 'unavailable' || e.type == 'done').length, 1);
	c.events.length = 0;
	c.connection.send(script({ text: 'de retour' })); await c.until('done');
	assert.equal(c.text(), 'de retour');
});
test('missing program', async () => {
	const c = await connect({}, [path.join(os.tmpdir(), 'no-such-claude.exe')]);
	c.connection.send(script({ text: 'x' }));
	assert.equal((await c.until('unavailable')).reason, 'missing');
	const none = await connect({}, null);
	none.connection.send(script({ text: 'x' }));
	assert.equal((await none.until('unavailable')).reason, 'missing');
});
test('signed out', async () => {
	const c = await connect();
	c.connection.send(script({ fail: 'Not logged in · Please run /login', auth: true }));
	assert.equal((await c.until('unavailable')).reason, 'logged_out');
});
test('a plan limit is passed on word for word', async () => {
	const c = await connect();
	c.connection.send(script({ fail: "You've hit your limit · resets 8pm" }));
	assert.deepEqual(await c.until('done'), { type: 'done', ok: false, stopped: false, error: "You've hit your limit · resets 8pm" });
});
test('a conversation Claude Code no longer has starts afresh with the same message', async () => {
	const c = await connect({ resume: 'gone' });
	c.connection.send(script({ text: 'salut' }));
	assert.equal((await c.until('done')).ok, true);
	assert.equal(c.text(), 'salut');
	assert.equal(c.events.find(e => e.type == 'session').id, 'fake-session');
});
test('closing removes the file that holds the token', async () => {
	const c = await connect();
	c.connection.send(script({ text: 'x' })); await c.until('done');
	assert.ok((await fs.readdir(c.work_dir)).length);
	await c.connection.close();
	assert.deepEqual(await fs.readdir(c.work_dir), []);
});
test('finds claude on the PATH', async () => {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lab-path-'));
	const file = path.join(dir, process.platform == 'win32' ? 'claude.exe' : 'claude');
	await fs.writeFile(file, '', { mode: 0o755 });
	assert.deepEqual(findClaude({ PATH: dir }, os.tmpdir()), [file]);
	assert.equal(findClaude({ PATH: '' }, dir), null);
});
test('takes over the model and effort chosen in Claude Code, and nothing else', async () => {
	const { readDefaults } = await import('../../electron/ai/claude_code.js');
	const home = await fs.mkdtemp(path.join(os.tmpdir(), 'lab-home-'));
	assert.deepEqual(readDefaults({}, home), { model: null, effort: null });
	await fs.mkdir(path.join(home, '.claude'));
	const file = path.join(home, '.claude', 'settings.json');
	await fs.writeFile(file, JSON.stringify({ model: 'opus', effortLevel: 'high', env: { SECRET: 'x' } }));
	assert.deepEqual(readDefaults({}, home), { model: 'opus', effort: 'high' });
	assert.deepEqual(readDefaults({ CLAUDE_CONFIG_DIR: path.join(home, 'other') }, home), { model: null, effort: null });
	await fs.writeFile(file, '{ broken');
	assert.deepEqual(readDefaults({}, home), { model: null, effort: null });
});
