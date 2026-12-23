/** A small stand-in for the servers of Mojang and Fabric: a whole game of a few files. */
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const sha1 = data => crypto.createHash('sha1').update(data).digest('hex');
/** A jar with one file, like the ends of a real one */
export function jar(name, text) {
	const packed = zlib.deflateRawSync(text), head = Buffer.alloc(30), entry = Buffer.alloc(46), end = Buffer.alloc(22), id = Buffer.from(name);
	head.writeUInt32LE(0x04034b50); head.writeUInt16LE(8, 8); head.writeUInt16LE(id.length, 26);
	entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt16LE(id.length, 28);
	const body = Buffer.concat([head, id, packed]), list = Buffer.concat([entry, id]);
	end.writeUInt32LE(0x06054b50); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(body.length, 16);
	return Buffer.concat([body, list, end]);
}
/** `asked` lists the paths that were asked for. `broken` answers instead of the file at a path: 'cut' (wrong content), 'gone' (404) or 'hang'. */
export async function serveMinecraft() {
	const files = new Map(), asked = [], broken = new Map();
	const server = http.createServer((request, response) => {
		asked.push(request.url);
		const data = files.get(request.url), how = broken.get(request.url);
		if (how == 'hang') return void response.writeHead(200).write('x');
		if (!data || how == 'gone') return void response.writeHead(404).end();
		response.end(how == 'cut' ? Buffer.alloc(data.length, 1) : data);
	});
	await new Promise(done => server.listen(0, '127.0.0.1', done));
	const at = `http://127.0.0.1:${server.address().port}`;
	const put = (path, data) => { data = Buffer.from(data); files.set(path, data); return { url: at + path, sha1: sha1(data), size: data.length }; };
	const lib = (name, rules) => { const [group, id, version, kind] = name.split(':'), path = `${group.replaceAll('.', '/')}/${id}/${version}/${id}-${version}${kind ? '-' + kind : ''}.jar`; return { name, ...(rules ? { rules } : {}), downloads: { artifact: { path, ...put('/lib/' + path, 'jar ' + name) } } }; };
	const only = name => [{ action: 'allow', os: { name } }];
	const objects = Object.fromEntries(['minecraft/lang/fr_fr.json', 'minecraft/lang/de_de.json', 'minecraft/sounds/music/calm.ogg', 'minecraft/textures/a.png', 'minecraft/sounds.json'].map(name => { const { sha1: hash, size } = put('/new', name); files.set(`/objects/${hash.slice(0, 2)}/${hash}`, Buffer.from(name)); return [name, { hash, size }]; }));
	const game = put('/game.json', JSON.stringify({
		id: '26.3', assetIndex: { id: '34', ...put('/34.json', JSON.stringify({ objects })) }, downloads: { client: put('/client.jar', jar('version.json', JSON.stringify({ id: '26.3', world_version: 5023, java_version: 25, stable: true }))) },
		javaVersion: { component: 'java-runtime-epsilon', majorVersion: 25 }, arguments: { jvm: ['-XX:StackShadowPages=32', '-cp', '${classpath}'] },
		libraries: [lib('org.joml:joml:1.10'), lib('org.lwjgl:lwjgl:3.4:natives-windows', only('windows')), lib('org.lwjgl:lwjgl:3.4:natives-windows-arm64', only('windows')), lib('org.lwjgl:lwjgl:3.4:natives-linux', only('linux')), lib('org.ow2.asm:asm:9.1')],
	}));
	const maven = name => { const [group, id, version] = name.split(':'), path = `/maven/${group.replaceAll('.', '/')}/${id}/${version}/${id}-${version}.jar`, { sha1: sum, size } = put(path, 'fabric ' + name); return { path, sum, size }; };
	const asm = maven('org.ow2.asm:asm:9.10'), mixin = maven('net.fabricmc:sponge-mixin:0.17'), loader = maven('net.fabricmc:fabric-loader:0.20.1'); put(loader.path + '.sha1', loader.sum);
	const fabric = put('/fabric.json', JSON.stringify({ id: 'fabric-loader-0.20.1-26.3', libraries: [{ name: 'org.ow2.asm:asm:9.10', url: at + '/maven/', sha1: asm.sum, size: asm.size }, { name: 'net.fabricmc:sponge-mixin:0.17', url: at + '/maven/', sha1: mixin.sum, size: mixin.size }, { name: 'net.fabricmc:fabric-loader:0.20.1', url: at + '/maven/' }] }));
	const file = (path, text) => ({ type: 'file', downloads: { raw: put('/java' + path, text) } });
	const java = put('/java.json', JSON.stringify({ 'windows-x64': { 'java-runtime-epsilon': [{ manifest: put('/manifest.json', JSON.stringify({ files: { bin: { type: 'directory' }, 'bin/javaw.exe': file('/javaw', 'java'), release: file('/release', 'JAVA_VERSION="25.0.5"\n') } })) }] } }));
	return { asked, broken, files, sources: { game: game.url, fabric: fabric.url, java: java.url, assets: at + '/objects/' }, close: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}
