// 3D-Lab: how the files of Minecraft name its libraries. Used where the game is fetched and where it is started.

/** Whether a part of the game is for this kind of computer */
export const isForHere = ({ name, rules }) => {
	let allowed = !rules;
	for (const { action, os } of rules ?? []) if (!os || os.name == 'windows') allowed = action == 'allow';
	return allowed && !/:natives-(?!windows$)/.test(name);
};
/** Path of a library, and what it is without its version */
export function pathOf(name) {
	const [group, id, version, kind] = name.split(':'), end = kind ? '-' + kind : '';
	return { place: `${group.replaceAll('.', '/')}/${id}/${version}/${id}-${version}${end}.jar`, what: `${group}:${id}${end}` };
}
