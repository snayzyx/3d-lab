/** The world "3D-Lab": flat, creative, always noon. Whoever enters gets the thing to try in their hand and in front of them. */
import { fs, PathModule } from '../../native_apis';
import { byte, float, int, Ints, long, toNbt } from './nbt.ts';
import type { Runtime } from './runtimes.ts';

export const WORLD = '3D-Lab';
const FLOOR = -60;
const has = (runtime: Runtime, version: string) => !!VersionUtil.compare(runtime.version, '>=', version);

function save(root: string, file: string, content: string | Buffer) {
	const place = PathModule.join(root, ...file.split('/'));
	fs.mkdirSync(PathModule.dirname(place), { recursive: true });
	fs.writeFileSync(place, content);
}

function makeLevel(root: string, runtime: Runtime) {
	const { data, version } = runtime, stamp = int(data);
	const generation = {
		seed: long(0), generate_structures: byte(0), generate_features: byte(0), bonus_chest: byte(0),
		dimensions: {
			'minecraft:overworld': { type: 'minecraft:overworld', generator: { type: 'minecraft:flat', settings: { features: byte(0), lakes: byte(0), biome: 'minecraft:plains', structure_overrides: [] as string[], layers: [['bedrock', 1], ['dirt', 2], ['grass_block', 1]].map(([block, height]) => ({ block: `minecraft:${block}`, height: int(height as number) })) } } },
			'minecraft:the_nether': { type: 'minecraft:the_nether', generator: { type: 'minecraft:noise', settings: 'minecraft:nether', biome_source: { type: 'minecraft:multi_noise', preset: 'minecraft:nether' } } },
			'minecraft:the_end': { type: 'minecraft:the_end', generator: { type: 'minecraft:noise', settings: 'minecraft:end', biome_source: { type: 'minecraft:the_end' } } },
		},
	};
	const parted = has(runtime, '26.1'), now = Date.now();
	const level = {
		DataVersion: stamp, version: int(19133), Version: { Id: stamp, Name: version, Series: 'main', Snapshot: byte(0) }, LevelName: WORLD, LastPlayed: long(now),
		GameType: int(1), allowCommands: byte(1), initialized: byte(1), WasModded: byte(0), Time: long(0), DataPacks: { Enabled: ['vanilla', 'file/3dlab'], Disabled: [] as string[] },
		spawn: { dimension: 'minecraft:overworld', pos: new Ints([0, FLOOR, 0]), yaw: float(0), pitch: float(0) },
		...(parted ? { difficulty_settings: { difficulty: 'peaceful', hardcore: byte(0), locked: byte(0) } } : {
			SpawnX: int(0), SpawnY: int(FLOOR), SpawnZ: int(0), SpawnAngle: float(0), DayTime: long(6000), Difficulty: byte(0), DifficultyLocked: byte(0), hardcore: byte(0),
			raining: byte(0), thundering: byte(0), WorldGenSettings: generation, GameRules: {},
		}),
	};
	save(root, 'level.dat', toNbt({ Data: level }));
	if (parted) save(root, 'data/minecraft/world_gen_settings.dat', toNbt({ DataVersion: stamp, data: generation }));
}

export interface Scene {
	/** An item as commands write it: `stick[item_model="…"]` */
	hand: string | null
	/** Commands that put things in front of the player */
	front: string[]
	/** Said in the chat */
	hint: string
}
/** Changes what the world shows. Someone already in there gets it after /reload. Returns whether there is anything new. */
function writePack(root: string, runtime: Runtime, { hand, front, hint }: Scene, again: boolean): boolean {
	const pack = PathModule.join(root, 'datapacks', '3dlab'), mark = `lab_${Date.now().toString(36)}`, lines = (...list: string[]) => list.filter(Boolean).join('\n') + '\n';
	save(pack, 'pack.mcmeta', JSON.stringify({ pack: { description: '3D-Lab', pack_format: 15, supported_formats: { min_inclusive: 15, max_inclusive: 999 }, min_format: 15, max_format: 999 } }));
	const functions: Record<string, string> = {
		// A line the game does not know drops its whole file, so what changed its name has files of its own
		rules: lines('gamerule advance_time false', 'gamerule advance_weather false', 'gamerule spawn_mobs false', 'gamerule send_command_feedback false'),
		old_rules: lines('gamerule doDaylightCycle false', 'gamerule doWeatherCycle false', 'gamerule doMobSpawning false', 'gamerule sendCommandFeedback false'),
		tick: lines(`execute as @a[tag=!${mark}] run function 3dlab:show`),
		show: lines(`tag @s add ${mark}`, 'function 3dlab:clear', 'function 3dlab:front', 'function 3dlab:hand', `tellraw @s ${JSON.stringify({ text: hint, color: 'gold' })}`),
		clear: lines('kill @e[tag=3dlab]', `fill 0 ${FLOOR} 3 1 ${FLOOR + 1} 3 air`, 'time set noon', 'weather clear', 'gamemode creative @s', `tp @s 0.5 ${FLOOR} 0.5 0 ${front.some(line => line.startsWith('setblock')) ? 12 : 0}`, 'clear @s'),
		front: lines(...front),
		hand: lines(hand && `item replace entity @s hotbar.0 with ${hand}`),
	};
	const [folder, tags] = has(runtime, '1.21') ? ['function', 'tags/function'] : ['functions', 'tags/functions'];
	const seen = JSON.stringify([hand, front, hint]), file = PathModule.join(pack, 'scene.json');
	if (!again && fs.existsSync(file) && fs.readFileSync(file, 'utf8') == seen) return false;
	save(pack, 'scene.json', seen);
	for (const name in functions) save(pack, `data/3dlab/${folder}/${name}.mcfunction`, functions[name]);
	save(pack, `data/minecraft/${tags}/tick.json`, JSON.stringify({ values: ['3dlab:tick'] }));
	save(pack, `data/minecraft/${tags}/load.json`, JSON.stringify({ values: ['rules', 'old_rules'].map(id => ({ id: `3dlab:${id}`, required: false })) }));
	return true;
}

/** `again`: whoever enters next gets everything, even what they have seen */
export function writeWorld(folder: string, runtime: Runtime, scene: Scene, again: boolean): boolean {
	const root = PathModule.join(folder, 'saves', WORLD);
	if (!fs.existsSync(PathModule.join(root, 'level.dat'))) makeLevel(root, runtime);
	return writePack(root, runtime, scene, again);
}
/** The game keeps this file locked as long as someone is in the world */
export function isPlaying(folder: string): boolean {
	const file = PathModule.join(folder, 'saves', WORLD, 'session.lock');
	if (!fs.existsSync(file)) return false;
	try { fs.readFileSync(file); return false; } catch { return true; }
}
