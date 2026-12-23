/** 3D-Lab: everything that connects the editor to Claude starts here. */
import { AiEdit } from './ai_edit.ts';
import { Aim } from './aim.ts';
import { Chat } from './chat.ts';
import { Conversations } from './conversations.ts';
import { Tour } from './home/tour.ts';
import { ask, tryInGame } from './in_game/ask.ts';
import { play } from './in_game/play.ts';
import { isFetching, stopFetching } from './in_game/portable.ts';
import { canSend } from './in_game/send.ts';
import { findRuntimes, type Runtime } from './in_game/runtimes.ts';
import { isOpen, testGame } from './in_game/launch.ts';
import { findGames, places } from './in_game/games.ts';
import { send } from './in_game/send.ts';
import { askPack, writePack } from './interface/pack.ts';
import { askInterface, isInterface, linkTo, openInterface } from './interface/project.ts';
import { resetSandbox } from './studio/sandbox.ts';
import { askSaveStyle, manageStyles } from './styles/dialogs.ts';
import { Styles } from './styles/library.ts';
import { TOOLS, runTool } from './tools.ts';
import { Turn } from './turn.ts';

Object.assign(window, { Lab: { AiEdit, TOOLS, runTool, Turn, Conversations, Chat, resetSandbox, Styles, Aim, Tour, Interfaces: { open: openInterface, linkTo, writePack }, InGame: { places, findGames, send, ask, findRuntimes, play, isOpen: (runtime: Runtime) => isOpen(testGame(runtime).folder), isBusy: isFetching, stop: stopFetching } } });

BARS.defineActions(() => {
	const create = new Action('lab_new_interface', {
		name: 'Créer un tooltip ou une GUI…', description: "Ouvre un onglet Interface, assorti au modèle ouvert s'il y en a un", icon: 'chat_bubble', category: 'tools',
		click: askInterface,
	});
	const pack = new Action('lab_export_interface', {
		name: 'Exporter le pack de ressources…', description: 'Écrit le tooltip et la GUI dans un pack pour Minecraft', icon: 'folder_zip', category: 'file',
		condition: () => isInterface(), click: askPack,
	});
	new Action('lab_chat', {
		name: 'Écrire à Claude', description: 'Place le curseur dans le chat', icon: 'forum', category: 'tools',
		keybind: new Keybind({ key: 'k', ctrl: true }), click: () => Chat.focus(),
	});
	new Action('lab_tour', { name: 'Présentation de 3D-Lab', description: "Montre en six étapes ce que l'application sait faire", icon: 'explore', category: 'tools', click: () => Tour.open() });
	const try_it = new Action('lab_in_game', {
		name: 'Tester en jeu', description: "Ouvre Minecraft dans un monde de test, avec ce projet en main et devant toi", icon: 'sports_esports', category: 'file',
		condition: () => !!Project, click: tryInGame,
	});
	const try_settings = new Action('lab_in_game_settings', { name: 'Réglages du test en jeu…', description: 'Version, nom, objet, ou un de tes propres profils', icon: 'tune', category: 'file', condition: canSend, click: ask });
	MenuBar.addAction(try_settings, 'file.export.0');
	MenuBar.addAction(try_it, 'file.export.0');
	const keep_style = new Action('lab_save_style', {
		name: 'Enregistrer comme style…', description: 'Claude pourra faire d\'autres modèles assortis à celui-ci', icon: 'palette', category: 'tools',
		condition: Styles.canSave, click: () => askSaveStyle(),
	});
	const styles = new Action('lab_styles', { name: 'Mes styles…', icon: 'style', category: 'tools', click: manageStyles });
	MenuBar.addAction(styles, 'tools.0');
	MenuBar.addAction(keep_style, 'tools.0');
	MenuBar.addAction(create, 'tools.0');
	MenuBar.addAction(pack, 'file.export.0');
});
