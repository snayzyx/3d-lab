/** The robot on its blocks, on the start screen and in the presentation. It was made in 3D-Lab, by Claude, from one message. */
import { THREE } from '../../lib/libs';

/** Lengths are in hundredths, quaternions in ten thousandths, and there are ten poses a second. */
interface Baked {
	bones: [name: string, parent: number, ...pose: number[]][]
	/** Bone, position (3), quaternion (4), from (3), to (3), then the four numbers of each face: east, west, up, down, south, north */
	cubes: number[][]
	animations: Record<string, { length: number, loop: boolean, bones: Record<string, number[]> }>
}
export type View = 'home' | 'describe' | 'retouch' | 'animate' | 'interface' | 'game' | 'settings';
export type Lines = 'hitbox' | 'cubes' | 'pivots';

const FOLDER = './assets/home/', FPS = 10, FADE = 0.25, FOV = 24, HEIGHT = 74, WIDTH = 78, MIDDLE = 35;
const DROP = 34, FALL = 0.34, BUILD = 2.6, LEAVE = 0.7, BLOCK = 16, SIDE = 25, DEPTH = 5;
const HITBOX = [48, 66] as const;
const PARTS: [RegExp, string][] = [
	[/^hache/, 'Hache'], [/^(tete|machoire)/, 'Tête'], [/^reacteur/, 'Réacteur'], [/^(torse|poitrine|cou)/, 'Torse'], [/^(bassin|tassette|tabard)/, 'Bassin'],
	[/^epauliere_R/, 'Épaulière droite'], [/^epauliere_L/, 'Épaulière gauche'], [/bras_R/, 'Bras droit'], [/bras_L/, 'Bras gauche'], [/^main_R/, 'Main droite'], [/^(main_L|doigt|pouce)/, 'Main gauche'],
	[/^(cuisse|tibia|pied)_R/, 'Jambe droite'], [/^(cuisse|tibia|pied)_L/, 'Jambe gauche'],
];
const partOf = (bone: string) => PARTS.find(([test]) => test.test(bone))?.[1] ?? 'Corps';
/** Where the camera stands, how much room there is around the robot, and whether it stands in a landscape */
const VIEWS: Record<View, { from: [number, number, number], room: number, land?: boolean, gone?: boolean }> = {
	home: { from: [0.5, 0.12, -1], room: 1.12 },
	describe: { from: [0.55, 0.26, -1], room: 1.25 },
	retouch: { from: [0.42, 0.14, -1], room: 1.22 },
	animate: { from: [0.95, 0.2, -1], room: 1.45 },
	interface: { from: [0.55, 0.26, -1], room: 1.25, gone: true },
	game: { from: [0.75, 0.3, -1], room: 1.6, land: true },
	settings: { from: [-0.45, 0.16, -1], room: 1.2 },
};

const ease = (t: number) => 1 - (1 - t) ** 3;
const clamp = (t: number) => Math.min(1, Math.max(0, t));
/** The same for every start: neither the blocks nor the hills move from one time to the next */
const noise = (x: number, z: number) => { const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return n - Math.floor(n); };

function loadJson(url: string): Promise<any> {
	return new Promise((resolve, reject) => {
		const request = new XMLHttpRequest();
		request.open('GET', url);
		request.onload = () => { try { resolve(JSON.parse(request.responseText)); } catch (error) { reject(error); } };
		request.onerror = () => reject(new Error(`${url} could not be read`));
		request.send();
	});
}
export { loadJson };

/** Grey grains, so that a block looks like one */
function grains(): any {
	const canvas = document.createElement('canvas'), context = canvas.getContext('2d');
	canvas.width = canvas.height = 16;
	for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) {
		const light = Math.round(205 + noise(x + 0.3, y + 7.7) * 50);
		context.fillStyle = `rgb(${light},${light},${light})`;
		context.fillRect(x, y, 1, 1);
	}
	const texture = new THREE.CanvasTexture(canvas);
	texture.magFilter = THREE.NearestFilter;
	texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
	return texture;
}

export class Stage {
	/** Throws when this computer cannot draw in 3D */
	static async open(): Promise<Stage> {
		const stage = new Stage();
		const [baked, texture] = await Promise.all([loadJson(FOLDER + 'robot.json'), new THREE.TextureLoader().loadAsync(FOLDER + 'robot.png')]);
		stage.fill(baked, texture);
		return stage;
	}

	canvas: HTMLCanvasElement;
	picked = ''; hovered = ''; playing = ''; lines: Lines[] = [];
	/** Where the robot stands in the picture, from 0 to 1 */
	focus = { x: 0.5, y: 0.5, width: 1 };
	calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	onPick: ((part: string) => void) | null = null;

