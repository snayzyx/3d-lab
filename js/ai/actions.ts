/** Says in plain French what a tool call does. */
import { findNode } from './tools.ts';

export interface ActionText {
	doing: string
	/** What stays in the conversation. Null for calls that change nothing worth telling. */
	done: string | null
}

const MAX_NAMES = 4;

function enumerate(names: string[]): string {
	const unique = [...new Set(names.filter(Boolean))];
	const shown = unique.slice(0, MAX_NAMES).join(', ');
	return unique.length > MAX_NAMES ? `${shown} et ${unique.length - MAX_NAMES} de plus` : shown;
}
const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

function namesOf(ids: unknown): string {
	return enumerate((Array.isArray(ids) ? ids : []).map(id => {
		try {
			return findNode(id).name;
		} catch {
			return '';
		}
	}));
}

/** Call it before running the tool: a deleted part no longer has a name. */
export function describeAction(name: string, input: any): ActionText {
	const items = Array.isArray(input?.items) ? input.items : [];
	const about = (verb: string, past: string, names: string) => ({ doing: `Je ${verb} ${names}`.trim(), done: names ? `${past} : ${names}` : past });
	switch (name) {
		case 'create': {
			const cubes = Array.isArray(input?.cubes) ? input.cubes : [];
			const groups = Array.isArray(input?.groups) ? input.groups : [];
			const few = cubes.length && cubes.length <= MAX_NAMES;
			const names = enumerate((few || !groups.length ? cubes : groups).map((part: any) => String(part?.name ?? '')));
			return { doing: `Je crée ${names}`, done: `${cubes.length ? plural(cubes.length, 'cube créé', 'cubes créés') : plural(groups.length, 'groupe créé', 'groupes créés')} : ${names}` };
		}
		case 'update': return about('modifie', 'Modifié', namesOf(items.map((item: any) => item?.id)));
		case 'set_color': return about('colore', 'Coloré', namesOf(items.map((item: any) => item?.id)));
		case 'delete': return about('supprime', 'Supprimé', namesOf(input?.ids));
		case 'duplicate': return about('copie', input?.mirror ? 'Copié en miroir' : 'Copié', namesOf(input?.ids));
		case 'look': return { doing: 'Je regarde le résultat', done: 'Résultat vérifié en image' };
		default: return { doing: 'Je lis le projet', done: null };
	}
}
