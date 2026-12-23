/** Writes the pictures as a resource pack for Minecraft Java 1.21.2 and later. */
import { fs, PathModule } from '../../native_apis';
import { borders, guiBounds } from './render.js';
import { makeLayout, placeOf, TITLED } from './layouts.js';
import { findSheet, getInfo, isInterface, readSheets } from './project.ts';

/** 1.21.2, the first version with `tooltip_style` */
const FIRST_FORMAT = 42;
/** Far enough ahead for versions to come: the layout of these files has not changed since */
const LAST_FORMAT = 999;

export interface PackOptions { space: string, name: string, item: string }
/** `gui_command`: a container whose title draws the window */
export interface PackResult { files: string[], command: string | null, gui_command: string | null }

const plainBorder = (border: number | number[]) => {
	const [left, top, right, bottom] = borders(border);
	return left == top && top == right && right == bottom ? left : { left, top, right, bottom };
};
const png = (texture: { canvas: HTMLCanvasElement }) => Buffer.from(texture.canvas.toDataURL('image/png').split(',')[1], 'base64');

export function commandFor({ space, name, item }: PackOptions): string {
	const id = item.includes(':') ? item : 'minecraft:' + item;
	return `/give @s ${id}[minecraft:tooltip_style="${space}:${name}"]`;
}

// Without a mod, the title of a container can draw the picture: one character is the whole window, and two others move
// the text to its edge and back. The items are drawn after the title, so they stay on top.

const HOLDERS: Record<string, string> = { chest_3: 'barrel', chest_6: 'chest', hopper: 'hopper' };
const [TO_EDGE, WINDOW, BACK] = ['\uE000', '\uE001', '\uE002'];

