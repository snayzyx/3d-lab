/** Puts the open project into the test world and opens Minecraft there. */
import { fs, PathModule } from '../../native_apis';
import { guiTitleFor } from '../interface/pack.ts';
import { findSheet, getInfo, isInterface } from '../interface/project.ts';
import { placeOf } from '../interface/layouts.js';
import { enablePack } from './games.ts';
import { isOpen, launch, testGame, writeOptions } from './launch.ts';
import { hasMod, knowsMod, leaveMod, putMod, writeStage } from './mod.ts';
import type { Runtime } from './runtimes.ts';
import { makeFixed, type Fixed } from './fixed.ts';
import { rootOf, send, SPACE, type SendOptions, type Sent } from './send.ts';
import { writeWorld, type Scene } from './world.ts';

/** Windows whose title is not at a fixed place: the block that opens them, and the picture of the game they take over */
const TAKEN_OVER: Record<string, [string, string]> = { furnace: ['furnace[facing=north]', 'furnace'], crafting: ['crafting_table', 'crafting_table'], anvil: ['anvil[facing=east]', 'anvil'], dispenser: ['dispenser[facing=north]', 'dispenser'] };
const PLACE = [0, -59, 3], AT = PLACE.join(' ');

/** Commands that put a block with the window in front of the player, and what gets lost on the way */
function showWindow(options: SendOptions, root: string): { front: string[], hint: string, warning: string | null } | null {
	const { gui } = getInfo(), sheet = gui && findSheet('gui');
	if (!sheet) return null;
	const stand = 'setblock 0 -60 3 smooth_quartz', hint = 'Clic droit sur le bloc devant toi pour ouvrir la GUI.', title = guiTitleFor({ space: SPACE, name: options.name, item: options.item });
	if (title) {
		const name = `{CustomName:${title.text}}`;
		return { hint, warning: null, front: title.holder == 'chest' ? ['setblock 1 -60 3 smooth_quartz', stand, `setblock ${AT} chest[facing=north,type=left]${name}`, `setblock 1 -59 3 chest[facing=north,type=right]${name}`] : [stand, `setblock ${AT} ${title.holder}${title.holder == 'barrel' ? '[facing=north]' : ''}${name}`] };
	}
	const taken = TAKEN_OVER[gui.layout];
	if (!taken || gui.player === false) return { hint: '', front: [], warning: "Cette GUI a ses propres cases : le jeu ne peut l'ouvrir qu'avec un mod." };
	const { x, y, w, h, shown } = placeOf(gui), canvas = document.createElement('canvas'), file = PathModule.join(root, 'assets', 'minecraft', 'textures', 'gui', 'container', `${taken[1]}.png`);
	canvas.width = canvas.height = 256;
	canvas.getContext('2d').drawImage(sheet.canvas, x, y, w, h, 0, 0, w, h);
	fs.mkdirSync(PathModule.dirname(file), { recursive: true });
	fs.writeFileSync(file, Buffer.from(canvas.toDataURL('image/png').split(',')[1], 'base64'));
	const { data } = sheet.ctx.getImageData(0, 0, Math.min(sheet.width, shown[0]), Math.min(sheet.height, shown[1])), wide = Math.min(sheet.width, shown[0]);
	let out = false;
	for (let i = 3; i < data.length; i += 4) if (data[i]) { const px = (i >> 2) % wide - x, py = Math.floor((i >> 2) / wide) - y; if (px < 0 || py < 0 || px >= w || py >= h) { out = true; break; } }
	return { hint, front: [stand, `setblock ${AT} ${taken[0]}`], warning: out ? "Pour ce type de fenêtre, ce qui dépasse ne s'affiche qu'avec un mod. Les coffres et l'entonnoir le montrent." : null };
}

export interface Played extends Sent {
	started: boolean
	/** The world shows something else than before */
	changed: boolean
	/** The mod of 3D-Lab is in the game: it plays the animations and brings itself up to date */
	modded: boolean
}
/** Far enough to see all of it */
const farOf = (fixed?: Fixed) => fixed ? 2.5 + fixed.depth / 2 + fixed.height * 0.7 : 3.5;
/** Its front towards the player */
function stand({ place, fixed }: Sent): string {
	const far = farOf(fixed);
	return place.slice(1).replace(/~ ~([\d.]+) ~ \{/, (_, up) => `0.5 ${Number((Number(up) - 60).toFixed(3))} ${far.toFixed(2)} {Tags:["3dlab"],Rotation:[180f,0f],`);
}
const isMoving = () => !!(Format as any).animation_mode && (Blockbench.Animation as any).all.length > 0;
export function play(runtime: Runtime, options: SendOptions, failed: (log: string) => void): Played {
	const game = testGame(runtime), root = rootOf(game), open = isOpen(game.folder), modded = open ? hasMod(game.folder) : knowsMod(runtime);
	// Windows of the game that an earlier try took over get their own look back
	fs.rmSync(PathModule.join(root, 'assets', 'minecraft', 'textures', 'gui'), { recursive: true, force: true });
	const sent = send(game, { ...options, enable: false }), window = isInterface() ? showWindow(options, root) : null;
	const hand = sent.give?.replace('/give @s ', '') ?? null;
	const scene: Scene = {
		hand,
		front: [...(sent.place && !modded ? [stand(sent)] : []), ...(window?.front ?? [])],
		hint: [modded && window?.front.length ? 'Ta GUI s\'ouvre toute seule. Pour la rouvrir : clic droit sur le bloc devant toi.' : window?.hint, hand && isInterface() && 'Ouvre ton inventaire (E) et passe la souris sur l\'objet pour voir le tooltip.'].filter(Boolean).join(' ') || `Ton modèle est dans ta main et devant toi.${!modded && isMoving() ? ' Cette version ne montre pas les animations. Pour les voir : clic droit sur la manette dans 3D-Lab, puis choisis la 26.3 (avec Fabric).' : ''}`,
	};
	if (!scene.hand && !scene.front.length) throw new Error(window?.warning ?? "Il n'y a rien à montrer.");
	const changed = writeWorld(game.folder, runtime, scene, !open);
	writeOptions(game.folder, runtime);
	enablePack(game);
	if (modded) {
		if (!open) putMod(game.folder);
		// The game stands a block of its own around its middle, the editor from its corner
		const { textures } = sent, whole = isInterface() ? null : sent.fixed ?? makeFixed(), box = whole?.box.map(([x, y, z]) => sent.fixed ? [x, y, z] : [x - 8, y, z - 8]) as Fixed['box'];
		const stood = whole && { at: [0.5, -60 + Math.max(0, -box[0][1]) / 16, farOf(whole)], box };
		writeStage(game.folder, root, { name: options.name, ...(!stood ? {} : sent.fixed ? { moving: { textures, ...stood } } : { still: stood }), gui: window?.front.length ? PLACE : null });
	} else leaveMod(game.folder);
	if (!open) launch(runtime, game.folder, modded, failed);
	return { ...sent, folder: game.folder, started: !open, changed, modded, warning: sent.warning ?? window?.warning ?? null };
}
