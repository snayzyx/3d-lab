/** The button "Tester en jeu". It asks once per project; after that one click brings the game up to date. */
import { getInfo, isInterface } from '../interface/project.ts';
import { guessItem, plainName } from '../interface/pack.ts';
import { findGames, gameAt, isGame, type Game } from './games.ts';
import { canSend, isTaken, send, type SendOptions, type Sent } from './send.ts';

const KEY = 'lab_in_game', OTHER = 'other', MAX_KEPT = 200;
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

/** One click when this project has been sent before, otherwise the questions */
export function tryInGame() {
	if (!canSend()) return say(Project && !isInterface() && Format.id != 'java_block' ? "Les objets, les blocs et les interfaces se testent directement. Une créature ou un modèle libre ne s'affiche en jeu qu'avec un mod." : "Il n'y a encore rien à tester dans ce projet.", 'info');
	const last = recall().projects[keyOf(Project)];
	if (!last || !isGame(last.folder)) return ask();
	const game = findGames().find(({ folder }) => folder == last.folder) ?? gameAt(last.folder);
	run(game, last, sent => {
		Blockbench.showToastNotification({ text: `Mis à jour dans « ${describe(game)} ». Dans le jeu : F3 + T`, icon: 'sports_esports', expire: 6000, click() { showResult(game, sent); return true; } });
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
	const games = findGames(), memory = recall(), last = memory.projects[keyOf(Project)], model = isInterface() ? getInfo().item?.name : null;
	const named = model || (Project as any).name || '', base = last?.name ?? (plainName(named) || 'mon_objet');
	const wanted = last?.folder ?? memory.folder;
	new Dialog({
		id: 'lab_in_game',
		title: 'Tester en jeu',
		width: 560,
		form: {
			game: { label: 'Minecraft', type: 'select', options: { ...Object.fromEntries(games.map(game => [game.folder, describe(game)])), [OTHER]: 'Autre dossier…' }, value: games.some(({ folder }) => folder == wanted) ? wanted : games[0]?.folder ?? OTHER },
			folder: { label: 'Dossier du jeu', type: 'folder', value: wanted ?? '', description: 'Celui qui contient resourcepacks et options.txt', condition: (form: any) => form.game == OTHER },
			name: { label: 'Nom', type: 'text', value: base },
			item: { label: 'Objet du jeu', type: 'text', value: last?.item ?? guessItem(base), description: "L'objet qui prend cette apparence" },
			enable: { label: 'Activer le pack', type: 'checkbox', value: last?.enable ?? memory.enable ?? true, description: 'Ajoute « 3D-Lab » aux packs actifs de ce Minecraft (options.txt)' },
			about: { type: 'info', text: 'Tout va dans un pack à part, nommé 3D-Lab. Tes autres packs ne changent pas.' },
		},
		buttons: ['Envoyer dans le jeu', 'dialog.cancel'],
		onConfirm({ game: chosen, folder, name, item, enable }: any) {
			const place = chosen == OTHER ? folder : chosen;
			if (!place) { say('Choisis le dossier de ton Minecraft.'); return false; }
			const game = games.find(entry => entry.folder == place) ?? gameAt(place);
			const choice: Choice = { folder: place, name: name.trim(), item: item.trim().replace(/^minecraft:/, ''), enable, label: titleOf(named) || undefined };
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
