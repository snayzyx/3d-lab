/**
 * What a build script can call. Collects a plan made of plain data; the editor checks it and applies it.
 * Runs inside the script worker, and in the unit tests.
 */
import { KINDS, paintMaterial, Pixels, ramp, hash } from './paint.js';
import { I, FLIP, mul, apply, flipped, add, sub, dot, cross, det, fromEuler, toEuler, tidy } from './maths.js';
import { plant, checkGround, calm } from './pose.js';

const FACES = ['north', 'south', 'east', 'west', 'up', 'down'];
const NORMALS = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };
/** Directions of a face's picture in space: to the right, and downwards */
const RIGHT = { north: [-1, 0, 0], south: [1, 0, 0], east: [0, 0, -1], west: [0, 0, 1], up: [1, 0, 0], down: [1, 0, 0] };
const DOWN = { north: [0, -1, 0], south: [0, -1, 0], east: [0, -1, 0], west: [0, -1, 0], up: [0, 0, 1], down: [0, 0, -1] };
const MAX_BOXES = 3000, MAX_KEYS = 40000, MAX_SIDE = 512;

/** Turns that keep a box straight, the identity first */
const QUARTERS = [0, 90, 180, 270].flatMap(x => [0, 90, 180, 270].flatMap(y => [0, 90, 180, 270].map(z => fromEuler([x, y, z]).map(Math.round))))
	.filter((m, i, all) => all.findIndex(other => other.join() == m.join()) == i);

const isPoint = v => Array.isArray(v) && v.length == 3 && v.every(n => typeof n == 'number' && Number.isFinite(n));
function point(v, what) {
	if (!isPoint(v)) throw new Error(`${what} must be [x, y, z] numbers, got ${JSON.stringify(v)}.`);
	return v;
}

/**
 * @param {{center?: number, bones?: boolean, nodes?: object[], materials?: object, canAnimateTextures?: boolean, animations?: string[]}} context
 */
