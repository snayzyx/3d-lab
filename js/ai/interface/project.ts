/** The project behind the "Interface" tab: its pictures, what the game needs to know about them, and the item they go with. */
import { renderIcon } from '../look.ts';
import { cleanName } from '../names.ts';
import { createSheets } from '../studio/flat.js';
import { LAYOUTS, makeLayout } from './layouts.js';
import { readLines } from './render.js';

export const FORMAT = 'lab_interface';
export type SheetName = 'background' | 'frame' | 'gui';
export const SHEETS: Record<SheetName, { name: string, of: string }> = {
	background: { name: 'Fond', of: 'du fond' }, frame: { name: 'Cadre', of: 'du cadre' }, gui: { name: 'GUI', of: 'de la GUI' },
};
export interface Sheet { w: number, h: number, data: Uint8ClampedArray }
type Border = number | number[];
export interface Info {
	/** The model it goes with */
	item?: { name: string, picture?: string, colors?: string[] }
	tooltip?: { text: string, background: { border: Border, stretch: boolean }, frame: { border: Border, stretch: boolean } }
	gui?: { layout: string, title: string, text_color?: string, size?: number[], slots?: any[][], player?: boolean
		/** Where the window lies in its picture. Without it, in the corner, as they were at first */
		origin?: number[] }
}
export interface Link { item: Info['item'], materials: Record<string, any> }
export interface Options { type?: 'tooltip' | 'gui', layout?: string }

export const isInterface = (project = Project as ModelProject | 0): boolean => !!project && (project as any).format?.id == FORMAT;
export const getInfo = (): Info => (Project as any).lab_interface ?? {};
export const findSheet = (name: SheetName) => Texture.all.find(texture => (texture as any).lab_sheet == name) as Texture | undefined;

/** The pictures as they are now, painting by hand included */
export function readSheets(): Partial<Record<SheetName, Sheet>> {
	const found: Partial<Record<SheetName, Sheet>> = {};
	for (const name in SHEETS) {
		const texture = findSheet(name as SheetName);
		// With `error`, the file is gone and the picture is only a stand-in
		if (!texture?.width || texture.error || !texture.height || !texture.canvas?.width) continue;
		const { width, height } = texture.canvas;
		found[name as SheetName] = { w: width, h: height, data: texture.ctx.getImageData(0, 0, width, height).data };
	}
	return found;
}

/** Changes the project; call it inside an edit. */
export function writeSheets(sheets: Partial<Record<SheetName, Sheet>>) {
	for (const [name, { w, h, data }] of Object.entries(sheets) as [SheetName, Sheet][]) {
		let texture = findSheet(name);
		const made = !texture;
		if (made) texture = new Texture({ name: SHEETS[name].name, lab_sheet: name } as any);
		// One made here lives in the project, not in a file of its own
		(texture as any).internal = true;
		(texture as any).error = 0;
		if (texture.layers_enabled && texture.layers.length && texture.width == w && texture.height == h) writeLayers(texture, data);
		else {
			if (texture.layers_enabled) { texture.layers_enabled = false; texture.layers.empty(); }
			texture.canvas.width = texture.width = w;
			texture.canvas.height = texture.height = h;
			texture.ctx.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
		}
		(texture as any).uv_width = w;
		(texture as any).uv_height = h;
		texture.source = texture.canvas.toDataURL();
		texture.updateImageFromCanvas();
		if (made) texture.add(false);
		else texture.updateChangesAfterEdit();
	}
	const order = Object.keys(SHEETS);
	Texture.all.sort((a: any, b: any) => order.indexOf(a.lab_sheet) - order.indexOf(b.lab_sheet));
}
const OWN_LAYER = 'Claude';
/**
 * With layers, a change goes to the active one. Where that does not show, because something covers it, it goes to a
 * layer on top, so that the layers of the user stay as they are.
 */
