/** Writes the pictures as a resource pack for Minecraft Java 1.21.2 and later. */
import { fs, PathModule } from '../../native_apis';
import { borders } from './render.js';
import { makeLayout } from './layouts.js';
import { findSheet, getInfo, isInterface } from './project.ts';

/** 1.21.2, the first version with `tooltip_style` */
const FIRST_FORMAT = 42;
/** Far enough ahead for versions to come: the layout of these files has not changed since */
const LAST_FORMAT = 999;

export interface PackOptions { space: string, name: string, item: string }
export interface PackResult { files: string[], command: string | null }

const plainBorder = (border: number | number[]) => {
	const [left, top, right, bottom] = borders(border);
	return left == top && top == right && right == bottom ? left : { left, top, right, bottom };
};
const png = (texture: Texture) => Buffer.from(texture.canvas.toDataURL('image/png').split(',')[1], 'base64');

export function commandFor({ space, name, item }: PackOptions): string {
	const id = item.includes(':') ? item : 'minecraft:' + item;
	return `/give @s ${id}[minecraft:tooltip_style="${space}:${name}"]`;
}
/** Which files a pack with these names would write, relative to its folder */
function plan({ space, name }: PackOptions): [string, () => string | Buffer][] {
	const { tooltip, gui } = getInfo(), files: [string, () => string | Buffer][] = [], textures = `assets/${space}/textures/gui`;
	const json = (value: object) => JSON.stringify(value, null, '\t') + '\n';
	if (tooltip) for (const part of ['background', 'frame'] as const) {
		const texture = findSheet(part);
		if (!texture) continue;
		const file = `${textures}/sprites/tooltip/${name}_${part}.png`, { border, stretch } = tooltip[part];
		files.push([file, () => png(texture)], [file + '.mcmeta', () => json({ gui: { scaling: { type: 'nine_slice', width: texture.canvas.width, height: texture.canvas.height, border: plainBorder(border), ...(stretch ? { stretch_inner: true } : {}) } } })]);
	}
	const texture = gui && findSheet('gui');
	if (texture) {
		const { size: [width, height], slots, title } = makeLayout(gui.layout, gui);
		const pick = (player: boolean) => slots.filter(slot => (slot.role == 'player') == player).map(({ x, y, size, role }) => ({ x, y, ...(player ? {} : { role }), ...(size == 18 ? {} : { size }) }));
		files.push([`${textures}/container/${name}.png`, () => png(texture)], [`assets/${space}/gui_layouts/${name}.json`, () => json({ texture: `${space}:textures/gui/container/${name}.png`, width, height, texture_size: texture.canvas.width, title: { x: title[0], y: title[1] }, slots: pick(false), player: pick(true) })]);
	}
	return files;
}

export function checkNames({ space, name, item }: PackOptions): string | null {
	if (!/^[a-z0-9_.-]+$/.test(space) || /^\.+$/.test(space)) return "L'espace de noms s'écrit en minuscules, sans espace ni accent : mon_serveur.";
	if (!/^[a-z0-9_-]+$/.test(name)) return "Le nom s'écrit en minuscules, sans espace ni accent : pioche_saphir.";
	if (!/^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(item)) return "L'objet s'écrit comme dans le jeu : minecraft:diamond_pickaxe.";
	return null;
}

/** Files of that name are replaced; the pack.mcmeta of an existing pack stays as it is. */
export function writePack(folder: string, options: PackOptions): PackResult {
	const wrong = checkNames(options);
	if (wrong) throw new Error(wrong);
	const files = plan(options);
	if (!files.length) throw new Error("Il n'y a encore rien à exporter.");
	const description = `${options.name} (3D-Lab)`;
	if (!fs.existsSync(PathModule.join(folder, 'pack.mcmeta'))) files.unshift(['pack.mcmeta', () => JSON.stringify({ pack: {
		description, pack_format: FIRST_FORMAT, supported_formats: { min_inclusive: FIRST_FORMAT, max_inclusive: LAST_FORMAT }, min_format: FIRST_FORMAT, max_format: LAST_FORMAT,
	} }, null, '\t') + '\n']);
	for (const [file, content] of files) {
		const place = PathModule.join(folder, ...file.split('/'));
		fs.mkdirSync(PathModule.dirname(place), { recursive: true });
		fs.writeFileSync(place, content());
	}
	return { files: files.map(([file]) => file), command: getInfo().tooltip ? commandFor(options) : null };
}
const existing = (folder: string, options: PackOptions) => plan(options).map(([file]) => file).filter(file => fs.existsSync(PathModule.join(folder, ...file.split('/'))));

const plainName = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const TOOLS: [RegExp, string][] = [[/pioche|pickaxe/, 'diamond_pickaxe'], [/epee|sword|lame|katana/, 'diamond_sword'], [/hache|axe/, 'diamond_axe'], [/pelle|shovel/, 'diamond_shovel'], [/houe|hoe|faux/, 'diamond_hoe'], [/arc|bow/, 'bow'], [/baton|staff|sceptre|wand/, 'stick']];
const KEY = 'lab_interface_pack';

export function askPack() {
	if (!isInterface()) return;
	const { item } = getInfo(), base = plainName(item?.name ?? '') || 'mon_objet';
	let last: any = {};
	try { last = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch {}
	const fail = (text: string) => { Blockbench.showMessageBox({ title: 'Export', message: text, icon: 'error' } as any); };
	new Dialog({
		id: 'lab_interface_pack',
		title: 'Exporter le pack de ressources',
		width: 560,
		form: {
			folder: { label: 'Dossier du pack', type: 'folder', value: last.folder ?? '' },
			space: { label: 'Espace de noms', type: 'text', value: last.space ?? 'mon_pack' },
			name: { label: 'Nom', type: 'text', value: base },
			...(getInfo().tooltip ? { item: { label: 'Objet du jeu', type: 'text', value: TOOLS.find(([word]) => word.test(base))?.[1] ?? 'stick' } } : {}),
			about: { type: 'info', text: 'Un dossier vide devient un pack complet. Dans un pack qui existe déjà, les images sont ajoutées. Minecraft Java 1.21.2 ou plus récent.' },
		},
		onConfirm({ folder, space, name, item = 'stick' }: any) {
			const options = { space: space.trim(), name: name.trim(), item: item.trim() }, wrong = !folder ? 'Choisis le dossier du pack.' : checkNames(options);
			if (wrong) { fail(wrong); return false; }
			const write = () => {
				let result: PackResult;
				try { result = writePack(folder, options); } catch (error) { return fail(String((error as Error).message)); }
				localStorage.setItem(KEY, JSON.stringify({ folder, space: options.space }));
				showResult(folder, result);
			};
			const there = existing(folder, options);
			if (!there.length) return write();
			Blockbench.showMessageBox({ title: 'Remplacer ?', message: `« ${options.name} » existe déjà dans ce pack. Le remplacer ?`, icon: 'warning', buttons: ['Remplacer', 'Annuler'], cancel: 1 } as any, (button: any) => { if (button == 0) write(); });
		},
	} as any).show();
}
function showResult(folder: string, { files, command }: PackResult) {
	new Dialog({
		id: 'lab_interface_done',
		title: 'Pack exporté',
		width: 600,
		form: {
			about: { type: 'info', text: `${files.filter(file => file.endsWith('.png')).length} images écrites dans ${folder.replace(/[_*`\\]/g, '\\$&')}` },
			...(command ? { command: { label: 'Commande', type: 'text', value: command, readonly: true, share_text: true } } : {}),
		},
		buttons: ['dialog.close'],
	} as any).show();
}