export function createScene(context = {}) {
	const center = [context.center ?? 0, 0, context.center ?? 0];
	const bones = context.bones !== false;
	const materials = Object.assign(Object.create(null), context.materials);
	const existing = context.nodes ?? [];
	const plan = { groups: [], cubes: [], repaints: [], removes: [], animations: [], retimes: [], display: {}, density: context.density ?? 1, notes: [] };
	const used = new Set();
	/** Where the content of each group of this script goes */
	const spots = new Map();
	/** Drawn at the end, around what is there by then */
	const auras = [];
	let counter = 0;
	let side = '';
	/**
	 * Where things go. `m`,`t`: from here to resting model space, without the turns of the bones above. `wm`,`wt`: to the model as seen.
	 * `parent` is a key of this plan, an existing id, or null.
	 */
	let here = { m: I, t: [0, 0, 0], wm: I, wt: [0, 0, 0], parent: null, top: true };
	const inside = (place, fn, ...args) => {
		const before = here;
		here = place;
		try { return fn(...args); } finally { here = before; }
	};
	const moved = (m, v) => ({ ...here, t: add(here.t, apply(here.m, v)), wt: add(here.wt, apply(here.wm, v)), m: mul(here.m, m), wm: mul(here.wm, m) });
	const text = (value, what) => {
		if (typeof value != 'string' || !value.trim()) throw new Error(`${what} needs a name.`);
		return value + side;
	};
	const known = name => {
		if (!Object.hasOwn(materials, name) && !(name in materials)) throw new Error(`There is no material "${name}". Define it with mat() first.`);
		return name;
	};

	// Materials

	function define(name, value) {
		if (typeof name != 'string' || !name) throw new Error('A material needs a name.');
		materials[name] = value;
		used.add(name);
		return name;
	}
	function mat(name, color, kind = 'plain', options = {}) {
		if (!KINDS[kind]) throw new Error(`There is no kind "${kind}". Kinds: ${Object.keys(KINDS).join(', ')}.`);
		if (Array.isArray(color) && color.length < 2) throw new Error(`Material "${name}": give at least two tones.`);
		ramp(color);
		for (const key of ['drip', 'grow', 'moss', 'trim', 'back']) if (options[key]) ramp(options[key]);
		return define(name, { ...options, color, kind });
	}
	function pix(name, rows, palette, base) {
		if (!Array.isArray(rows) || !rows.length || rows.some(row => typeof row != 'string')) throw new Error(`Picture "${name}": rows must be a list of strings.`);
		for (const color of Object.values(palette ?? {})) ramp(color);
		return define(name, { rows, palette: palette ?? {}, ...(base ? { base: known(base) } : {}) });
	}
	function paint(name, fn, options = {}) {
		if (typeof fn != 'function') throw new Error(`paint("${name}") needs a function.`);
		return define(name, { ...options, fn });
	}

	// Shapes

	/** Adds a box given its centre and its own turn, both seen from here. */
	function place(name, material, middle, size, rotation, options) {
		if (plan.cubes.length >= MAX_BOXES) throw new Error(`Too many boxes: ${MAX_BOXES} at most in one script.`);
		size = size.map(n => Math.round(n * 1e4) / 1e4);
		if (size.some(n => n < 0 || n > 1024)) throw new Error(`Box "${name}": sizes must be 0 or more, got ${JSON.stringify(size)}.`);
		if (size.filter(n => n < 1e-4).length > 1) throw new Error(`Box "${name}": only one of its sizes can be 0.`);
		let linear = mul(here.m, rotation);
		const mirrored = det(linear) < 0;
		if (mirrored) linear = mul(linear, FLIP);
		// A box turned by a quarter is a straight box with other sizes: this keeps angles small
		let best = null;
		for (const quarter of QUARTERS) {
			const rest = mul(linear, flipped(quarter)), trace = rest[0] + rest[4] + rest[8];
			if (!best || trace > best.trace + 1e-6) best = { quarter, rest, trace };
		}
		const { quarter } = best;
		const turned = apply(quarter, size).map(Math.abs);
		const angles = toEuler(best.rest);
		const at = add(here.t, apply(here.m, middle));
		const from = at.map((n, i) => n - turned[i] / 2), to = at.map((n, i) => n + turned[i] / 2);
		const world = mul(here.wm, mul(rotation, mirrored ? FLIP : I));

		const faces = {};
		for (const face of FACES) {
			// Which face of the box as the script described it is this one?
			let source = apply(flipped(quarter), NORMALS[face]);
			if (mirrored) source = [-source[0], source[1], source[2]];
			const origin = FACES.find(f => dot(NORMALS[f], source) > 0.5);
			const own = options.faces?.[origin];
			const w = turned[Math.abs(RIGHT[face][0]) ? 0 : 2], h = turned[Math.abs(DOWN[face][1]) ? 1 : 2];
			const hidden = w < 1e-4 || h < 1e-4 || own === null || own === false;
			faces[face] = hidden ? null : { material: known(own ?? material), w, h, source: origin };
		}
		if (options.faces) for (const face in options.faces) if (!FACES.includes(face)) throw new Error(`Box "${name}": there is no face "${face}".`);
		const cube = {
			name: text(name, 'A box'), side, parent: here.parent, from, to, origin: at, rotation: angles, inflate: options.inflate ?? 0, faces,
			material, light: options.light ?? materials[material]?.light ?? 0, shade: options.shade, quarter, mirrored, flat: turned.some(n => n < 1e-4),
			loose: !!options.loose,
			world: { m: mul(world, flipped(quarter)), at: add(here.wt, apply(here.wm, middle)), half: turned.map(n => n / 2 + (options.inflate ?? 0)) },
		};
		if (cube.light === undefined || !Number.isFinite(cube.light)) cube.light = 0;
		plan.cubes.push(cube);
		return cube;
	}
	/** @param position middle of the bottom side */
	function box(name, material, position, size, options = {}) {
		known(material); point(position, `Box "${name}": position`); point(size, `Box "${name}": size`);
		const middle = options.mid ? position : [position[0], position[1] + size[1] / 2, position[2]];
		const rotation = options.rot ? fromEuler(point(options.rot, `Box "${name}": rot`)) : I;
		const around = options.pivot ? point(options.pivot, `Box "${name}": pivot`) : middle;
		place(name, material, add(around, apply(rotation, sub(middle, around))), size, rotation, options);
	}
	/** A flat picture seen from both sides, facing 'x', 'y' or 'z' */
	function plane(name, material, position, [width, height], axis = 'z', options = {}) {
		const size = { x: [0, height, width], y: [width, 0, height], z: [width, height, 0] }[axis];
		if (!size) throw new Error(`Plane "${name}": the axis is 'x', 'y' or 'z'.`);
		box(name, material, position, size, { loose: true, shade: false, ...options });
	}
	const pair = (size, what) => {
		const list = typeof size == 'number' ? [size, size] : size;
		if (!Array.isArray(list) || list.length != 2 || !list.every(Number.isFinite)) throw new Error(`${what}: the thickness is a number or [width, depth].`);
		return list;
	};
	function bar(name, material, a, b, thickness, options = {}) {
		known(material); point(a, `Bar "${name}": start`); point(b, `Bar "${name}": end`);
		const [w, d] = pair(thickness, `Bar "${name}"`), way = sub(b, a), length = Math.hypot(...way);
		if (length < 1e-4) throw new Error(`Bar "${name}": both ends are the same point.`);
		const dir = way.map(n => n / length);
		// Shortest turn from "up" to the direction
		let rotation;
		if (dir[1] < -0.99999) rotation = fromEuler([180, 0, 0]);
		else {
			const [x, , z] = dir, k = 1 / (1 + dir[1]);
			rotation = [1 - x * x * k, x, -x * z * k, -x, dir[1], -z, -x * z * k, z, 1 - z * z * k];
		}
		if (options.twist) rotation = mul(rotation, fromEuler([0, options.twist, 0]));
		place(name, material, a.map((n, i) => (n + b[i]) / 2), [w, length + (options.extra ?? 0) * 2, d], rotation, options);
	}
	/** Bars from point to point. `thickness` can change along the way: a list, or a function of 0..1 */
	function chain(name, material, points, thickness, options = {}) {
		if (!Array.isArray(points) || points.length < 2) throw new Error(`Chain "${name}": give at least two points.`);
		const count = points.length - 1;
		for (let i = 0; i < count; i++) {
			const t = count == 1 ? 0 : i / (count - 1);
			const size = typeof thickness == 'function' ? thickness(t, i) : Array.isArray(thickness) && thickness.length != 2 ? thickness[Math.min(i, thickness.length - 1)] : thickness;
			const [w] = pair(size, `Chain "${name}"`);
			bar(name, typeof material == 'function' ? material(t, i) : material, points[i], points[i + 1], size, { extra: w * 0.12, ...options });
		}
	}

	// Places

	function group(name, position, ...rest) {
		const fn = rest.pop(), rot = rest[0] ?? [0, 0, 0];
		if (typeof fn != 'function') throw new Error(`group("${name}") ends with a function that builds its content.`);
		point(position, `Group "${name}": pivot`); point(rot, `Group "${name}": rot`);
		const key = '$' + counter++;
		const turn = fromEuler(rot);
		const spot = moved(turn, position);
		const mirrored = det(spot.m) < 0;
		const label = text(name, 'A group');
		const item = { key, name: label, side, parent: here.parent, origin: spot.t, rotation: [0, 0, 0] };
		plan.groups.push(item);
		if (bones) item.rotation = toEuler(mirrored ? mul(spot.m, FLIP) : spot.m);
		// A bone carries the turn from here on
		const place = { ...spot, m: bones ? mirrored ? FLIP : I : spot.m, parent: key, top: false };
		spots.set(key, mirrored ? { ...place, m: mul(place.m, FLIP), wm: mul(place.wm, FLIP) } : place);
		inside(place, fn);
	}
	/** Works in a turned or moved space without making a group */
	function turn(position, rot, fn) {
		inside({ ...moved(fromEuler(point(rot, 'turn: rot')), point(position, 'turn: position')), top: false }, fn);
	}
	/** Repeats its content around an axis: gears, petals, legs */
	function ring(count, axis, fn) {
		const i = ['x', 'y', 'z'].indexOf(axis);
		if (i < 0 || !(count > 0 && count <= 360)) throw new Error("ring(count, 'x' | 'y' | 'z', i => {...})");
		for (let n = 0; n < count; n++) {
			const angle = [0, 0, 0];
			angle[i] = n * 360 / count;
			inside(moved(fromEuler(angle), [0, 0, 0]), fn, n, angle[i]);
		}
	}
	/** Builds twice: as written, then reflected left to right. The model faces north, so its right side is +x. */
	function mirror(fn) {
		const before = side, middle = here.top ? center[0] : 0, first = plan.cubes.length, first_group = plan.groups.length;
		let half;
		try {
			side = before + '_R'; fn(1);
			half = plan.cubes.length;
			side = before + '_L';
			inside(moved(FLIP, [2 * middle, 0, 0]), fn, -1);
		} finally { side = before; }
		const reach = cubes => cubes.reduce((sum, cube) => sum + cube.world.at[0], 0);
		if (reach(plan.cubes.slice(first, half)) > reach(plan.cubes.slice(half)) - 1e-6) return;
		// The left side was drawn: the names change places
		const at = before.length + 1;
		for (const item of [...plan.cubes.slice(first), ...plan.groups.slice(first_group)]) {
			const own = item.name.slice(0, -item.side.length);
			item.side = item.side.slice(0, at) + (item.side[at] == 'R' ? 'L' : 'R') + item.side.slice(at + 1);
			item.name = own + item.side;
		}
	}

	// What is already in the project

	/** Parts of the project and of this script. Inside mirror(), a name may leave out its _R or _L. */
	const find = (id, what) => {
		for (const pattern of new Set([String(id), String(id) + side])) {
			const old = pattern.includes('*')
				? existing.filter(node => matches(pattern, node.name))
				: existing.filter(node => pattern.length >= 6 && node.id.startsWith(pattern)).concat(existing.filter(node => node.name == pattern));
			const made = [...plan.groups, ...plan.cubes].filter(item => matches(pattern, item.name));
			if (!old.length && !made.length) continue;
			const here = remaining(plan, old, existing);
			if (!here.length && !made.length && what != 'remove') throw new Error(`${what}: "${id}" was removed.`);
			return { old: [...new Set(here)], made };
		}
		throw new Error(`${what}: nothing in the project or in this script is called "${id}".`);
	};
	/** Cubes of this script inside a group, new or not */
	const content = keys => {
		const family = new Set(keys);
		for (const item of plan.groups) if (family.has(item.parent)) family.add(item.key);
		return { family, cubes: plan.cubes.filter(cube => family.has(cube.parent)) };
	};
	function into(id, fn) {
		const { old, made } = find(id, 'into');
		const item = made.find(item => item.key), node = old.find(node => node.group);
		if (!item && !node) throw new Error(`into: "${id}" is not a group.`);
		const place = item ? spots.get(item.key) : { m: I, t: node.origin, wm: node.m ?? I, wt: node.at ?? node.origin, parent: node.id, top: false };
		// On the reflected side of mirror() the content is reflected too
		inside(det(here.wm) < 0 ? { ...place, m: mul(place.m, FLIP), wm: mul(place.wm, FLIP) } : place, fn);
	}
	function repaint(id, material, faces) {
		known(material);
		if (faces?.some(face => !FACES.includes(face))) throw new Error(`repaint: faces are ${FACES.join(', ')}.`);
		const { old, made } = find(id, 'repaint');
		for (const node of old) plan.repaints.push({ id: node.id, material, faces: faces ?? null });
		for (const cube of new Set(made.flatMap(item => item.key ? content([item.key]).cubes : [item]))) {
			for (const face of faces ?? FACES) if (cube.faces[face]) cube.faces[face].material = material;
			if (!faces) cube.material = material;
		}
	}
	function remove(id) {
		const { old, made } = find(id, 'remove');
		for (const node of old) if (!plan.removes.includes(node.id)) plan.removes.push(node.id);
		const { family, cubes } = content([...old.map(node => node.id), ...made.filter(item => item.key).map(item => item.key)]);
		const gone = new Set([...made, ...cubes]);
		plan.groups = plan.groups.filter(item => !family.has(item.key));
		plan.cubes = plan.cubes.filter(cube => !gone.has(cube));
	}

	// Effects

	/** Flames or a halo around everything in this group and below, following its outline */
	function aura(name, color, options = {}) {
		ramp(color);
		const spot = here, own = side;
		auras.push(() => {
			const before = side;
			side = own;
			try { inside(spot, drawAura, name, color, options); } finally { side = before; }
		});
	}
	function drawAura(name, color, options) {
		const axis = options.axis ?? 'z', grow = options.grow ?? 3, up = options.up ?? grow * 2.5, depth = options.at ?? 0;
		const [u, v] = { z: [0, 1], x: [2, 1] }[axis] ?? [];
		if (u === undefined) throw new Error("aura: the axis is 'x' or 'z'.");
		const byId = new Map(existing.map(node => [node.id, node])), top = here.parent;
		const old = remaining(plan, existing, existing).filter(node => node.world && (top === null || isUnder(node, top, byId)) && !node.world.half.some(n => n < 1e-4));
		const { cubes } = content(top === null ? [null] : [top, ...existing.filter(node => node.group && isUnder(node, top, byId)).map(node => node.id)]);
		const back = flipped(here.wm);
		const shapes = [...cubes.filter(cube => !cube.flat), ...old].map(cube => {
			const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => {
				const local = cube.world.half.map((n, k) => i >> k & 1 ? n : -n);
				const p = apply(back, sub(add(cube.world.at, apply(cube.world.m, local)), here.wt));
				return [p[u], p[v]];
			});
			return hull(corners);
		});
		if (!shapes.length) throw new Error(`aura "${name}": there is no shape in this group to surround.`);
		const all = shapes.flat(), xs = all.map(p => p[0]), ys = all.map(p => p[1]);
		const x0 = Math.min(...xs) - grow, x1 = Math.max(...xs) + grow, y0 = Math.min(...ys) - grow, y1 = Math.max(...ys) + up;
		const density = Math.min(options.detail ?? plan.density, 220 / Math.max(x1 - x0, y1 - y0));
		const W = Math.ceil((x1 - x0) * density), H = Math.ceil((y1 - y0) * density);
		const solid = new Uint8Array(W * H);
		for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
			const px = x0 + (x + 0.5) / density, py = y1 - (y + 0.5) / density;
			if (shapes.some(shape => within(shape, px, py))) solid[y * W + x] = 1;
		}
		const reach = spread(solid, W, H, grow * density, up * density);
		define(name, {
			frames: options.frames ?? (context.canAnimateTextures ? 12 : undefined), speed: options.speed, light: 15, alpha: options.alpha, reach: { W, H, data: reach, color },
		});
		const size = [W / density, H / density];
		const spot = { z: [(x0 + x1) / 2, y1 - H / density, depth], x: [depth, y1 - H / density, (x0 + x1) / 2] }[axis];
		plane(name, name, spot, size, axis, { light: 15 });
	}

	// Movement and display

	function anim(name, seconds, loop, fn) {
		if (typeof loop == 'function') { fn = loop; loop = 'loop'; }
		if (!context.canAnimate) throw new Error('This format has no animations. Use aura() or a material with frames for movement.');
		if (!(seconds > 0 && seconds <= 120)) throw new Error(`anim "${name}": the length is in seconds, from 0 to 120.`);
		if (!['loop', 'once', 'hold'].includes(loop)) throw new Error(`anim "${name}": loop is 'loop', 'once' or 'hold'.`);
		const tracks = [], planted = [];
		let keep = false;
		const names = [...plan.groups.map(item => ({ key: item.key, name: item.name })), ...remaining(plan, existing, existing).filter(node => node.group).map(node => ({ key: node.id, name: node.name }))];
		const channel = (kind, rest) => (target, keys, options = {}) => {
			if (typeof options == 'string') options = { ease: options };
			const targets = names.filter(bone => matches(String(target), bone.name));
			if (!targets.length) throw new Error(`anim "${name}": no group is called "${target}".`);
			targets.forEach((bone, index) => {
				let list;
				if (typeof keys == 'function') {
					const steps = options.steps ?? Math.max(8, Math.min(24, Math.round(seconds * 8)));
					list = Array.from({ length: steps + 1 }, (_, i) => [i / steps, keys(i / steps, index, bone.name)]);
				} else if (keys && typeof keys == 'object') {
					list = Object.entries(keys).map(([time, value]) => [Number(time), value]).sort((a, b) => a[0] - b[0]);
				} else throw new Error(`anim "${name}": give keys like {0: [0,0,0], 1: [0,10,0]} or a function of time.`);
				list = list.map(([time, value]) => {
					if (typeof value == 'number' && (kind == 'scale' || !value)) value = [value, value, value];
					if (!(time >= 0 && time <= 1)) throw new Error(`anim "${name}": times go from 0 (start) to 1 (end), got ${time}.`);
					return [tidy(time * seconds), point(value, `anim "${name}", ${target}`).map(tidy)];
				});
				list = list.filter(([, value], i) => !(i && i < list.length - 1 && String(value) == String(list[i - 1][1]) && String(value) == String(list[i + 1][1])));
				if (list.every(([, value]) => String(value) == String(rest))) return;
				const ease = { smooth: 'catmullrom', linear: 'linear', step: 'step' }[options.ease ?? (typeof keys == 'function' ? 'linear' : 'smooth')] ?? 'catmullrom';
				tracks.push({ bone: bone.key, channel: kind, ...(ease == 'catmullrom' ? calm(list, loop) : { ease, keys: list }) });
			});
		};
		fn({
			rot: channel('rotation', [0, 0, 0]), pos: channel('position', [0, 0, 0]), scale: channel('scale', [1, 1, 1]),
			/** Groups this animation does not mention go on as before */
			keep() { keep = true; },
			/** Keeps the end of a limb in place, or moves it on its own path, while the body moves. The two groups above bend. */
			plant(targets, move = null, options = {}) {
				const list = names.filter(bone => matches(String(targets), bone.name));
				if (!list.length) throw new Error(`anim "${name}": no group is called "${targets}".`);
				list.forEach((bone, index) => planted.push({ bone, index, move, options: options ?? {} }));
			},
			/** Shows groups one after the other, like the pages of a flip book */
			flip(targets, turns = 1) {
				const list = Array.isArray(targets) ? targets : names.filter(bone => matches(targets, bone.name)).map(bone => bone.name);
				const steps = list.length * turns;
				list.forEach((target, i) => {
					const keys = {};
					for (let n = 0; n < steps; n++) keys[n / steps] = n % list.length == i ? 1 : 0;
					keys[1] = i == 0 ? 1 : 0;
					channel('scale', [])(target, keys, 'step');
				});
			},
		});
		for (const job of planted) plan.notes.push(...plant(job, { name, seconds, loop, tracks, bones: skeleton(plan, context) }));
		if (plan.animations.reduce((sum, a) => sum + a.tracks.reduce((n, t) => n + t.keys.length, 0), 0) + tracks.reduce((n, t) => n + t.keys.length, 0) > MAX_KEYS) throw new Error('Too many animation keys.');
		plan.animations = plan.animations.filter(a => a.name != name);
		plan.animations.push({ name: String(name), length: seconds, loop, tracks, keep });
	}
	/** Another speed for an animation of the project */
	function retime(name, seconds) { plan.retimes.push({ name: String(name), seconds }); }
	function display(slot, value) {
		if (!context.canDisplay) throw new Error('This format has no display settings.');
		if (typeof slot == 'string' && !value) return void (plan.display_preset = slot);
		if (slot && typeof slot == 'object') return Object.entries(slot).forEach(([name, value]) => display(name, value));
		value = { rot: value.rotation, pos: value.translation, ...value };
		plan.display[slot] = Object.fromEntries(Object.entries({ rotation: value.rot, translation: value.pos, scale: typeof value.scale == 'number' ? Array(3).fill(value.scale) : value.scale }).filter(([, v]) => v).map(([key, v]) => [key, point(v, `display "${slot}": ${key}`)]));
	}
	function detail(n) {
		if (!(n >= 0.5 && n <= 8)) throw new Error('detail() is the number of pixels per unit, from 0.5 to 8.');
		// Some formats tie the pixels to the shape: there the first script decides for good
		plan.density = context.fixedDensity ?? n;
	}

	const api = {
		detail, mat, pix, paint, box, plane, bar, chain, group, turn, ring, mirror, into, repaint, remove, aura, anim, retime, display,
		tone: (color, k) => '#' + ramp(color)[Math.max(0, Math.min(6, Math.round(k) + 3))].map(n => Math.round(n).toString(16).padStart(2, '0')).join('').replace(/ff$/, ''),
		rnd: (...seed) => hash(...seed) / 4294967296,
		sin: Math.sin, cos: Math.cos, abs: Math.abs, min: Math.min, max: Math.max, floor: Math.floor, round: Math.round, sqrt: Math.sqrt, PI: Math.PI, TAU: Math.PI * 2,
		lerp: (a, b, t) => Array.isArray(a) ? a.map((n, i) => n + (b[i] - n) * t) : a + (b - a) * t,
	};
	return { api, plan, materials, used, finish: () => { auras.forEach(draw => draw()); return finish(plan, materials, context); } };
}

