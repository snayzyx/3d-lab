/** The tools Claude gets in an "Interface" tab. */
import { AiEdit } from '../ai_edit.ts';
import { withScript } from '../build.ts';
import { ToolError } from '../nodes.ts';
import { runInSandbox } from '../studio/sandbox.ts';
import { borrowed, materialsAtHand } from '../styles/library.ts';
import type { Area, Target, ToolDef, ToolResult } from '../types.ts';
import { touchedSince, type Steps } from '../visits.ts';
import { makeLayout } from './layouts.js';
import { checkInfo, findSheet, getInfo, nameAfterContent, readSheets, setInfo, SHEETS, writeSheets, type Sheet, type SheetName } from './project.ts';
import { draw as put, enlarge, picture, renderGui, renderTooltip, tooltipSize } from './render.js';

const MAX_TRIES = 3;
const MAX_SIDE = 1024;
const BACKDROP = [82, 92, 106, 255];

const object = (properties: object, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
export const FLAT_TOOLS: ToolDef[] = [
	{ name: 'get_project', description: 'What this tab holds, as it is now. Each user message already comes with this.', inputSchema: object({}) },
	{
		name: 'draw',
		description: 'Runs a short JavaScript program that draws the tooltip or the GUI. The functions are in your instructions. All or nothing: if it fails, nothing changes.',
		inputSchema: object({
			script: { type: 'string' },
			fix: { type: 'array', minItems: 0, items: object({ old: { type: 'string' }, new: { type: 'string' } }, ['old', 'new']), description: 'Instead of script: runs your last script of this message again with these replacements. `old` is an exact piece of it that occurs once.' },
		}),
	},
	{ name: 'look', description: 'Pictures of the result as the game shows it: the tooltip around one line and around its text, the window with its slots.', inputSchema: object({}) },
	{
		name: 'new_model',
		description: 'Opens another project for the current request and carries on there. Only when the user clearly wants a separate thing. A tooltip and a GUI for the same item share this tab.',
		inputSchema: object({ kind: { type: 'string', enum: ['model', 'interface'], description: 'model: a 3D model. interface: another tooltip or GUI.' }, brief: { type: 'string', description: 'What it must take from here, if anything: palette, style, wishes.' } }, ['kind']),
	},
];

/** Where there is anything outside the window: left, top, right, bottom */
function besideWindow({ w, h, data }: Sheet, [width, height]: number[]): number[] | null {
	let found: number[] | null = null;
	for (let y = 0; y < h; y++) for (let x = y < height ? width : 0; x < w; x++) if (data[(y * w + x) * 4 + 3]) found = found ? [Math.min(found[0], x), found[1], Math.max(found[2], x), y] : [x, y, x, y];
	return found;
}
const describeBorder = ({ border, stretch }: any) => `border ${JSON.stringify(border)}, ${stretch ? 'stretched' : 'repeated'} in between`;
function describe(target: Target | null): string {
	const { item, tooltip, gui } = getInfo(), sheets = readSheets();
	const lines = ['Interface for Minecraft Java.'];
	if (item) lines.push(`It goes with the item "${item.name}"${item.colors?.length ? `, whose main colours are ${item.colors.join(' ')}` : ''}.`);
	const part = (name: 'background' | 'frame') => sheets[name] ? `${name} ${sheets[name].w} x ${sheets[name].h}, ${describeBorder(tooltip[name])}` : `no ${name}, it was deleted or its file is missing`;
	lines.push(tooltip && (sheets.frame || sheets.background)
		? `Tooltip: ${sheets.background ? `${part('background')}; ${part('frame')}` : `${part('frame')}; ${part('background')}`}. Text: ${JSON.stringify(tooltip.text)}`
		: 'Tooltip: none yet.');
	if (gui && sheets.gui) {
		const { size, slots } = makeLayout(gui.layout, gui);
		lines.push(`GUI: ${gui.layout}, ${size.join(' x ')}, title ${JSON.stringify(gui.title)}${gui.layout == 'free' ? `, slots ${JSON.stringify(slots.filter(slot => slot.role != 'player').map(slot => [slot.x, slot.y, slot.size, slot.role]))}` : ''}`);
		const beside = besideWindow(sheets.gui, size);
		if (beside) lines.push(`Beside the window, in the same picture of ${sheets.gui.w} x ${sheets.gui.h}, something is drawn at x ${beside[0]} to ${beside[2]}, y ${beside[1]} to ${beside[3]}. edit('sheet', p => ...) reaches it.`);
		if (target?.area?.sheet == 'gui' && target.area.boxes.some(([x, y, w, h]) => x + w > size[0] || y + h > size[1])) lines.push("The selected area lies beside the window: draw there with edit('sheet', p => ...).");
	} else lines.push('GUI: none yet.');
	const materials = Object.entries(materialsAtHand()).map(([name, m]: [string, any]) => m.kind ? `${name} (${m.kind} ${m.color})` : name).join(', ');
	if (materials) lines.push(`Materials ready to use: ${materials}`);
	if (target?.area) lines.push(`The user selected an area of the ${target.area.sheet}, you may only change this: ${target.area.boxes.slice(0, 12).map(([x, y, w, h]) => `x ${x} to ${x + w - 1}, y ${y} to ${y + h - 1}`).join('; ')}`);
	return lines.join('\n');
}

/** Outside the selection, everything stays as it was */
function keepOutside(now: Sheet, made: Sheet, { boxes }: Area): Sheet {
	if (now.w != made.w || now.h != made.h) throw new ToolError('The user selected an area: the size of the picture stays as it is.');
	const data = new Uint8ClampedArray(now.data);
	for (const [x, y, w, h] of boxes) for (let j = y; j < Math.min(now.h, y + h); j++) data.set(made.data.subarray((j * now.w + x) * 4, (j * now.w + Math.min(now.w, x + w)) * 4), (j * now.w + x) * 4);
	return { ...now, data };
}

/** What a script relies on besides the pixels and the words */
const shapeOf = (sheets: Partial<Record<SheetName, Sheet>>, { tooltip, gui }: any) => JSON.stringify([Object.entries(sheets).map(([name, { w, h }]) => [name, w, h]), tooltip && { ...tooltip, text: '' }, gui && { ...gui, title: '' }]);

/** What the user painted while the script ran stays on top of what it drew */
function withStrokes(before: Sheet | undefined, now: Sheet | undefined, made: Sheet): Sheet {
	if (!before || !now || [before, now].some(({ w, h }) => w != made.w || h != made.h)) return made;
	const [a, b, c] = [before, now, made].map(({ data }) => new Uint32Array(data.buffer, data.byteOffset, data.length / 4)), out = new Uint32Array(c);
	for (let i = 0; i < out.length; i++) if (a[i] != b[i]) out[i] = b[i];
	return { ...made, data: new Uint8ClampedArray(out.buffer) };
}

function* runScript({ script }: { script?: string }, target: Target | null): Steps<any> {
	const room = Project.uuid;
	let plan: any, before: any;
	for (let tries = 0; !before || shapeOf(before.sheets, before.info) != shapeOf(readSheets(), getInfo()); tries++) {
		if (tries == MAX_TRIES) throw new ToolError('The user is changing the size or the kind of these pictures right now. Nothing was drawn. Call get_project and try again.');
		before = { info: JSON.parse(JSON.stringify({ tooltip: getInfo().tooltip, gui: getInfo().gui })), sheets: readSheets(), materials: JSON.parse(JSON.stringify(materialsAtHand())) };
		plan = yield () => runInSandbox(room, 'draw', { script, context: before }).catch(error => { throw new ToolError(error.message); });
	}
	if (!AiEdit.active) throw new ToolError('This request is over.');
	// The worker is not trusted: what it answers is checked like any other input
	let info = { ...checkInfo(plan.info), item: getInfo().item };
	const typed = getInfo(), now = readSheets();
	if (info.tooltip && typed.tooltip && typed.tooltip.text != before.info.tooltip?.text) info.tooltip.text = typed.tooltip.text;
	if (info.gui && typed.gui && typed.gui.title != before.info.gui?.title) info.gui.title = typed.gui.title;
	const sheets: Partial<Record<SheetName, Sheet>> = {};
	for (const name in plan.sheets) {
		const { w, h, data } = plan.sheets[name];
		if (!Object.hasOwn(SHEETS, name) || ![w, h].every(n => Number.isInteger(n) && n > 0 && n <= MAX_SIDE) || !(data instanceof Uint8ClampedArray) || data.length != w * h * 4) throw new ToolError('This picture cannot be used.');
		sheets[name as SheetName] = withStrokes(before.sheets[name], now[name as SheetName], { w, h, data });
	}
	const { area } = target ?? {};
	if (area) {
		const other = Object.keys(sheets).find(name => name != area.sheet && !same(sheets[name as SheetName], now[name as SheetName]));
		if (other) throw new ToolError(`The user selected an area of the ${area.sheet}: the ${other} stays as it is.`);
		if (!sheets[area.sheet]) throw new ToolError(`The user selected an area of the ${area.sheet}: draw there.`);
		const kept = keepOutside(now[area.sheet], sheets[area.sheet], area);
		for (const name in sheets) delete sheets[name as SheetName];
		sheets[area.sheet] = kept;
		info = getInfo() as any;
	}
	AiEdit.mutate(() => {
		const chosen = (Texture.selected as any)?.lab_sheet;
		writeSheets(sheets);
		setInfo(info);
		nameAfterContent();
		(Project as any).lab_materials = { ...(Project as any).lab_materials, ...borrowed(plan.painted), ...plan.materials };
		const [first] = Object.keys(sheets) as SheetName[];
		// Not under the brush of the user
		if (first && (!Texture.selected || ((chosen == 'gui') != (first == 'gui') && !touchedSince(AiEdit.since)))) findSheet(first == 'gui' ? 'gui' : 'frame')?.select();
	});
	const tooltip = (sheets.background || sheets.frame) && info.tooltip ? tooltipSize(info.tooltip.text) : null;
	return {
		drawn: Object.keys(sheets).join(', ') || 'text',
		...(tooltip ? { shown: `${tooltip.w} x ${tooltip.h} around its text` } : {}),
		...(plan.notes.length ? { check: plan.notes.join(' ') } : {}),
	};
}
const same = (a: Sheet, b?: Sheet) => !!b && a.w == b.w && a.h == b.h && a.data.every((n, i) => n == b.data[i]);

export function toPng(p: Sheet): string {
	const canvas = document.createElement('canvas');
	canvas.width = p.w; canvas.height = p.h;
	canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(p.data), p.w, p.h), 0, 0);
	return canvas.toDataURL('image/png').split(',')[1];
}
const onBackdrop = (parts: { p: Sheet, x: number, y: number }[], w: number, h: number): Sheet => {
	const out = picture(w, h);
	for (let i = 0; i < out.data.length; i += 4) out.data.set(BACKDROP, i);
	for (const { p, x, y } of parts) put(out, p, x, y);
	return out;
};
/** The first line alone shows what happens to the corners when there is little room */
export function showTooltip(sheets = readSheets(), info = getInfo().tooltip): Sheet {
	const long = renderTooltip({ background: sheets.background, frame: sheets.frame, info });
	const short = renderTooltip({ background: sheets.background, frame: sheets.frame, info: { ...info, text: info.text.split('\n')[0] || 'Nom' } });
	const w = Math.max(long.w, short.w) + 12, h = long.h + short.h + 18, made = onBackdrop([{ p: long, x: 6, y: 6 }, { p: short, x: 6, y: long.h + 12 }], w, h);
	return enlarge(made, Math.max(1, Math.min(4, Math.floor(760 / Math.max(w, h)))));
}

