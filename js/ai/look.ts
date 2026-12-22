/** Pictures of the model for Claude, taken without disturbing what the user sees. */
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
	size?: number
	/** Nodes to frame instead of the whole visible model */
	focus?: any[]
	margin?: number
}
/** Base64 PNGs, one per angle. Null when there is nothing to see. */
export function renderViews(angles: ViewAngle[], { size = 512, focus, margin = MARGIN }: ViewOptions = {}): string[] | null {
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
			Canvas.scene.background = new THREE.Color(BACKGROUND);
			renderer.setPixelRatio(1);
			renderer.setSize(size, size);
			for (const angle of angles) {
				const direction = new THREE.Vector3(...VIEWS[angle].direction).normalize();
				const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, radius * 4 + 10);
				if (Math.abs(direction.y) == 1) camera.up.set(0, 0, direction.y);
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
				images.push(canvas.toDataURL('image/png').split(',')[1]);
			}
		} finally {
			Canvas.scene.background = background;
			renderer.setPixelRatio(ratio);
		}
	});
	return images;
}
