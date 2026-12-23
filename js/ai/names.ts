/**
 * Makes a name the current format accepts. `allowed` is the format's `node_name_regex`,
 * a character class such as `\w` or `\w.-`.
 */
export function toNodeName(name: string, allowed?: string): string {
	let result = String(name ?? '').trim().slice(0, 80);
	if (allowed) {
		result = result
			.replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/Æ/g, 'AE')
			.normalize('NFD').replace(/\p{M}/gu, '')
			.replace(new RegExp(`[^${allowed}]+`, 'g'), '_')
			.replace(/^_+|_+$/g, '');
	}
	return result || 'part';
}

/** `epee_de_glace` as people write it */
export const titleOf = (name: string) => { const words = name.replace(/[_-]+/g, ' ').trim(); return words && words[0].toUpperCase() + words.slice(1); };

/** Fit for a tab and for a file */
export const cleanName = (name: unknown) => typeof name == 'string' ? name.replace(/[\\/:*?"<>|\p{C}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
