// 3D-Lab: a minimal MCP server over HTTP, reachable from this computer only.
import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const MAX_BODY = 8 * 1024 * 1024;

/**
 * @param {{tools: object[], onCall: (name: string, input: any) => Promise<{content: object[], isError?: boolean}>}} options
 * @returns {Promise<{url: string, token: string, close(): Promise<void>}>}
 */
export async function startToolServer({ tools, onCall }) {
	const token = randomBytes(32).toString('hex');
	const expected = Buffer.from('Bearer ' + token);

	const allowed = request => {
		const given = Buffer.from(request.headers.authorization ?? '');
		return given.length == expected.length && timingSafeEqual(given, expected);
	};
	const answer = async ({ method, params }) => {
		switch (method) {
			case 'initialize': return {
				protocolVersion: params?.protocolVersion ?? '2025-06-18',
				capabilities: { tools: {} },
				serverInfo: { name: '3d-lab', version: '1' },
			};
			case 'ping': return {};
			case 'tools/list': return { tools };
			case 'tools/call': try {
				return await onCall(params.name, params.arguments ?? {});
			} catch (error) {
				return { isError: true, content: [{ type: 'text', text: String(error?.message ?? error) }] };
			}
		}
	};

	const server = http.createServer(async (request, response) => {
		const end = (status, body) => {
			response.writeHead(status, body ? { 'content-type': 'application/json' } : {});
			response.end(body && JSON.stringify(body));
		};
		if (!allowed(request)) return end(401);
		if (request.method != 'POST') return end(405);
		let message;
		try {
			const chunks = [];
			let size = 0;
			for await (const chunk of request) {
				if ((size += chunk.length) > MAX_BODY) return end(413);
				chunks.push(chunk);
			}
			message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
		} catch {
			return end(400);
		}
		if (message?.id === undefined) return end(202);
		const result = await answer(message);
		end(200, result
			? { jsonrpc: '2.0', id: message.id, result }
			: { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } });
	});
	server.requestTimeout = 0;
	await new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', resolve);
	});
	return {
		url: `http://127.0.0.1:${server.address().port}/mcp`,
		token,
		close: () => new Promise(resolve => {
			server.close(() => resolve());
			server.closeAllConnections();
		}),
	};
}
