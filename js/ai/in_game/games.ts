/** The Minecraft installations of this computer: where they are, and which version they run. */
import { app, fs, PathModule } from '../../native_apis';

export interface Game {
	name: string
	/** The one that holds `resourcepacks` and `options.txt` */
	folder: string
	/** Null when nothing tells */
	version: string | null
}
/** Where the launchers keep theirs. Tests point this elsewhere. */
export const places: { appdata: string, home: string, local: string, programs: string, java?: string[] } = { appdata: app.getPath('appData'), home: app.getPath('home'), local: PathModule.join(app.getPath('home'), 'AppData', 'Local'), programs: 'C:\\Program Files' };

export const PACK = '3D-Lab';
/** First version of each number in options.txt */
const DATA_VERSIONS: [number, string][] = [[3463, '1.20'], [3465, '1.20.1'], [3578, '1.20.2'], [3698, '1.20.3'], [3700, '1.20.4'], [3837, '1.20.5'], [3839, '1.20.6'], [3953, '1.21'], [3955, '1.21.1'], [4080, '1.21.2'], [4082, '1.21.3'], [4189, '1.21.4'], [4325, '1.21.5'], [4435, '1.21.6'], [4438, '1.21.7'], [4440, '1.21.8'], [4554, '1.21.9'], [4556, '1.21.10'], [4671, '1.21.11'], [4790, '26.1.2'], [5023, '26.3']];

const read = (...file: string[]): string => {
	try { return fs.readFileSync(PathModule.join(...file), 'utf8'); } catch { return ''; }
};
const list = (folder: string): string[] => {
	try { return fs.readdirSync(folder, { withFileTypes: true }).filter(entry => entry.isDirectory() || entry.isSymbolicLink()).map(entry => entry.name); } catch { return []; }
};
const exists = (...file: string[]) => fs.existsSync(PathModule.join(...file));

function versionOf(folder: string, instance: string): string | null {
	try {
		const found = JSON.parse(read(instance, 'mmc-pack.json')).components.find((part: any) => part.uid == 'net.minecraft')?.version;
		if (found) return found;
	} catch {}
	const [, logged] = read(folder, 'logs', 'latest.log').slice(0, 20000).match(/Loading Minecraft (\d+(?:\.\d+)+)/) ?? [];
	if (logged) return logged;
	const data = Number(read(folder, 'options.txt').match(/^version:(\d+)/m)?.[1]);
	return DATA_VERSIONS.filter(([first]) => first <= data).at(-1)?.[1] ?? null;
}
function lastPlayed(folder: string): number {
	return Math.max(0, ...['options.txt', 'logs/latest.log'].map(file => { try { return fs.statSync(PathModule.join(folder, file)).mtimeMs; } catch { return 0; } }));
}
export const isGame = (folder: string) => exists(folder, 'options.txt') || exists(folder, 'resourcepacks');
export const gameAt = (folder: string, name = PathModule.basename(folder), instance = folder): Game => ({ name, folder, version: versionOf(folder, instance) });

/** The last played first */
export function findGames(): Game[] {
	const { appdata, home } = places, { join } = PathModule;
	const found: Game[] = [];
	const add = (name: string, folder: string, instance = folder) => { if (isGame(folder)) found.push(gameAt(folder, name, instance)); };
	add('Launcher officiel', join(appdata, '.minecraft'));
	for (const base of [join(appdata, 'ModrinthApp', 'profiles'), join(appdata, 'com.modrinth.theseus', 'profiles'), join(home, 'curseforge', 'minecraft', 'Instances')]) {
		for (const name of list(base)) add(name, join(base, name));
	}
	for (const launcher of ['PrismLauncher', 'MultiMC']) for (const name of list(join(appdata, launcher, 'instances'))) {
		const instance = join(appdata, launcher, 'instances', name);
		add(name, join(instance, exists(instance, 'minecraft') ? 'minecraft' : '.minecraft'), instance);
	}
	return found.map(game => ({ game, played: lastPlayed(game.folder) })).sort((a, b) => b.played - a.played).map(({ game }) => game);
}

/** Whether a game has what came with this version. One that says nothing is taken for a new one. */
export const knows = ({ version }: Game, first: string) => !version || !!VersionUtil.compare(version, '>=', first);

/** Adds the pack to the ones that are on. Everything else in the file stays as it is. Returns whether it is on. */
export function enablePack({ folder }: Game): boolean {
	const file = PathModule.join(folder, 'options.txt'), text = read(file), entry = `file/${PACK}`;
	if (!text) return false;
	const eol = text.includes('\r\n') ? '\r\n' : '\n', line = text.match(/^resourcePacks:(.*?)\r?$/m);
	let packs: unknown = ['vanilla'];
	if (line) try { packs = JSON.parse(line[1]); } catch { return false; }
	if (!Array.isArray(packs)) return false;
	if (packs.includes(entry)) return true;
	const now = `resourcePacks:${JSON.stringify([...packs, entry])}`;
	try {
		const { atime, mtime } = fs.statSync(file);
		fs.writeFileSync(file, line ? text.replace(line[0].replace(/\r$/, ''), () => now) : text.replace(/(\r?\n)?$/, () => eol + now + eol));
		fs.utimesSync(file, atime, mtime); // tells when the game was last played
	} catch { return false; }
	return true;
}
