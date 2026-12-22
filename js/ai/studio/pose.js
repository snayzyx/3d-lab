/** Where the bones are during an animation: feet that stay planted, and what goes through the ground. */
import { I, mul, apply, flipped, add, sub, dot, cross, det, fromEuler, toEuler, tidy } from './maths.js';

const NONE = [0, 0, 0], ONE = [1, 1, 1];
const length = v => Math.hypot(...v);
const unit = v => { const n = length(v); return v.map(k => k / n); };
const across = (v, axis) => sub(v, axis.map(n => n * dot(v, axis)));
const mix = (a, b, k) => a.map((n, i) => n + (b[i] - n) * k);
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const inverse = m => {
	const [a, b, c] = [m.slice(0, 3), m.slice(3, 6), m.slice(6, 9)], d = det(m);
	return flipped([...cross(b, c), ...cross(c, a), ...cross(a, b)].map(n => n / d));
};
/** Only the turn of a matrix that may also stretch */
const unscaled = m => flipped([0, 1, 2].flatMap(i => unit([m[i], m[3 + i], m[6 + i]])));
function around([x, y, z], angle) {
	const c = Math.cos(angle), s = Math.sin(angle), k = 1 - c;
	return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}

/** Value of a track at a time, the way the editor plays it */
function valueAt(track, time, loop) {
	const { keys, ease } = track, after = keys.findIndex(([at]) => at >= time - 1e-6);
	if (after < 0) return keys.at(-1)[1];
	if (after == 0 || Math.abs(keys[after][0] - time) < 1e-6) return keys[after][1];
	const [t0, a] = keys[after - 1], [t1, b] = keys[after], k = (time - t0) / (t1 - t0);
	if (ease == 'step') return a;
	if (ease == 'linear') return mix(a, b, k);
	const wrap = loop == 'loop' && keys.length >= 3;
	const before = (keys[after - 2] ?? (wrap ? keys.at(-2) : keys[after - 1]))[1], next = (keys[after + 1] ?? (wrap ? keys[1] : keys[after]))[1];
	return a.map((p1, i) => {
		const p2 = b[i], v0 = (p2 - before[i]) / 2, v1 = (next[i] - p1) / 2;
		return (2 * p1 - 2 * p2 + v0 + v1) * k ** 3 + (3 * p2 - 3 * p1 - 2 * v0 - v1) * k * k + v0 * k + p1;
	});
}
const reader = ({ tracks, loop }) => (key, channel, time) => {
	const track = time === null ? null : tracks.find(t => t.bone == key && t.channel == channel);
	return track ? valueAt(track, time, loop) : channel == 'scale' ? ONE : NONE;
};
/** Turn and place of a bone in the model. A time of null is the resting pose. */
function placeOf(bones, key, read, time) {
	const bone = bones.get(key);
	if (!bone) return { m: I, t: NONE, origin: NONE };
	const above = placeOf(bones, bone.parent, read, time);
	const scale = read(key, 'scale', time);
	return {
		t: add(above.t, apply(above.m, add(sub(bone.origin, above.origin), read(key, 'position', time)))),
		m: mul(mul(above.m, fromEuler(add(bone.rotation, read(key, 'rotation', time)))), [scale[0], 0, 0, 0, scale[1], 0, 0, 0, scale[2]]),
		origin: bone.origin,
	};
}

