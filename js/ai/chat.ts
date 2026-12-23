/** The chat column: what the user sees of Claude. */
import { DOMPurify, marked, Vue } from '../lib/libs';
import { Interface, resizeWindow } from '../interface/interface';
import { setupAim } from './aim.ts';
import { boundsOf, nameOfPixels, readPixels } from './area.ts';
import { labelOfKeys, readKeys, setupKeys, signKeys } from './keys.ts';
import { setupBuild } from './build.ts';
import { ipcRenderer } from '../native_apis';
import { store, stored } from './files.ts';
import { later } from './later.ts';
import { Tour } from './home/tour.ts';
import { setupInterfacePanel } from './interface/panel.ts';
import { isInterface, setupInterfaceProject, SHEETS } from './interface/project.ts';
import { startProject } from './kind.ts';
import { askSaveStyle, manageStyles } from './styles/dialogs.ts';
import { Styles } from './styles/library.ts';
import { TITLE } from './in_game/portable.ts';
import { canSend } from './in_game/send.ts';
import { ask, tryInGame } from './in_game/ask.ts';
import { canShow, play, show } from './outcome.ts';
import { Picker, type Choice } from './picker.ts';
import { saveSettings, setupTurns, state, Turn, type AttachedImage, type Request } from './turn.ts';
import type { Item } from './conversations.ts';
import type { Area, FaceKey, Target, Usage } from './types.ts';

const FACE_NAMES: Record<FaceKey, string> = { north: 'nord', south: 'sud', east: 'est', west: 'ouest', up: 'dessus', down: 'dessous' };
const MODELS: Choice[] = [
	{ id: 'claude-fable-5-2', name: 'Fable 5.2', hint: 'Le plus fort, pour les très grosses pièces. Consomme le plus.' },
	{ id: 'claude-opus-5-6', name: 'Opus 5.6', hint: 'Conseillé : très bon en 3D, consommation raisonnable.' },
	{ id: 'claude-sonnet-5-6', name: 'Sonnet 5.6', hint: 'Plus économique, bien pour les pièces simples.' },
	{ id: 'claude-haiku-5-5', name: 'Haiku 5.5', hint: 'Le plus léger, pour de petites retouches.' },
];
const EFFORTS: Choice[] = [
	{ id: 'low', name: 'Faible', hint: 'Rapide et économique.' },
	{ id: 'medium', name: 'Moyen', hint: 'Bien pour la plupart des demandes.' },
	{ id: 'high', name: 'Élevé', hint: 'Plus soigné, plus lent.' },
	{ id: 'xhigh', name: 'Très élevé', hint: 'Pour les pièces difficiles.' },
	{ id: 'max', name: 'Maximum', hint: 'Sans compter ni le temps ni les tokens.' },
];
/** What Claude Code is set to, for the choice that follows it */
const defaults = Vue.observable({ model: '', effort: '' });
const nameOf = (choices: Choice[], id: string) => choices.find(choice => choice.id == id || choice.name.toLowerCase().startsWith(id + ' '))?.name ?? id;
const FLAT_IDEAS = ['Un tooltip assorti à cet objet', 'Un coffre de 3 rangées en bois sombre', 'Une GUI de forge avec une flèche'];
const IDEAS = ['Une épée de glace', 'Un coffre au trésor en bois et en or', 'Un petit robot avec une antenne'];
const MODEL_IDEAS = ['Ajoute des détails sans changer la forme', 'Refais la texture avec plus de relief', 'Fais un tooltip assorti'];
const MOVE_IDEAS = ["Une animation d'attente, en boucle", 'Une animation de marche', "Une animation d'attaque"];
const PAINT_IDEAS = ['Marque davantage les ombres et les reflets', "Donne à la texture un aspect usé", 'Change les couleurs, garde la forme'];
const MAX_CHIPS = 4;
const MAX_IMAGES = 5;
const MAX_IMAGE_SIDE = 1568; // Claude shrinks anything bigger
const MIN_WIDTH = 280;
const MIN_CENTER = 420;