/** The ones among `list` that the script did not remove, by themselves or with a group around them */
function remaining(plan, list, nodes) {
	if (!plan.removes.length) return list;
	const byId = new Map(nodes.map(node => [node.id, node]));
	return list.filter(node => { for (let at = node; at; at = byId.get(at.parent)) if (plan.removes.includes(at.id)) return false; return true; });
}
/** Every group, new or already there, by key */
const skeleton = (plan, context) => new Map([...(context.nodes ?? []).filter(node => node.group).map(node => ({ key: node.id, ...node, rotation: node.rotation ?? [0, 0, 0] })), ...plan.groups].map(bone => [bone.key, bone]));
const matches = (pattern, name) => pattern == name || (pattern.includes('*') && new RegExp('^' + pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(name));

function hull(points) {
	points = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	const half = list => {
		const out = [];
		for (const p of list) {
			while (out.length > 1) {
				const [a, b] = out.slice(-2);
				if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9) break;
				out.pop();
			}
			out.push(p);
		}
		return out.slice(0, -1);
	};
	return [...half(points), ...half(points.slice().reverse())];
}
const within = (shape, x, y) => shape.every((a, i) => {
	const b = shape[(i + 1) % shape.length];
	return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= -1e-9;
});
/** From 1 next to the shape to 0 at the end of the halo, which reaches further upwards */
function spread(solid, W, H, around, up) {
	const out = new Float32Array(W * H), R = Math.ceil(around), U = Math.ceil(up);
	const edge = [];
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		if (!solid[y * W + x]) continue;
		out[y * W + x] = 1;
		if (!x || !y || x == W - 1 || y == H - 1 || !solid[y * W + x - 1] || !solid[y * W + x + 1] || !solid[(y - 1) * W + x] || !solid[(y + 1) * W + x]) edge.push([x, y]);
	}
	for (const [ex, ey] of edge) for (let y = Math.max(0, ey - U); y <= Math.min(H - 1, ey + R); y++) for (let x = Math.max(0, ex - R); x <= Math.min(W - 1, ex + R); x++) {
		const i = y * W + x;
		if (solid[i]) continue;
		const v = 1 - Math.hypot((x - ex) / around, (y - ey) / (y < ey ? up : around));
		if (v > out[i]) out[i] = v;
	}
	return out;
}

