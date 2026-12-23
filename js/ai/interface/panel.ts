/** The "Aperçu en jeu" panel: the tooltip or the window as Minecraft draws it, following every stroke. */
import { itemPicture } from './draw.ts';
import { makeLayout, placeOf } from './layouts.js';
import { askPack } from './pack.ts';
import { addPlain, centerWindow, FORMAT, findSheet, getInfo, isInterface, readSheets, setInfo, SHEETS, type Info, type SheetName } from './project.ts';
import { isVisiting } from '../visits.ts';
import { borders, enlarge, guiBounds, PADDING, renderGui, renderTooltip } from './render.js';

let view: any = null;
let waiting = false;
/** After an undo or a file, pictures arrive later than the event */
const followed = new WeakSet<HTMLImageElement>();
function followLoading(texture: Texture) {
	if (followed.has(texture.img)) return;
	followed.add(texture.img);
	texture.img.addEventListener('load', refreshPreview);
}
/** Draws at most once per frame, and only what is open */
export function refreshPreview() {
	if (waiting) return;
	waiting = true;
	requestAnimationFrame(() => { waiting = false; view?.draw(); drawGuides(); });
}

const GUIDES_KEY = 'lab_interface_guides';
let guides_shown = localStorage.getItem(GUIDES_KEY) != 'false';
const SVG = 'http://www.w3.org/2000/svg';
/** Laid over the drawing area, never in the pictures: the slots of a window, or the corners of a tooltip and the place of its text */
function drawGuides() {
	document.querySelectorAll('.lab_guides').forEach(old => old.remove());
	const frame = UVEditor.vue.$refs.frame as HTMLElement, texture = Texture.selected as any, sheet = texture?.lab_sheet as SheetName;
	if (!guides_shown || !isInterface() || !frame || !sheet) return;
	const svg = document.createElementNS(SVG, 'svg'), { width: w, height: h } = texture.canvas, info = getInfo();
	const add = (kind: string, tag: string, values: Record<string, number>) => {
		const shape = document.createElementNS(SVG, tag);
		shape.setAttribute('class', kind);
		for (const key in values) shape.setAttribute(key, String(values[key]));
		svg.append(shape);
	};
	svg.setAttribute('class', 'lab_guides');
	svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
	svg.setAttribute('preserveAspectRatio', 'none');
	if (sheet == 'gui' && info.gui) {
		const { slots } = makeLayout(info.gui.layout, info.gui), { x: left, y: top, w: width, h: height } = placeOf(info.gui);
		add('window', 'rect', { x: left, y: top, width, height });
		for (const { x, y, size } of slots) add('slot', 'rect', { x: left + x - (size - 16) / 2, y: top + y - (size - 16) / 2, width: size, height: size });
	} else if (sheet != 'gui' && info.tooltip) {
		const [left, top, right, bottom] = borders(info.tooltip[sheet].border);
		for (const x of [left, w - right]) add('edge', 'line', { x1: x, y1: 0, x2: x, y2: h });
		for (const y of [top, h - bottom]) add('edge', 'line', { x1: 0, y1: y, x2: w, y2: y });
		add('text', 'rect', { x: PADDING, y: PADDING, width: Math.max(0, w - PADDING * 2), height: Math.max(0, h - PADDING * 2) });
	}
	frame.append(svg);
}

