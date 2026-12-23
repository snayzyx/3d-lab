/** 3D-Lab: everything that connects the editor to Claude starts here. */
import { AiEdit } from './ai_edit.ts';
import { Chat } from './chat.ts';
import { Conversations } from './conversations.ts';
import { ask, tryInGame } from './in_game/ask.ts';
import { findGames, places } from './in_game/games.ts';
import { send } from './in_game/send.ts';
import { askPack, writePack } from './interface/pack.ts';
import { askInterface, isInterface, linkTo, openInterface } from './interface/project.ts';
import { resetSandbox } from './studio/sandbox.ts';
import { TOOLS, runTool } from './tools.ts';
import { Turn } from './turn.ts';

Object.assign(window, { Lab: { AiEdit, TOOLS, runTool, Turn, Conversations, Chat, resetSandbox, Interfaces: { open: openInterface, linkTo, writePack }, InGame: { places, findGames, send, ask } } });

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
	const try_it = new Action('lab_in_game', {
		name: 'Tester en jeu…', description: "Met l'objet, le bloc ou l'interface dans ton Minecraft et donne la commande", icon: 'sports_esports', category: 'file',
		condition: () => !!Project, click: tryInGame,
	});
	MenuBar.addAction(try_it, 'file.export.0');
	MenuBar.addAction(create, 'tools.0');
	MenuBar.addAction(pack, 'file.export.0');
});
