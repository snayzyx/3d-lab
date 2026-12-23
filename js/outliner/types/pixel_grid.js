// 3D-Lab: shared by meshes and splines

/** Draws the lines between the pixels of the texture on every face. Returns whether they are shown. */
export function addPixelGrid(element) {
	let mesh = element.mesh;
	let grid_enabled = (Modes.paint && settings.painting_grid.value) || (Modes.edit && settings.pixel_grid.value)
	if (!grid_enabled) return false;

	var positions = [];

	for (let fkey in element.faces) {
		let face = element.faces[fkey];
		if (face.vertices.length <= 2) continue;
		let offset = face.getNormal(true).V3_multiply(0.01);
		let texture = face.getTexture();
		var psize_x = texture ? texture.getUVWidth() / texture.width : 1;
		var psize_y = texture ? texture.getUVHeight() / texture.display_height : 1;

		let vertices = face.getSortedVertices();
		let tris = vertices.length == 3 ? [vertices] : [vertices.slice(0, 3), [vertices[0], vertices[2], vertices[3]]];
		tris.forEach(tri_vertices => {
			let x_memory = {};
			let y_memory = {};
			
			tri_vertices.forEach((vkey1, i) => {
				let vkey2 = tri_vertices[i+1] || tri_vertices[0];
				let uv1 = face.uv[vkey1].slice();
				let uv2 = face.uv[vkey2].slice();
				let range_x = (uv1[0] > uv2[0]) ? [uv2[0], uv1[0]] : [uv1[0], uv2[0]];
				let range_y = (uv1[1] > uv2[1]) ? [uv2[1], uv1[1]] : [uv1[1], uv2[1]];

				for (let x = Math.ceil(range_x[0] / psize_x) * psize_x; x < range_x[1]; x += psize_x) {
					if (!x_memory[x]) x_memory[x] = [];
					let y = uv1[1] + (uv2[1] - uv1[1]) * Math.getLerp(uv1[0], uv2[0], x);
					x_memory[x].push(face.UVToLocal([x, y], tri_vertices).toArray().V3_add(offset));
				}
				for (let y = Math.ceil(range_y[0] / psize_y) * psize_y; y < range_y[1]; y += psize_y) {
					if (!y_memory[y]) y_memory[y] = [];
					let x = uv1[0] + (uv2[0] - uv1[0]) * Math.getLerp(uv1[1], uv2[1], y);
					y_memory[y].push(face.UVToLocal([x, y], tri_vertices).toArray().V3_add(offset));
				}
			})

			for (let key in x_memory) {
				let points = x_memory[key];
				if (points.length == 2) {
					positions.push(...points[0], ...points[1]);
				}
			}
			for (let key in y_memory) {
				let points = y_memory[key];
				if (points.length == 2) {
					positions.push(...points[0], ...points[1]);
				}
			}
		})
	}

	var geometry = new THREE.BufferGeometry();
	geometry.setAttribute( 'position', new THREE.Float32BufferAttribute( positions, 3 ) );

	let box = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({color: gizmo_colors.grid}));
	box.no_export = true;

	box.name = element.uuid+'_grid_box';
	box.renderOrder = 2;
	box.frustumCulled = false;
	mesh.grid_box = box;
	mesh.add(box);
	return true;
}
