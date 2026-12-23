import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(import.meta.dirname, '../..');

/** Launches the built editor with a throwaway profile. */
export async function launchApp({ env = {}, root = ROOT, userData, real_game = false, intro = false } = {}) {
	const own_profile = !userData;
	userData ??= await mkdtemp(path.join(os.tmpdir(), '3d-lab-test-'));
	const app = await _electron.launch({
		executablePath: require('electron'),
		args: [root, '--userData', userData],
		// No test fetches the real Minecraft
		env: { ...process.env, LAB_MINECRAFT_SOURCES: 'off', ...env },
	});
	const page = await app.firstWindow();
	page.setDefaultTimeout(8000);
	// The mouse of whoever sits at this computer stays out of it
	await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.setIgnoreMouseEvents(true)));
	// Nor do tests show notifications on their desktop
	await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => { window.flashFrame = () => {}; }));
	await page.evaluate(() => { window.told = []; window.Notification = class { constructor(title, { body }) { Object.assign(this, { title, body }); window.told.push(this); } }; });
	const errors = [];
	page.on('pageerror', error => errors.push(String(error)));
	await page.waitForFunction(() => window.Blockbench?.setup_successful === true || window.ErrorLog?.length, null, { timeout: 30000 });
	const failure = await page.evaluate(() => window.Blockbench?.setup_successful ? null : JSON.stringify(window.ErrorLog));
	if (failure) {
		await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
		throw new Error('The editor did not start: ' + failure);
	}
	// The presentation would cover everything
	if (!intro) await page.evaluate(() => window.Lab?.Tour?.close());
	// Minecraft only opens when a test means it
	if (!real_game) await page.evaluate(java => { Lab.InGame.places.java = java; }, [process.execPath, '-e', '0', '--']);
	return {
		app, page, userData, errors,
		async close({ keep = false } = {}) {
			await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
			await app.close().catch(() => {});
			if (own_profile && !keep) await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
		},
	};
}

/** Opens an empty project. `version` is a java_block_version value. */
export async function newProject(page, format, version) {
	await page.evaluate(([format, version]) => {
		window.newProject(Formats[format]);
		if (version) Project.java_block_version = version;
	}, [format, version]);
}

/** Full project content, without values that change on their own. */
export function snapshot(page) {
	return page.evaluate(() => {
		const model = Codecs.project.compile({ raw: true, bitmaps: true });
		const strip = node => {
			if (Array.isArray(node)) node.forEach(strip);
			else if (node && typeof node === 'object') {
				delete node.isOpen; delete node.selected; delete node.primary_selected; delete node.saved;
				Object.values(node).forEach(strip);
			}
		};
		strip(model);
		model.elements.sort((a, b) => a.uuid.localeCompare(b.uuid));
		model.groups.sort((a, b) => a.uuid.localeCompare(b.uuid));
		return JSON.parse(JSON.stringify(model));
	});
}

/** Launch options that swap Claude Code for the scripted stand-in. */
export const fakeClaude = (extra = {}) => ({ env: { LAB_CLAUDE_COMMAND: JSON.stringify([process.execPath, path.join(ROOT, 'tests/fixtures/fake_claude.mjs')]), ...extra } });
export const script = (...steps) => 'SCRIPT:' + Buffer.from(JSON.stringify(steps)).toString('base64');

/** Runs one tool inside its own editing session. */
export const runTool = (page, name, input, target = null) => page.evaluate(async ([name, input, target]) => {
	Lab.AiEdit.start('Claude');
	try {
		const result = await Lab.runTool(name, input, target);
		const text = result.content.map(c => c.text ?? '').join('');
		let data; try { data = JSON.parse(text); } catch {}
		return { error: !!result.isError, text, data };
	} finally { Lab.AiEdit.end(); }
}, [name, input, target]);

/** The build script for a plain list of parts with corners, and the order in which it makes them. */
export function scriptFor({ groups = [], cubes = [] }) {
	const order = { groups: [], cubes: [] };
	const colors = new Set(cubes.flatMap(c => [c.color ?? '#888888', ...Object.values(c.faces ?? {})]));
	const at = (point, origin) => JSON.stringify(point.map((n, i) => n - origin[i]));
	const content = (parent, origin) => [
		...groups.filter(g => g.parent === parent).map(g => {
			order.groups.push(g.key);
			const own = g.origin ?? [0, 0, 0];
			return `group(${JSON.stringify(g.name)},${at(own, origin)},${JSON.stringify(g.rotation ?? [0, 0, 0])},()=>{${content(g.key, own)}});`;
		}),
		...cubes.filter(c => c.parent === parent).map(c => {
			order.cubes.push(c.key ?? c.name);
			const { from, to } = c, middle = [(from[0] + to[0]) / 2, from[1], (from[2] + to[2]) / 2];
			const options = { ...(c.rotation && { rot: c.rotation, pivot: (c.origin ?? [0, 0, 0]).map((n, i) => n - origin[i]) }), ...(c.faces && { faces: c.faces }) };
			return `box(${JSON.stringify(c.name)},'${c.color ?? '#888888'}',${at(middle, origin)},${JSON.stringify(to.map((n, i) => n - from[i]))},${JSON.stringify(options)});`;
		}),
	].join('');
	const body = content(undefined, [0, 0, 0]);
	return { order, script: [...colors].map(c => `mat('${c}','${c}');`).join('') + body };
}
/** Builds a list of parts. `ids` gives the uuid of each key. */
export async function makeParts(page, spec, target = null) {
	const { script, order } = scriptFor(spec);
	const all = () => page.evaluate(() => [Group.all.map(g => g.uuid), Cube.all.map(c => c.uuid)]);
	const [groups, cubes] = await all();
	const result = await runTool(page, 'build', { script }, target);
	const now = await all();
	const ids = Object.fromEntries([
		...now[0].filter(id => !groups.includes(id)).map((id, i) => [order.groups[i], id]),
		...now[1].filter(id => !cubes.includes(id)).map((id, i) => [order.cubes[i], id]),
	]);
	return { ...result, ids, data: { ...result.data, ids } };
}
export const repaint = (page, id, color, faces) => runTool(page, 'build', { script: `repaint('${id}',mat('${color}','${color}')${faces ? ',' + JSON.stringify(faces) : ''})` });