	private renderer: any; private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(FOV, 1, 10, 2400); private robot = new THREE.Group();
	private bones: any[] = []; private names: string[] = []; private rest: number[][] = []; private cubes: { mesh: any, home: any, part: string, start: number, edges?: any }[] = [];
	private animations: Baked['animations'] = {}; private material: any; private tints = new Map<string, any>();
	private floor: any; private floor_materials: any[] = []; private helpers: Record<Lines, any[]> = { hitbox: [], cubes: [], pivots: [] };
	private view: View = 'home'; private build = 1; private leaving = false; private land = 0; private laid = -1; private time = 0; private fade = 1; private from: any[] = [];
	private eye = new THREE.Vector3(0.5, 0.12, -1); private room = 1.12; private spin = 0; private look = { x: 0, y: 0 }; private look_at = { x: 0, y: 0 };
	private frame = 0; private last = 0; private live = false; private settled = false; private colors = '';

	private constructor() {
		this.renderer = new THREE.WebGLRenderer({ antialias: true });
		this.canvas = this.renderer.domElement;
		this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
		const sun = new THREE.DirectionalLight('#ffffff', 0.62), rim = new THREE.DirectionalLight('#ffffff', 0.25);
		sun.position.set(-0.7, 1.4, -1); rim.position.set(1, 0.4, 0.8);
		this.scene.add(this.robot, new THREE.HemisphereLight('#ffffff', '#8a8a96', 0.6), sun, rim);
		this.scene.fog = new THREE.Fog('#000000', 300, 520);
	}

