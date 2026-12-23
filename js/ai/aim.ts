/** Selecting some pixels right on the model: the selection tool works in the 3D view too, and what is selected shows there. */
import { getFaceKeyFromIndex } from '../util/util';
import { edgesOf, readPixels } from './area.ts';
import { facesShowing } from './atlas.ts';

/** Shorter than this on the screen is a click */
const A_CLICK = 4;
/** How far from the face the lines are, so that both can be seen */
const LIFT = 0.02;
/** Half the width of the lines, in pixels of the texture */
const THICK = 0.11;

type Rect = { x: number, y: number, right: number, bottom: number };
const outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xff2bd6 }));
outline.visible = false;
outline.frustumCulled = false;
outline.matrixAutoUpdate = false;
outline.renderOrder = 5;
/** The same lines with a width, which the graphics card does not give to lines */
const band = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xff2bd6, side: THREE.DoubleSide }));
band.frustumCulled = false;
outline.add(band);

/** From a point of the screen to a pixel of the texture, on the flat of the triangle that was clicked */
function rulerOf(data: any, texture: Texture) {
	const { object, face } = data.intersects[0], { position, uv } = object.geometry.attributes, { width, height } = texture.canvas;
	const [a, b, c] = [face.a, face.b, face.c].map(i => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld));
	const [p, q, r] = [face.a, face.b, face.c].map(i => [uv.getX(i) * width, (1 - uv.getY(i)) * height]);
	const triangle = new THREE.Triangle(a, b, c), plane = triangle.getPlane(new THREE.Plane()), part = new THREE.Vector3();

	const rect: Rect = { x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity }, { index } = object.geometry;
	for (let i = 0; i < index.count / 3; i++) if (getFaceKeyFromIndex(data.element, i) == data.face) for (let k = 0; k < 3; k++) {
		const at = index.getX(i * 3 + k), x = uv.getX(at) * width, y = (1 - uv.getY(at)) * height;
		rect.x = Math.min(rect.x, x); rect.right = Math.max(rect.right, x);
		rect.y = Math.min(rect.y, y); rect.bottom = Math.max(rect.bottom, y);
	}
	// Box UV faces are drawn a little smaller than they are, against bleeding: a part of a pixel that thin is none
	rect.x = Math.max(0, Math.floor(rect.x + 0.05)); rect.right = Math.min(width, Math.max(rect.x + 1, Math.ceil(rect.right - 0.05)));
	rect.y = Math.max(0, Math.floor(rect.y + 0.05)); rect.bottom = Math.min(height, Math.max(rect.y + 1, Math.ceil(rect.bottom - 0.05)));

	const preview = (Canvas as any).getHoveredPreview(), ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), hit = new THREE.Vector3();
	return (event: PointerEvent): [number, number] | null => {
		const box = preview.canvas.getBoundingClientRect();
		mouse.set((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2);
		ray.setFromCamera(mouse, preview.camera);
		if (preview.isOrtho) ray.ray.origin.set(mouse.x, mouse.y, -1).unproject(preview.camera);
		if (!ray.ray.intersectPlane(plane, hit)) return null;
		THREE.Triangle.getBarycoord(hit, a, b, c, part);
		const [x, y] = [0, 1].map(i => Math.floor(p[i] * part.x + q[i] * part.y + r[i] * part.z));
		return [Math.max(rect.x, Math.min(rect.right - 1, x)), Math.max(rect.y, Math.min(rect.bottom - 1, y))];
	};
}

function onCanvasClick(data: any) {
	const own = data?.element?.faces?.[data.face]?.getTexture?.();
	if (!own || !data.intersects?.[0]?.face) return;
	const texture = Painter.getTextureToEdit(own) as any, event = data.event as PointerEvent;
	if (!texture?.canvas || event.button) return;
	if ((TextureLayer as any).selected?.in_limbo) (TextureLayer as any).selected.resolveLimbo();
	if (!texture.selected) texture.select();
	UVEditor.vue.texture = texture;

	const tool = (BarItems.selection_tool as any).mode, how = (BarItems.selection_tool_operation_mode as any).value, { selection } = texture;
	const ruler = rulerOf(data, texture), start = ruler(event);
	if (!start) return;
	Undo.initSelection({ texture_selection: true } as any);
	if (tool == 'wand' || tool == 'color') {
		// The texture editor's own, which would move what is selected if the click were on it
		if (how == 'create') selection.clear();
		UVEditor.vue.startTextureSelection(start[0], start[1], event);
		return;
	}

	const { width, height } = selection, had = new Uint8Array(width * height);
	if (how != 'create' && selection.override !== false) for (let i = 0; i < had.length; i++) had[i] = selection.override === true || selection.array[i] ? 1 : 0;
	let moved = false, last = '';
	const put = ([x, y]: [number, number]) => {
		const left = Math.min(x, start[0]), top = Math.min(y, start[1]), w = Math.abs(x - start[0]) + 1, h = Math.abs(y - start[1]) + 1;
		if (`${left},${top},${w},${h}` == last) return;
		last = `${left},${top},${w},${h}`;
		const within = (i: number, j: number) => i >= left && j >= top && i < left + w && j < top + h
			&& (tool != 'ellipse' || ((i + 0.5 - left - w / 2) / (w / 2)) ** 2 + ((j + 0.5 - top - h / 2) / (h / 2)) ** 2 <= 1);
		selection.setOverride(null);
		let any = false;
		for (let j = 0, at = 0; j < height; j++) for (let i = 0; i < width; i++, at++) {
			const now = within(i, j), value = how == 'add' ? had[at] || now : how == 'subtract' ? had[at] && !now : how == 'intersect' ? had[at] && now : now;
			selection.array[at] = value ? 1 : 0;
			any ||= !!value;
		}
		if (!any) selection.clear();
		refresh();
		Blockbench.setCursorTooltip(`${w} × ${h}`);
	};
	const move = (event: PointerEvent) => {
		moved ||= Math.hypot(event.clientX - data.event.clientX, event.clientY - data.event.clientY) >= A_CLICK;
		const at = moved && ruler(event);
		if (at) put(at);
	};
	const end = () => {
		document.removeEventListener('pointermove', move);
		document.removeEventListener('pointerup', end);
		document.removeEventListener('pointercancel', end);
		if (!moved) {
			if (how == 'create') selection.clear();
			else put(start);
		}
		Blockbench.setCursorTooltip();
		UVEditor.updateSelectionOutline();
		Undo.finishSelection('Select texture');
	};
	document.addEventListener('pointermove', move);
	document.addEventListener('pointerup', end);
	document.addEventListener('pointercancel', end);
}