/** The same turn written with other angles, the closest to the ones before */
function closest(angles, rest, before) {
	const [x, y, z] = angles;
	const near = list => list.map((n, i) => { const d = n - rest[i] - before[i]; return before[i] + d - 360 * Math.round(d / 360); });
	const [a, b] = [near(angles), near([x + 180, 180 - y, z + 180])];
	return length(sub(a, before)) <= length(sub(b, before)) + 1e-6 ? a : b;
}
/** Leaves out the keys a straight line replaces */
function thin(keys, reach) {
	const keep = new Set([0, keys.length - 1]), todo = [[0, keys.length - 1]];
	while (todo.length) {
		const [from, to] = todo.pop();
		let worst = reach, at = -1;
		for (let i = from + 1; i < to; i++) {
			const line = mix(keys[from][1], keys[to][1], (keys[i][0] - keys[from][0]) / (keys[to][0] - keys[from][0]));
			const off = Math.max(...line.map((n, k) => Math.abs(n - keys[i][1][k])));
			if (off > worst) [worst, at] = [off, i];
		}
		if (at > 0) { keep.add(at); todo.push([from, at], [at, to]); }
	}
	return keys.filter((_, i) => keep.has(i));
}

/**
 * Smooth keys between poses that are held or far apart swing past them in the editor. Those become a curve
 * that flows through the keys and never passes them, written as short straight lines. The others stay as they are.
 */
export function calm(keys, loop) {
	const track = { ease: 'catmullrom', keys };
	const axes = [0, 1, 2], span = axes.map(i => Math.max(...keys.map(([, v]) => v[i])) - Math.min(...keys.map(([, v]) => v[i])));
	const swings = keys.some(([t0, a], n) => n < keys.length - 1 && [0.2, 0.4, 0.6, 0.8].some(k => {
		const [t1, b] = keys[n + 1], v = valueAt(track, t0 + (t1 - t0) * k, loop);
		return axes.some(i => Math.max(Math.min(a[i], b[i]) - v[i], v[i] - Math.max(a[i], b[i])) > 0.02 * span[i] + 1e-3);
	}));
	if (!swings) return track;
	const slope = keys.slice(1).map(([t1, b], n) => b.map((v, i) => (v - keys[n][1][i]) / (t1 - keys[n][0])));
	const wrap = loop == 'loop' && String(keys[0][1]) == String(keys.at(-1)[1]);
	// Flat at every turning point, else between the slopes on both sides
	const flow = keys.map((_, n) => {
		const before = slope[n - 1] ?? (wrap ? slope.at(-1) : null), after = slope[n] ?? (wrap ? slope[0] : null);
		return axes.map(i => !before || !after || before[i] * after[i] <= 0 ? 0 : 2 * before[i] * after[i] / (before[i] + after[i]));
	});
	const out = [];
	keys.slice(1).forEach(([t1, b], n) => {
		const [t0, a] = keys[n], d = t1 - t0, steps = clamp(Math.ceil(d * 30), 4, 60);
		const part = Array.from({ length: steps + 1 }, (_, s) => {
			const k = s / steps, h = k * k * (3 - 2 * k);
			return [t0 + d * k, a.map((v, i) => v * (1 - h) + b[i] * h + d * (k * (1 - k) ** 2 * flow[n][i] - k * k * (1 - k) * flow[n + 1][i]))];
		});
		out.push(...thin(part, Math.max(...span) * 0.015).slice(n ? 1 : 0));
	});
	return { ease: 'linear', keys: out.map(([t, v]) => [tidy(t), v.map(tidy)]) };
}

