/** The button "Tester en jeu". One click opens the test world. Only a project sent to a game of the user in the settings goes there again. */
import { getInfo, isInterface } from '../interface/project.ts';
import { guessItem, plainName } from '../interface/pack.ts';
import { FREE_TURNS } from './fixed.ts';
import { findGames, gameAt, isGame, type Game } from './games.ts';
import { isOpen, testGame } from './launch.ts';
import { knowsMod } from './mod.ts';
import { play } from './play.ts';
import { fetchGame, isFetching, PORTABLE, showFetching } from './portable.ts';
import { findRuntimes, type Runtime } from './runtimes.ts';
import { canSend, isTaken, send, type SendOptions, type Sent } from './send.ts';

// Not `lab_in_game`: what was chosen there dates from before the button could open the game
const KEY = 'lab_test_game', OTHER = 'other', TEST = 'test:', MAX_KEPT = 200;
/** `folder`: that of a game of the user, or `test:` and a version */
interface Choice extends SendOptions { folder: string }
interface Memory { folder?: string, enable?: boolean, projects: Record<string, Choice> }

function recall(): Memory {
	try { return { projects: {}, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { projects: {} }; }
}
const keyOf = (project: any): string => project.save_path || project.export_path || project.uuid;
function remember(choice: Choice) {
	const memory = recall(), key = keyOf(Project);
	delete memory.projects[key];
	memory.projects[key] = choice;
	const kept = Object.entries(memory.projects).slice(-MAX_KEPT);
	localStorage.setItem(KEY, JSON.stringify({ folder: choice.folder, enable: choice.enable, projects: Object.fromEntries(kept) }));
}

const say = (message: string, icon = 'error') => { Blockbench.showMessageBox({ title: 'Tester en jeu', message, icon } as any); };
const titleOf = (name: string) => { const words = name.replace(/[_-]+/g, ' ').trim(); return words && words[0].toUpperCase() + words.slice(1); };
const describe = ({ name, version }: Game) => version && !name.includes(version) ? `${name} (${version})` : name;

const nameOfThis = () => (isInterface() ? getInfo().item?.name : null) || (Project as any).name || '';
const proposal = () => { const named = nameOfThis(), name = plainName(named) || 'mon_objet'; return { name, item: guessItem(name), label: titleOf(named) || undefined }; };
/** A game of the user is only for the project it was chosen for */
const placeFor = (last: Choice | undefined, { folder }: Memory) => last?.folder ?? (folder?.startsWith(TEST) ? folder : undefined);
/** The version to open, if it is all there: the one asked for, else the newest that shows animations */
function findTest(place: string | undefined, runtimes: Runtime[]): Runtime | undefined {
	const asked = runtimes.find(({ version }) => TEST + version == place);
	return asked && (asked.version != PORTABLE || knowsMod(asked)) ? asked : place == TEST + PORTABLE ? undefined : runtimes.find(knowsMod);
}
/** Opens the test world. When no version at hand shows animations, 3D-Lab first fetches its own Minecraft. */
function openTest(place: string | undefined, runtimes: Runtime[], choice: Omit<Choice, 'folder'>) {
	const found = findTest(place, runtimes), other = runtimes.find(({ version }) => TEST + version == place) ?? runtimes[0];
	const go = (runtime: Runtime) => runTest(runtime, { ...choice, folder: place ?? TEST + runtime.version });
	if (found) return go(found);
	if (other && isOpen(testGame(other).folder)) return go(other);
	const project = Project;
	whenAgreed(() => fetchGame(({ ok, stopped }) => {
		if (stopped) return;
		const here = Project == project && canSend(), made = ok && findTest(TEST + PORTABLE, findRuntimes());
		if (made) {
			if (here) go(made);
			else Blockbench.showToastNotification({ text: 'Minecraft est prêt. Clique sur la manette pour tester.', icon: 'sports_esports', expire: 12000 });
		} else if (other && here) {
			Blockbench.showToastNotification({ text: `Le Minecraft de 3D-Lab n'a pas pu être téléchargé. Celui de ton launcher s'ouvre à la place, sans les animations.`, icon: 'cloud_off', expire: 12000 });
			go(other);
		} else Blockbench.showMessageBox({ title: 'Tester en jeu', message: "Minecraft n'a pas pu être téléchargé. Vérifie ta connexion internet et la place sur le disque. Ce qui est déjà arrivé est gardé.", icon: 'cloud_off', buttons: ['Réessayer', 'Réglages…', 'dialog.close'], confirm: 0, cancel: 2 } as any, (button: any) => { setTimeout(() => { if (button == 0) tryInGame(); else if (button == 1) ask(); }, 0); });
	}));
}
const AGREED = 'lab_minecraft_agreed', TERMS = 'https://www.minecraft.net/eula';
/** Minecraft is only for those who own it: asked once, before the first download */
function whenAgreed(then: () => void) {
	if (localStorage.getItem(AGREED)) return then();
	new Dialog({
		id: 'lab_minecraft_terms',
		title: 'Télécharger Minecraft',
		width: 540,
		form: {
			about: { type: 'info', text: `Pour ouvrir ton projet en jeu, 3D-Lab télécharge Minecraft ${PORTABLE} depuis les serveurs de Mojang : environ 250 Mo, une seule fois.` },
			own: { type: 'info', text: "C'est réservé aux personnes qui ont acheté Minecraft: Java Edition et qui acceptent ses conditions d'utilisation." },
		},
		buttons: ["Je l'ai et j'accepte, télécharger", 'Lire les conditions', 'dialog.cancel'], confirmIndex: 0, cancelIndex: 2,
		onButton(button: number) {
			if (button == 1) { Blockbench.openLink(TERMS); return false; }
			if (button == 0) { localStorage.setItem(AGREED, '1'); setTimeout(then, 0); }
		},
	} as any).show();
}

/** Opens the test world, or brings it up to date */
function runTest(runtime: Runtime, choice: Choice) {
	const toast = (text: string) => Blockbench.showToastNotification({ text, icon: 'sports_esports', expire: 9000, click() { ask(); return true; } });
	try {
		const { started, changed, modded, warning } = play(runtime, choice, log => say(`Minecraft ${runtime.version} ne s'est pas ouvert, ou s'est arrêté. Essaie de le lancer une fois depuis ton launcher, ou choisis une autre version dans Fichier > Exporter > Réglages du test en jeu.\n\n${log.trim().split('\n').slice(-8).join('\n')}`));
		remember(choice);
		toast(started ? `Minecraft ${runtime.version} démarre, dans un monde de test` : modded ? 'Envoyé dans Minecraft : le jeu se met à jour tout seul' : changed ? 'Envoyé dans Minecraft. Dans le jeu : écris /reload dans le chat, puis F3 + T' : 'Mis à jour dans Minecraft. Dans le jeu : F3 + T');
		if (warning) say(warning, 'warning');
	} catch (error) { say(String((error as Error).message)); }
}

/** One click, without questions unless the user plays the tests in a game of their own */
export function tryInGame() {
	if (!canSend()) return say("Il n'y a encore rien à tester dans ce projet.", 'info');
	if (isFetching()) return showFetching();
	const memory = recall(), last = memory.projects[keyOf(Project)], place = placeFor(last, memory);
	if (!place || place.startsWith(TEST)) return openTest(place, findRuntimes(), last ?? proposal());
	if (!isGame(last.folder)) return ask();
	const game = findGames().find(({ folder }) => folder == last.folder) ?? gameAt(last.folder);
	run(game, last, sent => {
		Blockbench.showToastNotification({ text: `Mis à jour dans « ${describe(game)} ». Dans le jeu : F3 + T. Pour revenir au monde de test : clic droit sur la manette`, icon: 'sports_esports', expire: 9000, click() { showResult(game, sent); return true; } });
		if (sent.warning) say(sent.warning, 'warning');
	});
}

function run(game: Game, choice: Choice, then: (sent: Sent) => void) {
	let sent: Sent;
	try { sent = send(game, choice); } catch (error) { return say(String((error as Error).message)); }
	remember(choice);
	then(sent);
}

export function ask() {
	if (!canSend()) return tryInGame();
	const games = findGames(), runtimes = findRuntimes(), memory = recall(), last = memory.projects[keyOf(Project)], { name: base, item: guess, label } = { ...proposal(), ...last };
	const wanted = placeFor(last, memory) ?? TEST + (findTest(undefined, runtimes)?.version ?? PORTABLE), isOwn = (form: any) => !form.game.startsWith(TEST);
	new Dialog({
		id: 'lab_in_game',
		title: 'Tester en jeu',
		width: 560,
		form: {
			game: { label: 'Minecraft', type: 'select', options: { ...(findTest(TEST + PORTABLE, runtimes) ? {} : { [TEST + PORTABLE]: `Monde de test, ${PORTABLE} (à télécharger, 250 Mo)` }), ...Object.fromEntries(runtimes.filter(runtime => runtime.version != PORTABLE || knowsMod(runtime)).map(({ version }) => [TEST + version, `Monde de test, ${version}`])), ...Object.fromEntries(games.map(game => [game.folder, describe(game)])), [OTHER]: 'Autre dossier…' }, value: wanted.startsWith(TEST) || games.some(({ folder }) => folder == wanted) ? wanted : OTHER },
			folder: { label: 'Dossier du jeu', type: 'folder', value: wanted.startsWith(TEST) ? '' : wanted, description: 'Celui qui contient resourcepacks et options.txt', condition: (form: any) => form.game == OTHER },
			name: { label: 'Nom', type: 'text', value: base },
			item: { label: 'Objet du jeu', type: 'text', value: guess, description: "L'objet qui prend cette apparence" },
			enable: { label: 'Activer le pack', type: 'checkbox', value: last?.enable ?? memory.enable ?? true, description: 'Ajoute « 3D-Lab » aux packs actifs de ce Minecraft (options.txt)', condition: isOwn },
			test: { type: 'info', text: "3D-Lab ouvre Minecraft tout seul, dans un monde à part, avec ce que tu testes en main et devant toi. Tes mondes et tes profils ne changent pas. Rien à installer : 3D-Lab télécharge son propre Minecraft la première fois.", condition: (form: any) => !isOwn(form) },
			about: { type: 'info', text: `Tout va dans un pack à part, nommé 3D-Lab. Tes autres packs ne changent pas.${isInterface() || Format.id == 'java_block' ? '' : ` Ce modèle demande la ${FREE_TURNS} ou plus récent.`}`, condition: isOwn },
		},
		buttons: ['Tester', 'dialog.cancel'],
		onConfirm({ game: chosen, folder, name, item, enable }: any) {
			const place = chosen == OTHER ? folder : chosen;
			const choice: Choice = { folder: place, name: name.trim(), item: item.trim().replace(/^minecraft:/, ''), enable: enable ?? true, label };
			if (chosen.startsWith(TEST)) return void setTimeout(() => isFetching() ? showFetching() : openTest(chosen, runtimes, choice), 0);
			if (!place) { say('Choisis le dossier de ton Minecraft.'); return false; }
			const game = games.find(entry => entry.folder == place) ?? gameAt(place);
			const go = () => run(game, choice, sent => showResult(game, sent));
			if (last?.name == choice.name && last.folder == place || !isTaken(game, choice.name)) return void setTimeout(go, 0);
			setTimeout(() => Blockbench.showMessageBox({ title: 'Remplacer ?', message: `« ${choice.name} » est déjà dans le pack de test. Le remplacer ?`, icon: 'warning', buttons: ['Remplacer', 'Annuler'], cancel: 1 } as any, (button: any) => { if (button == 0) go(); }), 0);
		},
	} as any).show();
}

function showResult(game: Game, { give, place, gui, enabled, warning }: Sent) {
	const field = (label: string, value: string) => ({ label, type: 'text', value, readonly: true, share_text: true });
	const steps = enabled
		? 'Si le jeu est fermé, lance-le. S\'il est ouvert, active « 3D-Lab » dans Options > Packs de ressources la première fois, puis **F3 + T** suffit après chaque changement.'
		: 'Dans le jeu, active « 3D-Lab » dans Options > Packs de ressources. Ensuite, **F3 + T** suffit après chaque changement.';
	const long = [give, place, gui].some(command => command?.length > 256);
	new Dialog({
		id: 'lab_in_game_done',
		title: `Prêt dans « ${describe(game)} »`,
		width: 620,
		form: {
			steps: { type: 'info', text: steps },
			...(warning ? { warning: { type: 'info', text: `⚠ ${warning}` } } : {}),
			...(give ? { give: field('En main', give) } : {}),
			...(place ? { place: field('Posé devant toi', place) } : {}),
			...(gui ? { gui: field('GUI', gui) } : {}),
			about: { type: 'info', text: `Colle la commande dans le chat du jeu, avec les commandes autorisées.${long ? ' Une commande de plus de 256 caractères va dans un bloc de commande.' : ''}` },
		},
		buttons: ['dialog.close', 'Changer les réglages'], cancelIndex: 0,
		onButton(button: number) { if (button == 1) setTimeout(ask, 0); },
	} as any).show();
}
