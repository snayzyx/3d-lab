/** Pictures of the model for Claude, taken without disturbing what the user sees. */
import { toBase64 } from './files.ts';

/** A picture in a message to Claude */
export const imageBlock = (data: string, media_type = 'image/png') => ({ type: 'image', source: { type: 'base64', media_type, data } });

export const VIEWS = {
	iso: { label: 'from the front right, above', direction: [-0.8, 0.6, -1] },
	iso_back: { label: 'from the back left, above', direction: [0.8, 0.6, 1] },
	front: { label: 'front (north side)', direction: [0, 0, -1] },
	back: { label: 'back (south side)', direction: [0, 0, 1] },
	left: { label: 'west side (-X)', direction: [-1, 0, 0] },
	right: { label: 'east side (+X)', direction: [1, 0, 0] },
	top: { label: 'top', direction: [0, 1, 0] },
	bottom: { label: 'bottom', direction: [0, -1, 0] },
} as const;
export type ViewAngle = keyof typeof VIEWS;

const BACKGROUND = '#8a93a3';
const MARGIN = 1.12;

interface ViewOptions {
	/** Null for none */
	background?: string | null
	size?: number
	/** Nodes to frame instead of the whole visible model */
	focus?: any[]
	margin?: number
}
/** Base64 PNGs, one per angle. Null when there is nothing to see. */
export function renderViews(angles: (ViewAngle | { direction: number[], up: number[] })[], { size = 512, focus, margin = MARGIN, background: color = BACKGROUND }: ViewOptions = {}): string[] | null {
	Canvas.scene.updateMatrixWorld(true);
	const box = new THREE.Box3();
	for (const element of (focus ?? Outliner.elements) as any[]) {
		if (element.visibility !== false && element.mesh?.geometry && element.mesh.visible) box.expandByObject(element.mesh);
	}
	if (box.isEmpty()) return null;
	const center = box.getCenter(new THREE.Vector3());
	const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.1);
	const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(
		i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z,
	));

	const { renderer, canvas } = (Screencam as any).NoAAPreview;
	const images: string[] = [];
	const background = Canvas.scene.background;
	const ratio = renderer.getPixelRatio();
	Canvas.withoutGizmos(() => {
		try {
			Canvas.scene.background = color && new THREE.Color(color);
			renderer.setPixelRatio(1);
			renderer.setSize(size, size);
			for (const angle of angles) {
				const own = typeof angle == 'object' ? angle : null, direction = new THREE.Vector3(...(own ?? VIEWS[angle as ViewAngle]).direction as [number, number, number]).normalize();
				const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, radius * 4 + 10);
				if (own) camera.up.set(...own.up as [number, number, number]);
				else if (Math.abs(direction.y) == 1) camera.up.set(0, 0, direction.y);
				camera.position.copy(center).addScaledVector(direction, radius * 2 + 5);
				camera.lookAt(center);
				camera.updateMatrixWorld(true);
				const inverse = camera.matrixWorld.clone().invert();
				const half = Math.max(...corners.map(corner => {
					const p = corner.clone().applyMatrix4(inverse);
					return Math.max(Math.abs(p.x), Math.abs(p.y));
				})) * margin;
				camera.left = camera.bottom = -half;
				camera.right = camera.top = half;
				camera.updateProjectionMatrix();
				renderer.render(Canvas.scene, camera);
				images.push(toBase64(canvas));
			}
		} finally {
			Canvas.scene.background = background;
			renderer.setPixelRatio(ratio);
		}
	});
	return images;
}

/** The model as an item in a slot, on nothing. The way it is turned there comes from the project when it says so. */
export function renderIcon(size = 128): string | null {
	const turn = Format.display_mode && Project.display_settings?.gui?.rotation;
	let view: any = 'iso';
	if (turn) {
		// The slot is seen from the south; turning the model one way is turning the camera the other way
		const back = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(turn as number[]).map(n => n * Math.PI / 180) as [number, number, number], 'XYZ')).invert();
		view = { direction: new THREE.Vector3(0, 0, 1).applyQuaternion(back).toArray(), up: new THREE.Vector3(0, 1, 0).applyQuaternion(back).toArray() };
	}
	const [picture] = renderViews([view], { size, background: null, margin: 1.02 }) ?? [];
	return picture ? 'data:image/png;base64,' + picture : null;
}