/** Replaces the turns of a foot, shin and thigh so that the foot is where it should be. Returns remarks. */
export function plant({ bone: { key, name: label }, index, move, options }, animation) {
	const { name, seconds, tracks, bones } = animation;
	const foot = bones.get(key), shin = bones.get(foot.parent), thigh = shin && bones.get(shin.parent);
	if (!thigh) throw new Error(`anim "${name}": plant("${label}") needs two groups above it, like thigh > shin > foot, each with its pivot at the joint.`);
	const read = reader(animation);
	const rest = placeOf(bones, key, read, null), hipRest = placeOf(bones, thigh.parent, read, null), ankleRest = placeOf(bones, shin.key, read, null);
	if (length(sub(shin.origin, thigh.origin)) < 0.1 || length(sub(foot.origin, shin.origin)) < 0.1) throw new Error(`anim "${name}": plant("${label}") needs the pivots of "${thigh.name}", "${shin.name}" and "${label}" at the hip, the knee and the ankle.`);
	const bend = options.bend ?? [0, 0, -1];
	const path = [];
	const isPoint = v => Array.isArray(v) && v.length == 3 && v.every(Number.isFinite);
	const checked = v => { if (v === 0) return NONE; if (!isPoint(v)) throw new Error(`anim "${name}": plant("${label}") moves by [x, y, z] numbers, got ${JSON.stringify(v)}.`); return v; };
	checked(bend);
	const isPath = move && typeof move == 'object' && !Array.isArray(move);
	if (isPath && !(Object.keys(move).length && Object.keys(move).every(t => t >= 0 && t <= 1))) throw new Error(`anim "${name}": times go from 0 (start) to 1 (end), got ${Object.keys(move).join(', ') || 'none'} in plant("${label}").`);
	if (isPath) {
		const keys = Object.entries(move).map(([t, v]) => [Number(t) * seconds, checked(v)]).sort((a, b) => a[0] - b[0]);
		path.push(options.ease == 'linear' ? { ease: 'linear', keys } : calm(keys, animation.loop));
	}
	const offset = time => typeof move == 'function' ? checked(move(time / seconds, index, label)) : path.length ? valueAt(path[0], time, animation.loop) : move ? checked(move) : NONE;
	const { from = 0, to = 1, fade = 0.1 } = options;
	const weight = t => clamp(1 - Math.max(from - t, t - to, 0) / Math.max(fade, 1e-4), 0, 1);

	const steps = clamp(Math.ceil(seconds * 20), 8, 400);
	const times = [...Array.from({ length: steps + 1 }, (_, i) => i / steps * seconds), ...[...tracks, ...path].flatMap(track => track.keys.map(([t]) => t)), from * seconds, to * seconds]
		.filter(t => t >= 0 && t <= seconds).sort((a, b) => a - b).filter((t, i, all) => !i || t - all[i - 1] > 0.004 || t == seconds);
	const parts = [thigh, shin, foot], lists = [[], [], []];
	let short = 0, when = 0;
	const [thighTurn, shinTurn] = [thigh, shin].map(b => fromEuler(b.rotation));
	const pole = apply(inverse(hipRest.m), bend);
	for (const time of times) {
		const free = parts.map(part => read(part.key, 'rotation', time)), k = weight(time / seconds);
		let solved = free;
		if (k > 0) {
			const hip = placeOf(bones, thigh.parent, read, time);
			const start = add(sub(thigh.origin, hip.origin), read(thigh.key, 'position', time));
			const v = apply(thighTurn, add(sub(shin.origin, thigh.origin), read(shin.key, 'position', time)));
			const w = apply(mul(thighTurn, shinTurn), add(sub(foot.origin, shin.origin), read(foot.key, 'position', time)));
			const goal = sub(apply(inverse(hip.m), sub(add(rest.t, offset(time)), hip.t)), start);
			// The knee turns around an axis across the leg, on the side where the leg already bends, else forwards
			const a = length(v), b = length(w), line = unit(add(v, w)), bent = across(v, line);
			let towards = !options.bend && length(bent) > 0.04 * (a + b) ? bent : across(pole, line);
			if (length(towards) < 0.05) towards = across(apply(thighTurn, [0, 1, 0]), line);
			if (length(towards) < 0.05) towards = across([1, 0, 0], line);
			const axis = unit(cross(line, unit(towards)));
			const distance = clamp(length(goal), Math.abs(a - b) + 1e-3, a + b);
			const aside = dot(v, axis) * dot(w, axis), A = dot(v, w) - aside, B = dot(v, cross(axis, w));
			const knee = around(axis, Math.atan2(B, A) - Math.acos(clamp(((distance * distance - a * a - b * b) / 2 - aside) / Math.hypot(A, B), -1, 1)));
			// Then the whole leg turns towards the goal, by the shortest way
			const reached = add(v, apply(knee, w)), miss = length(goal) - length(reached);
			if (k == 1 && miss > short) [short, when] = [miss, time / seconds];
			const one = unit(reached), two = length(goal) > 1e-6 ? unit(goal) : one, turn = cross(one, two), sine = length(turn);
			const swing = sine > 1e-9 ? around(unit(turn), Math.atan2(sine, dot(one, two))) : dot(one, two) < 0 ? around(axis, Math.PI) : I;
			const legTurn = mul(knee, mul(thighTurn, shinTurn));
			const wanted = mul(unscaled(ankleRest.m), fromEuler(add(foot.rotation, free[2])));
			solved = [mul(swing, thighTurn), mul(flipped(thighTurn), legTurn), mul(flipped(mul(unscaled(hip.m), mul(swing, legTurn))), wanted)]
				.map((m, i) => closest(toEuler(m), parts[i].rotation, lists[i].at(-1)?.[1] ?? NONE));
		}
		parts.forEach((_, i) => lists[i].push([time, k < 1 ? mix(free[i], solved[i], k) : solved[i]]));
	}
	parts.forEach((part, i) => {
		const at = tracks.findIndex(track => track.bone == part.key && track.channel == 'rotation');
		if (at >= 0) tracks.splice(at, 1);
		if (lists[i].every(([, turn]) => turn.every(n => Math.abs(n) < 0.02))) return;
		tracks.push({ bone: part.key, channel: 'rotation', ease: 'linear', keys: thin(lists[i], 0.05).map(([time, turn]) => [tidy(time), turn.map(tidy)]) });
	});
	return short > 0.3 ? [`"${name}": ${label} leaves its place at t=${Math.round(when * 100) / 100}, its leg is ${Math.round(short * 10) / 10} too short.`] : [];
}

