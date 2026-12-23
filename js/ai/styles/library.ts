/** Looks the user keeps, taken from models they like. One file each, beside the settings of the app. */
import { Vue } from '../../lib/libs';
import { app, fs, PathModule } from '../../native_apis';
import { readJson, writeFile } from '../files.ts';
import { projectDetail } from '../atlas.ts';
import { isInterface, mainColors } from '../interface/project.ts';
import { imageBlock, renderViews } from '../look.ts';
import { cleanName } from '../names.ts';

export interface Style {
	id: string
	name: string
	/** The model, as a data URL */
	picture: string
	/** Its texture, when the materials say nothing */
	texture?: string
	materials: Record<string, any>
	/** The most used first */
	colors: string[]
	/** Pixels per unit */
	detail: number | null
	/** What a picture does not tell exactly */
	measures: string
}

const PICTURE_SIZE = 512;
const state = Vue.observable({ list: null as Style[] | null });
const folder = () => PathModule.join(app.getPath('userData'), 'styles');
const fileOf = (id: string) => PathModule.join(folder(), `${id}.json`);
const isPicture = (value: unknown): value is string => typeof value == 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value);

function read(file: string): Style | null {
	try {
		const { id, name, picture, texture, materials, colors, detail, measures } = readJson(PathModule.join(folder(), file));
		if (file != `${id}.json` || !cleanName(name) || !isPicture(picture)) return null;
		return {
			id, name: cleanName(name), picture, ...(isPicture(texture) ? { texture } : {}),
			materials: materials && typeof materials == 'object' && !Array.isArray(materials) ? materials : {},
			colors: Array.isArray(colors) ? colors.filter(color => /^#[0-9a-f]{6}$/i.test(color)) : [],
			detail: detail >= 0.5 && detail <= 8 ? detail : null, measures: String(measures ?? '').slice(0, 600),
		};
	} catch { return null; }
}
function write(style: Style) {
	writeFile(fileOf(style.id), JSON.stringify(style));
}
const byName = (list: Style[]) => list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));

function measure(): string {
	const cubes = (Cube.all as Cube[]).filter(cube => cube.visibility !== false), round = (n: number) => Math.round(n * 10) / 10;
	if (!cubes.length) return '';
	const sizes = cubes.map(cube => [0, 1, 2].map(i => Math.abs(cube.to[i] - cube.from[i])));
	const thin = sizes.map(size => Math.min(...size.filter(n => n > 0))).filter(Number.isFinite).sort((a, b) => a - b);
	const box = new THREE.Box3();
	for (const cube of cubes) box.expandByObject(cube.mesh);
	const whole = box.getSize(new THREE.Vector3()).toArray(), turned = cubes.filter(cube => cube.rotation.some(n => n)).length, detail = projectDetail();
	return [
		`${cubes.length} boxes in ${whole.map(round).join(' x ')} units`,
		...(thin.length ? [`thinnest side of a box: ${round(thin[0])} at least, ${round(thin[thin.length >> 1])} for half of them`] : []),
		`${Math.round(turned / cubes.length * 100)} % of the boxes are turned`,
		...(detail ? [`${detail} pixels per unit`] : []),
	].join('; ');
}

