/** 3D-Lab: the 3D view is drawn at full speed while something moves in it, and now and then the rest of the time. */
const STAY_AWAKE = 1000, AT_REST = 100;
let awake_until = 0, last_draw = 0;

/** Something is moving or about to: full speed for a second */
export function wake() { awake_until = performance.now() + STAY_AWAKE; }

for (const type of ['pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'dragover', 'drop', 'resize', 'focus']) window.addEventListener(type, wake, { capture: true, passive: true });
window.addEventListener('pointermove', event => {
	if (event.buttons || (event.target as Element).closest?.('#preview, .preview')) wake();
}, { capture: true, passive: true });

const seen = new WeakMap<object, { position: THREE.Vector3, quaternion: THREE.Quaternion, zoom: number }>();
function hasMoved({ camera }: Preview): boolean {
	const before = seen.get(camera);
	if (before && before.zoom === camera.zoom && before.position.equals(camera.position) && before.quaternion.equals(camera.quaternion)) return false;
	seen.set(camera, { position: camera.position.clone(), quaternion: camera.quaternion.clone(), zoom: camera.zoom });
	return true;
}

const isPlaying = () => (Animator.open && (Timeline.playing || AnimationController.selected))
	|| TextureAnimator.isPlaying
	|| (Modes.display && Canvas.ground_animation && DisplayMode.animate_preview)
	|| Preview.all.some(preview => preview.controls.autoRotate)
	|| !!(Blockbench as any).events.render_frame?.length;

export const isAwake = () => performance.now() < awake_until;

/** Whether this picture can be skipped. Changes that nothing announces wait a tenth of a second at most. */
export function canRest(): boolean {
	if (isPlaying() || Preview.all.some(hasMoved)) wake();
	const now = performance.now();
	if (now >= awake_until && now < last_draw + AT_REST) return true;
	last_draw = now;
	return false;
}