/** `sign` tells two areas or two sets of keys apart */
interface Chip { uuid: string, name: string, face?: FaceKey, sign?: string }

/** What was being written in each tab. The start screen has its own. */
const drafts = new Map<string, { text: string, images: AttachedImage[] }>();

/** The style chosen in each tab */
const tab_styles = new Map<string, string>();

const layout = stored('lab_chat_layout', { open: true, width: 340 });

function applyLayout() {
	const width = Math.round(Math.max(MIN_WIDTH, Math.min(layout.width, window.innerWidth * 0.5)));
	document.body.classList.toggle('ai-open', layout.open);
	document.body.style.setProperty('--ai-width', width + 'px');
	const left = Interface.getModeData()?.left_bar_width ?? Interface.data.left_bar_width;
	const right = Prop.show_right_bar ? Interface.getModeData()?.right_bar_width ?? Interface.data.right_bar_width : 0;
	Interface.chat_needs_room = layout.open && window.innerWidth - width - left - right < MIN_CENTER;
}

const AREA = 'area';
/** The pixels selected with the paint tools, unless that is all of them */
function readArea(): Area | null {
	const texture = Texture.selected as any, selection = texture?.selection;
	if (!texture?.lab_sheet || !selection?.is_custom) return null;
	const boxes = selection.toBoxes().map((box: number[]) => [...box]).filter(([, , w, h]: number[]) => w && h);
	return boxes.length ? { sheet: texture.lab_sheet, boxes } : null;
}

/** What the user has selected in the editor. A selected group stands for its content. */
function readSelection(): Chip[] {
	if (!Project) return [];
	const area = isInterface() && readArea(), pixels = isInterface() ? null : readPixels(), keys = isInterface() ? null : readKeys();
	if (keys) return [{ uuid: AREA, name: labelOfKeys(keys), sign: signKeys(keys) }];
	if (area || pixels) {
		const { w, h } = boundsOf(area || pixels);
		return [{ uuid: AREA, name: `${area ? `Zone ${SHEETS[area.sheet].of}` : nameOfPixels(pixels)}, ${w} × ${h}`, sign: (area || pixels).boxes.join() }];
	}
	const groups = Group.multi_selected as Group[];
	const inside = (node: any): boolean => node.parent instanceof Group && (groups.includes(node.parent) || inside(node.parent));
	return [...groups, ...Outliner.selected as any[]]
		.filter(node => !inside(node))
		.map(node => ({ uuid: node.uuid, name: node.name }));
}

async function readImage(file: Blob): Promise<AttachedImage> {
	const bitmap = await createImageBitmap(file);
	const draw = (side: number, type?: string) => {
		const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(bitmap.width * scale));
		canvas.height = Math.max(1, Math.round(bitmap.height * scale));
		canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		return canvas.toDataURL(type, 0.9);
	};
	let url = draw(MAX_IMAGE_SIDE);
	if (url.length > 3_000_000) url = draw(MAX_IMAGE_SIDE, 'image/jpeg');
	const [, mimeType, data] = url.match(/^data:([^;]+);base64,(.*)$/s);
	const thumb = draw(160);
	bitmap.close();
	return { data, mimeType, thumb };
}

const duration = (seconds: number) => seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')}`;
const imagesIn = (data: DataTransfer | null) => Array.from(data?.files ?? []).filter(file => file.type.startsWith('image/'));

/** Something Claude said. On its own, so that it is only worked out again when its text changes. */
const Words = {
	props: { text: String },
	computed: {
		html(): string {
			return DOMPurify.sanitize(marked(this.text) as string, {
				ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr'],
				ALLOWED_ATTR: [],
			});
		},
	},
	template: '<div class="ai_claude" data-ai="claude" v-html="html"></div>',
};

