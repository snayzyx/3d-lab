/**
 * 3D-Lab: Windows signs in by itself to any computer a path like \\host\share leads to, and so hands it a hash of the
 * user's password. A model from someone else must not be able to ask for that: such paths are taken out of what files say.
 */

/** The other computer a path leads to, or null */
export function hostOf(path: string): string | null {
	// Nearly all texts, and pictures of several megabytes, end here
	if (!/^[\s\\/f]/i.test(path)) return null;
	// The way browsers read an address
	const plain = path.slice(0, 1000).trimStart().replace(/[\t\r\n]/g, '').replace(/\\/g, '/'), rest = plain.replace(/^file:/i, '');
	if (rest != plain && /^\/{0,3}[a-z][:|]/i.test(rest)) return null;
	return rest.match(/^\/{2,}([^/\s]+)\//)?.[1] ?? null;
}
/** Empties the paths to other computers, except to the one that `from`, the file they were read from, lies on. Changes `value`. */
export function dropNetworkPaths<T>(value: T, from = ''): T {
	const own = hostOf(from)?.toLowerCase();
	const clean = (value: any): any => {
		if (typeof value == 'string') {
			const host = hostOf(value);
			return host && host.toLowerCase() != own ? '' : value;
		}
		if (value && typeof value == 'object') for (const key of Object.keys(value)) {
			const now = clean(value[key]);
			if (now !== value[key]) value[key] = now;
		}
		return value;
	};
	return clean(value);
}
