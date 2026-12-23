import { deleteFromAnimationFile, exportAnimationFile, findEffectFiles } from './animation_files';
import { AnimationCodec } from './../../animations/animation_codec'


export const animation_codec = new AnimationCodec('bedrock_animation_controller', {
	multiple_per_file: true,
	// MARK: Import
	loadFile(file, animation_filter) {
		var json = file.json || autoParseJSON(file.content, {file_path: file.path});
		let path = file.path;
		let new_animations = [];
		let new_sounds = {};
		let new_particles = {};
		if (!json) return new_animations;
		if (typeof json.animations === 'object') {
			return AnimationCodec.codecs.bedrock.loadFile(file, animation_filter);
		} else if (typeof json.animation_controllers === 'object') {
			for (let ani_name in json.animation_controllers) {
				if (animation_filter && !animation_filter.includes(ani_name)) continue;
				//Animation
				let a = json.animation_controllers[ani_name];
				let controller = new AnimationController({
					name: ani_name,
					saved_name: ani_name,
					path,
					states: a.states,
					initial_state: a.initial_state || (a.states?.default ? 'default' : undefined)
				}).add();

				for (let state of controller.states) {
					for (let sound of state.sounds) {
						new_sounds[sound.effect] ??= [];
						new_sounds[sound.effect].push(sound);
					}
					for (let particle of state.particles) {
						new_particles[particle.effect] ??= [];
						new_particles[particle.effect].push(particle);
					}
				}
				if (!Animation.selected && !AnimationController.selected && Animator.open) {
					controller.select();
				}
				new_animations.push(controller)
				Blockbench.dispatchEvent('load_animation_controller', {animation_controller: controller, json});
			}
			const setFile = (entry, path) => { entry.file = path; };
			findEffectFiles(new_particles, new_sounds, setFile, setFile);
		}
		return new_animations
	},

	// MARK: Export
	compileAnimation(a) {
		return a.compileForBedrock();
	},
	compileFile(anim_controllers) {
		let controllers = {}
		anim_controllers.forEach(function(a) {
			let ani_tag = a.compileForBedrock();
			controllers[a.name] = ani_tag;
		})
		return {
			format_version: '1.19.0',
			animation_controllers: controllers
		}
	},
	exportFile(path, save_as) {
		// 3D-Lab: the animations of the project were written here instead of its controllers
		let controllers = AnimationController.all;
		exportAnimationFile({
			codec: this, path, save_as,
			all: controllers,
			written: controllers.filter(a => (a.path || '') == (path || '')),
			folder: 'animation_controllers',
			resource_id: 'animation_controller',
			type: 'JSON Animation Controller',
		});
	},
	deleteAnimationFromFile(controller) {
		deleteFromAnimationFile(controller, 'animation_controllers');
	}
})