function writeLayers(texture: Texture, wanted: Uint8ClampedArray) {
	const { width: w, height: h } = texture, layers = texture.layers as any[];
	const read = () => texture.ctx.getImageData(0, 0, w, h).data;
	const off = (a: Uint8ClampedArray, i: number, by: number) => [0, 1, 2, 3].some(k => Math.abs(a[i + k] - wanted[i + k]) > by) && (a[i + 3] > 0 || wanted[i + 3] > 0);
	const before = read(), changed: number[] = [];
	for (let i = 0; i < wanted.length; i += 4) if (off(before, i, 0)) changed.push(i);
	if (!changed.length) return;

	/** Runs `change` on the pixels of a layer; it gets where each one is in there */
	const paint = (layer: any, list: number[], change: (data: Uint8ClampedArray, at: number, i: number) => void) => {
		const { width, height } = layer.canvas, own = layer.ctx.getImageData(0, 0, width, height);
		for (const i of list) {
			const x = (i >> 2) % w - layer.offset[0], y = Math.floor((i >> 2) / w) - layer.offset[1];
			if (x >= 0 && y >= 0 && x < width && y < height) change(own.data, (y * width + x) * 4, i);
		}
		layer.ctx.putImageData(own, 0, 0);
	};
	const color = (data: Uint8ClampedArray, at: number, i: number) => { for (let k = 0; k < 4; k++) data[at + k] = wanted[i + k]; };
	const solid = (layer: any) => layer.type == 'pixel_layer' && !layer.in_limbo;
	const active = [texture.getActiveLayer(), ...layers].find(solid);
	const kept = active?.ctx.getImageData(0, 0, active.canvas.width, active.canvas.height);
	if (active) paint(active, changed, color);
	texture.updateLayerChanges(false);

	const seen = read(), hidden = changed.filter(i => off(seen, i, 2));
	if (hidden.length) {
		let top = layers.at(-1);
		if (!(solid(top) && top.name == OWN_LAYER && top != active && top.canvas.width == w && top.canvas.height == h)) {
			top = new TextureLayer({ name: OWN_LAYER } as any, texture);
			top.setSize(w, h);
			layers.push(top);
		}
		if (kept) paint(active, hidden, (data, at) => { for (let k = 0; k < 4; k++) data[at + k] = kept.data[at + k]; });
		// What must be see-through cannot be covered
		const open = hidden.filter(i => wanted[i + 3] < 255);
		if (open.length) for (const layer of layers) if (layer.type == 'pixel_layer') paint(layer, open, (data, at) => { data[at + 3] = 0; });
		paint(top, hidden, color);
	}
	texture.updateLayerChanges(true);
}