const component = {
	name: 'lab-interface-preview',
	data: () => ({
		sheets: [] as { id: SheetName, name: string }[], chosen: '' as SheetName | '',
		text: '', title: '', size: '', bright: false, guides: guides_shown, empty: true, missing: '', corner: false, has: { tooltip: false, gui: false },
	}),
	computed: {
		kind(): 'tooltip' | 'gui' { return this.chosen == 'gui' || !this.has.tooltip ? 'gui' : 'tooltip'; },
	},
	mounted() {
		view = this;
		new ResizeObserver(refreshPreview).observe(this.$refs.stage);
		refreshPreview();
	},
	methods: {
		draw() {
			const canvas = this.$refs.canvas as HTMLCanvasElement;
			if (!isInterface() || !canvas) return;
			const info: Info = getInfo(), found = readSheets();
			Texture.all.forEach(followLoading);
			this.sheets = (Object.keys(SHEETS) as SheetName[]).filter(id => found[id]).map(id => ({ id, name: SHEETS[id].name }));
			// After opening a file nothing is selected, and the drawing area would be empty
			if (!Texture.selected && !isVisiting()) (findSheet('frame') ?? findSheet('gui') ?? findSheet('background'))?.select();
			this.chosen = (Texture.selected as any)?.lab_sheet || this.sheets[0]?.id || '';
			this.has = { tooltip: !!(info.tooltip && (found.background || found.frame)), gui: !!(info.gui && found.gui) };
			this.missing = !this.has.tooltip ? 'Ajouter un tooltip' : !found.background ? 'Ajouter le fond' : !found.frame ? 'Ajouter le cadre' : '';
			if (document.activeElement != this.$refs.text) this.text = info.tooltip?.text ?? '';
			if (document.activeElement != this.$refs.title) this.title = info.gui?.title ?? '';
			this.empty = !this.has.tooltip && !this.has.gui;
			this.corner = this.has.gui && !info.gui.origin;
			if (this.empty) return;
			const room = Math.max(60, this.$refs.stage.clientWidth - 16);
			// Whole pixels when at least two fit; otherwise drawn larger than shown, so that the reduction stays even
			let css = 1;
			const fit = (width: number) => {
				const ratio = Math.min(4, room / width);
				css = ratio >= 2 ? Math.floor(ratio) : ratio;
				return ratio >= 2 ? css : Math.max(1, Math.ceil(ratio * 2));
			};
			let shown, scale = 1;
			if (this.kind == 'gui') {
				const { w, h } = placeOf(info.gui), all = guiBounds(found.gui, info.gui);
				scale = fit(all.w);
				shown = renderGui({ sheet: found.gui, info: info.gui, item: itemPicture(info.item?.picture, refreshPreview), scale });
				this.size = `${w} × ${h} pixels dans le jeu${all.w > w || all.h > h ? `, ${all.w} × ${all.h} avec ce qui dépasse` : ''}`;
			} else {
				const plain = renderTooltip({ background: found.background, frame: found.frame, info: info.tooltip });
				scale = fit(plain.w);
				shown = scale == 1 ? plain : enlarge(plain, scale);
				this.size = `${plain.w} × ${plain.h} pixels dans le jeu`;
			}
			canvas.width = shown.w; canvas.height = shown.h;
			canvas.dataset.scale = String(scale);
			canvas.style.width = shown.w / scale * css + 'px';
			canvas.style.imageRendering = css == scale ? 'pixelated' : 'auto';
			canvas.getContext('2d').putImageData(new ImageData(shown.data as any, shown.w, shown.h), 0, 0);
		},
		toggleGuides() {
			this.guides = guides_shown = !guides_shown;
			localStorage.setItem(GUIDES_KEY, String(guides_shown));
			refreshPreview();
		},
		choose(id: SheetName) { findSheet(id)?.select(); refreshPreview(); },
		change(edit: (info: Info) => void) {
			const info = JSON.parse(JSON.stringify(getInfo()));
			edit(info);
			if (JSON.stringify(info) == JSON.stringify(getInfo())) return;
			Undo.initEdit({ lab: true } as any);
			setInfo(info);
			Undo.finishEdit("Changer le texte de l'aperçu");
			Project.saved = false;
			refreshPreview();
		},
		/** Shown while typing, kept when leaving the field */
		type() { const info = getInfo(); if (info.tooltip) { const before = info.tooltip.text; info.tooltip.text = this.text; this.draw(); info.tooltip.text = before; } },
		keepText() { this.change((info: Info) => { if (info.tooltip) info.tooltip.text = this.text.slice(0, 2000); }); },
		keepTitle() { this.change((info: Info) => { if (info.gui) info.gui.title = this.title.slice(0, 200); }); },
		add(type: 'tooltip' | 'gui') {
			// Those made here are listed once they are there
			const mine = () => (Texture.all as any[]).filter(t => type == 'gui' ? t.lab_sheet == 'gui' : ['background', 'frame'].includes(t.lab_sheet));
			const textures = mine();
			Undo.initEdit({ textures, bitmap: true, lab: true } as any);
			addPlain({ type });
			Undo.finishEdit(type == 'gui' ? 'Ajouter une GUI' : 'Ajouter un tooltip', { textures: mine(), bitmap: true, lab: true } as any);
			UVEditor.vue.centerView();
			refreshPreview();
		},
		center() {
			try { centerWindow(); } catch { return void Blockbench.showMessageBox({ title: 'Centrer la fenêtre', message: "Il y a un dessin à côté de la fenêtre dans l'image : elle le recouvrirait. Déplace-le ou efface-le, puis réessaie.", icon: 'info' } as any); }
			UVEditor.vue.centerView();
			refreshPreview();
		},
		askPack,
		stopKeys(event: KeyboardEvent) {
			if (!(event.ctrlKey && event.key.toLowerCase() == 's')) return event.stopPropagation();
			// The file gets what is in the field, which is otherwise kept when leaving it
			if (event.target == this.$refs.text) this.keepText(); else this.keepTitle();
		},
	},
	template: `
		<div class="lab_interface" data-lab="preview">
			<div class="lab_sheets" v-if="sheets.length" role="tablist">
				<button type="button" v-for="sheet in sheets" :key="sheet.id" role="tab" :data-lab="'sheet-' + sheet.id" :aria-selected="String(chosen == sheet.id)" @click="choose(sheet.id)">{{ sheet.name }}</button>
			</div>
			<div class="lab_stage" ref="stage" :class="{bright}">
				<canvas v-show="!empty" ref="canvas"></canvas>
				<p v-if="empty">Décris à Claude le tooltip ou la GUI que tu veux, ou pars d'une base simple.</p>
			</div>
			<div class="lab_size" v-if="!empty"><span>{{ size }}</span><button type="button" class="lab_light" data-lab="guides" :aria-pressed="String(guides)" :title="guides ? 'Cacher les repères' : 'Montrer les repères'" @click="toggleGuides"><i class="material-icons">{{ guides ? 'grid_on' : 'grid_off' }}</i></button><button type="button" class="lab_light" :title="bright ? 'Fond sombre' : 'Fond clair'" @click="bright = !bright"><i class="material-icons">{{ bright ? 'dark_mode' : 'light_mode' }}</i></button></div>
			<label v-show="!empty && kind == 'tooltip'">Texte de l'aperçu
				<textarea ref="text" rows="5" spellcheck="false" v-model="text" @input="type" @change="keepText" @keydown="stopKeys"></textarea>
				<small>Couleurs : &amp;6 or, &amp;b turquoise, &amp;7 gris, &amp;c rouge, &amp;l gras…</small>
			</label>
			<label v-show="!empty && kind == 'gui'">Titre de la fenêtre
				<input ref="title" type="text" spellcheck="false" v-model="title" @change="keepTitle" @keydown="stopKeys">
			</label>
			<div class="lab_more">
				<button type="button" v-if="missing" data-lab="add-tooltip" @click="add('tooltip')">{{ missing }}</button>
				<button type="button" v-if="!has.gui" data-lab="add-gui" @click="add('gui')">Ajouter une GUI</button>
				<button type="button" v-if="corner && kind == 'gui'" data-lab="center" title="Fait de la place tout autour, pour des décors qui dépassent" @click="center">Centrer la fenêtre</button>
				<button type="button" v-if="!empty" class="lab_export" data-lab="export" @click="askPack">Exporter le pack</button>
			</div>
		</div>`,
};

export function setupInterfacePanel() {
	new Panel('lab_interface_preview', {
		icon: 'visibility',
		name: 'Aperçu en jeu',
		growable: true, resizable: true,
		condition: () => Format?.id == FORMAT,
		default_position: { slot: 'left_bar', float_position: [0, 0], float_size: [380, 560], height: 560, sidebar_index: 0 },
		component: component as any,
	} as any);
	Blockbench.on('edit_texture finished_edit undo redo select_texture select_project load_undo_save update_texture_selection' as any, refreshPreview);
}
