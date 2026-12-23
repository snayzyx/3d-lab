// 3D-Lab: what animations and animation controllers do the same way with their files
import { fs } from "../../native_apis"

/** Where the pack keeps `folder`, when the model lies in its models folder. Otherwise the path of the model. */
export function pathInPack(folder, file_name) {
	let path = Project.export_path;
	let separator = osfs.replace('\\', '\\\\');
	let index = path.search(new RegExp(separator + 'models' + separator));
	return index > 3 ? path.substr(0, index) + osfs + folder + osfs + file_name : path;
}

/** Finds the particles and sounds that were read in the pack, and gives the path to each entry that uses them */
export function findEffectFiles(particles, sounds, onParticle, onSound) {
	let manager = Project.BedrockEntityManager;
	if (!manager) return;
	for (let short_name in particles) {
		let path = manager.getParticleFile(short_name);
		if (!path) continue;
		let effect = Animator.loadParticleEmitter(path, fs.readFileSync(path, 'utf-8'));
		delete effect.config.preview_texture;
		particles[short_name].forEach(entry => onParticle(entry, path));
	}
	for (let short_name in sounds) {
		let path = manager.getSoundFile(short_name);
		if (path && fs.existsSync(path)) sounds[short_name].forEach(entry => onSound(entry, path));
	}
}

/**
 * Saves what belongs to one file, or asks where to write it
 * @param {object} options
 * @param {any[]} options.all Everything of this kind in the project
 * @param {any[]} options.written What goes in a new file
 * @param {string} options.folder Folder of the pack that holds these files
 */
export function exportAnimationFile({codec, path, save_as, all, written, folder, resource_id, type}) {
	let file_path = path || '';
	let ending = '.' + resource_id + (resource_id == 'animation_controller' ? 's' : '');
	path = path || pathInPack(folder, pathToName(Project.export_path, true)).replace(/(\.geo)?\.json$/, ending + '.json');
	let of_file = all.filter(a => a.path == file_path);

	if (!save_as && path && fs.existsSync(path)) {
		of_file.forEach(a => {
			if (!a.saved) a.save();
		})
		return;
	}
	Blockbench.export({
		resource_id,
		type,
		extensions: ['json'],
		name: (Project.geometry_name||'model') + ending,
		startpath: path,
		content: autoStringify(codec.compileFile(written)),
		custom_writer: (content, new_path, cb) => {
			if (new_path && fs.existsSync(new_path)) {
				of_file.forEach(a => {
					if (a.saved) return;
					a.path = new_path;
					a.save();
				})
			} else {
				Blockbench.writeFile(new_path, {content})
				cb(new_path);
			}
		}
	}, new_path => {
		of_file.forEach(a => {
			a.path = new_path;
			a.saved = true;
		})
	})
}

/** @param {'animations'|'animation_controllers'} list Where the file and the undo history keep it */
export function deleteFromAnimationFile(item, list) {
	let json = autoParseJSON(fs.readFileSync(item.path, 'utf-8'), false);
	if (json && json[list] && json[list][item.name]) {
		delete json[list][item.name];
		Blockbench.writeFile(item.path, {content: compileJSON(json)});
		Undo.history.last().before[list][item.uuid].saved = false
	}
}