// After the script: details nobody should have to think about

/** Two faces in one plane flicker. Grows or shrinks later boxes by a hair until none is left. */
function settleFaces(cubes) {
	const planes = new Map();
	const facesOf = (cube, grow) => [0, 1, 2].flatMap(i => [-1, 1].map(sign => {
		const { m, at, half } = cube.world;
		const axis = [m[i], m[3 + i], m[6 + i]].map(n => n * sign);
		const u = [m[(i + 1) % 3], m[3 + (i + 1) % 3], m[6 + (i + 1) % 3]], v = [m[(i + 2) % 3], m[3 + (i + 2) % 3], m[6 + (i + 2) % 3]];
		const hu = half[(i + 1) % 3] + grow, hv = half[(i + 2) % 3] + grow;
		return { normal: axis, d: dot(axis, at) + half[i] + grow, at: add(at, axis.map(n => n * (half[i] + grow))), u, v, hu, hv };
	})).filter(face => face.hu > 0.02 && face.hv > 0.02);
	const keyOf = normal => normal.map(n => Math.round(n * 50) || 0).join();
	const overlap = (a, b) => {
		const gap = sub(b.at, a.at);
		for (const axis of [a.u, a.v, b.u, b.v]) {
			const reach = f => Math.abs(dot(f.u, axis)) * f.hu + Math.abs(dot(f.v, axis)) * f.hv;
			if (Math.abs(dot(gap, axis)) >= reach(a) + reach(b) - 0.02) return false;
		}
		return true;
	};
	for (const cube of cubes) {
		if (cube.flat) continue;
		const thin = Math.min(...cube.world.half);
		for (const step of [0, 1, -1, 2, -2, 3, -3, 4, 5, 6]) {
			const grow = step * 0.03;
			if (thin + grow < 0.05) continue;
			const faces = facesOf(cube, grow);
			const clash = step != 6 && faces.some(face => planes.get(keyOf(face.normal))?.some(other => Math.abs(other.d - face.d) < 0.018 && overlap(face, other)));
			if (clash) continue;
			cube.inflate = tidy(cube.inflate + grow);
			for (const face of faces) {
				const key = keyOf(face.normal);
				if (!planes.has(key)) planes.set(key, []);
				planes.get(key).push(face);
			}
			break;
		}
	}
}

