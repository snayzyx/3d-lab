import type { FaceKey, Target } from './types.ts';

export type ScopeAction = 'shape' | 'color' | 'delete' | 'create';

const OUTSIDE = "This is outside the user's selection. Only change the selected parts and what they contain.";
const FACES_ONLY = 'The user targeted only some faces. You may only colour those faces, not reshape, delete or add parts.';

/**
 * Checks an action against what the user targeted. Returns the reason for refusing, or null.
 * For `create`, `uuid` is the parent the new part goes into (null for the top level).
 */
export function checkScope(target: Target | null, parentOf: (uuid: string) => string | null, action: ScopeAction, uuid: string | null, face?: FaceKey): string | null {
	if (!target) return null;
	const whole = target.nodes.filter(id => !target.faces[id]?.length);

	const covered = (id: string | null) => {
		for (let at = id; at; at = parentOf(at)) {
			if (whole.includes(at)) return true;
		}
		return false;
	};
	if (covered(uuid)) return null;

	if (action == 'create') {
		if (!whole.length) return Object.keys(target.faces).length ? FACES_ONLY : OUTSIDE;
		return (target.beside ?? whole.map(parentOf)).includes(uuid) ? null : OUTSIDE;
	}
	const faces = uuid && target.faces[uuid];
	if (faces?.length) {
		return action == 'color' && face && faces.includes(face) ? null : FACES_ONLY;
	}
	return OUTSIDE;
}