/** Tells about parts that go through the ground, and falls that end in the air, in models that stand on it */
export function checkGround(plan, bones, nodes) { // `nodes`: what stays of the project
	if (!plan.animations.length) return [];
	const still = reader({ tracks: [] }), notes = [];
	const solids = [...plan.cubes.filter(cube => !cube.flat), ...nodes.filter(node => node.world)].map(({ name, parent, world: { m, at, half } }) => {
		const place = placeOf(bones, parent, still, null), back = inverse(place.m);
		return { name, parent: parent ?? null, corners: [0, 1, 2, 3, 4, 5, 6, 7].map(i => apply(back, sub(add(at, apply(m, half.map((n, k) => i >> k & 1 ? n : -n))), place.t))) };
	});
	const lowest = (read, time) => {
		const places = new Map();
		let low = Infinity, who = '';
		for (const { name, parent, corners } of solids) {
			if (!places.has(parent)) places.set(parent, placeOf(bones, parent, read, time));
			const { m, t } = places.get(parent);
			if (Math.abs(det(m)) < 1e-3) continue; // Shrunk to nothing
			for (const p of corners) { const y = t[1] + m[3] * p[0] + m[4] * p[1] + m[5] * p[2]; if (y < low - 1e-6) [low, who] = [y, name]; }
		}
		return { low, who };
	};
	const ground = lowest(still, null).low;
	if (!(Math.abs(ground) < 1)) return [];
	const short = n => Math.round(n * 10) / 10;
	for (const animation of plan.animations) {
		const read = reader(animation), all = Array.from({ length: 21 }, (_, i) => ({ t: i / 20, ...lowest(read, i / 20 * animation.length) }));
		const worst = all.reduce((a, b) => b.low < a.low - 1e-6 ? b : a), end = all.at(-1);
		if (worst.low < ground - 0.75) notes.push(`"${animation.name}" goes ${short(ground - worst.low)} below the ground at t=${worst.t} (${worst.who}).`);
		if (animation.loop == 'hold' && end.low > ground + 0.75 && end.low < Infinity) notes.push(`"${animation.name}" ends ${short(end.low - ground)} above the ground.`);
	}
	return notes;
}