	private fill({ bones, cubes, animations }: Baked, texture: any) {
		texture.magFilter = texture.minFilter = THREE.NearestFilter;
		texture.generateMipmaps = false;
		this.material = new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.5 });
		const { width, height } = texture.image;
		for (const [name, parent, ...pose] of bones) {
			const bone = new THREE.Group();
			(parent < 0 ? this.robot : this.bones[parent]).add(bone);
			this.bones.push(bone); this.names.push(name); this.rest.push(pose);
		}
		this.pose('', 0);
		this.robot.updateMatrixWorld(true);
		const seen = cubes.map((cube, i) => ({ i, y: this.bones[cube[0]].localToWorld(new THREE.Vector3(cube[1], cube[2], cube[3]).multiplyScalar(0.01)).y + noise(i, 3) * 9 }));
		const order = new Map(seen.sort((a, b) => a.y - b.y).map(({ i }, place) => [i, place / cubes.length]));
		cubes.forEach((cube, i) => {
			const [bone, ...n] = cube, from = n.slice(7, 10), size = from.map((v, k) => (n[10 + k] - v) / 100);
			const geometry = new THREE.BoxGeometry(...(size.map(v => Math.max(v, 0.01)) as [number, number, number]));
			geometry.translate(...(from.map((v, k) => v / 100 + size[k] / 2) as [number, number, number]));
			const uv = geometry.attributes.uv as any;
			for (let face = 0; face < 6; face++) {
				const [u0, v0, u1, v1] = n.slice(13 + face * 4, 17 + face * 4).map((v, k) => v / 100 / (k % 2 ? height : width));
				[[u0, v0], [u1, v0], [u0, v1], [u1, v1]].forEach(([u, v], corner) => uv.setXY(face * 4 + corner, u, 1 - v));
			}
			const mesh = new THREE.Mesh(geometry, this.material), part = partOf(this.names[bone]);
			mesh.position.set(n[0] / 100, n[1] / 100, n[2] / 100);
			mesh.quaternion.set(n[3], n[4], n[5], n[6]).normalize();
			mesh.userData.part = part;
			this.bones[bone].add(mesh);
			this.cubes.push({ mesh, home: mesh.position.clone(), part, start: order.get(i) * (1 - FALL / BUILD) });
		});
		this.animations = animations;
		this.layFloor();
	}

	private layFloor() {
		const geometry = new THREE.BoxGeometry(BLOCK, BLOCK * DEPTH, BLOCK), map = grains(), sides = map.clone(), uv = geometry.attributes.uv as any;
		geometry.translate(0, -BLOCK * DEPTH / 2, 0);
		for (let i = 0; i < uv.count; i++) if (Math.floor(i / 4) != 2 && Math.floor(i / 4) != 3) uv.setY(i, uv.getY(i) * DEPTH);
		sides.needsUpdate = true;
		const side = new THREE.MeshLambertMaterial({ map: sides }), top = new THREE.MeshLambertMaterial({ map });
		this.floor_materials = [side, top];
		this.floor = new THREE.InstancedMesh(geometry, [side, side, top, side, side, side], SIDE * SIDE);
		this.floor.frustumCulled = false;
		this.scene.add(this.floor);
		this.raise(0);
	}
	/** The hills come up in a ring around the robot */
	private raise(land: number) {
		if (land == this.laid) return;
		this.laid = land;
		const place = new THREE.Object3D(), shade = new THREE.Color(), half = (SIDE - 1) / 2;
		for (let i = 0; i < SIDE * SIDE; i++) {
			const x = i % SIDE - half, z = Math.floor(i / SIDE) - half, far = Math.hypot(x, z);
			const behind = z > 0 ? 1 : 0.35, high = far < 3.6 ? 0 : Math.round(Math.min(4, (far - 3.2) * 0.45 * behind) * (0.45 + noise(Math.floor(x / 2), Math.floor(z / 2)) * 0.9));
			const own = ease(clamp(land * 1.9 - far / half * 0.9));
			place.position.set(x * BLOCK, high * BLOCK * own, z * BLOCK);
			place.updateMatrix();
			this.floor.setMatrixAt(i, place.matrix);
			this.floor.setColorAt(i, shade.setScalar(0.9 + noise(x, z) * 0.16));
		}
		this.floor.instanceMatrix.needsUpdate = true;
		this.floor.instanceColor.needsUpdate = true;
	}

	/** Colours of the current theme. The land is green in the game. */
	private paint() {
		const style = getComputedStyle(document.body), of = (name: string) => style.getPropertyValue('--color-' + name).trim();
		const key = [of('back'), of('elevated'), of('accent'), this.land.toFixed(2)].join();
		if (key == this.colors) return;
		this.colors = key;
		const back = new THREE.Color(of('back')), ground = new THREE.Color(of('elevated')), dark = back.getHSL({ h: 0, s: 0, l: 0 }).l < 0.5;
		if (dark) ground.lerp(new THREE.Color('#8f97a8'), 0.14); else ground.lerp(new THREE.Color('#8f97a8'), 0.3);
		this.scene.background = back;
		(this.scene.fog as any).color.copy(back);
		this.floor_materials[1].color.copy(ground).lerp(new THREE.Color(dark ? '#5e8f45' : '#86bd62'), this.land);
		this.floor_materials[0].color.copy(ground).multiplyScalar(0.85).lerp(new THREE.Color('#7d5b40'), this.land);
	}

	get built() { return this.cubes.filter(cube => this.progress(cube) >= 1).length; }
	private progress(cube: { start: number }) { return clamp((this.build - cube.start) / (FALL / BUILD)); }
	/** Nothing moves any more, so what is under the mouse stays there */
	get still() { return this.settled && !this.playing; }
	get tinted() { return [...this.tints.keys()]; }
	poseOf(bone: string) { return this.bones[this.names.indexOf(bone)].quaternion.toArray(); }

	show(view: View) {
		const was = VIEWS[this.view];
		this.view = view; this.spin = 0; this.settled = false;
		this.leaving = !!VIEWS[view].gone;
		if (was.gone && this.build <= 0.01 && !VIEWS[view].gone && this.calm) this.build = 1;
		this.setLines(view == 'game' ? ['hitbox'] : []);
		if (view != 'retouch') this.pick('');
		this.hover('');
		this.play(view == 'retouch' || view == 'home' || this.calm ? '' : 'idle');
		if (this.calm) this.finish();
		this.wake();
	}
	/** All movements at their end */
	private finish() { this.build = this.leaving ? 0 : 1; this.land = VIEWS[this.view].land ? 1 : 0; this.eye.set(...VIEWS[this.view].from).normalize(); this.room = VIEWS[this.view].room; }
	/** Takes the robot apart and builds it again */
	rebuild() {
		if (this.calm) return this.finish();
		this.build = 0;
		this.settled = false;
		this.wake();
	}

	play(name: string) {
		if (name && !this.animations[name]) return;
		this.from = this.bones.map(bone => [bone.position.clone(), bone.quaternion.clone()]);
		this.fade = 0; this.time = 0; this.playing = name;
		this.wake();
	}
	private pose(name: string, time: number) {
		const animation = this.animations[name], last = animation ? Math.round(animation.length * FPS) : 0;
		const at = animation ? animation.loop ? time % animation.length : Math.min(time, animation.length) : 0;
		const frame = Math.min(last, Math.floor(at * FPS)), next = Math.min(last, frame + 1), part = at * FPS - frame, q = new THREE.Quaternion();
		this.bones.forEach((bone, i) => {
			const track = animation?.bones[i], a = track ? track.slice(frame * 7, frame * 7 + 7) : this.rest[i], b = track ? track.slice(next * 7, next * 7 + 7) : a;
			bone.position.set(a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part, a[2] + (b[2] - a[2]) * part).multiplyScalar(0.01);
			bone.quaternion.set(a[3], a[4], a[5], a[6]).normalize();
			if (track) bone.quaternion.slerp(q.set(b[3], b[4], b[5], b[6]).normalize(), part);
		});
	}

	private at(x: number, y: number): string {
		const box = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
		this.aim();
		ray.setFromCamera({ x: (x - box.left) / box.width * 2 - 1, y: 1 - (y - box.top) / box.height * 2 }, this.camera);
		return (ray.intersectObjects(this.cubes.map(({ mesh }) => mesh))[0]?.object.userData.part as string) ?? '';
	}
	/** A point of the window where this bone can be clicked */
	whereIs(bone: string): { x: number, y: number } | null {
		const box = this.canvas.getBoundingClientRect(), part = partOf(bone);
		this.aim(); this.scene.updateMatrixWorld(true);
		for (const { mesh } of this.cubes.filter(cube => cube.part == part)) {
			const p = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3()).project(this.camera), x = box.left + (p.x + 1) / 2 * box.width, y = box.top + (1 - p.y) / 2 * box.height;
			if (this.at(x, y) == part && document.elementFromPoint(x, y) == this.canvas) return { x, y };
		}
		return null;
	}
	point(x: number, y: number) { this.hover(this.view == 'retouch' ? this.at(x, y) : ''); }
	click(x: number, y: number) { if (this.view == 'retouch') { this.pick(this.at(x, y)); this.onPick?.(this.picked); } }
	private hover(part: string) { if (part != this.hovered) { this.hovered = part; this.canvas.style.cursor = part ? 'pointer' : ''; this.outline(); } }
	pick(part: string) { this.picked = part; this.outline(); }
	private outline() {
		const color = getComputedStyle(document.body).getPropertyValue('--color-accent').trim() || '#3e90ff';
		for (const cube of this.cubes) {
			const wanted = !!cube.part && (cube.part == this.picked || cube.part == this.hovered);
			if (wanted && !cube.edges) { cube.edges = new THREE.LineSegments(new THREE.EdgesGeometry(cube.mesh.geometry), new THREE.LineBasicMaterial({ transparent: true })); cube.mesh.add(cube.edges); }
			if (cube.edges) { cube.edges.visible = wanted; cube.edges.material.color.set(color); cube.edges.material.opacity = cube.part == this.picked ? 1 : 0.45; }
		}
		this.wake();
	}
	/** Null gives the part its own colours back */
	tint(part: string, color: string | null) {
		this.tints.get(part)?.dispose();
		this.tints.delete(part);
		if (color) { const material = this.material.clone(); material.color.set(color).multiplyScalar(1.75); this.tints.set(part, material); }
		for (const cube of this.cubes) if (cube.part == part) cube.mesh.material = this.tints.get(part) ?? this.material;
		this.wake();
	}

	setLines(lines: Lines[]) {
		this.lines = lines;
		const kinds: Lines[] = ['hitbox', 'cubes', 'pivots'];
		for (const kind of kinds) {
			if (lines.includes(kind) && !this.helpers[kind].length) this.makeLines(kind);
			for (const line of this.helpers[kind]) line.visible = lines.includes(kind);
		}
		this.wake();
	}
	private makeLines(kind: Lines) {
		const add = (parent: any, object: any) => { parent.add(object); this.helpers[kind].push(object); };
		if (kind == 'hitbox') {
			const [width, height] = HITBOX, box = new THREE.BoxGeometry(width, height, width).translate(0, height / 2, 0);
			add(this.robot, new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: '#ffd166' })));
		} else if (kind == 'cubes') {
			const material = new THREE.LineBasicMaterial({ color: '#4fc4bd' });
			for (const { mesh } of this.cubes) add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), material));
		} else {
			const material = new THREE.MeshBasicMaterial({ color: '#ff7b57', depthTest: false, transparent: true }), geometry = new THREE.OctahedronGeometry(1.1);
			for (const bone of this.bones) { const mark = new THREE.Mesh(geometry, material); mark.renderOrder = 2; add(bone, mark); }
		}
	}

	turn(pixels: number) { this.spin += pixels * 0.008; this.wake(); }
	/** The head follows the mouse */
	follow(x: number, y: number) {
		if (this.calm) return;
		const box = this.canvas.getBoundingClientRect(), middle = box.left + box.width * this.focus.x, eyes = box.top + box.height * 0.3;
		this.look_at = { x: Math.max(-0.75, Math.min(0.75, (x - middle) / 620)), y: Math.max(-0.4, Math.min(0.45, (y - eyes) / 620)) };
		this.wake();
	}

	/** Puts the picture in a place of the page. `live`: it goes on moving on its own. */
	place(parent: HTMLElement, view: View, live: boolean) {
		parent.prepend(this.canvas);
		this.live = live;
		this.resize();
		this.show(view);
		if (!live) { this.finish(); this.fade = 1; }
	}
	resize() {
		const parent = this.canvas.parentElement;
		if (!parent?.clientWidth || !parent.clientHeight) return;
		this.renderer.setSize(parent.clientWidth, parent.clientHeight);
		this.camera.aspect = parent.clientWidth / parent.clientHeight;
		this.wake();
	}
	wake() { if (!this.frame && this.canvas.isConnected) { this.last = 0; this.frame = requestAnimationFrame(this.draw); } }
	stop() { cancelAnimationFrame(this.frame); this.frame = 0; this.canvas.remove(); }

	private aim() {
		const { clientWidth: w, clientHeight: h } = this.canvas, { x, y, width } = this.focus, direction = this.eye.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.spin);
		const half = Math.tan(FOV / 2 * Math.PI / 180), far = Math.max(HEIGHT / 2 / half, WIDTH / 2 / (half * this.camera.aspect * width)) * this.room;
		this.camera.position.set(0, MIDDLE, 0).addScaledVector(direction, far);
		this.camera.lookAt(0, MIDDLE, 0);
		this.camera.setViewOffset(w, h, (0.5 - x) * w, (0.5 - y) * h, w, h);
		const fog = this.scene.fog as any; fog.near = far + 30; fog.far = far + 210;
		this.camera.updateMatrixWorld();
	}
	private draw = (now: number) => {
		this.frame = 0;
		if (!this.canvas.isConnected || !this.canvas.offsetParent) return;
		const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016, view = VIEWS[this.view], near = 1 - Math.exp(-dt * 6);
		this.last = now;
		this.build = clamp(this.build + (this.leaving ? -dt / LEAVE : dt / BUILD));
		this.land = clamp(this.land + (view.land ? dt : -dt) * 1.1);
		const wanted = new THREE.Vector3(...view.from).normalize();
		this.eye.lerp(wanted, near).normalize();
		this.room += (view.room - this.room) * near;
		this.look.x += (this.look_at.x - this.look.x) * near; this.look.y += (this.look_at.y - this.look.y) * near;

		this.time += dt; this.fade = Math.min(1, this.fade + dt / FADE);
		const animation = this.animations[this.playing];
		if (animation && this.playing != 'die' && !animation.loop && this.time > animation.length + 0.3) this.play('idle');
		this.pose(this.playing, this.time);
		if (this.fade < 1) this.bones.forEach((bone, i) => { bone.position.lerp(this.from[i][0], 1 - this.fade); bone.quaternion.slerp(this.from[i][1], 1 - this.fade); });
		if (this.view == 'home') this.bones[this.names.indexOf('tete')].quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-this.look.y, -this.look.x, 0, 'YXZ')));
		for (const cube of this.cubes) {
			const done = this.progress(cube), at = ease(done);
			cube.mesh.visible = done > 0;
			cube.mesh.position.copy(cube.home); cube.mesh.position.y += (1 - at) * DROP;
			cube.mesh.scale.setScalar(Math.max(0.001, at));
		}
		this.raise(this.land); this.paint(); this.aim();
		this.renderer.render(this.scene, this.camera);

		const moving = this.eye.distanceTo(wanted) > 0.002 || Math.abs(view.room - this.room) > 0.002 || this.build != (this.leaving ? 0 : 1) || this.land != (view.land ? 1 : 0) || this.fade < 1;
		this.settled = !moving;
		const looking = this.view == 'home' && Math.hypot(this.look_at.x - this.look.x, this.look_at.y - this.look.y) > 0.002;
		if (moving || looking || this.live && this.playing) this.frame = requestAnimationFrame(this.draw);
	};
}

let opening: Promise<Stage | null> | null = null;
/** The only one there is: it goes from the start screen to the presentation and back. Null when 3D is not possible. */
export const getStage = () => opening ??= Stage.open().catch(error => { console.warn('[3D-Lab]', error); return null; });