/** Draws the lines around the selected pixels, on every face that shows them */
function refresh() {
	const pixels = Project ? readPixels() : null, texture = Texture.selected as any, points: number[] = [], wide: number[] = [];
	if (pixels) {
		const edges = edgesOf(pixels), { width, height } = texture.canvas, back = new THREE.Matrix4().copy(Project.model_3d.matrixWorld).invert();
		for (const { cube, face } of facesShowing(texture, pixels.boxes)) {
			const { mesh } = cube as any, first = Canvas.face_order.indexOf(face) * 4, { position, uv } = mesh.geometry.attributes;
			if (!cube.visibility) continue;
			mesh.updateWorldMatrix(true, false);
			const to = new THREE.Matrix4().multiplyMatrices(back, mesh.matrixWorld);
			// The corners go 0 1 / 2 3: from the first one along the two sides
			const [o, a, b] = [0, 1, 2].map(i => new THREE.Vector3().fromBufferAttribute(position, first + i).applyMatrix4(to));
			const [p, q, r] = [0, 1, 2].map(i => [uv.getX(first + i) * width, (1 - uv.getY(first + i)) * height]);
			a.sub(o); b.sub(o);
			const [qx, qy, rx, ry] = [q[0] - p[0], q[1] - p[1], r[0] - p[0], r[1] - p[1]], size = qx * ry - qy * rx;
			if (Math.abs(size) < 1e-9) continue;
			const lift = new THREE.Vector3().crossVectors(b, a).normalize().multiplyScalar(LIFT);
			const [left, right, top, bottom] = [Math.min(p[0], q[0], r[0]), Math.max(p[0], q[0], r[0]), Math.min(p[1], q[1], r[1]), Math.max(p[1], q[1], r[1])];
			const at = (x: number, y: number) => {
				const [dx, dy] = [Math.max(left, Math.min(right, x)) - p[0], Math.max(top, Math.min(bottom, y)) - p[1]];
				return o.clone().addScaledVector(a, (dx * ry - dy * rx) / size).addScaledVector(b, (qx * dy - qy * dx) / size).add(lift).toArray();
			};
			for (const [x0, y0, x1, y1] of edges) {
				if (x0 == x1 ? x0 < left - 0.1 || x0 > right + 0.1 : y0 < top - 0.1 || y0 > bottom + 0.1) continue;
				if (x0 == x1 ? y1 <= top || y0 >= bottom : x1 <= left || x0 >= right) continue;
				points.push(...at(x0, y0), ...at(x1, y1));
				const [one, two, three, four] = [at(x0 - THICK, y0 - THICK), at(x1 + THICK, y0 - THICK), at(x0 - THICK, y1 + THICK), at(x1 + THICK, y1 + THICK)];
				wide.push(...one, ...two, ...three, ...two, ...four, ...three);
			}
		}
		outline.matrix.copy(Project.model_3d.matrixWorld);
	}
	outline.visible = points.length > 0;
	if (points.length) {
		for (const [lines, list] of [[outline, points], [band, wide]] as [THREE.LineSegments | THREE.Mesh, number[]][]) {
			lines.geometry.dispose();
			lines.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
		}
	}
}

export function setupAim() {
	(BarItems.selection_tool as any).onCanvasClick = onCanvasClick;
	Canvas.scene.add(outline);
	Canvas.gizmos.push(outline);
	let waiting = false;
	const later = () => {
		if (waiting) return;
		waiting = true;
		setTimeout(() => { waiting = false; refresh(); }, 0);
	};
	Blockbench.on('update_texture_selection select_mode select_project unselect_project select_texture finished_edit undo redo load_undo_save finished_selection_change' as any, later);
}
export const Aim = { outline };
