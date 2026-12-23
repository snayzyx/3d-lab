/** Writes the open item, block or interface into the pack "3D-Lab" of a game, and says how to get it there. */
import { fs, PathModule } from '../../native_apis';
import { checkNames, commandFor, writePack } from '../interface/pack.ts';
import { isInterface } from '../interface/project.ts';
import { FREE_TURNS, makeFixed, shownCubes, type Fixed } from './fixed.ts';
import { enablePack, knows, PACK, type Game } from './games.ts';

export const SPACE = '3dlab';
/** The item that carries the model in games that cannot give one to any item */
const CARRIER = 'paper';

export interface SendOptions {
	name: string
	/** The item of the game that takes the look */
	item: string
	/** The name shown in the game */
	label?: string
	enable?: boolean
}
export interface Sent {
	folder: string
	give: string | null
	/** Puts it down in the world */
	place: string | null
	/** For a window */
	gui: string | null
	enabled: boolean
	warning: string | null
	/** For a model that is not an item by itself */
	fixed?: Fixed
	/** Where its pictures are in the pack, by the names its model has for them */
	textures: Record<string, string>
}

export function writeFiles(root: string, files: [string, string | Buffer][]) {
	for (const [file, content] of files) {
		const place = PathModule.join(root, ...file.split('/'));
		fs.mkdirSync(PathModule.dirname(place), { recursive: true });
		fs.writeFileSync(place, content);
	}
}
const toJson = (value: object) => JSON.stringify(value, null, '\t') + '\n';
const readJson = (file: string): any => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/** The model with its pictures, under names of our own */
function modelFiles(name: string, fixed?: Fixed): [string, string | Buffer][] {
	const model = fixed?.model ?? (Codecs as any).java_block.compile({ raw: true, prevent_dialog: true, comment: false, groups: false });
	const files: [string, string | Buffer][] = [], paths = new Map<any, string>(), used = Object.entries(model.textures ?? {}).filter(([key]) => key != 'particle');
	for (const [key, value] of used as [string, any][]) {
		const texture = fixed?.textures.get(key) ?? Texture.all.find(t => t.id == key) as Texture, path = `${SPACE}:item/${name}${used.length > 1 ? '_' + paths.size : ''}`;
		const file = `assets/${SPACE}/textures/${path.split(':')[1]}.png`;
		paths.set(texture, path);
		model.textures[key] = typeof value == 'object' ? { ...value, sprite: path } : path;
		files.push([file, Buffer.from(texture.canvas.toDataURL('image/png').split(',')[1], 'base64')]);
		if (texture.frameCount > 1) files.push([file + '.mcmeta', toJson(texture.getMCMetaContent())]);
	}
	const [first] = paths.values();
	if (first) model.textures.particle = paths.get(Texture.all.find(t => t.particle)) ?? first;
	delete model.overrides;
	files.push([`assets/${SPACE}/models/item/${name}.json`, toJson(model)]);
	return files;
}

/** Before 1.21.2 a number on one item of the game picks the model. Returns that number. */
function register(root: string, name: string): number {
	const file = PathModule.join(root, 'assets', 'minecraft', 'models', 'item', `${CARRIER}.json`), model = `${SPACE}:item/${name}`;
	const overrides = (readJson(file)?.overrides ?? []) as { predicate: { custom_model_data: number }, model: string }[];
	const known = overrides.find(entry => entry.model == model)?.predicate.custom_model_data;
	if (known) return known;
	const number = Math.max(0, ...overrides.map(entry => entry.predicate.custom_model_data)) + 1;
	overrides.push({ predicate: { custom_model_data: number }, model });
	fs.mkdirSync(PathModule.dirname(file), { recursive: true });
	fs.writeFileSync(file, toJson({ parent: 'minecraft:item/generated', textures: { layer0: `minecraft:item/${CARRIER}` }, overrides }));
	return number;
}

function findWarning(game: Game, fixed?: Fixed): string | null {
	if (fixed) return (Mesh.all as any[]).some(mesh => mesh.visibility !== false) ? 'Le jeu ne connaît que les cubes : les maillages de ce modèle n\'y sont pas.' : null;
	const turned = (Cube.all as Cube[]).filter(cube => cube.export !== false).map(cube => cube.rotation.filter(angle => angle));
	const needs = turned.some(angles => angles.length > 1 || angles.some(angle => Math.abs(angle) > 45)) ? '1.21.11' : turned.some(angles => angles.some(angle => angle % 22.5)) ? '1.21.6' : null;
	return needs && !knows(game, needs) ? `Des cubes ont des rotations que Minecraft ne connaît que depuis la ${needs}. En ${game.version}, le modèle risque de ne pas s'afficher.` : null;
}

