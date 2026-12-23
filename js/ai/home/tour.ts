/** The presentation of the app, in six steps, around one robot. Shown the first time, and again from the start screen or the Help menu. */
import { ipcRenderer } from '../../native_apis';
import { Vue } from '../../lib/libs';
import { drawPixels, type Picture } from './pixels.ts';
import { getStage, type Lines, type Stage, type View } from './stage.ts';

const KEY = 'lab_tour_seen';
const STEPS: { id: View & Picture, name: string, title: string, text: string }[] = [
	{ id: 'describe', name: 'Décrire', title: 'Décris-le, Claude le construit', text: "Écris dans le chat ce que tu veux, avec une image de référence si tu en as une. Claude choisit le type de projet, pose les cubes, peint la texture et crée les animations." },
	{ id: 'retouch', name: 'Retoucher', title: 'Montre ce qui doit changer', text: "Sélectionne une pièce, quelques pixels ou un bout d'animation, puis dis ce que tu veux : Claude ne touche à rien d'autre. Essaie ici, clique sur une partie du robot." },
	{ id: 'animate', name: 'Animer', title: 'Anime, et garde la main', text: "Claude crée les animations, et tu les corriges sur la ligne de temps. Déplacer, peindre, texturer : tous les outils de Blockbench sont là, et Claude repart de ton travail sans l'écraser." },
	{ id: 'interface', name: 'Interfaces', title: 'Dessine aussi les interfaces', text: "Les GUI et les tooltips ont leur propre type de projet, avec un aperçu comme en jeu. Un décor peut dépasser de la fenêtre, et tout s'exporte en pack de ressources." },
	{ id: 'game', name: 'En jeu', title: 'Essaie-le dans Minecraft', text: "La manette, en haut à droite, ouvre un monde de test avec ton modèle devant toi, animations comprises. Un panneau dans le jeu montre ce qu'il faut pour corriger. S'il n'y a pas de Minecraft prêt sur ton ordinateur, 3D-Lab télécharge le sien." },
	{ id: 'settings', name: 'Réglages', title: 'Règle ton atelier', text: 'Tout cela se change aussi plus tard, dans Fichier > Préférences.' },
];
const PROMPT = "Un robot complet, un monstre de style fantasy, tout en gris, avec les animations idle, resting, attack et die";
const TINTS = [{ name: 'Or', color: '#e8b13a' }, { name: 'Cuivre', color: '#c96f45' }, { name: 'Glace', color: '#6fc3ee' }];
const PLAYS = [{ id: 'idle', name: 'Attente' }, { id: 'resting', name: 'Repos' }, { id: 'attack', name: 'Attaque' }, { id: 'die', name: 'Mort' }];
const INTERFACES = [{ name: 'Coffre aux améthystes', image: './assets/examples/coffre.png' }, { name: 'Forge naine', image: './assets/home/forge.png' }];
const LINES: { id: Lines, name: string }[] = [{ id: 'hitbox', name: 'Hitbox' }, { id: 'cubes', name: 'Cubes' }, { id: 'pivots', name: 'Pivots' }];
const THEMES = [{ id: 'default', name: 'Sombre' }, { id: 'default_light', name: 'Clair' }, { id: 'contrast', name: 'Contraste' }];

