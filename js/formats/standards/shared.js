// 3D-Lab: what several of these formats write the same way

export const cube_face_normals = {
	north: [0, 0, -1],
	east: [1, 0, 0],
	south: [0, 0, 1],
	west: [-1, 0, 0],
	up: [0, 1, 0],
	down: [0, -1, 0],
}

/** Puts every texture as a PNG beside the model that was written */
export function writeTexturesBeside(path) {
	Texture.all.forEach(tex => {
		if (tex.error) return;
		let name = tex.name;
		if (name.substr(-4).toLowerCase() !== '.png') {
			name += '.png';
		}
		let image_path = path.split(osfs);
		image_path.splice(-1, 1, name);
		Blockbench.writeFile(image_path.join(osfs), {
			content: tex.source,
			savetype: 'image'
		})
	})
}
