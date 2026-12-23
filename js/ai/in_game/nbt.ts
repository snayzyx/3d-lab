/** Writes the format Minecraft keeps its worlds in. */
import { zlib } from '../../native_apis';

class Num { constructor(public kind: number, public value: number) {} }
export const byte = (value: number | boolean) => new Num(1, Number(value));
export const int = (value: number) => new Num(3, value);
export const long = (value: number) => new Num(4, value);
export const float = (value: number) => new Num(5, value);
export class Ints { constructor(public values: number[]) {} }

const kindOf = (value: any): number => value instanceof Num ? value.kind : value instanceof Ints ? 11 : typeof value == 'string' ? 8 : Array.isArray(value) ? 9 : 10;
const text = (value: string) => { const words = Buffer.from(value, 'utf8'), size = Buffer.alloc(2); size.writeUInt16BE(words.length); return Buffer.concat([size, words]); };
const whole = (value: number) => { const made = Buffer.alloc(4); made.writeInt32BE(value); return made; };
function write(value: any): Buffer {
	if (value instanceof Num) {
		const made = Buffer.alloc({ 1: 1, 3: 4, 4: 8, 5: 4 }[value.kind]);
		if (value.kind == 1) made.writeInt8(value.value); else if (value.kind == 3) made.writeInt32BE(value.value); else if (value.kind == 4) made.writeBigInt64BE(BigInt(value.value)); else made.writeFloatBE(value.value);
		return made;
	}
	if (value instanceof Ints) return Buffer.concat([whole(value.values.length), ...value.values.map(whole)]);
	if (typeof value == 'string') return text(value);
	if (Array.isArray(value)) return Buffer.concat([Buffer.from([value.length ? kindOf(value[0]) : 0]), whole(value.length), ...value.map(write)]);
	return Buffer.concat([...Object.entries(value).map(([name, entry]) => Buffer.concat([Buffer.from([kindOf(entry)]), text(name), write(entry)])), Buffer.from([0])]);
}
export const toNbt = (value: object): Buffer => zlib.gzipSync(Buffer.concat([Buffer.from([10, 0, 0]), write(value)]));