const plain = (text: string) => ` ${text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

export const Styles = {
	all(): Style[] {
		if (!state.list) Styles.reload();
		return state.list;
	},
	reload() {
		let files: string[] = [];
		try { files = fs.readdirSync(folder()).filter(file => file.endsWith('.json')); } catch {}
		state.list = byName(files.map(read).filter(Boolean));
	},
	get: (id: string): Style | null => Styles.all().find(style => style.id == id) ?? null,
	canSave: () => !!Project && !isInterface() && (Cube.all as Cube[]).some(cube => cube.visibility !== false),
	/** Keeps the look of the open model. One of the same name is replaced. */
	save(name: string): Style {
		const views = Styles.canSave() ? renderViews(['iso'], { size: PICTURE_SIZE }) : null;
		if (!views) throw new Error('Il n\'y a pas encore de modèle à enregistrer.');
		const materials = JSON.parse(JSON.stringify(Project.lab_materials ?? {}));
		const sheet = !Object.keys(materials).length && Texture.all.filter(texture => texture.width && texture.canvas?.width).sort((a, b) => b.width * b.height - a.width * a.height)[0];
		const same = Styles.all().find(style => plain(style.name) == plain(name));
		const style: Style = {
			id: same?.id ?? guid(), name: cleanName(name) || 'Style', picture: 'data:image/png;base64,' + views[0],
			...(sheet && Math.max(sheet.canvas.width, sheet.canvas.height) <= 1024 ? { texture: sheet.canvas.toDataURL('image/png') } : {}),
			materials, colors: mainColors(), detail: projectDetail(), measures: measure(),
		};
		write(style);
		state.list = byName([...Styles.all().filter(({ id }) => id != style.id), style]);
		return style;
	},
	rename(id: string, name: string) {
		const style = Styles.get(id);
		if (!style || !cleanName(name)) return;
		style.name = cleanName(name);
		write(style); // it keeps its place until the next start: the row must not move under the pointer
	},
	remove(id: string) {
		if (!Styles.get(id)) return;
		fs.rmSync(fileOf(id), { force: true });
		state.list = state.list.filter(style => style.id != id);
	},
	/** The style a text asks for by its name */
	namedIn(text: string): Style | null {
		const words = plain(text);
		if (!/ (style|styles|comme|assortie?s?|facon|meme|memes) /.test(words)) return null;
		return Styles.all().filter(({ name }) => plain(name).length > 4 && words.includes(plain(name))).sort((a, b) => b.name.length - a.name.length)[0] ?? null;
	},
};

/** The style each project is being made in */
const active = new WeakMap<ModelProject, Style>();
export function setStyle(project: ModelProject, style: Style | null) {
	if (style) active.set(project, style);
	else active.delete(project);
}
/** What Claude can use by name: what the project has, and what its style brings */
export const materialsAtHand = (): Record<string, any> => ({ ...active.get(Project as ModelProject)?.materials, ...Project.lab_materials });
/** Those, as short as possible */
export const describeMaterials = (): string => Object.entries(materialsAtHand()).map(([name, m]) => m.kind ? `${name} (${m.kind} ${m.color})` : name).join(', ');
/** The materials of the style that a script painted with. They now belong to the project. */
export function borrowed(names: string[]): Record<string, any> {
	const own = Project.lab_materials ?? {}, { materials = {} } = active.get(Project as ModelProject) ?? {} as Partial<Style>;
	return Object.fromEntries(names.filter(name => Object.hasOwn(materials, name) && !Object.hasOwn(own, name)).map(name => [name, JSON.parse(JSON.stringify(materials[name]))]));
}
export const wantedDetail = (): number | null => active.get(Project as ModelProject)?.detail ?? null;

/** What Claude is told about a style. The pictures only go once per conversation. */
export function describeStyle(style: Style | null, told: string | null): object[] {
	if (!style) return told ? [{ type: 'text', text: 'The style given earlier no longer applies.' }] : [];
	if (style.id == told) return [];
	const picture = (url: string) => imageBlock(url.split(',')[1]);
	return [
		{ type: 'text', text: [
			`<style name="${style.name.replace(/"/g, "'")}">`,
			`The user wants the work in the style of this model of theirs, instead of any earlier style. Match its palette, its materials, how its surfaces are drawn, its amount of detail and the thickness of its parts, so that both look like one set. What to make, and its shape, come from the request, not from here.`,
			style.measures && `Measured: ${style.measures}.`,
			style.colors.length && `Colours, most used first: ${style.colors.join(' ')}`,
			Object.keys(style.materials).length && 'Its materials are among the ones you can use again: use them by name.',
			'</style>',
		].filter(Boolean).join('\n') },
		picture(style.picture),
		...(style.texture ? [{ type: 'text', text: 'Its texture:' }, picture(style.texture)] : []),
	];
}