const component = {
	data: () => ({
		STEPS, PROMPT, TINTS, PLAYS, INTERFACES, LINES, THEMES,
		at: 0,
		stage_ready: true,
		picked: '', tinted: [] as string[], playing: 'idle', shown: 0, lines: ['hitbox'] as Lines[],
		claude: 'asking' as 'asking' | 'ready' | 'missing',
		theme: CustomTheme.selected.id == 'dark' ? 'default' : CustomTheme.selected.id, // `dark` until a theme is chosen
		keymap: 'default', keymaps: { default: tl('action.load_keymap.default'), mouse: tl('action.load_keymap.mouse'), blender: 'Blender', cinema4d: 'Cinema 4D', maya: 'Maya' },
		language: Language.code, first_language: Language.code, languages: Language.options,
	}),
	computed: {
		step(): typeof STEPS[number] { return STEPS[this.at]; },
	},
	watch: {
		keymap(id: string, before: string) { if (!Keybinds.loadKeymap(id, true)) this.keymap = before; },
		language(code: string) { settings.language.set(code); Settings.save(); },
	},
	methods: {
		tl, drawPixels,
		go(at: number) {
			if (at < 0 || at == this.at) return;
			if (at >= STEPS.length) return Tour.close();
			this.at = at;
			this.show();
			this.$nextTick(() => this.$refs.title.focus());
		},
		show() {
			this.picked = ''; this.playing = 'idle'; this.lines = ['hitbox'];
			Tour.stage?.show(this.step.id);
			if (this.step.id == 'settings') this.askClaude();
		},
		async askClaude() {
			this.claude = 'asking';
			this.claude = await ipcRenderer.invoke('ai:installed') ? 'ready' : 'missing';
		},
		skip: () => Tour.close(),
		rebuild: () => Tour.stage?.rebuild(),
		tint(color: string | null) { Tour.stage?.tint(this.picked, color); this.tinted = Tour.stage?.tinted ?? []; },
		play(id: string) { this.playing = id; Tour.stage?.play(id); },
		toggleLines(id: Lines) { this.lines = LINES.map(line => line.id).filter(line => (line == id) != this.lines.includes(line)); Tour.stage?.setLines(this.lines); },
		setTheme(id: string) {
			const theme = CustomTheme.themes.find((theme: any) => theme.id == id);
			if (theme) { CustomTheme.loadTheme(theme); this.theme = id; Tour.stage?.wake(); }
		},
		reload: () => Blockbench.reload(),
		openLink: (link: string) => Blockbench.openLink(link),
		frame() {
			const stage = Tour.stage, narrow = window.innerWidth < 760;
			if (!stage) return;
			stage.focus = narrow ? { x: 0.5, y: 0.66, width: 0.9 } : { x: 0.71, y: 0.45, width: 0.5 };
			stage.resize();
		},
		grab(event: PointerEvent) {
			const stage = Tour.stage;
			if (!stage || event.button) return;
			let last = event.clientX, moved = 0;
			const move = (e: PointerEvent) => { moved += Math.abs(e.clientX - last); if (moved > 4) stage.turn(last - e.clientX); last = e.clientX; };
			const up = (e: PointerEvent) => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (moved <= 4) stage.click(e.clientX, e.clientY); };
			window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
		},
		hover(event: PointerEvent) { if (!event.buttons) Tour.stage?.point(event.clientX, event.clientY); },
	},
	async mounted() {
		this.$refs.title.focus();
		const stage = await getStage();
		if (!this.$el.isConnected) return;
		if (!stage) { this.stage_ready = false; return; }
		Tour.stage = stage;
		stage.onPick = part => { this.picked = part; };
		this.tinted = stage.tinted;
		this.frame();
		stage.place(this.$refs.stage, this.step.id, true);
		if (this.at == 0) stage.rebuild();
	},
	template: `
		<div id="lab_tour" role="dialog" aria-modal="true" aria-label="Présentation de 3D-Lab" :class="'tour_' + step.id">
			<div class="tour_stage" ref="stage" @pointerdown="grab" @pointermove="hover">
				<img v-if="!stage_ready && step.id != 'interface'" class="tour_still" src="./assets/examples/robot.png" alt="Un robot de guerre fait de cubes">
			</div>
			<figure class="tour_interface" v-if="step.id == 'interface'"><img :src="INTERFACES[shown].image" :alt="'GUI : ' + INTERFACES[shown].name" draggable="false"></figure>

			<button type="button" class="tour_skip" data-tour="skip" v-if="at < STEPS.length - 1" @click="skip">Passer la présentation</button>

			<div class="tour_words">
				<h1 tabindex="-1" ref="title">{{ step.title }}</h1>
				<p>{{ step.text }}</p>

				<div class="tour_try" v-if="step.id == 'describe'">
					<blockquote>{{ PROMPT }}</blockquote>
					<p class="tour_note">Ce robot vient de ce seul message : 267 cubes, une texture et 4 animations.</p>
					<button type="button" data-tour="again" v-if="stage_ready" @click="rebuild">Le reconstruire</button>
				</div>
				<div class="tour_try" v-if="step.id == 'retouch' && stage_ready">
					<p class="tour_note" data-tour="picked">{{ picked ? 'Sélection : ' + picked : 'Rien de sélectionné' }}</p>
					<div class="tour_choices" v-if="picked">
						<button type="button" v-for="tone in TINTS" :key="tone.name" data-tour="tint" @click="tint(tone.color)"><i class="tour_tone" :style="{ background: tone.color }"></i>{{ tone.name }}</button>
						<button type="button" data-tour="reset" v-if="tinted.includes(picked)" @click="tint(null)">Remettre</button>
					</div>
				</div>
				<div class="tour_try tour_choices" v-if="step.id == 'animate' && stage_ready">
					<button type="button" v-for="entry in PLAYS" :key="entry.id" data-tour="play" :aria-pressed="playing == entry.id ? 'true' : 'false'" @click="play(entry.id)">{{ entry.name }}</button>
				</div>
				<div class="tour_try tour_choices" v-if="step.id == 'interface'">
					<button type="button" v-for="(entry, i) in INTERFACES" :key="i" data-tour="interface" :aria-pressed="shown == i ? 'true' : 'false'" @click="shown = i">{{ entry.name }}</button>
				</div>
				<div class="tour_try tour_choices" v-if="step.id == 'game' && stage_ready">
					<button type="button" v-for="line in LINES" :key="line.id" data-tour="lines" :class="'tour_line_' + line.id" :aria-pressed="lines.includes(line.id) ? 'true' : 'false'" @click="toggleLines(line.id)">{{ line.name }}</button>
				</div>
				<div class="tour_try tour_settings" v-if="step.id == 'settings'">
					<div class="tour_row"><label>Thème</label><div class="tour_choices">
						<button type="button" v-for="entry in THEMES" :key="entry.id" data-tour="theme" :aria-pressed="theme == entry.id ? 'true' : 'false'" @click="setTheme(entry.id)">{{ entry.name }}</button>
					</div></div>
					<div class="tour_row"><label>Souris et clavier</label><select-input v-model="keymap" :options="keymaps" /></div>
					<div class="tour_row"><label>Langue</label><select-input v-model="language" :options="languages" /></div>
					<p class="tour_note" v-if="language != first_language">La langue change au prochain démarrage. <button type="button" class="tour_link" @click="reload">Redémarrer maintenant</button></p>
					<div class="tour_claude" data-tour="claude" :class="claude" aria-live="polite">
						<template v-if="claude == 'missing'">
							<p><b>Claude Code n'est pas installé.</b> C'est lui qui fait travailler Claude dans 3D-Lab, avec ton propre compte. Installe-le et connecte-toi une fois, puis vérifie ici. Les outils à la main marchent sans lui.</p>
							<div class="tour_choices"><button type="button" @click="openLink('https://claude.com/claude-code')">Ouvrir la page d'installation</button><button type="button" @click="askClaude">Vérifier</button></div>
						</template>
						<p v-else-if="claude == 'ready'"><b>Claude Code est prêt.</b> 3D-Lab s'en sert avec ton propre compte, et n'en lit jamais les identifiants.</p>
						<p v-else>Recherche de Claude Code…</p>
					</div>
				</div>
			</div>

			<nav class="tour_bar" aria-label="Étapes">
				<button type="button" class="tour_back" data-tour="back" :style="{ visibility: at ? 'visible' : 'hidden' }" @click="go(at - 1)">Retour</button>
				<ol>
					<li v-for="(entry, i) in STEPS" :key="entry.id">
						<button type="button" data-tour="slot" :aria-current="i == at ? 'step' : null" :aria-label="'Étape ' + (i + 1) + ' : ' + entry.name" :class="{ seen: i < at }" @click="go(i)"><span class="tour_item" v-html="drawPixels(entry.id)"></span><span class="tour_key">{{ i + 1 }}</span></button>
						<span class="tour_name" aria-hidden="true">{{ entry.name }}</span>
					</li>
				</ol>
				<button type="button" class="tour_next" data-tour="next" @click="go(at + 1)">{{ at == STEPS.length - 1 ? 'Commencer' : 'Suivant' }}</button>
			</nav>
		</div>`,
};

