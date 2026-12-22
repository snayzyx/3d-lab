/** A small pixel font for the previews, with letters as wide as in the game. Each letter is a list of columns, the lowest bit on top. */
const LETTERS = {
	'!': '5f', '"': '07 00 07', '#': '14 7f 14 7f 14', '$': '24 2a 7f 2a 12', '%': '23 13 08 64 62', '&': '36 49 55 22 50', "'": '03', '(': '1c 22 41', ')': '41 22 1c', '*': '05 02 05',
	'+': '08 08 3e 08 08', ',': 'e0', '-': '08 08 08 08 08', '.': '60', '/': '60 10 08 04 03', 0: '3e 51 49 45 3e', 1: '40 42 7f 40 40', 2: '62 51 49 49 66', 3: '22 41 49 49 36', 4: '18 14 12 11 7f',
	5: '27 45 45 45 39', 6: '3c 4a 49 49 30', 7: '03 01 71 09 07', 8: '36 49 49 49 36', 9: '06 49 49 29 1e', ':': '66', ';': 'e6', '<': '08 14 22 41', '=': '14 14 14 14 14', '>': '41 22 14 08', '?': '02 01 51 09 06', '@': '3e 41 5d 55 5e 00',
	A: '7e 09 09 09 7e', B: '7f 49 49 49 36', C: '3e 41 41 41 22', D: '7f 41 41 41 3e', E: '7f 49 49 41 41', F: '7f 09 09 01 01', G: '3e 41 41 49 79', H: '7f 08 08 08 7f', I: '41 7f 41', J: '20 40 40 40 3f', K: '7f 08 08 14 63', L: '7f 40 40 40 40',
	M: '7f 02 04 02 7f', N: '7f 02 04 08 7f', O: '3e 41 41 41 3e', P: '7f 09 09 09 06', Q: '3e 41 41 21 5e', R: '7f 09 09 09 76', S: '26 49 49 49 32', T: '01 01 7f 01 01', U: '3f 40 40 40 3f', V: '0f 30 40 30 0f', W: '7f 20 10 20 7f', X: '63 14 08 14 63', Y: '03 04 78 04 03', Z: '61 51 49 45 43',
	'[': '7f 41 41', '\\': '03 04 08 10 60', ']': '41 41 7f', '^': '04 02 01 02 04', '_': '80 80 80 80 80', '`': '01 02',
	a: '20 54 54 54 78', b: '7f 48 44 44 38', c: '38 44 44 44 28', d: '38 44 44 48 7f', e: '38 54 54 54 58', f: '04 7e 05 05', g: '98 a4 a4 a8 7c', h: '7f 08 04 04 78', i: '7d', j: '60 80 80 80 7d', k: '7f 10 28 44', l: '3f 40', m: '7c 04 18 04 78', n: '7c 04 04 04 78',
	o: '38 44 44 44 38', p: 'fc 28 24 24 18', q: '18 24 24 28 fc', r: '7c 08 04 04 08', s: '48 54 54 54 24', t: '04 3f 44', u: '3c 40 40 40 7c', v: '1c 20 40 20 1c', w: '3c 40 70 40 7c', x: '44 28 10 28 44', y: '1c a0 a0 a0 7c', z: '44 64 54 4c 44',
	'{': '08 36 41', '|': '7f', '}': '41 36 08', '~': '02 01 01 02 02 01', '«': '08 14 2a 14 22', '»': '22 14 2a 14 08', '°': '02 05 02', '•': '08 1c 08', '…': '40 00 40 00 40', '×': '14 08 14', '→': '08 08 2a 1c 08', '★': '24 1e 0f 1e 24', '❤': '0e 1f 3e 1f 0e', '–': '08 08 08 08 08', '—': '08 08 08 08 08', '’': '03', '‘': '03', '“': '07 00 07', '”': '07 00 07', œ: '38 44 38 54 58', æ: '24 54 38 54 58',
};
const UNKNOWN = '7f 41 41 41 7f';
/** Marks above a letter: [column from the middle, row above the letter] */
const MARKS = { '\u0301': [[0, 1], [1, 2]], '\u0300': [[0, 1], [-1, 2]], '\u0302': [[-1, 1], [0, 2], [1, 1]], '\u0308': [[-1, 1], [1, 1]], '\u0303': [[-1, 1], [0, 2], [1, 1]] };
const glyphs = new Map();

/** @returns {{width: number, dots: number[][]}} dots are [x, y], y 0 is the top of a capital */
export function glyph(letter) {
	if (glyphs.has(letter)) return glyphs.get(letter);
	const [base, ...marks] = letter.normalize('NFD');
	const columns = letter == ' ' ? ['0', '0', '0'] : (LETTERS[letter] ?? LETTERS[base] ?? UNKNOWN).split(' ');
	let dots = columns.flatMap((column, x) => Array.from({ length: 8 }, (_, y) => [x, y]).filter(([, y]) => parseInt(column, 16) >> y & 1));
	if (!LETTERS[letter]) for (const mark of marks) {
		if (mark == '\u0327') { const x = columns.length >> 1; dots.push([x, 7], [x - 1, 8]); continue; }
		if (base == 'i') dots = dots.filter(([, y]) => y);
		const top = Math.min(...dots.map(([, y]) => y));
		for (const [x, up] of MARKS[mark] ?? []) dots.push([(columns.length >> 1) + x, top - up]);
	}
	const made = { width: columns.length, dots };
	glyphs.set(letter, made);
	return made;
}