const component = {
	components: { 'ai-pick': Picker, 'ai-words': Words },
	data: () => ({
		state, layout,
		text: '',
		images: [] as AttachedImage[],
		selection: [] as Chip[],
		/** Faces clicked while aiming at faces, per cube. Blockbench notes a face on every click, so its record says nothing. */
		faces: {} as Record<string, FaceKey[]>,
		face_mode: false,
		ignored: [] as string[],
		project_open: false,
		tab: '',
		can_work: true,
		flat: false,
		dragging: false,
		can_retry: false,
		/** What is open: decides the examples */
		mode: '',
		has_model: false,
		/** The last message can be undone or done again */
		step: null as 'undo' | 'redo' | null,
		can_see: false,
		can_try: false,
		style: '',
		can_keep: false,
		clock: 0,
		scrolled_up: false,
		/** Which earlier message the up arrow has brought back, counted from the last */
		recalled: -1,
		MAX_CHIPS,
	}),
	computed: {
		models(): Choice[] {
			const name = defaults.model && nameOf(MODELS, defaults.model);
			return [{ id: '', name: 'Par défaut', short: name || 'Modèle par défaut', hint: name ? `Comme dans Claude Code : ${name}.` : 'Comme dans Claude Code.' }, ...MODELS];
		},
		efforts(): Choice[] {
			const name = defaults.effort && nameOf(EFFORTS, defaults.effort);
			return [{ id: '', name: 'Par défaut', short: name ? 'Effort ' + name.toLowerCase() : 'Effort par défaut', hint: name ? `Comme dans Claude Code : ${name.toLowerCase()}.` : 'Comme dans Claude Code.' },
				...EFFORTS.map(choice => ({ ...choice, short: 'Effort ' + choice.name.toLowerCase() }))];
		},
		styles(): Choice[] {
			const list = Styles.all();
			return [
				{ id: '', name: 'Aucun style', short: 'Style', hint: list.length ? '' : 'Un style reprend le look d\'un de tes modèles.' },
				...list.map(({ id, name, picture }) => ({ id, name, picture })),
				...(this.can_keep ? [{ id: '+save', name: 'Enregistrer ce modèle comme style…', icon: 'add' }] : []),
				...(list.length ? [{ id: '+manage', name: 'Gérer mes styles…', icon: 'edit' }] : []),
			];
		},
		chips(): Chip[] {
			return this.selection.flatMap((part: Chip): Chip[] => {
				if (this.ignored.includes(part.uuid)) return [];
				const faces = this.face_mode ? this.faces[part.uuid] : null;
				return faces?.length ? faces.map((face: FaceKey) => ({ ...part, face })) : [part];
			});
		},
		ideas(): string[] {
			if (this.flat) return FLAT_IDEAS;
			if (!this.has_model) return IDEAS;
			return this.mode == 'animate' ? MOVE_IDEAS : this.mode == 'paint' ? PAINT_IDEAS : MODEL_IDEAS;
		},
		elapsed(): string { return duration(Math.max(0, Math.round((this.clock - this.state.now.since) / 1000))); },
		sent(): string[] {
			const { now } = this.state;
			return [...this.items.filter((item: Item) => item.role == 'user'), ...now.waiting].map(({ text }: { text: string }) => text).filter(Boolean).reverse();
		},
		items() { return this.state.now.conversation?.items ?? []; },
		can_send() { return this.can_work && !!(this.text.trim() || this.images.length); },
		placeholder() {
			if (!this.project_open) return 'Décris ce que tu veux créer';
			if (this.state.now.busy) return 'Écris la suite : elle partira quand Claude aura fini';
			return this.chips.length ? 'Que veux-tu changer dans la sélection ?' : 'Décris ce que tu veux créer ou changer';
		},
	},
	watch: {
		text() { this.$nextTick(this.fitInput); },
		items: { deep: true, handler() { this.follow(); } },
		'state.now.activity'() { this.follow(); },
		'state.now.busy'() {
			this.can_retry = Turn.canRetry();
			this.clock = Date.now();
			this.readOutcome();
		},
		'state.now.outcome'() { this.readOutcome(); },
		'state.now.returned'() { this.takeBack(); },
		'state.now.waiting'() { this.follow(); },
		'state.now.conversation'() {
			this.can_retry = Turn.canRetry();
			this.$nextTick(this.toBottom);
		},
	},
	mounted() {
		setInterval(() => { if (this.state.now.busy) this.clock = Date.now(); }, 1000);
	},
	methods: {
		usageText: ({ usage: { written, read }, seconds }: { usage: Usage, seconds?: number }) => `${seconds ? duration(seconds) + ' · ' : ''}${written.toLocaleString('fr')} tokens écrits, ${read.toLocaleString('fr')} lus`,
		usageDetail: ({ cached }: Usage) => `Et ${cached.toLocaleString('fr')} relus depuis la mémoire de Claude, qui comptent très peu`,
		chipLabel: (chip: Chip) => chip.face ? `${chip.name} · face ${FACE_NAMES[chip.face]}` : chip.name,
		target(): Target | null {
			if (!this.chips.length) return null;
			const target: Target = { nodes: [], faces: {} };
			if (this.chips[0].uuid == AREA) return isInterface() ? { ...target, area: readArea() } : { ...target, ...(Modes.animate ? { keys: readKeys() } : { pixels: readPixels() }) };
			for (const { uuid, face } of this.chips as Chip[]) {
				if (!target.nodes.includes(uuid)) target.nodes.push(uuid);
				if (face) (target.faces[uuid] ??= []).push(face);
			}
			return target;
		},
		refresh() {
			const sign = () => this.selection.map((part: Chip) => part.uuid + (part.sign ?? '')).join(), before = sign();
			this.openDraft(Project ? Project.uuid : '');
			this.takeBack();
			this.mode = Project ? (Modes.selected as Mode)?.id ?? '' : '';
			this.has_model = !!Project && Outliner.elements.length > 0;
			this.can_try = canSend();
			this.can_keep = Styles.canSave();
			document.getElementById('lab_in_game_open').hidden = !this.can_try;
			this.readOutcome();
			this.project_open = !!Project;
			this.flat = isInterface();
			this.can_work = !Project || this.flat || !!(Format.edit_mode && !Format.image_editor);
			this.selection = readSelection();
			if (sign() != before) this.ignored = [];
		},
		openDraft(tab: string) {
			if (tab == this.tab) return;
			// A closed tab does not come back
			if (!this.tab || ModelProject.all.some(project => project.uuid == this.tab)) {
				drafts.set(this.tab, { text: this.text, images: this.images });
				tab_styles.set(this.tab, this.style);
			} else tab_styles.delete(this.tab);
			const { text, images } = drafts.get(tab) ?? { text: '', images: [] };
			drafts.delete(tab);
			Object.assign(this, { tab, text, images, recalled: -1, style: tab_styles.get(tab) ?? '' });
		},
		readOutcome() {
			const { outcome } = this.state.now;
			this.step = Turn.step();
			this.can_see = !!outcome && canShow(outcome);
		},
		see() { show(this.state.now.outcome); },
		play,
		tryInGame,
		toggleStep: () => Turn.toggleStep(),
		/** Messages that never left go back to the text box, before what is there */
		takeBack() {
			const { returned } = this.state.now;
			// Right after a change of tab the text box still belongs to the other one; `refresh` calls again
			if (returned.length && this.tab == (Project ? Project.uuid : '')) this.putBack(returned.splice(0));
		},
		putBack(requests: Request[]) {
			this.text = [...requests.map(({ text }) => text), this.text].filter(text => text.trim()).join('\n\n');
			this.images = [...requests.flatMap(({ images }) => images ?? []), ...this.images].slice(0, MAX_IMAGES);
		},
		editWaiting(index: number) {
			this.putBack(this.state.now.waiting.splice(index, 1));
			this.$refs.input.focus();
		},
		clearChips() { this.ignored = this.selection.map((part: Chip) => part.uuid); },
		/** Arrows go through the messages sent before, as long as nothing else is written */
		recall(event: KeyboardEvent): boolean {
			if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
			const { sent } = this, at = event.key == 'ArrowUp' ? this.recalled + 1 : this.recalled - 1;
			if (this.recalled < 0 ? this.text || event.key != 'ArrowUp' : this.text != sent[this.recalled]) return false;
			if (at >= sent.length) return true;
			this.recalled = at;
			this.text = sent[at] ?? '';
			this.$nextTick(() => this.$refs.input.setSelectionRange(this.text.length, this.text.length));
			return true;
		},
		onCanvasSelect({ element, face, event }: any) {
			if (!this.face_mode || !(element instanceof Cube) || !face) return;
			const several = event?.ctrlKey || event?.shiftKey || Pressing.ctrl || Pressing.shift;
			const list: FaceKey[] = several ? [...(this.faces[element.uuid] ?? [])] : [];
			if (!list.includes(face)) list.push(face);
			this.faces = several ? { ...this.faces, [element.uuid]: list } : { [element.uuid]: list };
			this.ignored = this.ignored.filter((uuid: string) => uuid != element.uuid);
		},
		removeChip(chip: Chip) {
			const rest = chip.face ? this.faces[chip.uuid].filter((face: FaceKey) => face != chip.face) : [];
			this.faces = { ...this.faces, [chip.uuid]: rest };
			if (!rest.length) this.ignored.push(chip.uuid);
		},
		toggleFaces() {
			this.face_mode = !this.face_mode;
			this.faces = {};
			// The move arrows cover the middle of the selected part and would catch the click
			(Transformer as any).aiming_faces = this.face_mode;
			Transformer.updateSelection();
		},
		async submit(redo = false) {
			if (redo ? this.state.now.busy || !this.chips.length : !this.can_send) return;
			if (!Project) {
				const { text, images, style } = this;
				if (!startProject()) return;
				this.text = '';
				this.images = [];
				this.refresh();
				Object.assign(this, { text, images, style });
				tab_styles.delete('');
			}
			this.style = Styles.namedIn(this.text)?.id ?? (Styles.get(this.style) ? this.style : '');
			this.recalled = -1;
			const request = { text: this.text.trim(), images: this.images, target: this.target(), redo, style: this.style };
			this.text = '';
			this.images = [];
			await Turn.send(request);
		},
		stop(event: MouseEvent) {
			// Stop takes the place of Send: the second click of a double click is not meant for it
			if (event.detail > 1) return;
			Turn.stop();
			this.$refs.input.focus(); // the button goes away, and the keyboard would go to the editor
		},
		retry: () => Turn.retry(),
		async clear() {
			await Turn.clear();
			this.$refs.input.focus();
		},
		saveSettings,
		pickStyle(id: string) {
			if (id == '+save') askSaveStyle();
			else if (id == '+manage') manageStyles();
			else this.style = id;
		},
		useIdea(idea: string) {
			this.text = idea;
			this.$refs.input.focus();
		},
		onKey(event: KeyboardEvent) {
			// The editor listens on the document: keep its shortcuts out of the text, except those that act on the project
			const ctrl = event.ctrlKey || event.metaKey;
			const key = event.key.toLowerCase();
			if (ctrl && key == 's') return;
			event.stopPropagation();
			if (key == 'escape' && event.target == this.$refs.input) this.$refs.input.blur();
			if ((key == 'arrowup' || key == 'arrowdown') && event.target == this.$refs.input && this.recall(event)) event.preventDefault();
			if (ctrl && !this.text && (key == 'z' || key == 'y')) {
				event.preventDefault();
				if (Project) key == 'y' || event.shiftKey ? Undo.redo() : Undo.undo();
			}
		},
		onEnter(event: KeyboardEvent) {
			if (event.shiftKey || event.isComposing) return;
			event.preventDefault();
			this.submit();
		},
		async addImages(files: File[]) {
			for (const file of files) {
				if (this.images.length >= MAX_IMAGES) {
					Blockbench.showQuickMessage(`${MAX_IMAGES} images au maximum par message`, 1600);
					break;
				}
				try {
					this.images.push(await readImage(file));
				} catch {
					Blockbench.showQuickMessage(`L'image « ${file.name} » n'est pas lisible`, 1600);
				}
			}
		},
		onPaste(event: ClipboardEvent) {
			const files = imagesIn(event.clipboardData);
			// Office apps add a picture of the text they copy
			if (!files.length || event.clipboardData.getData('text/plain')) return;
			event.preventDefault();
			this.addImages(files);
		},
		onDrag(event: DragEvent) {
			if (!Array.from(event.dataTransfer?.items ?? []).some(item => item.kind == 'file' && item.type.startsWith('image/'))) return;
			event.preventDefault();
			event.stopPropagation();
			this.dragging = true;
		},
		onDrop(event: DragEvent) {
			this.dragging = false;
			const files = imagesIn(event.dataTransfer);
			if (!files.length) return;
			event.preventDefault();
			event.stopPropagation();
			this.addImages(files);
		},
		pickImages(event: Event) {
			const input = event.target as HTMLInputElement;
			this.addImages(Array.from(input.files));
			input.value = '';
		},
		fitInput() {
			const { input } = this.$refs;
			input.style.height = 'auto';
			input.style.height = Math.min(input.scrollHeight + 2, 180) + 'px';
		},
		/** Keeps the newest message in sight, unless the user scrolled up to read. */
		follow() {
			const list = this.$refs.messages as HTMLElement;
			if (!list || list.scrollHeight - list.scrollTop - list.clientHeight > 80) return;
			this.$nextTick(() => { list.scrollTop = list.scrollHeight; });
		},
		toBottom() { this.$refs.messages.scrollTop = 1e9; },
		onScroll() {
			const list = this.$refs.messages as HTMLElement;
			this.scrolled_up = list.scrollHeight - list.scrollTop - list.clientHeight > 80;
		},
		startResize(event: PointerEvent) {
			const handle = event.target as HTMLElement;
			handle.setPointerCapture(event.pointerId);
			const move = (e: PointerEvent) => {
				layout.width = Math.max(MIN_WIDTH, Math.min(window.innerWidth * 0.5, window.innerWidth - e.clientX));
				applyLayout();
				resizeWindow();
			};
			handle.addEventListener('pointermove', move);
			handle.addEventListener('lostpointercapture', () => {
				handle.removeEventListener('pointermove', move);
				store('lab_chat_layout', layout);
			}, { once: true });
		},
		toggle: () => Chat.toggle(),
	},
	template: `
		<div id="ai_chat" :class="{dragging}" @keydown="onKey" @dragover="onDrag" @dragleave="dragging = false" @drop="onDrop">
			<div class="ai_resizer" @pointerdown.prevent="startResize"></div>
			<section data-ai="panel" aria-label="Chat avec Claude">
				<header class="ai_bar">
					<h2>Claude</h2>
					<button type="button" data-ai="new" title="Nouvelle conversation" :disabled="state.now.busy || !items.length" @click="clear"><i class="material-icons">add_comment</i></button>
					<button type="button" data-ai="fold" title="Replier le chat" @click="toggle"><i class="material-icons">chevron_right</i></button>
				</header>
				<div class="ai_messages" data-ai="messages" ref="messages" aria-live="polite" @scroll="onScroll">
					<div class="ai_empty" v-if="!items.length">
						<p v-if="flat">Dis à Claude quel tooltip ou quelle GUI tu veux. Pour changer un endroit précis, entoure-le d'abord avec l'outil de sélection.</p>
						<p v-else>Dis à Claude ce que tu veux modéliser. Pour changer une partie, sélectionne-la d'abord.</p>
						<button type="button" v-for="idea in ideas" @click="useIdea(idea)">{{ idea }}</button>
					</div>
					<template v-for="(item, index) in items">
						<div v-if="item.role == 'user'" class="ai_user" data-ai="user">
							<div class="ai_about" v-if="item.redo || (item.targets && item.targets.length)"><b v-if="item.redo">Refaire</b> {{ (item.targets || []).join(', ') }}</div>
							<div class="ai_about" v-if="item.style">Style : {{ item.style }}</div>
							<div class="ai_thumbs" v-if="item.thumbs && item.thumbs.length"><img v-for="thumb in item.thumbs" :src="thumb" alt="Image jointe"></div>
							<div v-if="item.text">{{ item.text }}</div>
						</div>
						<ai-words v-else-if="item.role == 'claude'" :text="item.text"></ai-words>
						<div v-else-if="item.role == 'action'" class="ai_action" data-ai="action"><i class="material-icons" aria-hidden="true">check</i><span>{{ item.text }}</span></div>
						<div v-else-if="item.role == 'usage'" class="ai_usage" data-ai="usage" :title="usageDetail(item.usage)">{{ usageText(item) }}</div>
						<div v-else class="ai_notice" data-ai="notice">
							<span>{{ item.text }}</span>
							<button type="button" data-ai="retry" v-if="item.retry && can_retry && !state.now.busy && index == items.length - 1" @click="retry">Réessayer</button>
						</div>
					</template>
					<div class="ai_status" data-ai="status" v-if="state.now.busy"><span class="ai_spinner"></span><span>{{ state.now.stopping ? 'Arrêt' : state.now.activity || 'Claude réfléchit' }}…</span><span class="ai_time" aria-hidden="true">{{ elapsed }}</span></div>
					<div class="ai_after" v-else-if="state.now.outcome && (can_see || step || can_try || state.now.outcome.animations.length)">
						<button type="button" data-ai="see" v-if="can_see" title="Sélectionner ce que Claude a changé" @click="see"><i class="material-icons" aria-hidden="true">center_focus_weak</i>Voir</button>
						<template v-if="step != 'redo'"><button type="button" data-ai="play" v-for="animation in state.now.outcome.animations.slice(0, 4)" :key="animation.uuid" title="Jouer cette animation" @click="play(animation.uuid)"><i class="material-icons" aria-hidden="true">play_arrow</i><span>{{ animation.name }}</span></button></template>
						<button type="button" data-ai="try" v-if="can_try && step != 'redo'" title="Ouvrir Minecraft pour l'essayer" @click="tryInGame"><i class="material-icons" aria-hidden="true">sports_esports</i>Tester en jeu</button>
						<button type="button" data-ai="undo" v-if="step == 'undo'" title="Annuler tout ce que ce message a changé" @click="toggleStep"><i class="material-icons" aria-hidden="true">undo</i>Annuler</button>
						<button type="button" data-ai="redo-change" v-if="step == 'redo'" title="Remettre ce que ce message a changé" @click="toggleStep"><i class="material-icons" aria-hidden="true">redo</i>Rétablir</button>
					</div>
					<div v-for="(request, index) in state.now.waiting" class="ai_user ai_waiting" data-ai="waiting">
						<span>{{ request.text || 'Image' }}</span>
						<button type="button" title="Reprendre ce message dans la zone de texte" @click="editWaiting(index)"><i class="material-icons" aria-hidden="true">edit</i></button>
					</div>
				</div>
				<button type="button" class="ai_bottom" data-ai="bottom" v-if="scrolled_up" title="Aller au dernier message" @click="toBottom"><i class="material-icons">arrow_downward</i></button>

				<footer>
					<p class="ai_hint" v-if="!can_work">Claude ne sait pas encore travailler dans ce type de projet.</p>
					<div class="ai_chips" v-if="chips.length">
						<span v-for="chip in chips.slice(0, MAX_CHIPS)" :key="chip.uuid + (chip.face || '')" class="ai_chip" data-ai="chip"><span>{{ chipLabel(chip) }}</span><button type="button" :aria-label="'Ne pas viser ' + chip.name" @click="removeChip(chip)"></button></span>
						<span v-if="chips.length > MAX_CHIPS" class="ai_more">et {{ chips.length - MAX_CHIPS }} de plus</span>
						<button type="button" class="ai_clear" data-ai="clear-chips" v-if="chips.length > 1" title="Ne rien viser : la demande portera sur tout le modèle" @click="clearChips">Tout retirer</button>
					</div>
					<div class="ai_images" v-if="images.length">
						<span v-for="(image, index) in images" data-ai="image"><img :src="image.thumb" alt="Image à envoyer"><button type="button" aria-label="Retirer l'image" @click="images.splice(index, 1)"></button></span>
					</div>
					<textarea ref="input" data-ai="input" rows="2" v-model="text" :placeholder="placeholder" @keydown.enter="onEnter" @paste.stop="onPaste"></textarea>
					<div class="ai_buttons">
						<button type="button" class="ai_icon" title="Joindre une image" @click="$refs.file.click()"><i class="material-icons">image</i></button>
						<input type="file" ref="file" accept="image/*" multiple hidden @change="pickImages">
						<button type="button" class="ai_icon" data-ai="face-mode" v-if="project_open && !flat" title="Cibler la face : clique ensuite sur une face du modèle" :aria-pressed="String(face_mode)" @click="toggleFaces"><i class="material-icons">select_all</i></button>
						<button type="button" data-ai="redo" v-if="project_open && !state.now.busy" title="Demander une autre version de la sélection" :disabled="!chips.length || !can_work" @click="submit(true)">Refaire</button>
						<button v-if="state.now.busy && can_send" key="later" type="button" class="ai_later" data-ai="send" title="Partira quand Claude aura fini" @click="submit()">Envoyer après</button>
						<button v-if="state.now.busy" key="main" type="button" class="ai_main" data-ai="stop" :disabled="state.now.stopping" @click="stop">Stop</button>
						<button v-else key="main" type="button" class="ai_main" data-ai="send" :disabled="!can_send" @click="submit()">Envoyer</button>
					</div>
					<div class="ai_choices">
						<ai-pick quiet data-ai="model" label="Modèle de Claude" :choices="models" v-model="state.settings.model" @input="saveSettings"></ai-pick>
						<ai-pick quiet data-ai="effort" label="Effort de Claude" :choices="efforts" v-model="state.settings.effort" @input="saveSettings"></ai-pick>
						<ai-pick quiet data-ai="style" label="Style à suivre" :choices="styles" :value="style" @input="pickStyle"></ai-pick>
					</div>
				</footer>
			</section>
		</div>`,
};