function touching(a, b) {
	const gap = sub(b.at, a.at), margin = 0.15;
	const axes = i => m => [m[i], m[3 + i], m[6 + i]];
	const A = [0, 1, 2].map(i => axes(i)(a.m)), B = [0, 1, 2].map(i => axes(i)(b.m));
	const apart = axis => {
		const length = Math.hypot(...axis);
		if (length < 1e-6) return false;
		const reach = A.reduce((sum, u, i) => sum + Math.abs(dot(u, axis)) * a.half[i], 0) + B.reduce((sum, u, i) => sum + Math.abs(dot(u, axis)) * b.half[i], 0);
		return Math.abs(dot(gap, axis)) > reach + margin * length;
	};
	return !A.some(apart) && !B.some(apart) && !A.some(u => B.some(v => apart(cross(u, v))));
}
/** Names of the parts that touch nothing, so that Claude hears about them without a picture */
function looseParts(cubes, others) {
	const solid = [...cubes.filter(cube => !cube.flat), ...others];
	if (cubes.length < 2) return [];
	const leader = solid.map((_, i) => i);
	const root = i => { while (leader[i] != i) i = leader[i] = leader[leader[i]]; return i; };
	const radius = solid.map(cube => Math.hypot(...cube.world.half) + 0.2);
	for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
		if (root(i) == root(j)) continue;
		const a = solid[i].world, b = solid[j].world;
		if (Math.hypot(...sub(a.at, b.at)) > radius[i] + radius[j] || !touching(a, b)) continue;
		leader[root(i)] = root(j);
	}
	const sizes = new Map();
	solid.forEach((_, i) => sizes.set(root(i), (sizes.get(root(i)) ?? 0) + 1));
	const main = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0];
	const names = new Map();
	cubes.filter(cube => !cube.flat).forEach((cube, i) => { if (root(i) != main && !cube.loose) names.set(cube.name, (names.get(cube.name) ?? 0) + 1); });
	return [...names].map(([name, count]) => count > 1 ? `${name} (${count})` : name);
}

