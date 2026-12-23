/** Starts Minecraft by itself in a folder of 3D-Lab, straight into the test world. The launchers and their profiles are not touched. */
import { app, child_process, fs, PathModule } from '../../native_apis';
import { findGames, PACK, places, type Game } from './games.ts';
import type { Runtime } from './runtimes.ts';
import { isPlaying, WORLD } from './world.ts';

const { join, delimiter } = PathModule;
export const testGame = ({ version }: Runtime): Game => ({ name: 'Monde de test', folder: join(app.getPath('userData'), 'minecraft', version), version });

/** Keys, language and the like, as the user has them in the game they played last */
const KEPT = /^(key_|lang:|guiScale:|mouseSensitivity:|invertYMouse:|invertMouseY:|fov:|gamma:|mainHand:|toggle|soundCategory_|renderDistance:|maxFps:|enableVsync:)/;
export function writeOptions(folder: string, { data }: Runtime) {
	const file = join(folder, 'options.txt');
	if (fs.existsSync(file)) return;
	const kept = new Map<string, string>([['lang', 'fr_fr']]);
	for (const game of findGames()) {
		let text = '';
		try { text = fs.readFileSync(join(game.folder, 'options.txt'), 'utf8'); } catch {}
		if (!text) continue;
		for (const line of text.split(/\r?\n/)) if (KEPT.test(line)) kept.set(line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1));
		break;
	}
	const fixed = { version: data, onboardAccessibility: false, tutorialStep: 'none', skipMultiplayerWarning: true, joinedFirstServer: true, pauseOnLostFocus: false, narrator: 0, resourcePacks: JSON.stringify(['vanilla', `file/${PACK}`]) };
	fs.mkdirSync(folder, { recursive: true });
	fs.writeFileSync(file, [...Object.entries(fixed), ...kept].map(([key, value]) => `${key}:${value}`).join('\n') + '\n');
}

/** Alone in a world of one's own, the game asks for no account */
const PLAYER = { name: 'Joueur', uuid: '00000000000030008000000000000003' };
const running = new Map<string, import('node:child_process').ChildProcess>();
export const isOpen = (folder: string) => running.has(folder) || isPlaying(folder);

/** `modded`: started by Fabric, with what is in the folder `mods` */
export function commandLine(runtime: Runtime, folder: string, modded: boolean): [string, string[]] {
	const natives = join(folder, 'natives');
	return [runtime.java, [
		'-Xmx2G', ...runtime.switches,
		'--enable-native-access=ALL-UNNAMED', '--add-exports', 'java.base/jdk.internal.misc=ALL-UNNAMED',
		`-Djava.library.path=${natives}`, `-Djna.tmpdir=${natives}`, `-Dorg.lwjgl.system.SharedLibraryExtractPath=${natives}`, `-Dio.netty.native.workdir=${natives}`,
		'-Dminecraft.launcher.brand=3D-Lab', '-Dminecraft.launcher.version=1',
		'-cp', [...runtime.libraries, ...(modded ? runtime.fabric : []), runtime.jar].join(delimiter), modded ? 'net.fabricmc.loader.impl.launch.knot.KnotClient' : 'net.minecraft.client.main.Main',
		'--username', PLAYER.name, '--uuid', PLAYER.uuid, '--accessToken', '0', '--version', runtime.version, '--versionType', '3D-Lab',
		'--gameDir', folder, '--assetsDir', runtime.assets, '--assetIndex', runtime.index, '--width', '1280', '--height', '720', '--quickPlaySingleplayer', WORLD,
	]];
}
/** `failed` hears why it closed by itself, if it does */
export function launch(runtime: Runtime, folder: string, modded: boolean, failed: (log: string) => void) {
	const log = join(folder, 'lancement.log'), [file, args] = commandLine(runtime, folder, modded), [command, ...first] = places.java ?? [file];
	fs.mkdirSync(join(folder, 'natives'), { recursive: true });
	const out = fs.openSync(log, 'w');
	const child = child_process.spawn(command, [...first, ...args], { cwd: folder, detached: true, stdio: ['ignore', out, out] });
	fs.closeSync(out);
	child.unref();
	running.set(folder, child);
	const over = (bad: boolean) => {
		if (running.get(folder) == child) running.delete(folder);
		let text = '';
		if (bad) try { text = fs.readFileSync(log, 'utf8').slice(-3000); } catch {}
		if (bad) failed(text);
	};
	child.on('error', () => over(true));
	child.on('exit', code => over(!!code));
}
