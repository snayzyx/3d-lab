/**
 * Groups everything Claude changes for one message into a single history entry,
 * and keeps manual edits out of it. Blockbench tracks only one open edit at a time.
 */
import { forgetLost } from './movement.ts';

let label = '';
let opened = false;

function aspects(): any {
	return {
		elements: Outliner.elements.slice(),
		groups: Group.all.slice(),
		outliner: true,
		textures: Texture.all.slice(),
		bitmap: true,
		uv_mode: true,
		// @ts-ignore Blockbench's Animation, not the DOM one
		animations: window.Animation.all.slice(),
		...(Format.display_mode ? { display_slots: DisplayMode.slots } : {}),
		// Upstream would otherwise also edit the symmetric part, even outside the selection
		mirror_modeling: false,
		lab: true,
	};
}

export const AiEdit = {
	active: false,
	/** Whether this session has changed the project */
	get changed() { return opened; },

	start(entry_label: string) {
		if (AiEdit.active) throw new Error('A session is already open');
		if (Undo.current_save) throw new Error('Une modification manuelle est en cours');
		label = entry_label;
		opened = false;
		forgetLost();
		AiEdit.active = true;
		UndoSystem.locked = true;
	},

	/** Runs `fn`, the only code allowed to change the project during a session. Restores the project if it throws. */
	mutate<T>(fn: () => T): T {
		if (!AiEdit.active) throw new Error('No open session');
		UndoSystem.locked = false;
		try {
			const first = !opened;
			if (first) {
				Undo.initEdit(aspects());
				opened = true;
			}
			const before = first ? Undo.current_save : new UndoSystem.save(aspects());
			try {
				const result = fn();
				Project.saved = false;
				return result;
			} catch (error) {
				before.load(new UndoSystem.save(aspects()));
				if (first) {
					delete Undo.current_save;
					opened = false;
				}
				throw error;
			}
		} finally {
			UndoSystem.locked = true;
		}
	},

	/** Closes the session. Returns whether a history entry was made. */
	end(): boolean {
		if (!AiEdit.active) return false;
		UndoSystem.locked = false;
		AiEdit.active = false;
		if (!opened) return false;
		opened = false;
		Undo.finishEdit(label, aspects());
		return true;
	},
};