/** Reads the picture of a face as the script meant it, on a box that was turned by quarters or mirrored */
function reorient(picture, cube, face, source) {
	const W = cube.pixels[face].w, H = cube.pixels[face].h, out = new Pixels(W, H);
	const back = v => { const p = apply(flipped(cube.quarter), v); return cube.mirrored ? [-p[0], p[1], p[2]] : p; };
	const right = back(RIGHT[face]), down = back(DOWN[face]);
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		const s = (x + 0.5) / W - 0.5, t = (y + 0.5) / H - 0.5;
		const u = s * Math.round(dot(right, RIGHT[source])) + t * Math.round(dot(down, RIGHT[source]));
		const v = s * Math.round(dot(right, DOWN[source])) + t * Math.round(dot(down, DOWN[source]));
		out.px(x, y, picture.get(Math.min(picture.w - 1, Math.floor((u + 0.5) * picture.w)), Math.min(picture.h - 1, Math.floor((v + 0.5) * picture.h))));
	}
	return out;
}

function paintAura(m, w, h, frame) {
	const { W, H, data, color } = m.reach, r = ramp(color), p = new Pixels(w, h, { frame, seed: 77 });
	p.each((x, y) => {
		const v = data[Math.min(H - 1, Math.floor((y + 0.5) / p.h * H)) * W + Math.min(W - 1, Math.floor((x + 0.5) / p.w * W))];
		if (v <= 0) return null;
		const wave = Math.sin((x * 0.35 + Math.sin(y * 0.21) * 1.7)) * 0.5 + 0.5;
		const n = 0.5 * flicker(x / 3, y / 5 + frame * 4, 4) + 0.5 * flicker(x / 1.6 + 9, y / 2.4 + frame * 8, 8);
		const k = v * 1.15 + (n - 0.5) * 0.62 + wave * 0.12 - 0.22;
		return k < 0.12 ? null : k < 0.3 ? [...r[1].slice(0, 3), 70] : k < 0.5 ? [...r[2].slice(0, 3), 120] : k < 0.72 ? [...r[3].slice(0, 3), 165] : k < 0.9 ? [...r[4].slice(0, 3), 205] : [...r[5].slice(0, 3), 225];
	});
	for (let i = 0; i < p.w * p.h / 260; i++) {
		const x = Math.floor(hash('x', i) / 4294967296 * p.w), y = Math.floor(((hash('y', i) / 4294967296 - frame + 1) % 1) * p.h);
		if (!p.get(x, y)[3]) p.px(x, y, [...r[5].slice(0, 3), 210]);
	}
	return p;
}
/** Noise that comes back to its start after `loop` cells along y */
function flicker(x, y, loop) {
	const spot = (a, b) => hash(a, ((b % loop) + loop) % loop) / 4294967296, x0 = Math.floor(x), y0 = Math.floor(y), s = t => t * t * (3 - 2 * t);
	const fx = s(x - x0), fy = s(y - y0), mix = (a, b, t) => a + (b - a) * t;
	return mix(mix(spot(x0, y0), spot(x0 + 1, y0), fx), mix(spot(x0, y0 + 1), spot(x0 + 1, y0 + 1), fx), fy);
}

