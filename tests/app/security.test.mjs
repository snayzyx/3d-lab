/** The window may do everything on this computer, so nothing from outside may open in it, and links only lead to the browser. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { launchApp } from './harness.mjs';

let lab, page, server, site, folder;
before(async () => {
	server = http.createServer((_, response) => { response.writeHead(200, { 'content-type': 'text/html' }); response.end('<title>outside</title>'); });
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); site = `http://127.0.0.1:${server.address().port}/`;
	folder = await fs.mkdtemp(path.join(os.tmpdir(), '3d-lab-security-')); lab = await launchApp(); page = lab.page;
	// Nothing may really open while testing
	await lab.app.evaluate(({ shell }) => { globalThis.opened = []; shell.openExternal = async link => { globalThis.opened.push(link); }; });
});
after(async () => { await lab.close(); server.close(); await fs.rm(folder, { recursive: true, force: true }); });
const windows = () => lab.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(win => win.webContents.getURL()));
const settle = () => new Promise(resolve => setTimeout(resolve, 400));

test('a page from outside gets no window of the app: it goes to the browser', async () => {
	await page.evaluate(site => { window.open(site); window.open('file:///C:/Windows/win.ini'); window.open('//server/share/x.exe'); }, site); await settle();
	assert.equal((await windows()).length, 1);
	assert.deepEqual(await lab.app.evaluate(() => globalThis.opened), [site]);
});
test('the window does not leave the app', async () => {
	const [own] = await windows(); await page.evaluate(site => { window.onbeforeunload = null; location.href = site; }, site); await settle();
	assert.deepEqual(await windows(), [own]); assert.equal(await page.evaluate(() => !!window.Blockbench), true);
});
test('a link only opens web pages and mail, never a program or a shared folder', async () => {
	await lab.app.evaluate(() => { globalThis.opened.length = 0; });
	await page.evaluate(() => {
		for (const href of ['https://example.org/a', 'mailto:a@example.org', '//server/share/x.exe', 'file:///C:/Windows/System32/calc.exe', 'C:/Windows/System32/calc.exe', 'x.exe', 'ms-settings:about', 'javascript:void 0']) {
			const link = document.createElement('a'); link.setAttribute('href', href); document.body.append(link); link.click(); link.remove();
			Blockbench.openLink(href);
		}
	}); await settle();
	const opened = await lab.app.evaluate(() => globalThis.opened);
	assert.deepEqual(opened, ['https://example.org/a', 'https://example.org/a', 'mailto:a@example.org', 'mailto:a@example.org']);
});
/** Opens a model as if it came from someone else */
const open = (file, more) => page.evaluate(([file, more]) => { loadModelFile({ path: file, name: 'recu.bbmodel', content: JSON.stringify({ meta: { format_version: '4.10', model_format: 'free', box_uv: false }, name: 'recu', resolution: { width: 16, height: 16 }, elements: [], outliner: [], textures: [], ...more }) }); }, [file, more]);
test('a model does not decide where it is saved', async () => {
	const own = path.join(folder, 'recu.bbmodel'), other = path.join(folder, 'ailleurs.hta');
	await open(own, { editor_state: { save_path: other, export_path: other, selected_elements: [] } });
	assert.deepEqual(await page.evaluate(() => [Project.save_path, Project.export_path]), [own, '']);
	await page.evaluate(() => BarItems.save_project.trigger()); await settle();
	await fs.access(own); await assert.rejects(fs.access(other));
});
test('nothing in a model leads to another computer', async () => {
	const host = '\\\\127.0.0.1\\rien\\a.png';
	await open(path.join(folder, 'b.bbmodel'), { textures: [{ path: host, relative_path: host, name: 'a.png', id: '0', uuid: '11111111-1111-4111-8111-111111111111', source: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' }], reference_images: [{ name: 'r', source: host, position: [0, 0], size: [10, 10] }] });
	assert.deepEqual(await page.evaluate(() => [Texture.all.length, Texture.all[0].path, Project.reference_images[0].source]), [1, '', '']);
});
test('the window asks no other computer for files, whoever wants it', async () => {
	await lab.app.evaluate(({ session }) => { globalThis.refused = []; session.defaultSession.webRequest.onErrorOccurred({ urls: ['file://*/*'] }, ({ url, error }) => { globalThis.refused.push([url, error]); }); });
	await page.evaluate(() => { document.getElementById('theme_css').textContent += 'body{--x:0}#page_wrapper{background-image:url("//127.0.0.1/rien/theme.png")}'; new Image().src = '//127.0.0.1/rien/image.png'; });
	await page.waitForTimeout(1500); const refused = await lab.app.evaluate(() => globalThis.refused);
	assert.deepEqual(refused.map(([url, error]) => [url.split('/').at(-1), error]).sort(), [['image.png', 'net::ERR_BLOCKED_BY_CLIENT'], ['theme.png', 'net::ERR_BLOCKED_BY_CLIENT']]);
});
test('the text of a message cannot carry a trap', async () => {
	const html = await page.evaluate(() => {
		Blockbench.showMessageBox({ title: 'x', message: `<a href="//127.0.0.1/s/x.exe" style="position:fixed;inset:0">a</a><img src="//127.0.0.1/s/p.png"><form action="https://example.org"><button>ok</button></form> [page](https://example.org/) **gras**` });
		const made = Dialog.open.object.querySelector('.dialog_content').innerHTML; Dialog.open.close(); return made;
	});
	assert.doesNotMatch(html, /127\.0\.0\.1|position:|<form|example\.org"><button/); assert.match(html, /href="https:\/\/example\.org\/"/); assert.match(html, /<strong>gras<\/strong>/);
});