let view: any;

export const Chat = {
	target: (): Target | null => view.target(),
	focus() {
		if (layout.open) view.$refs.input.focus();
		else Chat.toggle();
	},
	toggle() {
		layout.open = !layout.open;
		store('lab_chat_layout', layout);
		applyLayout();
		resizeWindow();
		if (layout.open) view.$nextTick(() => view.$refs.input.focus());
	},
};

export function setupChat() {
	setupAim();
	setupKeys();
	setupBuild();
	setupInterfaceProject();
	setupInterfacePanel();
	setupTurns();
	const mount = document.createElement('div');
	document.body.append(mount);
	view = new Vue({ ...component, el: mount } as any);

	Tour.openFirstTime();
	ipcRenderer.invoke('ai:defaults').then((found: any) => Object.assign(defaults, { model: found.model ?? '', effort: found.effort ?? '' }));

	const button = document.createElement('div');
	button.id = 'ai_chat_open';
	button.className = 'tool';
	button.title = 'Afficher ou masquer le chat';
	button.innerHTML = '<i class="material-icons icon">forum</i>';
	button.addEventListener('click', Chat.toggle);
	document.getElementById('settings_profiles_header_menu').before(button);
	const game = document.createElement('div');
	game.id = 'lab_in_game_open';
	game.className = 'tool';
	game.title = TITLE;
	game.hidden = true;
	game.innerHTML = '<i class="material-icons icon">sports_esports</i>';
	game.addEventListener('click', () => tryInGame());
	game.addEventListener('contextmenu', () => ask());
	button.before(game);

	const refresh = () => view.refresh(), soon = later(refresh);
	Blockbench.on('update_selection select_project setup_project new_project unselect_project select_no_project finished_edit undo redo update_texture_selection update_keyframe_selection finished_selection_change select_animation', soon);
	Blockbench.on('canvas_select', data => {
		view.onCanvasSelect(data);
		soon();
	});
	window.addEventListener('resize', () => {
		const before = Interface.chat_needs_room;
		applyLayout();
		if (Interface.chat_needs_room != before) resizeWindow();
	});
	Blockbench.on('select_mode', () => setTimeout(() => { applyLayout(); resizeWindow(); refresh(); }, 0));
	applyLayout();
	resizeWindow();
	refresh();
}