function commands(game: Game, name: string, item: string, label: string | undefined, has: { model: boolean, tooltip: boolean }, number: number | null, fixed?: Fixed): Pick<Sent, 'give' | 'place'> {
	const id = `${SPACE}:${name}`, full = (text: string) => text.includes(':') ? text : 'minecraft:' + text;
	if (number !== null) return knows(game, '1.20.5') ? {
		give: `/give @s ${CARRIER}[custom_model_data=${number}]`,
		place: `/summon item_display ~ ~0.5 ~ {item:{id:"minecraft:${CARRIER}",count:1,components:{"minecraft:custom_model_data":${number}}}}`,
	} : {
		give: `/give @s ${CARRIER}{CustomModelData:${number}}`,
		place: `/summon item_display ~ ~0.5 ~ {item:{id:"minecraft:${CARRIER}",Count:1b,tag:{CustomModelData:${number}}}}`,
	};
	const text = label && JSON.stringify(label), parts = [
		has.model && `item_model="${id}"`,
		has.model && text && `item_name=${knows(game, '1.21.5') ? text : `'${text.replace(/[\\']/g, '\\$&')}'`}`,
		has.tooltip && `tooltip_style="${id}"`,
	].filter(Boolean);
	return {
		give: parts.length ? `/give @s ${item}[${parts.join(',')}]` : null,
		place: has.model ? `/summon item_display ~ ~${fixed?.lift ?? 0.5} ~ {item:{id:"${full(item)}",count:1,components:{"minecraft:item_model":"${id}"}}${fixed ? `,view_range:4f,transformation:{left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f],translation:[0f,0f,0f],scale:[${Array(3).fill(fixed.scale + 'f')}]}` : ''}}` : null,
	};
}

export const rootOf = (game: Game) => PathModule.join(game.folder, 'resourcepacks', PACK);
const modelFile = (root: string, name: string) => PathModule.join(root, 'assets', SPACE, 'models', 'item', `${name}.json`);
const tooltipFile = (root: string, name: string) => PathModule.join(root, 'assets', SPACE, 'textures', 'gui', 'sprites', 'tooltip', `${name}_background.png`);
const windowFile = (root: string, name: string) => PathModule.join(root, 'assets', SPACE, 'textures', 'gui', 'container', `${name}.png`);
/** Whether something of this kind already has this name in the pack */
export const isTaken = (game: Game, name: string) => (isInterface() ? [tooltipFile, windowFile] : [modelFile]).some(file => fs.existsSync(file(rootOf(game), name)));

export const canSend = () => !!Project && (isInterface() ? Texture.all.length > 0 : (Cube.all as Cube[]).length > 0 && (Format.id == 'java_block' || shownCubes().some(cube => Object.values(cube.faces).some(face => face.texture))));

export function send(game: Game, { name, item, label, enable = false }: SendOptions): Sent {
	const root = rootOf(game), flat = isInterface(), wrong = checkNames({ space: SPACE, name, item });
	if (wrong) throw new Error(wrong);
	if (!canSend()) throw new Error('Ce projet est vide.');
	const free = !flat && Format.id != 'java_block';
	if (free && !knows(game, FREE_TURNS)) throw new Error(`Ce type de modèle demande Minecraft ${FREE_TURNS} ou plus récent, et ce jeu est en ${game.version}.`);
	const styled = knows(game, '1.21.2');
	if (flat && !styled) throw new Error(`Les tooltips et les GUI demandent Minecraft 1.21.2 ou plus récent, et ce jeu est en ${game.version}.`);
	const fixed = free ? makeFixed() : undefined, files = flat ? [] : modelFiles(name, fixed), textures = fixed?.model.textures ?? {};
	if (!flat && styled) files.push([`assets/${SPACE}/items/${name}.json`, toJson({ model: { type: 'minecraft:model', model: `${SPACE}:item/${name}` } })]);
	if (!fs.existsSync(PathModule.join(root, 'pack.mcmeta'))) files.unshift(['pack.mcmeta', toJson({ pack: { description: 'Essais de 3D-Lab', pack_format: 15, supported_formats: { min_inclusive: 15, max_inclusive: 999 }, min_format: 15, max_format: 999 } })]);
	writeFiles(root, files);
	const window = flat ? writePack(root, { space: SPACE, name, item }).gui_command : null;
	const has = { model: fs.existsSync(modelFile(root, name)), tooltip: styled && fs.existsSync(tooltipFile(root, name)) };
	const { give, place } = commands(game, name, item, label, has, styled ? null : register(root, name), fixed);
	return { folder: root, give, place: flat ? null : place, gui: window, enabled: enable && enablePack(game), warning: flat ? null : findWarning(game, fixed), fixed, textures };
}
