// 3D-Lab: fetches a Minecraft of its own for the test world, with Java and Fabric, from the servers of Mojang and Fabric.
// It lies in a folder laid out like the one of a launcher. Sounds and other languages stay away: they are most of its size.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The version the mod of 3D-Lab was tried with. The address of the game holds the hash of what it leads to. */
export const VERSION = '26.3';
const ID = `${VERSION}-3dlab`;
export const OFFICIAL = {
	game: 'https://piston-meta.mojang.com/v1/packages/8a56e718e635b6285e362744be29149f3402cc6c/26.3.json',
	fabric: 'https://meta.fabricmc.net/v2/versions/loader/26.3/0.20.1/profile/json',
	java: 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json',
	assets: 'https://resources.download.minecraft.net/',
};
const LANGUAGES = ['en_us', 'en_gb', 'fr_fr'];
const TRIES = 3, AT_ONCE = 12;

const sha1 = data => createHash('sha1').update(data).digest('hex');
const isNeeded = name => !name.endsWith('.ogg') && (!name.startsWith('minecraft/lang/') || LANGUAGES.some(language => name == `minecraft/lang/${language}.json`));
const isForHere = ({ name, rules }) => {
	let allowed = !rules;
	for (const { action, os } of rules ?? []) if (!os || os.name == 'windows') allowed = action == 'allow';
	return allowed && !/:natives-(?!windows$)/.test(name);
};
/** Path of a library, and what it is without its version */
function pathOf(name) {
	const [group, id, version, kind] = name.split(':'), end = kind ? '-' + kind : '';
	return { place: `${group.replaceAll('.', '/')}/${id}/${version}/${id}-${version}${end}.jar`, what: `${group}:${id}${end}` };
}

/**
 * Fetches what is missing, and resolves when the game can be started. Can be called again after a failure: it goes on from there.
 * @param {object} options
 * @param {string} options.folder Where it goes
 * @param {string[]} [options.seeds] Folders of launchers that may have some of the files already. Only read.
 * @param {(done: number, total: number) => void} [options.report] In bytes
 * @param {number} [options.patience] How long a server may say nothing, in ms
 */
