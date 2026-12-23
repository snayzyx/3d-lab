/** Entry point of the script worker. It has no access to Node, files, the network or the editor: it only answers with data. */
import { createScene, paintBoxes, paintExisting } from './scene.js';
import { createSheets } from './flat.js';
import { KINDS, painted, Pixels } from './paint.js';

const evaluate = globalThis.eval;
const SOURCE = 'script.js';

/** Materials cross over and are saved as plain data, so painting functions travel as text */
const compile = text => {
	try { return evaluate(`(${text}\n)`); } catch (error) {
		// Written as a method, `name(p) {...}`
		try { return Object.values(evaluate(`({${text}\n})`))[0]; } catch { throw error; }
	}
};
/** Read only when used: one that is broken must not stop the others */
const revive = materials => Object.fromEntries(Object.entries(materials ?? {}).map(([name, m]) => {
	if (typeof m.fn != 'string') return [name, m];
	let made;
	return [name, { ...m, fn: p => {
		try { (made ??= compile(m.fn))(p); } catch (error) { throw new Error(`The saved material "${name}" no longer works (${error.message}). Define it again.`); }
	} }];
}));
/** Whether a painting function still works without the rest of its script */
function standsAlone(text, own, materials) {
	const hidden = own.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
	for (const [name] of hidden) delete globalThis[name];
	try {
		for (const face of ['north', 'up']) compile(text)(new Pixels(8, 8, { face, materials }));
		return true;
	} catch (error) {
		return !(error instanceof ReferenceError || error instanceof SyntaxError);
	} finally {
		for (const [name, value] of hidden) Object.defineProperty(globalThis, name, value);
	}
}
const pack = (materials, names, own) => Object.fromEntries([...names].filter(name => !materials[name].reach).map(name => {
	const m = { ...materials[name] };
	if (m.fn) m.fn = String(m.fn);
	return [name, JSON.parse(JSON.stringify(m))];
}).filter(([, m]) => !m.fn || standsAlone(m.fn, own, materials)));

const given = new Set(Object.getOwnPropertyNames(globalThis));
/** Runs a script with the functions `make` gives, and collects what it asked for */
const runner = make => ({ script, context }) => {
	painted.clear();
	const scene = make({ ...context, materials: revive(context.materials) });
	Object.assign(globalThis, scene.api);
	for (const name in scene.api) given.add(name);
	evaluate(`${script}\n//# sourceURL=${SOURCE}`);
	const plan = scene.finish();
	const seen = [...painted];
	const own = Object.getOwnPropertyNames(globalThis).filter(name => !given.has(name) && Object.getOwnPropertyDescriptor(globalThis, name).configurable);
	return { ...plan, painted: seen, materials: pack(scene.materials, scene.used, own) };
};
/** Paints cubes that are already in the project, for a change of size */
function repaint({ jobs, materials, density, context }) {
	const all = revive(materials);
	const cubes = jobs.map(job => paintExisting(job.node, job.material, null, density));
	cubes.forEach((cube, i) => { for (const face in jobs[i].faces) if (cube.faces[face]) cube.faces[face].material = jobs[i].faces[face]; });
	return { cubes, pictures: paintBoxes(cubes, all, context) };
}

const TASKS = { run: runner(createScene), draw: runner(createSheets), repaint, kinds: () => Object.keys(KINDS) };

function explain(error) {
	if (!(error instanceof Error)) return { message: String(error) };
	const line = String(error.stack).match(new RegExp(`${SOURCE.replace('.', '\\.')}:(\\d+)`))?.[1];
	return { message: `${error.name == 'Error' ? '' : error.name + ': '}${error.message}`, line: line && Number(line), syntax: error instanceof SyntaxError && !line };
}

globalThis.onmessage = ({ ports: [port] }) => {
	port.postMessage('ready');
	port.onmessage = ({ data: { id, task, input } }) => {
		let answer;
		try {
			answer = { id, result: TASKS[task](input) };
		} catch (error) {
			answer = { id, error: explain(error) };
		}
		port.postMessage(answer);
	};
};
