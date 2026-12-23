/** Puts the open project into the test world and opens Minecraft there. */
import { fs, PathModule } from '../../native_apis';
import { guiTitleFor } from '../interface/pack.ts';
import { findSheet, getInfo, isInterface } from '../interface/project.ts';
import { placeOf } from '../interface/layouts.js';
import { enablePack } from './games.ts';
import { isOpen, launch, testGame, writeOptions } from './launch.ts';
import type { Runtime } from './runtimes.ts';
import { rootOf, send, SPACE, type SendOptions, type Sent } from './send.ts';
import { writeWorld, type Scene } from './world.ts';

/** Windows whose title is not at a fixed place: the block that opens them, and the picture of the game they take over */
const TAKEN_OVER: Record<string, [string, string]> = { furnace: ['furnace[facing=north]', 'furnace'], crafting: ['crafting_table', 'crafting_table'], anvil: ['anvil[facing=east]', 'anvil'], dispenser: ['dispenser[facing=north]', 'dispenser'] };
const AT = '0 -59 3';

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
}
/** Its front towards the player, far enough to see all of it */
function stand({ place, fixed }: Sent): string {
	const far = fixed ? 2.5 + fixed.depth / 2 + fixed.height * 0.7 : 3.5;
	return place.slice(1).replace(/~ ~([\d.]+) ~ \{/, (_, up) => `0.5 ${Number((Number(up) - 60).toFixed(3))} ${far.toFixed(2)} {Tags:["3dlab"],Rotation:[180f,0f],`);
}
export function play(runtime: Runtime, options: SendOptions, failed: (log: string) => void): Played {
	const game = testGame(runtime), root = rootOf(game);
	// Windows of the game that an earlier try took over get their own look back
	fs.rmSync(PathModule.join(root, 'assets', 'minecraft', 'textures', 'gui'), { recursive: true, force: true });
	const sent = send(game, { ...options, enable: false }), window = isInterface() ? showWindow(options, root) : null;
	const hand = sent.give?.replace('/give @s ', '') ?? null;
	const scene: Scene = {
		hand,
		front: [...(sent.place ? [stand(sent)] : []), ...(window?.front ?? [])],
		hint: [window?.hint, hand && isInterface() && 'Ouvre ton inventaire (E) et passe la souris sur l\'objet pour voir le tooltip.'].filter(Boolean).join(' ') || `Ton modèle est dans ta main et devant toi.${sent.fixed ? ' Les animations ne se voient qu\'avec un mod.' : ''}`,
	};
	if (!scene.hand && !scene.front.length) throw new Error(window?.warning ?? "Il n'y a rien à montrer.");
	const open = isOpen(game.folder);
	const changed = writeWorld(game.folder, runtime, scene, !open);
	writeOptions(game.folder, runtime);
	enablePack(game);
	if (!open) launch(runtime, game.folder, failed);
	return { ...sent, folder: game.folder, started: !open, changed, warning: sent.warning ?? window?.warning ?? null };
}
