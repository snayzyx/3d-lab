/** The versions of Minecraft that the launchers of this computer have downloaded, ready to start from there. Nothing is written in their folders. */
import { app, fs, PathModule, zlib } from '../../native_apis';
import { places } from './games.ts';

export interface Runtime {
	version: string
	/** The number worlds of this version carry */
	data: number
	jar: string
	libraries: string[]
	assets: string
	index: string
	java: string
	/** Switches this version asks of Java */
	switches: string[]
	/** What Fabric needs on top, when a launcher has it for this version */
	fabric: string[] | null
}
interface Java { file: string, major: number }

const { join } = PathModule;
/** The Minecraft that 3D-Lab fetched for itself (electron/ai/minecraft.js) */
export const portableFolder = () => join(app.getPath('userData'), 'minecraft_portable');
/** Where launchers keep what they downloaded, laid out like ours */
export const launcherFolders = () => [join(places.appdata, 'ModrinthApp', 'meta'), join(places.appdata, '.minecraft'), join(places.appdata, 'PrismLauncher')];
const list = (folder: string): string[] => { try { return fs.readdirSync(folder); } catch { return []; } };
const readJson = (file: string): any => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const exists = (file: string) => fs.existsSync(file);

/** One file out of a jar, reading only its ends */
function fromJar(jar: string, wanted: string): string | null {
	let file: number;
	try { file = fs.openSync(jar, 'r'); } catch { return null; }
	try {
		const read = (at: number, length: number) => { const part = Buffer.alloc(length); fs.readSync(file, part, 0, length, at); return part; };
		const { size } = fs.fstatSync(file), tail = read(Math.max(0, size - 65557), Math.min(size, 65557)), end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
		if (end < 0) return null;
		const entries = read(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12));
		for (let at = 0; at + 46 <= entries.length && entries.readUInt32LE(at) == 0x02014b50;) {
			const name = entries.readUInt16LE(at + 28), next = at + 46 + name + entries.readUInt16LE(at + 30) + entries.readUInt16LE(at + 32);
			if (entries.toString('utf8', at + 46, at + 46 + name) == wanted) {
				const start = entries.readUInt32LE(at + 42), head = read(start, 30), data = read(start + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), entries.readUInt32LE(at + 20));
				return (entries.readUInt16LE(at + 10) ? zlib.inflateRawSync(data) : data).toString('utf8');
			}
			at = next;
		}
		return null;
	} catch { return null; } finally { fs.closeSync(file); }
}

function findJavas(): Java[] {
	const { appdata, local, programs } = places, homes: string[] = [];
	const inside = (folder: string) => { for (const name of list(folder)) homes.push(join(folder, name)); };
	inside(join(portableFolder(), 'java_versions'));
	inside(join(appdata, 'ModrinthApp', 'meta', 'java_versions'));
	inside(join(appdata, 'PrismLauncher', 'java'));
	for (const runtime of [join(appdata, '.minecraft', 'runtime'), join(`${programs} (x86)`, 'Minecraft Launcher', 'runtime'), join(local, 'Packages', 'Microsoft.4297127D64EC6_8wekyb3d8bbwe', 'LocalCache', 'Local', 'runtime')]) {
		for (const name of list(runtime)) for (const system of list(join(runtime, name))) homes.push(join(runtime, name, system, name));
	}
	for (const maker of ['Eclipse Adoptium', 'Java', 'Zulu', 'Microsoft']) inside(join(programs, maker));
	return homes.flatMap(home => {
		const file = join(home, 'bin', 'javaw.exe');
		let release = '';
		try { release = fs.readFileSync(join(home, 'release'), 'utf8'); } catch {}
		const major = Number(release.match(/JAVA_VERSION="(\d+)/)?.[1]);
		return major && exists(file) ? [{ file, major }] : [];
	});
}

/** Whether a part of the game is for this kind of computer */
const isForHere = (library: any): boolean => {
	let allowed = !library.rules;
	for (const { action, os } of library.rules ?? []) if (!os || os.name == 'windows') allowed = action == 'allow';
	return allowed && !/:natives-(?!windows$)/.test(library.name);
};
/** The game without its mod loader: these start it another way, or are for it alone */
const LOADERS = /^(net\.fabricmc|net\.neoforged|net\.minecraftforge|cpw\.mods|org\.spongepowered|org\.quiltmc)/;
function pathOf(name: string): string {
	const [group, id, version, kind] = name.split(':');
	return join(...group.split('.'), id, version, `${id}-${version}${kind ? '-' + kind : ''}.jar`);
}
function make(json: any, jar: string, root: { libraries: string, assets: string }, javas: Java[], more: any[] = []): Runtime | null {
	const own = JSON.parse(fromJar(jar, 'version.json') ?? 'null'), index = json?.assetIndex?.id;
	if (!own?.stable || !index || !exists(join(root.assets, 'indexes', `${index}.json`))) return null;
	const least = own.java_version ?? json.javaVersion?.majorVersion ?? json.compatibleJavaMajors?.[0];
	const [java] = javas.filter(({ major }) => major >= least).sort((a, b) => a.major - b.major);
	if (!java) return null;
	const files = (list: any[]) => [...new Set<string>(list.map(library => join(root.libraries, pathOf(library.name))))];
	const libraries = files([...json.libraries, ...more].filter(library => isForHere(library) && !LOADERS.test(library.name)));
	if (!libraries.length || !libraries.every(exists)) return null;
	const switches = (json.arguments?.jvm ?? []).filter((value: any) => typeof value == 'string' && value.startsWith('-XX:'));
	const loader = files(json.libraries.filter(({ name }: any) => name.startsWith('net.fabricmc:'))), fabric = loader.some(file => /fabric-loader-[^\\/]+$/.test(file)) && loader.every(exists) ? loader : null;
	return { version: own.id, data: own.world_version, jar, libraries, assets: root.assets, index, java: java.file, switches, fabric };
}

/** The newest first, each version once */
export function findRuntimes(): Runtime[] {
	const { appdata } = places, javas = findJavas(), found = new Map<string, Runtime>();
	const add = (runtime: Runtime | null) => { if (runtime && (!found.has(runtime.version) || runtime.fabric)) found.set(runtime.version, runtime); };
	for (const folder of [join(appdata, 'ModrinthApp', 'meta'), join(appdata, '.minecraft'), portableFolder()]) {
		const root = { libraries: join(folder, 'libraries'), assets: join(folder, 'assets') };
		for (const id of list(join(folder, 'versions'))) add(make(readJson(join(folder, 'versions', id, `${id}.json`)), join(folder, 'versions', id, `${id}.jar`), root, javas));
	}
	for (const launcher of ['PrismLauncher', 'MultiMC']) {
		const folder = join(appdata, launcher), root = { libraries: join(folder, 'libraries'), assets: join(folder, 'assets') };
		for (const name of list(join(folder, 'meta', 'net.minecraft'))) {
			const json = readJson(join(folder, 'meta', 'net.minecraft', name));
			if (!json?.libraries) continue;
			const native = json.requires?.find((part: any) => part.uid.startsWith('org.lwjgl')), lwjgl = native && readJson(join(folder, 'meta', native.uid, `${native.equals ?? native.suggests}.json`));
			add(make(json, join(root.libraries, 'com', 'mojang', 'minecraft', json.version, `minecraft-${json.version}-client.jar`), root, javas, lwjgl?.libraries));
		}
	}
	return [...found.values()].sort((a, b) => b.data - a.data);
}
