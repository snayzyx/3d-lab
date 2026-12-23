/** Small matrices, row by row, and the editor's turns */
const RAD = Math.PI / 180;

export const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const FLIP = [-1, 0, 0, 0, 1, 0, 0, 0, 1];
export const mul = (a, b) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
export const apply = (m, v) => [0, 1, 2].map(i => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2]);
export const flipped = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export const add = (a, b) => a.map((n, i) => n + b[i]);
export const sub = (a, b) => a.map((n, i) => n - b[i]);
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const det = m => dot(m.slice(0, 3), cross(m.slice(3, 6), m.slice(6, 9)));
/** Same order as the editor: x first, then y, then z */
export function fromEuler([x, y, z]) {
	const [cx, sx, cy, sy, cz, sz] = [x, y, z].flatMap(a => [Math.cos(a * RAD), Math.sin(a * RAD)]);
	return mul([cz, -sz, 0, sz, cz, 0, 0, 0, 1], mul([cy, 0, sy, 0, 1, 0, -sy, 0, cy], [1, 0, 0, 0, cx, -sx, 0, sx, cx]));
}
export function toEuler(m) {
	const y = Math.asin(Math.max(-1, Math.min(1, -m[6])));
	const list = Math.abs(m[6]) < 0.999999 ? [Math.atan2(m[7], m[8]), y, Math.atan2(m[3], m[0])] : [0, y, Math.atan2(-m[1], m[4])];
	return list.map(a => tidy(a / RAD));
}
export const isPoint = v => Array.isArray(v) && v.length == 3 && v.every(Number.isFinite);
export const tidy = n => Math.round(n * 1000) / 1000 || 0;
