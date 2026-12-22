import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(import.meta.dirname, '../..');

/** Launches the built editor with a throwaway profile. */
export async function launchApp({ env = {}, root = ROOT, userData } = {}) {
	const own_profile = !userData;
	userData ??= await mkdtemp(path.join(os.tmpdir(), '3d-lab-test-'));
	const app = await _electron.launch({
		executablePath: require('electron'),
		args: [root, '--userData', userData],
		env: { ...process.env, ...env },
	});
	const page = await app.firstWindow();
	page.setDefaultTimeout(8000);
	const errors = [];
	page.on('pageerror', error => errors.push(String(error)));
	await page.waitForFunction(() => window.Blockbench?.setup_successful === true || window.ErrorLog?.length, null, { timeout: 30000 });
	const failure = await page.evaluate(() => window.Blockbench?.setup_successful ? null : JSON.stringify(window.ErrorLog));
	if (failure) {
		await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
		throw new Error('The editor did not start: ' + failure);
	}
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
