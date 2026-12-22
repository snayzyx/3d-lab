// 3D-Lab: keeps the conversation of each model file, outside the file itself.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export class ConversationStore {
	#last = Promise.resolve();

	constructor(folder) {
		this.folder = folder;
	}
	#file(model_path) {
		let key = path.resolve(model_path);
		if (process.platform == 'win32') key = key.toLowerCase();
		return path.join(this.folder, createHash('sha256').update(key).digest('hex').slice(0, 32) + '.json');
	}
	/** One at a time, in the order asked. */
	#queue(job) {
		const result = this.#last.then(job);
		this.#last = result.catch(() => {});
		return result;
	}
	/** The stored conversation, or null. */
	load(model_path) {
		return this.#queue(async () => {
			try {
				return JSON.parse(await fs.readFile(this.#file(model_path), 'utf8')).conversation ?? null;
			} catch {
				return null;
			}
		});
	}
	/** Null removes it. */
	save(model_path, conversation) {
		return this.#queue(async () => {
			const file = this.#file(model_path);
			if (!conversation) return fs.rm(file, { force: true });
			await fs.mkdir(this.folder, { recursive: true });
			await fs.writeFile(file + '.tmp', JSON.stringify({ model_path, conversation }));
			await fs.rename(file + '.tmp', file);
		});
	}
	settled() {
		return this.#last;
	}
}