/** The picture of the item, once it is decoded */
const items = new Map<string, Sheet | null>();
export function itemPicture(source: string | undefined, ready?: () => void): Sheet | null {
	if (!source) return null;
	if (items.has(source)) return items.get(source);
	items.set(source, null);
	const image = new Image();
	image.onload = () => {
		const canvas = document.createElement('canvas');
		canvas.width = image.width; canvas.height = image.height;
		const ctx = canvas.getContext('2d');
		ctx.drawImage(image, 0, 0);
		items.set(source, { w: image.width, h: image.height, data: ctx.getImageData(0, 0, image.width, image.height).data });
		ready?.();
	};
	image.src = source;
	return null;
}

function look(): ToolResult {
	const { tooltip, gui, item } = getInfo(), sheets = readSheets(), content: ToolResult['content'] = [];
	const add = (text: string, p: Sheet) => content.push({ type: 'text', text }, { type: 'image', data: toPng(p), mimeType: 'image/png' });
	if (tooltip && (sheets.frame || sheets.background)) add('The tooltip with its text, and below with its first line only:', showTooltip(sheets, tooltip));
	if (gui && sheets.gui) {
		const scale = makeLayout(gui.layout, gui).size[0] > 300 ? 2 : 3, p = renderGui({ sheet: sheets.gui, info: gui, item: itemPicture(item?.picture), scale });
		add('The window:', onBackdrop([{ p, x: 12, y: 12 }], p.w + 24, p.h + 24));
	}
	if (!content.length) throw new ToolError('There is nothing to look at yet.');
	return { content };
}

export const FLAT_HANDLERS: Record<string, (input: any, target: Target | null) => any> = {
	get_project: (_, target) => describe(target),
	draw: (input, target) => withScript('draw', input, job => runScript(job, target), () => false),
	look,
};
export { describe as describeInterface };