export async function install({ folder, seeds = [], sources = OFFICIAL, fetch, report = () => {}, signal, patience = 30000, pause = 1500 }) {
	const stop = new AbortController(), abort = () => stop.abort(signal.reason);
	if (signal?.aborted) abort();
	signal?.addEventListener('abort', abort);
	let done = 0, total = 0, told = 0;
	const tell = () => { told = Math.max(told, Math.min(done, total)); report(told, total); };

	/** Reads an address in full. `heard` gets the size of each part. */
	async function read(url, heard = () => {}) {
		let timer;
		const quiet = new AbortController(), wait = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(new Error('the server does not answer')), patience); };
		wait();
		try {
			const response = await fetch(url, { signal: AbortSignal.any([stop.signal, quiet.signal]) });
			if (!response.ok) throw new Error(`the server answered ${response.status}`);
			const parts = [];
			for await (const part of response.body) { wait(); parts.push(part); heard(part.length); }
			return Buffer.concat(parts);
		} catch (error) {
			throw quiet.signal.aborted ? quiet.signal.reason : error;
		} finally { clearTimeout(timer); }
	}
	async function get(url, sum, heard) {
		for (let tries = 1; ; tries++) {
			let got = 0;
			try {
				const data = await read(url, size => { got += size; heard?.(size); });
				if (sum && sha1(data) != sum) throw new Error('it did not arrive whole');
				return data;
			} catch (error) {
				heard?.(-got);
				if (stop.signal.aborted) throw stop.signal.reason;
				if (tries >= TRIES) throw new Error(`${url}: ${error.cause?.message ?? error.message}`, { cause: error });
				await new Promise(resolve => setTimeout(resolve, pause * tries));
			}
		}
	}
	const json = async (url, sum) => JSON.parse((await get(url, sum)).toString('utf8'));
	const inside = place => {
		const file = path.resolve(folder, place);
		if (!file.startsWith(path.resolve(folder) + path.sep)) throw new Error(`A file wants to go outside the folder of the game: ${place}`);
		return file;
	};
	async function write(place, data) {
		const file = inside(place), part = `${file}.part`;
		await fs.promises.mkdir(path.dirname(file), { recursive: true });
		try {
			await fs.promises.writeFile(part, data);
			// An antivirus may still be looking at it
			for (let tries = 0; ; tries++) try { await fs.promises.rename(part, file); break; } catch (error) { if (tries > 9) throw error; await new Promise(resolve => setTimeout(resolve, 100)); }
		} finally { await fs.promises.rm(part, { force: true }); }
	}
	const isRight = async (file, sum) => { try { const data = await fs.promises.readFile(file); return sha1(data) == sum ? data : null; } catch { return null; } };

	try {
		const [game, fabric, javas] = await Promise.all([json(sources.game, sources.game.match(/\/([0-9a-f]{40})\//)?.[1]), json(sources.fabric), json(sources.java)]);
		const component = game.javaVersion.component, runtime = javas['windows-x64'][component][0].manifest;
		const [index, manifest] = await Promise.all([json(game.assetIndex.url, game.assetIndex.sha1), json(runtime.url, runtime.sha1)]);

		/** @type {{place: string, url: string, sum: string, size: number}[]} */
		const wanted = [];
		const libraries = new Map();
		for (const library of game.libraries.filter(isForHere)) {
			const { place, what } = pathOf(library.name), { url, sha1: sum, size } = library.downloads.artifact;
			libraries.set(what, { name: library.name, file: { place: `libraries/${place}`, url, sum, size } });
		}
		// Two versions of one library would stop Fabric: its own counts
		for (const { name, url, sha1: sum, size } of fabric.libraries) {
			const { place, what } = pathOf(name), from = url + place;
			libraries.set(what, { name, file: { place: `libraries/${place}`, url: from, sum: sum ?? (await get(`${from}.sha1`)).toString('utf8').trim().slice(0, 40), size: size ?? 0 } });
		}
		for (const { file } of libraries.values()) wanted.push(file);
		const { client } = game.downloads, objects = Object.fromEntries(Object.entries(index.objects).filter(([name]) => isNeeded(name)));
		wanted.push({ place: `versions/${ID}/${ID}.jar`, url: client.url, sum: client.sha1, size: client.size });
		for (const [hash, size] of new Map(Object.values(objects).map(({ hash, size }) => [hash, size]))) {
			const place = `${hash.slice(0, 2)}/${hash}`;
			wanted.push({ place: `assets/objects/${place}`, url: sources.assets + place, sum: hash, size });
		}
		for (const [name, { type, downloads }] of Object.entries(manifest.files)) if (type == 'file') wanted.push({ place: `java_versions/${component}/${name}`, url: downloads.raw.url, sum: downloads.raw.sha1, size: downloads.raw.size });
		for (const { place } of wanted) inside(place);

		total = wanted.reduce((sum, { size }) => sum + size, 0);
		tell();
		// The big ones first, so that the end does not wait for one of them
		const line = wanted.sort((a, b) => a.size - b.size);
		const work = async () => {
			for (let next; (next = line.pop());) {
				if (stop.signal.aborted) throw stop.signal.reason;
				const { place, url, sum, size } = next;
				if (!await isRight(inside(place), sum)) {
					let data = null;
					if (/^(libraries|assets)\//.test(place)) for (const seed of seeds) if ((data = await isRight(path.join(seed, place), sum))) break;
					if (data) done += size;
					else data = await get(url, sum, got => { if (size) done += got; tell(); });
					await write(place, data);
				} else done += size;
				tell();
			}
		};
		const results = await Promise.allSettled(Array.from({ length: AT_ONCE }, () => work().catch(error => { stop.abort(error); throw error; })));
		const failed = results.find(({ status }) => status == 'rejected');
		if (failed) throw signal?.aborted ? signal.reason : stop.signal.reason ?? failed.reason;

		await write(`assets/indexes/${game.assetIndex.id}.json`, JSON.stringify({ objects }));
		// Last: this is what makes it a version that can be started
		await write(`versions/${ID}/${ID}.json`, JSON.stringify({ id: ID, assetIndex: { id: game.assetIndex.id }, javaVersion: game.javaVersion, arguments: { jvm: game.arguments.jvm.filter(value => typeof value == 'string') }, libraries: [...libraries.values()].map(({ name }) => ({ name })) }));
	} finally { signal?.removeEventListener('abort', abort); }
}
