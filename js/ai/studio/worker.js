/** Entry point of the script worker. It has no access to Node, files, the network or the editor: it only answers with data. */
import { createScene, paintBoxes, paintExisting } from './scene.js';
import { KINDS } from './paint.js';

const evaluate = globalThis.eval;
const SOURCE = 'script.js';

/** Materials cross over and are saved as plain data, so painting functions travel as text */
const revive = materials => Object.fromEntries(Object.entries(materials ?? {}).map(([name, m]) => [name, typeof m.fn == 'string' ? { ...m, fn: evaluate(`(${m.fn}\n)`) } : m]));
const pack = (materials, names) => Object.fromEntries([...names].filter(name => !materials[name].reach).map(name => {
	const m = { ...materials[name] };
	if (m.fn) m.fn = String(m.fn);
	return [name, JSON.parse(JSON.stringify(m))];
}));

function run({ script, context }) {
	const scene = createScene({ ...context, materials: revive(context.materials) });
	Object.assign(globalThis, scene.api);
	evaluate(`${script}\n//# sourceURL=${SOURCE}`);
	const plan = scene.finish();
	return { ...plan, materials: pack(scene.materials, scene.used) };
}
/** Paints cubes that are already in the project, for a change of size */
function repaint({ jobs, materials, density, context }) {
	const all = revive(materials);
	const cubes = jobs.map(job => paintExisting(job.node, job.material, null, density));
	cubes.forEach((cube, i) => { for (const face in jobs[i].faces) if (cube.faces[face]) cube.faces[face].material = jobs[i].faces[face]; });
	return { cubes, pictures: paintBoxes(cubes, all, context) };
}

const TASKS = { run, repaint, kinds: () => Object.keys(KINDS) };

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
