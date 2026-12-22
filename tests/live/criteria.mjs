// Checks the success criteria with the real Claude. Uses your Claude account; never part of `npm test`.
//   node tests/live/criteria.mjs <scenario> <output folder>
// Scenarios: edit (criteria 1 to 5), or make:<format>[:<java version>]:<request>
import fs from 'node:fs/promises';
import path from 'node:path';
import { launchApp, newProject, snapshot } from '../app/harness.mjs';

const [scenario, out] = process.argv.slice(2);
await fs.mkdir(out, { recursive: true });
const lab = await launchApp();
const { page } = lab;
const say = async (text, target = null) => {
	const start = Date.now();
	await page.evaluate(([text, target]) => Lab.Turn.send({ text, images: [], target }), [text, target]);
	const items = await page.evaluate(() => { const { items } = Lab.Turn.conversation; return items.slice(items.map(i => i.role).lastIndexOf('user')); });
	console.log(`\n${((Date.now() - start) / 1000).toFixed(0)} s`);
	for (const { role, text } of items) console.log(`  [${role}] ${text}`);
};
const picture = async name => {
	const result = await page.evaluate(() => Lab.runTool('look', { views: ['iso', 'front', 'right', 'iso_back'] }, null));
	const images = result.content.filter(c => c.type == 'image');
	const sheet = await page.evaluate(async images => {
		const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1024;
		for (const [i, { data }] of images.entries()) { const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode(); canvas.getContext('2d').drawImage(img, i % 2 * 512, Math.floor(i / 2) * 512); }
		return canvas.toDataURL().split(',')[1];
	}, images);
	await fs.writeFile(path.join(out, name + '.png'), Buffer.from(sheet, 'base64'));
};
const check = (name, ok, detail = '') => { console.log(`  ${ok ? 'OK ' : 'NON'} ${name} ${ok ? '' : detail}`); if (!ok) process.exitCode = 1; };
const summary = () => page.evaluate(() => ({
	cubes: Cube.all.length, groups: Group.all.map(g => g.name),
	names: [...new Set(Cube.all.map(c => c.name))],
	loose: Cube.all.filter(c => !(c.parent instanceof Group)).length,
	unnamed: Cube.all.filter(c => /^(cube|part)\b/i.test(c.name)).length,
	bare: Cube.all.filter(c => !Object.values(c.faces).some(f => f.getTexture())).length,
}));
const save = async name => {
	await page.evaluate(file => { Project.save_path = file; Codecs.project.write(Codecs.project.compile(), file); }, path.join(path.resolve(out), name + '.bbmodel'));
};

try {
	if (scenario == 'edit') {
		await newProject(page, 'java_block', '1.21.6');
		const empty = await snapshot(page);
		await say('Fais-moi une épée de glace');
		await picture('epee');
		const made = await summary();
		console.log(' ', JSON.stringify(made));
		check('1. nommé, groupé, coloré', made.cubes > 5 && made.groups.length && !made.unnamed && !made.bare);
		const exported = await page.evaluate(() => { const m = JSON.parse(Codecs.java_block.compile()); return { n: m.elements.length, out: m.elements.some(e => [...e.from, ...e.to].some(v => v < -16 || v > 32)), textured: Object.keys(m.textures).length }; });
		check('1. exportable et dans les limites', exported.n == made.cubes && !exported.out && exported.textured, JSON.stringify(exported));
		await page.evaluate(() => Undo.undo());
		const undone = await snapshot(page);
		check('3. un seul Ctrl+Z', JSON.stringify([undone.elements, undone.groups, undone.textures, undone.outliner]) == JSON.stringify([empty.elements, empty.groups, empty.textures, empty.outliner]));
		await page.evaluate(() => Undo.redo());

		const blade = await page.evaluate(() => { BarItems.mirror_modeling.set(true); Project.mirror_modeling_enabled = true; const tallest = Cube.all.slice().sort((a, b) => b.size(1) - a.size(1))[0]; tallest.select(); return { nodes: [tallest.uuid], faces: {}, name: tallest.name }; });
		const before = await snapshot(page);
		await say('plus large', { nodes: blade.nodes, faces: {} });
		await picture('lame_large');
		const after = await snapshot(page);
		const others = list => JSON.stringify(list.filter(e => !blade.nodes.includes(e.uuid) && before.elements.some(b => b.uuid == e.uuid)));
		const [was, is] = [before, after].map(s => s.elements.find(e => e.uuid == blade.nodes[0]));
		check(`2. seule « ${blade.name} » change`, others(before.elements) == others(after.elements) && JSON.stringify(was) != JSON.stringify(is));

		const manual = await page.evaluate(() => { const cube = Cube.all.find(c => !c.selected); Undo.initEdit({ elements: [cube] }); cube.from[1] -= 0.5; Canvas.updateAll(); Undo.finishEdit('retouche'); return { uuid: cube.uuid, y: cube.from[1] }; });
		await say('Mets la garde en doré');
		check('5. la retouche manuelle est gardée', await page.evaluate(({ uuid, y }) => OutlinerNode.uuids[uuid]?.from[1] == y, manual));
		await picture('garde_doree');

		const turn = say('Ajoute un socle de pierre détaillé sous l\'épée, avec beaucoup de petits cubes');
		await page.waitForTimeout(5000);
		const start = Date.now();
		await page.evaluate(() => Lab.Turn.stop());
		check('4. arrêt en moins de 2 s', Date.now() - start < 2000, `${Date.now() - start} ms`);
		await turn;
		check('4. projet valide', await page.evaluate(() => !UndoSystem.locked && !Project.locked && !!Codecs.project.compile()));
		await save('epee');
	} else {
		const [, format, ...rest] = scenario.split(':');
		const version = /^\d+\.\d/.test(rest[0]) ? rest.shift() : undefined;
		const request = rest.join(':');
		await newProject(page, format, version);
		await say(request);
		const name = request.normalize('NFD').replace(/[^a-z]+/gi, '_').slice(0, 30);
		await picture(name);
		const made = await summary();
		console.log(' ', JSON.stringify(made));
		check('nommé, groupé, coloré', made.cubes > 5 && made.groups.length && !made.unnamed && !made.bare);
		await save(name);
	}
	check('aucune erreur', !lab.errors.length, lab.errors.join('\n'));
} finally {
	await lab.close();
}