let view: any = null, before: HTMLElement | null = null;
/** The keyboard belongs to the presentation while it is there, not to the editor behind */
function onKey(event: KeyboardEvent) {
	if (Menu.open || Dialog.open) return;
	event.stopImmediatePropagation();
	if (event.ctrlKey || event.altKey || event.metaKey) return;
	const { key } = event, target = event.target as HTMLElement;
	if (key == 'Tab') {
		const all = [...view.$el.querySelectorAll('button')].filter((button: HTMLElement) => button.offsetParent && getComputedStyle(button).visibility == 'visible') as HTMLElement[];
		const edge = event.shiftKey ? all[0] : all[all.length - 1];
		if (target == edge || !view.$el.contains(target)) { event.preventDefault(); (event.shiftKey ? all[all.length - 1] : all[0]).focus(); }
	} else if (key == 'Escape') Tour.close();
	else if (key == 'ArrowRight') view.go(Math.min(view.at + 1, STEPS.length - 1));
	else if (key == 'ArrowLeft') view.go(view.at - 1);
	else if (key == 'Enter' && target.localName != 'button') view.go(view.at + 1);
	else if (/^[1-9]$/.test(key) && STEPS[+key - 1]) view.go(+key - 1);
}
const onSize = () => view?.frame();

export const Tour = {
	stage: null as Stage | null,
	/** Called when the presentation goes away */
	onClose: null as (() => void) | null,
	get isOpen() { return !!view; },
	open() {
		if (view) return;
		before = document.activeElement as HTMLElement;
		const mount = document.createElement('div');
		document.body.append(mount);
		view = new Vue({ ...component, el: mount } as any);
		window.addEventListener('keydown', onKey, true);
		window.addEventListener('resize', onSize);
	},
	close() {
		if (!view) return;
		localStorage.setItem(KEY, '1');
		window.removeEventListener('keydown', onKey, true);
		window.removeEventListener('resize', onSize);
		const { stage } = Tour;
		if (stage) { for (const part of stage.tinted) stage.tint(part, null); stage.onPick = null; stage.stop(); }
		view.$destroy();
		view.$el.remove();
		view = null; Tour.stage = null;
		before?.focus?.();
		Tour.onClose?.();
	},
	openFirstTime() { if (!localStorage.getItem(KEY)) Tour.open(); },
};
