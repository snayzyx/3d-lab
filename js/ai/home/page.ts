/** What the start screen shows. The component itself, with the recent projects, is in js/interface/start_screen.ts. */
import { getStage, loadJson } from './stage.ts';
import { Tour } from './tour.ts';

const EXAMPLES = [
	{ id: 'robot', name: 'Robot de guerre', about: 'Monstre animé, 267 cubes' },
	{ id: 'epee', name: 'Épée de glace', about: 'Objet pour Java Edition' },
	{ id: 'coffre', name: 'Coffre aux améthystes', about: 'GUI qui dépasse de sa fenêtre' },
];
/** In the order of the page, with what each is good for */
const STARTS: Record<string, string> = {
	java_block: 'Épées, outils, meubles et blocs, pour un pack de ressources',
	lab_interface: 'Tooltips et GUI, avec un aperçu comme en jeu',
	modded_entity: 'Monstres et créatures, pour un mod Java',
	free: "Aucune limite de forme. Se teste aussi en jeu, avec ses animations",
	skin: "L'apparence d'un joueur",
	image: 'Une texture toute seule',
	bedrock: 'Monstres et objets, pour Bedrock Edition',
	bedrock_block: 'Blocs sur mesure, pour Bedrock Edition',
	optifine_entity: 'Une autre apparence pour les créatures du jeu, avec OptiFine',
};
const FEW = 8;

export const HomePage = {
	data: () => ({ EXAMPLES, all_recent: false }),
	computed: {
		shown_recent(): any[] { return this.all_recent || this.search_term ? this.projects : this.projects.slice(0, FEW); },
	},
	methods: {
		describe: () => (BarItems.lab_chat as any).trigger(),
		tour: () => Tour.open(),
		run: (action: string) => (BarItems[action] as any).trigger(),
		getStarts(): any[] {
			const order = Object.keys(STARTS), place = (id: string) => order.includes(id) ? order.indexOf(id) : order.length;
			return [...Object.values(this.formats), ...Object.values(this.loaders)]
				.filter((entry: any) => entry.show_on_start_screen != false && (!this.redact_names || !entry.confidential))
				.sort((a: any, b: any) => place(a.id) - place(b.id));
		},
		aboutStart: (entry: any): string => STARTS[entry.id] ?? entry.description ?? '',
		/** Those that need answers first have a page of their own */
		start(entry: any) { entry.format_page?.component ? this.loadFormat(entry) : this.confirmSetupScreen(entry); },
		async openExample({ id, name }: typeof EXAMPLES[number]) {
			const model = await loadJson(`./assets/examples/${id}.bbmodel`);
			// Without a path: it is not written back into the app, and not a recent project
			Codecs.project.load(model, { path: '', name } as any);
			Project.name = name;
			Project.saved = true;
		},
		async placeRobot() {
			const stage = await getStage(), place = this.$refs.stage as HTMLElement;
			if (!stage || Tour.isOpen || !place?.isConnected) return;
			stage.focus = { x: 0.5, y: 0.5, width: 1 };
			stage.place(place, 'home', false);
		},
		look(event: MouseEvent) { if (!Tour.isOpen) getStage().then(stage => stage?.follow(event.clientX, event.clientY)); },
	},
	mounted() {
		Tour.onClose = () => this.placeRobot();
		// Comes after everything the editor needs to start
		setTimeout(() => this.placeRobot(), 0);
		new ResizeObserver(() => { if (!Tour.isOpen) getStage().then(stage => stage?.resize()); }).observe(this.$refs.stage);
	},
};

