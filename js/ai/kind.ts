/** The kind of project. The chat opens one without asking; Claude settles it with its first build. */
import { AiEdit } from './ai_edit.ts';
import { ToolError } from './nodes.ts';

const KINDS: Record<string, { name: string, about: string }> = {
	java_block: { name: 'bloc ou objet', about: 'one block, item, weapon, tool, food or piece of furniture for Java Edition. No bones, no animations except in the textures. Centre x=8 z=8, everything between -16 and 32.' },
	free: { name: 'modèle libre', about: 'creatures, characters, vehicles, machines, scenery, anything with moving parts or bigger than that. Bones, animations, centre x=0 z=0, no size limit. The one to take when in doubt.' },
	bedrock: { name: 'entité Bedrock', about: 'like free, when the user speaks of Bedrock Edition or an add-on.' },
	modded_entity: { name: 'entité pour mod Java', about: 'like free, when the user speaks of a mod (Forge, Fabric, NeoForge). Cube sizes are whole numbers.' },
};
/** Projects the chat opened by itself. Not stored in the file. */
const opened = new WeakSet<ModelProject>();

/** The kind can still change: the chat opened the project, and it is empty. */
export const isUndecided = (): boolean => !!Project && opened.has(Project) && !Outliner.root.length && !Texture.all.length;

export function startProject(): boolean {
	window.newProject(Formats.free);
	if (!Project) return false;
	opened.add(Project);
	return true;
}

export const describeKinds = () => [
	'Format: not chosen yet. Choose it for what the user wants with `format` in your first build:',
	...Object.entries(KINDS).map(([id, { about }]) => `- ${id}: ${about}`),
	'With java_block, give `version` too when the user names a Minecraft version.',
];
export const describeKind = () => `Type choisi : ${KINDS[Format.id]?.name ?? Format.name}${Format.id == 'java_block' ? ` (Java ${Project.java_block_version})` : ''}`;

/** The newest rules this version of Minecraft knows */
function readVersion(version: string): string {
	const known = Object.keys(ModelProject.properties.java_block_version.options);
	if (!/^\d+(\.\d+){0,2}$/.test(version)) throw new ToolError(`version is a Minecraft version like 1.21.4, got "${version}".`);
	return known.filter(id => VersionUtil.compare(id, '<=', version)).at(-1) ?? known[0];
}

export function chooseKind(format: string | undefined, version: string | undefined, script: string) {
	if (format !== undefined && !KINDS[format]) throw new ToolError('format is java_block, free, bedrock or modded_entity.');
	if (!isUndecided() || AiEdit.changed) {
		if (format && format != Format.id) throw new ToolError(`This project is already ${Format.id}. Leave \`format\` out and build for that. The user can convert it from the File menu.`);
		return;
	}
	const wanted = Formats[format ?? (/\bdisplay\s*\(/.test(script) ? 'java_block' : 'free')];
	const java_version = version && wanted.id == 'java_block' ? readVersion(String(version)) : null;
	if (wanted != Format) {
		// What was undone here was made for the other kind
		Undo.history.empty();
		Undo.index = 0;
		wanted.select();
		Project.box_uv = wanted.box_uv;
		wanted.onSetup?.(Project, true);
	}
	if (java_version) Project.java_block_version = java_version;
}