export function setInfo(info: Info) {
	(Project as any).lab_interface = JSON.parse(JSON.stringify(info));
}
/** Throws when something in it cannot be drawn */
export function checkInfo(info: any): Info {
	const text = (value: any, most: number) => String(value ?? '').slice(0, most);
	const border = (value: any) => Array.isArray(value) ? value.slice(0, 4).map(n => Math.max(0, Math.min(200, Math.round(Number(n) || 0)))) : Math.max(0, Math.min(200, Math.round(Number(value) || 0)));
	const made: Info = {};
	if (info?.item) made.item = { name: text(info.item.name, 100), ...(/^data:image\/png;base64,/.test(info.item.picture) ? { picture: info.item.picture } : {}), ...(Array.isArray(info.item.colors) ? { colors: info.item.colors.filter((c: any) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 16) } : {}) };
	if (info?.tooltip) made.tooltip = {
		text: text(info.tooltip.text, 2000),
		background: { border: border(info.tooltip.background?.border), stretch: !!info.tooltip.background?.stretch },
		frame: { border: border(info.tooltip.frame?.border), stretch: !!info.tooltip.frame?.stretch },
	};
	if (info?.gui) {
		const { layout, title, text_color, size, slots, player, origin } = info.gui, placed = Array.isArray(origin) && origin.length == 2 && origin.every(n => Number.isInteger(n) && n >= 0 && n <= 1024);
		makeLayout(layout, { size, slots, player });
		made.gui = { layout, title: text(title, 200), ...(/^#[0-9a-f]{6}$/i.test(text_color) ? { text_color } : {}), ...(size ? { size } : {}), ...(slots ? { slots } : {}), ...(player === false ? { player } : {}), ...(placed ? { origin } : {}) };
	}
	return made;
}

// Making one

const nameOf = (project: any): string => project.name || project.geometry_name || '';
const titleOf = (name: string) => { const words = name.replace(/[_-]+/g, ' ').trim(); return words && words[0].toUpperCase() + words.slice(1); };

/** The colours that cover the most of the textures, for models painted by hand */
export function mainColors(): string[] {
	const counts = new Map<string, number>();
	for (const texture of Texture.all) {
		if (!texture.width || !texture.canvas?.width) continue;
		const { data } = texture.ctx.getImageData(0, 0, texture.canvas.width, texture.canvas.height);
		for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) {
			const key = '#' + [0, 1, 2].map(k => Math.min(255, Math.round(data[i + k] / 16) * 16).toString(16).padStart(2, '0')).join('');
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
	}
	return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([color]) => color);
}
/** What an interface takes from the open project */
export function linkTo(project: ModelProject): Link {
	const copy = JSON.parse(JSON.stringify((project as any).lab_materials ?? {}));
	if (isInterface(project)) return { item: getInfo().item, materials: copy };
	const picture = renderIcon();
	return { item: { name: nameOf(project) || 'objet', ...(picture ? { picture } : {}), colors: Object.keys(copy).length ? [] : mainColors() }, materials: copy };
}

/** Plain pictures to start painting from, without any style of their own */
function drawPlain({ type, layout = 'chest_3' }: Options, item: Info['item']) {
	const made = createSheets({});
	if (type == 'gui') made.api.gui(layout, { title: titleOf(item?.name ?? '') || LAYOUTS[layout as keyof typeof LAYOUTS]?.name }, (p: any) => {
		p.fill('#c6c6c6');
		p.rings(0, 0, p.w, p.h, ['#1c1c1c', ['#ffffff', '#555555'], ['#ffffff', '#555555']]);
		for (const slot of p.slots) p.slot(slot, '#8b8b8b');
	});
	else made.api.tooltip({ text: `&f${titleOf(item?.name ?? '') || "Nom de l'objet"}\n&7Une ligne de description\n&9+7 Dégâts d'attaque` }, (back: any, frame: any) => {
		back.rect(9, 9, 82, 82, '#16161cf0');
		frame.rings(9, 9, 82, 82, ['#5c5c68']);
	});
	return made.finish();
}
/** Adds a tooltip or a window to the open interface */
export function addPlain(options: Options) {
	const { sheets, info } = drawPlain(options, getInfo().item) as any, { tooltip } = getInfo(), there = readSheets();
	// One of the two pictures of a tooltip may still be there
	if (tooltip && options.type != 'gui') for (const part of ['background', 'frame'] as const) {
		if (there[part]) { delete sheets[part]; info.tooltip[part] = tooltip[part]; }
		info.tooltip.text = tooltip.text;
	}
	writeSheets(sheets);
	setInfo({ ...getInfo(), ...info });
	findSheet(options.type == 'gui' ? 'gui' : 'frame')?.select();
}

/** Layers move as they are; the picture they make follows */
export function moveLayers([x, y]: number[]) {
	const texture = findSheet('gui');
	if (!texture?.layers_enabled) return;
	for (const layer of texture.layers as any[]) if (layer.type == 'pixel_layer') layer.offset = [layer.offset[0] + x, layer.offset[1] + y];
	texture.updateLayerChanges(true);
}
/** Puts the window of an older GUI in the middle of its picture, to have room around it. Throws when something is in the way. */
export function centerWindow() {
	const made = createSheets({ info: getInfo(), sheets: readSheets() } as any);
	made.api.center();
	const { sheets, info } = made.finish() as any, textures = [findSheet('gui')];
	Undo.initEdit({ textures, bitmap: true, lab: true } as any);
	if (sheets.gui.w == textures[0].width && sheets.gui.h == textures[0].height) moveLayers(info.gui.origin);
	writeSheets({ gui: sheets.gui });
	setInfo({ ...getInfo(), gui: info.gui });
	Undo.finishEdit('Centrer la GUI');
	Project.saved = false;
}

/** A tab opened without a model takes the name of what is drawn in it */
export function nameAfterContent() {
	if (Project.name != UNNAMED) return;
	const { tooltip, gui } = getInfo(), [line] = tooltip ? readLines(tooltip.text) : [];
	const name = cleanName(line ? line.map((run: any) => run.text).join('') : gui?.title);
	if (name) Project.name = `${name} (interface)`;
}
const UNNAMED = 'interface';

/** Opens a new tab. Without a type it stays empty, for Claude to fill. */
export function openInterface(options: Options, link: Link | null): boolean {
	if (!window.newProject((Formats as any)[FORMAT])) return false;
	Project.name = link?.item?.name ? `${link.item.name} (interface)` : UNNAMED;
	setInfo(link?.item ? { item: link.item } : {});
	(Project as any).lab_materials = link?.materials ?? {};
	if (options.type) addPlain(options);
	Undo.history.empty();
	Undo.index = 0;
	Project.saved = true;
	setTimeout(() => { if (isInterface()) UVEditor.vue.centerView(); }, 40);
	return true;
}

/** Asks what to make, then opens it, linked to the open model if there is one */
export function askInterface() {
	const origin = Project as ModelProject | 0, layouts = Object.fromEntries(Object.entries(LAYOUTS).map(([id, { name }]) => [id, name]));
	new Dialog({
		id: 'lab_new_interface',
		title: 'Nouvelle interface',
		form: {
			type: { label: 'Type', type: 'inline_select', options: { tooltip: 'Tooltip', gui: 'GUI' }, value: 'tooltip' },
			layout: { label: 'Fenêtre', type: 'select', options: layouts, value: 'chest_3', condition: (form: any) => form.type == 'gui' },
			...(origin && !isInterface(origin) ? { link: { label: `Assortie à « ${nameOf(origin) || 'ce modèle'} »`, type: 'checkbox', value: true } } : {}),
		},
		onConfirm({ type, layout, link }: any) {
			const from = origin && Project == origin && (link || isInterface(origin)) ? linkTo(origin) : null;
			openInterface({ type, layout }, from);
		},
	} as any).show();
}

export function setupInterfaceProject() {
	new Property(Texture, 'string', 'lab_sheet', { exposed: false, condition: (texture: any) => !!texture.lab_sheet, merge(instance: any, data: any) { if (Object.hasOwn(SHEETS, data.lab_sheet)) instance.lab_sheet = data.lab_sheet; } });
	new Property(ModelProject, 'object', 'lab_interface', {
		exposed: false, condition: () => isInterface(),
		merge(instance: any, data: any) {
			if (!data.lab_interface) return;
			try { instance.lab_interface = checkInfo(structuredClone(data.lab_interface)); } catch (error) { console.warn('[3D-Lab]', error); }
		},
	});
	Blockbench.on('create_undo_save', ({ save, aspects }: any) => { if (aspects.lab && isInterface()) save.lab_interface = JSON.stringify(getInfo()); });
	Blockbench.on('load_undo_save', ({ save }: any) => { if (save.lab_interface) setInfo(JSON.parse(save.lab_interface)); });

	const image = () => (Formats as any).image;
	new ModelFormat(FORMAT, {
		icon: 'chat_bubble',
		name: 'Interface',
		description: 'Tooltips et GUI pour Minecraft, avec aperçu en jeu',
		category: 'minecraft',
		target: ['Minecraft: Java Edition'],
		show_on_start_screen: true, show_in_new_list: true, can_convert_to: false, model_identifier: false,
		single_texture: false, per_texture_uv_size: true, edit_mode: false, image_editor: true,
		new() { askInterface(); return true; },
		onActivation() { image().onActivation(); },
		onDeactivation() { image().onDeactivation(); },
		codec: Codecs.project,
	} as any);
}