/**
 * Paints the faces of boxes. Equal boxes share their pictures, but the faces of one box never do:
 * someone who paints an eye on the front by hand does not want it on the back.
 */
export function paintBoxes(cubes, materials, context) {
	const pictures = [], index = new Map(), cache = new Map();
	const keep = (list, m, copy) => {
		const key = `${copy}:${list[0].w}x${list[0].h}x${list.length}:` + list.map(p => signature(p.data)).join();
		if (!index.has(key)) {
			index.set(key, pictures.length);
			pictures.push({ w: list[0].w, h: list[0].h, frames: list.length, speed: m.speed ?? 2, data: list.map(p => p.data) });
		}
		return index.get(key);
	};
	for (const cube of cubes) {
		const used = new Set();
		const size = cube.to.map((n, i) => n - cube.from[i]);
		const longest = size.indexOf(Math.max(...size)), even = Math.max(...size) - Math.min(...size) < 0.5 || size.filter(n => Math.abs(n - size[longest]) < 0.01).length > 1;
		for (const face of FACES) {
			const info = cube.faces[face];
			if (!info) continue;
			const { w, h } = cube.pixels[face];
			if (w > MAX_SIDE || h > MAX_SIDE) throw new Error(`"${cube.name}" is too big for its detail: ${w} x ${h} pixels on one face. Lower detail().`);
			const m = materials[info.material];
			const across = Math.abs(RIGHT[face][longest]) > 0.5, along = even ? (w >= h ? 'x' : 'y') : Math.abs(NORMALS[face][longest]) > 0.5 ? 'end' : across ? 'x' : 'y';
			const drawn = !!(m.rows || m.fn || m.reach);
			const key = [info.material, w, h, along, face == 'down' ? 'down' : face == 'up' ? 'up' : '', drawn ? [info.source, cube.quarter, cube.mirrored, face] : ''].join('|');
			if (!cache.has(key)) {
				// Its pixels, then the picture of each copy
				const count = context.canAnimateTextures ? Math.max(1, Math.min(64, Math.round(m.frames ?? 1))) : 1;
				const list = [];
				for (let i = 0; i < count; i++) {
					const frame = i / count;
					if (!drawn) { list.push(paintMaterial(materials, info.material, w, h, { face, along, frame })); continue; }
					const turned = Math.abs(dot(apply(flipped(cube.quarter), RIGHT[face]), cube.mirrored ? [-RIGHT[info.source][0], RIGHT[info.source][1], RIGHT[info.source][2]] : RIGHT[info.source])) < 0.5;
					const [sw, sh] = turned ? [h, w] : [w, h];
					const picture = m.reach ? paintAura(m, sw, sh, frame) : paintMaterial(materials, info.material, sw, sh, { face: info.source, along: along == 'end' ? 'end' : turned ? (along == 'x' ? 'y' : 'x') : along, frame });
					list.push(reorient(picture, cube, face, info.source));
				}
				if (m.reach && m.alpha !== undefined) for (const p of list) for (let i = 3; i < p.data.length; i += 4) p.data[i] *= m.alpha;
				cache.set(key, { list, copies: [] });
			}
			const { list, copies } = cache.get(key);
			for (let copy = 0; ; copy++) {
				info.picture = copies[copy] ??= keep(list, m, copy);
				if (!used.has(info.picture)) break;
			}
			used.add(info.picture);
		}
	}
	return pictures;
}
function signature(data) {
	const words = new Uint32Array(data.buffer, data.byteOffset, data.length >> 2);
	let a = 2166136261, b = 5381;
	for (const word of words) { a = Math.imul(a ^ word, 16777619); a ^= a >>> 15; b = Math.imul(b, 33) + word | 0; }
	return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
/** How many pixels each face gets. Never less than one. */
export function countPixels(cube, density) {
	const size = cube.to.map((n, i) => n - cube.from[i]);
	const count = n => Math.max(1, Math.round(n * density));
	cube.pixels = Object.fromEntries(FACES.map(face => [face, { w: count(size[RIGHT[face][0] ? 0 : 2]), h: count(size[DOWN[face][1] ? 1 : 2]) }]));
}

function finish(plan, materials, context) {
	if (context.wholeSizes) for (const cube of plan.cubes) {
		// Keep the middle, except that a side on a whole coordinate stays there
		const middle = cube.from.map((n, i) => (n + cube.to[i]) / 2);
		cube.from.forEach((n, i) => {
			const size = cube.to[i] - n;
			if (cube.flat && size < 1e-4) return;
			const whole = Math.max(1, Math.round(size));
			cube.from[i] = Math.abs(n - Math.round(n)) < 1e-3 ? n : middle[i] - whole / 2;
			cube.to[i] = cube.from[i] + whole;
			// What is left over is made up for by the picture, not by the shape
			cube.world.half[i] = whole / 2 + cube.inflate;
		});
	}
	settleFaces(plan.cubes);
	const staying = remaining(plan, context.nodes ?? [], context.nodes ?? []);
	plan.notes.push(...checkGround(plan, skeleton(plan, context), staying));
	const others = staying.filter(node => node.world);
	const loose = looseParts(plan.cubes, others);
	if (loose.length) plan.notes.push(`These parts touch nothing: ${loose.slice(0, 12).join(', ')}${loose.length > 12 ? '…' : ''}. If they should float, pass {loose: true}.`);
	for (const cube of plan.cubes) countPixels(cube, plan.density);
	plan.pictures = paintBoxes(plan.cubes, materials, context);
	// Repainting needs sizes only the editor knows for sure; it sent them along
	const byId = new Map((context.nodes ?? []).map(node => [node.id, node]));
	plan.repainted = [];
	for (const { id, material, faces } of plan.repaints) {
		const node = byId.get(id);
		const list = node.group ? (context.nodes ?? []).filter(other => !other.group && isUnder(other, id, byId)) : [node];
		if (!list.length) throw new Error(`repaint: "${node.name}" has no cube to paint.`);
		for (const target of remaining(plan, list, context.nodes ?? [])) plan.repainted.push(paintExisting(target, material, faces, plan.density));
	}
	const extra = paintBoxes(plan.repainted, materials, { ...context });
	for (const cube of plan.repainted) for (const face of FACES) if (cube.faces[face]) cube.faces[face].picture += plan.pictures.length;
	plan.pictures.push(...extra);
	if (plan.pictures.some(p => p.frames > 1) && plan.pictures.length > 4000) throw new Error('Too many pictures.');
	for (const item of [...plan.cubes, ...plan.groups]) delete item.side;
	for (const cube of [...plan.cubes, ...plan.repainted]) { delete cube.world; delete cube.quarter; delete cube.mirrored; }
	return plan;
}
const isUnder = (node, id, byId) => { for (let at = node.parent; at; at = byId.get(at)?.parent) if (at == id) return true; return false; };

export function paintExisting(node, material, faces, density) {
	const cube = { id: node.id, name: node.name, from: node.from, to: node.to, material: faces ? null : material, quarter: I, mirrored: false, faces: {} };
	countPixels(cube, node.density ?? density);
	const size = node.to.map((n, i) => n - node.from[i]);
	for (const face of FACES) {
		const visible = size[RIGHT[face][0] ? 0 : 2] > 1e-4 && size[DOWN[face][1] ? 1 : 2] > 1e-4 && !node.off?.includes(face);
		cube.faces[face] = visible && (!faces || faces.includes(face)) ? { material, source: face } : null;
	}
	return cube;
}
