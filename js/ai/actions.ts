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
const plural = (count: number, one: string, many = one + 's') => `${count} ${count > 1 ? many : one}`;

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
		case 'build': return { doing: 'Je construis', done: 'Construit' };
		case 'update': return about('modifie', 'Modifié', namesOf(items.map((item: any) => item?.id)));
		case 'delete': return about('supprime', 'Supprimé', namesOf(input?.ids));
		case 'duplicate': return about('copie', input?.mirror ? 'Copié en miroir' : 'Copié', namesOf(input?.ids));
		case 'new_model': return { doing: "J'ouvre un nouveau projet", done: null };
		case 'draw': return { doing: 'Je dessine', done: 'Dessiné' };
		case 'look': return { doing: 'Je regarde le résultat', done: 'Résultat vérifié en image' };
		default: return { doing: 'Je lis le projet', done: null };
	}
}

/** What a build did, from its answer */
export function describeBuild(answer: string): string {
	const { boxes = 0, groups = '', removed = 0, repainted = 0, animations = '', retouched = '', rekeyed = '' } = JSON.parse(answer);
	if (retouched) return 'Zone retouchée';
	if (rekeyed) return 'Clés ajustées';
	const names = enumerate(groups.split(', ').map((entry: string) => entry.replace(/ [0-9a-f]{8}$/, '')));
	return [
		boxes && `${plural(boxes, 'cube')} ${boxes > 1 ? 'créés' : 'créé'}${names ? ` : ${names}` : ''}`,
		repainted && `${plural(repainted, 'cube')} ${repainted > 1 ? 'repeints' : 'repeint'}`,
		removed && `${plural(removed, 'partie')} ${removed > 1 ? 'retirées' : 'retirée'}`,
		animations && `animations : ${animations}`,
	].filter(Boolean).join(', ') || 'Réglages modifiés';
}

/** What a drawing did, from its answer */
export function describeDrawing(answer: string): string {
	const drawn = String(JSON.parse(answer).drawn).split(', '), both = drawn.includes('background') && drawn.includes('frame');
	const parts = [both ? 'Tooltip dessiné' : drawn.includes('background') ? 'Fond du tooltip dessiné' : drawn.includes('frame') ? 'Cadre du tooltip dessiné' : '', drawn.includes('gui') ? 'GUI dessinée' : ''].filter(Boolean);
	return parts.join(', ') || 'Texte modifié';
}
