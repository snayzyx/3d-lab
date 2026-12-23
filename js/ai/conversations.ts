/** One conversation per project. Kept beside the model file, never inside it. */
import { Vue } from '../lib/libs';
import { ipcRenderer } from '../native_apis';
import type { Usage } from './types.ts';

export interface Item {
	role: 'user' | 'claude' | 'action' | 'notice' | 'usage'
	text: string
	/** Names of what the user targeted */
	targets?: string[]
	redo?: boolean
	/** Name of the style it was sent with */
	style?: string
	/** Small versions of the attached pictures, as data URLs */
	thumbs?: string[]
	usage?: Usage
	/** How long Claude took */
	seconds?: number
	/** Offer to send the message again */
	retry?: boolean
}
export interface Conversation {
	items: Item[]
	session_id: string | null
}

const known = new WeakMap<ModelProject, Conversation>();
const loading = new WeakMap<ModelProject, Promise<Conversation>>();
const writing = new Set<Promise<unknown>>();

const fileOf = (project: ModelProject) => project.save_path || project.export_path || '';

function write(file: string, conversation: Conversation | null) {
	const job = ipcRenderer.invoke('ai:conversation-save', file, conversation && JSON.parse(JSON.stringify(conversation)))
		.catch(error => console.error('[3D-Lab]', error))
		.finally(() => writing.delete(job));
	writing.add(job);
}

export const Conversations = {
	/** The project's conversation, read from disk the first time. */
	load(project: ModelProject): Promise<Conversation> {
		if (known.has(project)) return Promise.resolve(known.get(project));
		if (!loading.has(project)) loading.set(project, (async () => {
			const file = fileOf(project);
			const stored = file ? await ipcRenderer.invoke('ai:conversation-load', file).catch(() => null) : null;
			const conversation = Vue.observable({
				items: Array.isArray(stored?.items) ? stored.items : [],
				session_id: typeof stored?.session_id == 'string' ? stored.session_id : null,
			}) as Conversation;
			known.set(project, conversation);
			return conversation;
		})());
		return loading.get(project);
	},
	/** The conversation when it is already in memory. */
	peek(project: ModelProject | 0): Conversation | null {
		return project ? known.get(project) ?? null : null;
	},
	/** A project without a file keeps its conversation in memory until it is saved. */
	save(project: ModelProject) {
		const conversation = known.get(project);
		const file = fileOf(project);
		if (file && conversation?.items.length) write(file, conversation);
	},
	clear(project: ModelProject) {
		const conversation = known.get(project);
		if (!conversation) return;
		conversation.items = [];
		conversation.session_id = null;
		if (fileOf(project)) write(fileOf(project), null);
	},
	async settled() {
		await Promise.all(writing);
	},
};