/** The window with what sticks out of it, how far the game moves on after drawing it, and where the window lies in there */
function cutWindow(): { canvas: HTMLCanvasElement, width: number, x: number, y: number } | null {
	const { gui } = getInfo(), sheet = gui && findSheet('gui');
	if (!sheet || !TITLED.test(gui.layout) || gui.player === false) return null;
	const { left, top, w, h, x, y } = guiBounds(readSheets().gui, gui), canvas = document.createElement('canvas');
	canvas.width = w; canvas.height = h;
	const ctx = canvas.getContext('2d');
	ctx.drawImage(sheet.canvas, -left, -top);
	const { data } = ctx.getImageData(0, 0, w, h);
	let width = 0;
	for (let i = 3; i < data.length; i += 4) if (data[i]) width = Math.max(width, (i >> 2) % w + 1);
	return width ? { canvas, width, x, y } : null;
}
const titleParts = ({ space, name }: PackOptions) => {
	const { title, text_color } = getInfo().gui;
	return [{ text: TO_EDGE + WINDOW + BACK, font: `${space}:${name}`, color: 'white' }, ...(title ? [{ text: title, font: 'default', color: text_color ?? '#404040' }] : [])];
};
/** The block that shows the window by its title, and that title as commands write it */
export function guiTitleFor(options: PackOptions): { holder: string, text: string } | null {
	const holder = HOLDERS[getInfo().gui?.layout];
	if (!holder || !cutWindow()) return null;
	const quote = (text: string) => JSON.stringify(text).replace(/[\uE000-\uE002]/g, c => '\\u' + c.charCodeAt(0).toString(16).toUpperCase());
	const parts = titleParts(options).map(part => `{${Object.entries(part).map(([key, value]) => `${key}:${quote(value)}`).join(',')}}`);
	return { holder, text: `[${parts.join(',')}]` };
}
export function guiCommandFor(options: PackOptions): string | null {
	const title = guiTitleFor(options);
	return title && `/give @s ${title.holder}[custom_name=${title.text}]${title.holder == 'chest' ? ' 2' : ''}`;
}
const hasTooltip = () => { const { background, frame } = readSheets(); return !!getInfo().tooltip && !!(background || frame); };
/** The game refuses these, or shows its pink and black squares */
function checkPictures(): string | null {
	const { tooltip } = getInfo(), there = readSheets();
	if (hasTooltip()) for (const [part, name] of [['background', 'fond'], ['frame', 'cadre']] as const) {
		if (!there[part]) return `Il manque le ${name} du tooltip. Ajoute-le depuis l'aperçu, puis réessaie.`;
		const { w, h } = there[part], [left, top, right, bottom] = borders(tooltip[part].border);
		if (left + right >= w || top + bottom >= h) return `Le ${name} du tooltip fait ${w} × ${h} pixels : c'est trop petit pour ses coins de ${Math.max(left, top, right, bottom)} pixels. Agrandis l'image, puis réessaie.`;
	}
	return null;
}
/** Which files a pack with these names would write, relative to its folder */
function plan({ space, name }: PackOptions): [string, () => string | Buffer][] {
	const { tooltip, gui } = getInfo(), files: [string, () => string | Buffer][] = [], textures = `assets/${space}/textures/gui`, there = readSheets();
	const json = (value: object) => JSON.stringify(value, null, '\t') + '\n';
	if (hasTooltip()) for (const part of ['background', 'frame'] as const) {
		const texture = findSheet(part);
		const file = `${textures}/sprites/tooltip/${name}_${part}.png`, { border, stretch } = tooltip[part];
		files.push([file, () => png(texture)], [file + '.mcmeta', () => json({ gui: { scaling: { type: 'nine_slice', width: texture.canvas.width, height: texture.canvas.height, border: plainBorder(border), ...(stretch ? { stretch_inner: true } : {}) } } })]);
	}
	const texture = gui && there.gui && findSheet('gui');
	if (texture) {
		const { size: [width, height], slots, title } = makeLayout(gui.layout, gui), { x, y, shown } = placeOf(gui);
		const pick = (player: boolean) => slots.filter(slot => (slot.role == 'player') == player).map(({ x, y, size, role }) => ({ x, y, ...(player ? {} : { role }), ...(size == 18 ? {} : { size }) }));
		const window = cutWindow();
		if (window) files.push([`assets/${space}/textures/font/${name}.png`, () => png(window)], [`assets/${space}/font/${name}.json`, () => json({ providers: [
			{ type: 'space', advances: { [TO_EDGE]: -8 - window.x, [BACK]: 7 + window.x - window.width } },
			{ type: 'bitmap', file: `${space}:font/${name}.png`, ascent: 13 + window.y, height: window.canvas.height, chars: [WINDOW] },
		] })]);
		files.push([`${textures}/container/${name}.png`, () => png(texture)], [`assets/${space}/gui_layouts/${name}.json`, () => json({ texture: `${space}:textures/gui/container/${name}.png`, width, height, window: { x, y }, shown, texture_size: [texture.canvas.width, texture.canvas.height], title: { x: title[0], y: title[1] }, ...(window ? { title_component: titleParts({ space, name, item: '' }) } : {}), slots: pick(false), player: pick(true) })]);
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
	const wrong = checkNames(options) ?? checkPictures();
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
	return { files: files.map(([file]) => file), command: hasTooltip() ? commandFor(options) : null, gui_command: guiCommandFor(options) };
}
const existing = (folder: string, options: PackOptions) => plan(options).map(([file]) => file).filter(file => fs.existsSync(PathModule.join(folder, ...file.split('/'))));

export const plainName = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const TOOLS: [RegExp, string][] = [[/pioche|pickaxe/, 'diamond_pickaxe'], [/epee|sword|lame|katana/, 'diamond_sword'], [/hache|axe/, 'diamond_axe'], [/pelle|shovel/, 'diamond_shovel'], [/houe|hoe|faux/, 'diamond_hoe'], [/arc|bow/, 'bow'], [/baton|staff|sceptre|wand/, 'stick']];
/** The item of the game that fits a name best */
export const guessItem = (name: string) => TOOLS.find(([word]) => word.test(name))?.[1] ?? 'stick';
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
			...(hasTooltip() ? { item: { label: 'Objet du jeu', type: 'text', value: guessItem(base) } } : {}),
			about: { type: 'info', text: 'Un dossier vide devient un pack complet. Dans un pack qui existe déjà, les images sont ajoutées. Minecraft Java 1.21.2 ou plus récent.' },
		},
		onConfirm({ folder, space, name, item = 'stick' }: any) {
			const options = { space: space.trim(), name: name.trim(), item: item.trim() }, wrong = !folder ? 'Choisis le dossier du pack.' : checkNames(options) ?? checkPictures();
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
function showResult(folder: string, { files, command, gui_command }: PackResult) {
	const { gui } = getInfo(), field = (label: string, value: string) => ({ label, type: 'text', value, readonly: true, share_text: true });
	const pictures = files.filter(file => file.endsWith('.png')).length;
	const place = gui?.layout == 'chest_6' ? 'Pose les deux coffres côte à côte.' : 'Pose le bloc et ouvre-le.';
	new Dialog({
		id: 'lab_interface_done',
		title: 'Pack exporté',
		width: 600,
		form: {
			about: { type: 'info', text: `${pictures == 1 ? '1 image écrite' : `${pictures} images écrites`} dans ${folder.replace(/[_*`\\]/g, '\\$&')}` },
			...(command ? { command: field('Tooltip', command) } : {}),
			...(gui_command ? { gui_command: field('GUI', gui_command), gui_about: { type: 'info', text: `${gui_command.length > 256 ? 'Trop longue pour le chat : colle-la dans un bloc de commande. ' : ''}${place} Minecraft 1.21.5 ou plus récent. Le mot « Inventaire » reste gris foncé.` } } : {}),
			...(gui && !gui_command ? { gui_about: { type: 'info', text: "Cette GUI s'affiche avec un mod ou un plugin. La place des cases est dans gui_layouts." } } : {}),
		},
		buttons: ['dialog.close'],
	} as any).show();
}