export const HOME_TEMPLATE = `
	<div id="start_screen">
		<content>
			<section id="start_files" class="lab_home" section_id="start_files" @mousemove="look">
				<header class="home_top">
					<div class="home_robot" ref="stage"></div>
					<div class="home_words">
						<h1>Que veux‑tu créer ?</h1>
						<p>Dis-le à Claude avec tes mots, ou commence toi-même plus bas.</p>
						<div class="home_actions">
							<button type="button" class="home_main" data-home="describe" @click="describe">Décrire à Claude</button>
							<button type="button" data-home="open" @click="run('open_model')">Ouvrir un fichier</button>
						</div>
					</div>
				</header>

				<div class="home_body">
					<article class="home_format" data-home="page" v-if="viewed_format = (selected_format_id && (formats[selected_format_id] || loaders[selected_format_id]))">
						<button type="button" class="home_quiet" @click="selected_format_id = ''">Fermer</button>
						<h2>{{ viewed_format.name }}</h2>
						<component v-if="viewed_format.format_page && viewed_format.format_page.component" :is="'format_page_' + selected_format_id" />
						<template v-else>
							<p v-if="viewed_format.description">{{ viewed_format.description }}</p>
							<p v-if="viewed_format.target">{{ tl('mode.start.target') }} : {{ [].concat(viewed_format.target).join(', ') }}</p>
							<content v-if="viewed_format.format_page && viewed_format.format_page.content" class="markdown">
								<template v-for="item in viewed_format.format_page.content">
									<img v-if="item.type == 'image'" :src="item.source" :width="item.width" :height="item.height">
									<component v-else :is="['h2', 'h3', 'h4', 'label'].includes(item.type) ? item.type : 'div'" v-html="pureMarked((item.text || item).replace(/\\n/g, '\\n\\n'))"></component>
								</template>
							</content>
							<button type="button" class="home_main" id="create_new_model_button" v-if="!viewed_format.format_page || viewed_format.format_page.button_text !== ''" @click="confirmSetupScreen(viewed_format)">{{ viewed_format.format_page && viewed_format.format_page.button_text ? tl(viewed_format.format_page.button_text) : tl('mode.start.create_new') }}</button>
						</template>
					</article>

					<div class="home_head" v-if="isApp && recent.length">
						<h2>Reprendre</h2>
						<template v-if="!redact_names">
							<input type="search" data-home="search" v-model="search_term" placeholder="Chercher un projet" aria-label="Chercher un projet" @keydown.stop>
							<button type="button" class="home_view" :aria-pressed="list_type == 'grid' ? 'true' : 'false'" title="En images" @click="setListType('grid')"><i class="material-icons">view_module</i></button>
							<button type="button" class="home_view" :aria-pressed="list_type == 'list' ? 'true' : 'false'" title="En liste" @click="setListType('list')"><i class="material-icons">list</i></button>
						</template>
					</div>
					<p v-if="redact_names && recent.length">[{{ redacted }}]</p>
					<template v-else-if="isApp && recent.length">
						<ul :class="list_type == 'list' ? 'home_list' : 'home_grid'">
							<li v-for="project in shown_recent" :key="project.path" class="recent_project" :title="project.path" @contextmenu="recentProjectContextMenu(project, $event)">
								<button type="button" class="home_project" data-home="recent" @click="openProject(project, $event)">
									<span class="home_picture"><img v-if="thumbnails[project.path]" :src="thumbnails[project.path]" loading="lazy" alt=""><span v-else class="icon_wrapper" v-html="getIconNode(project.icon).outerHTML"></span></span>
									<span class="home_name">{{ project.name }}</span>
									<span class="home_about">{{ getDate(project) }}</span>
								</button>
								<button type="button" class="home_star" data-home="favorite" :class="{ on: project.favorite }" :aria-pressed="project.favorite ? 'true' : 'false'" :title="tl('mode.start.recent.favorite')" @click="toggleProjectFavorite(project)"><i :class="'icon fa-star ' + (project.favorite ? 'fas' : 'far')"></i></button>
							</li>
						</ul>
						<p v-if="!projects.length">Aucun projet ne porte ce nom.</p>
						<button type="button" class="home_quiet home_more" v-if="!search_term && projects.length > shown_recent.length" @click="all_recent = true">Tout afficher ({{ projects.length }})</button>
					</template>

					<template v-if="!recent.length">
						<div class="home_head"><h2>Regarder un exemple</h2></div>
						<p class="home_hint">Trois projets faits dans 3D-Lab. Ouvre-les, change-les, tes propres projets prendront leur place ici.</p>
						<ul class="home_grid">
							<li v-for="example in EXAMPLES" :key="example.id">
								<button type="button" class="home_project" data-home="example" @click="openExample(example)">
									<span class="home_picture"><img :src="'./assets/examples/' + example.id + '.png'" :class="'example_' + example.id" alt=""></span>
									<span class="home_name">{{ example.name }}</span>
									<span class="home_about">{{ example.about }}</span>
								</button>
							</li>
						</ul>
					</template>

					<div class="home_head"><h2>Commencer à la main</h2></div>
					<ul class="home_starts">
						<li v-for="entry in getStarts()" :key="entry.id">
							<button type="button" data-home="start" :format="entry.id" @click="start(entry)">
								<span class="icon_wrapper" v-html="getIconNode(entry.icon).outerHTML"></span>
								<span class="home_name">{{ entry.name }}</span>
								<span class="home_about">{{ aboutStart(entry) }}</span>
							</button>
						</li>
					</ul>

					<footer class="home_foot">
						<button type="button" class="home_quiet" data-home="tour" @click="tour">Revoir la présentation</button>
						<button type="button" class="home_quiet" @click="run('keybindings_window')">Raccourcis clavier</button>
						<button type="button" class="home_quiet" @click="openLink('https://blockbench.net/wiki')">Guide des outils de Blockbench</button>
						<button type="button" class="home_quiet" @click="run('about_window')">3D-Lab est fait à partir de Blockbench, de JannisX11 et ses contributeurs</button>
					</footer>
				</div>
			</section>
		</content>
	</div>`;
