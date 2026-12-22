import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startToolServer } from '../../electron/ai/tool_server.js';

let server;
const tools = [{ name: 'look', description: 'd', inputSchema: { type: 'object' } }];
before(async () => {
	server = await startToolServer({ tools, onCall: async (name, input) => {
		if (name == 'bad') throw new Error('nope');
		return { content: [{ type: 'image', data: input.data, mimeType: 'image/png' }] };
	} });
});
after(() => server.close());
const post = (body, token = server.token) => fetch(server.url, { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: typeof body == 'string' ? body : JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }) });
const ask = async (method, params) => (await (await post({ method, params })).json());

test('listens on this computer only and needs the token', async () => {
	assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
	assert.ok(server.token.length >= 32);
	assert.equal((await post({ method: 'tools/list' }, 'wrong')).status, 401);
	assert.equal((await fetch(server.url, { method: 'POST', body: '{}' })).status, 401);
});
test('two servers never share a token', async () => {
	const other = await startToolServer({ tools, onCall: async () => ({ content: [] }) });
	assert.notEqual(other.token, server.token);
	await other.close();
});
test('answers the MCP handshake, list and calls', async () => {
	const hello = await ask('initialize', { protocolVersion: '2025-06-18' });
	assert.equal(hello.result.protocolVersion, '2025-06-18');
	assert.ok(hello.result.capabilities.tools);
	assert.equal((await post(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))).status, 202);
	assert.deepEqual((await ask('tools/list')).result.tools, tools);
	assert.deepEqual((await ask('tools/call', { name: 'look', arguments: { data: 'QUJD' } })).result.content[0], { type: 'image', data: 'QUJD', mimeType: 'image/png' });
});
test('a tool that throws becomes a tool error, bad requests get an error', async () => {
	const { result } = await ask('tools/call', { name: 'bad', arguments: {} });
	assert.equal(result.isError, true);
	assert.match(result.content[0].text, /nope/);
	assert.equal((await ask('unknown/method')).error.code, -32601);
	assert.equal((await post('{oops')).status, 400);
	assert.equal((await fetch(server.url, { headers: { authorization: 'Bearer ' + server.token } })).status, 405);
});
