// Compiles the mod into assets/3d-lab-mod.jar: node mod/build.mjs. Needs a JDK 25 and the launchers' files of Minecraft 26.1 or newer with Fabric.
// It is compiled against every such version found here, and all of them have to give the same classes: one jar fits all.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
const here = import.meta.dirname, meta = path.join(process.env.APPDATA, 'ModrinthApp', 'meta');
const adoptium = 'C:/Program Files/Eclipse Adoptium', jdk = process.env.JDK ?? path.join(adoptium, fs.readdirSync(adoptium).find(name => /^jdk-25/.test(name)));
const walk = folder => fs.readdirSync(folder, { withFileTypes: true, recursive: true }).filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name)).sort();
const jarOf = name => { const [group, id, version, kind] = name.split(':'); return path.join(meta, 'libraries', ...group.split('.'), id, version, `${id}-${version}${kind ? '-' + kind : ''}.jar`); };
const versions = fs.readdirSync(path.join(meta, 'versions')).filter(id => /^(2[6-9]|[3-9]\d)\./.test(id)).flatMap(id => {
	const base = path.join(meta, 'versions', id, id), json = fs.existsSync(base + '.json') && JSON.parse(fs.readFileSync(base + '.json', 'utf8'));
	return json && fs.existsSync(base + '.jar') && json.libraries.some(({ name }) => name.startsWith('net.fabricmc:fabric-loader')) ? [{ id, jars: [base + '.jar', ...json.libraries.map(({ name }) => jarOf(name)).filter(fs.existsSync)] }] : [];
});
if (!versions.length) throw new Error('No Minecraft 26.1 or newer with Fabric in ' + meta);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), '3d-lab-mod-'));
const all = await Promise.all(versions.map(async ({ id, jars }) => {
	const out = path.join(temp, id), args = path.join(temp, id + '.txt'), quote = text => `"${text.replaceAll('\\', '/')}"`;
	fs.writeFileSync(args, ['--release', '21', '-Xlint:-options', '-nowarn', '-proc:none', '-encoding', 'UTF-8', '-d', quote(out), '-cp', quote(jars.join(path.delimiter)), ...walk(path.join(here, 'src')).map(quote)].join('\n'));
	await promisify(execFile)(path.join(jdk, 'bin', 'javac.exe'), ['@' + args]).catch(error => { throw new Error(`${id}\n${error.stdout}${error.stderr}`); });
	return new Map(walk(out).map(file => [path.relative(out, file).replaceAll('\\', '/'), fs.readFileSync(file)]));
}));
const classes = all[0];
for (const [i, made] of all.entries()) {
	for (const name of new Set([...classes.keys(), ...made.keys()])) if (!classes.get(name)?.equals(made.get(name) ?? Buffer.alloc(0))) throw new Error(`${name} is not the same for ${versions[i].id}: look it up in Versions.java instead`);
	console.log('ok', versions[i].id);
}
fs.rmSync(temp, { recursive: true });
const files = [...walk(path.join(here, 'resources')).map(file => [path.basename(file), fs.readFileSync(file)]), ['LICENSE', fs.readFileSync(path.join(here, '..', 'LICENSE.MD'))], ...classes], bodies = [], entries = [];
let at = 0;
for (const [name, data] of files) {
	const id = Buffer.from(name), packed = zlib.deflateRawSync(data, { level: 9 }), shared = Buffer.alloc(26);
	shared.writeUInt16LE(20, 0); shared.writeUInt16LE(8, 4); shared.writeUInt16LE(0x21, 8); shared.writeUInt32LE(zlib.crc32(data), 10); shared.writeUInt32LE(packed.length, 14); shared.writeUInt32LE(data.length, 18); shared.writeUInt16LE(id.length, 22);
	bodies.push(Buffer.from('PK\x03\x04'), shared, id, packed);
	const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
	entries.push(Buffer.from('PK\x01\x02\x14\x00'), shared, tail, id);
	at += 30 + id.length + packed.length;
}
const list = Buffer.concat(entries), end = Buffer.alloc(22); end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
const jar = path.join(here, '..', 'assets', '3d-lab-mod.jar'); fs.writeFileSync(jar, Buffer.concat([...bodies, list, end])); console.log(jar, fs.statSync(jar).size, 'bytes');
