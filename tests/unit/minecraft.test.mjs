/** 3D-Lab's own Minecraft: fetched from the official servers, checked, and only what a test world needs. */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { install, OFFICIAL } from '../../electron/ai/minecraft.js';
import { serveMinecraft } from '../fixtures/minecraft_server.mjs';

let server, root, folder;
beforeEach(async () => { server = await serveMinecraft(); root = fs.mkdtempSync(path.join(os.tmpdir(), '3d-lab-game-')); folder = path.join(root, 'jeu'); });
afterEach(async () => { await server.close(); fs.rmSync(root, { recursive: true, force: true }); });
const run = (more = {}) => install({ folder, sources: server.sources, fetch, pause: 1, ...more });
const all = (at = folder) => fs.readdirSync(at, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(at, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort();
const read = file => fs.readFileSync(path.join(folder, file), 'utf8');

test('the whole game is there, without sounds, other systems and other languages', async () => {
	const said = []; await run({ report: (done, total) => said.push([done, total]) });
	const files = all(); for (const file of ['versions/26.3-3dlab/26.3-3dlab.json', 'versions/26.3-3dlab/26.3-3dlab.jar', 'assets/indexes/34.json', 'java_versions/java-runtime-epsilon/bin/javaw.exe', 'java_versions/java-runtime-epsilon/release', 'libraries/org/joml/joml/1.10/joml-1.10.jar', 'libraries/org/lwjgl/lwjgl/3.4/lwjgl-3.4-natives-windows.jar', 'libraries/net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar', 'libraries/org/ow2/asm/asm/9.10/asm-9.10.jar']) assert.ok(files.includes(file), file);
	assert.deepEqual(files.filter(f => /linux|arm64|asm-9\.1\.jar|\.part$/.test(f)), []); assert.equal(files.filter(f => f.startsWith('assets/objects/')).length, 3);
	assert.deepEqual(Object.keys(JSON.parse(read('assets/indexes/34.json')).objects).sort(), ['minecraft/lang/fr_fr.json', 'minecraft/sounds.json', 'minecraft/textures/a.png']);
	const made = JSON.parse(read('versions/26.3-3dlab/26.3-3dlab.json')); assert.deepEqual(made.libraries.map(l => l.name).sort(), ['net.fabricmc:fabric-loader:0.20.1', 'net.fabricmc:sponge-mixin:0.17', 'org.joml:joml:1.10', 'org.lwjgl:lwjgl:3.4:natives-windows', 'org.ow2.asm:asm:9.10']); assert.equal(made.assetIndex.id, '34');
	const [done, total] = said.at(-1); assert.equal(done, total); assert.ok(total > 0); assert.ok(said.every(([a], i) => !i || a >= said[i - 1][0]), 'never goes back');
});
test('a file that arrives wrong is asked for again, and refused if it stays wrong', async () => {
	server.broken.set('/client.jar', 'cut'); await assert.rejects(run(), /client\.jar/); assert.ok(server.asked.filter(u => u == '/client.jar').length > 1);
	assert.ok(!all().some(f => /26\.3-3dlab\.(jar|json)$|\.part$/.test(f)), 'nothing that looks finished');
	const before = server.asked.length; server.broken.clear(); await run(); assert.ok(all().includes('versions/26.3-3dlab/26.3-3dlab.json'));
	assert.ok(!server.asked.slice(before).includes('/java/javaw'), 'goes on where it stopped');
});
test('what a launcher already has is copied, if it is right', async () => {
	const seed = path.join(root, 'meta'), put = (file, text) => { fs.mkdirSync(path.dirname(path.join(seed, file)), { recursive: true }); fs.writeFileSync(path.join(seed, file), text); };
	put('libraries/org/joml/joml/1.10/joml-1.10.jar', 'jar org.joml:joml:1.10'); put('libraries/org/lwjgl/lwjgl/3.4/lwjgl-3.4-natives-windows.jar', 'something else'); const before = all(seed);
	await run({ seeds: [seed] }); assert.ok(!server.asked.some(u => /joml/.test(u))); assert.ok(server.asked.some(u => /natives-windows\.jar/.test(u))); assert.equal(read('libraries/org/lwjgl/lwjgl/3.4/lwjgl-3.4-natives-windows.jar'), 'jar org.lwjgl:lwjgl:3.4:natives-windows'); assert.deepEqual(all(seed), before);
});
test('it can be stopped, and a server that says nothing more does not hold it forever', async () => {
	server.broken.set('/client.jar', 'hang'); const control = new AbortController(), going = run({ signal: control.signal }); setTimeout(() => control.abort(), 200); await assert.rejects(going, { name: 'AbortError' }); assert.ok(!all().some(f => /\.part$/.test(f)));
	await assert.rejects(run({ patience: 80 }), /client\.jar/);
});
test('names that lead out of the folder are refused', async () => {
	const manifest = JSON.parse(server.files.get('/manifest.json')); manifest.files['../../../mechant.exe'] = manifest.files['bin/javaw.exe'];
	const { createHash } = await import('node:crypto'), text = Buffer.from(JSON.stringify(manifest)), java = JSON.parse(server.files.get('/java.json')); server.files.set('/manifest.json', text); java['windows-x64']['java-runtime-epsilon'][0].manifest.sha1 = createHash('sha1').update(text).digest('hex'); server.files.set('/java.json', Buffer.from(JSON.stringify(java)));
	await assert.rejects(run(), /mechant/); assert.ok(!fs.existsSync(path.join(root, 'mechant.exe')));
});
test('the real addresses are those of Mojang and Fabric', () => { for (const url of Object.values(OFFICIAL)) assert.match(url, /^https:\/\/([a-z-]+\.)*(mojang\.com|minecraft\.net|fabricmc\.net)\//); });
