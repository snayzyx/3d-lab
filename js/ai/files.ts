/** Reading and writing files, pictures as files, and what is kept between two starts. */
import { fs, PathModule } from '../native_apis';

/** Empty when it cannot be read */
export const readText = (file: string): string => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
/** Null when it cannot be read */
export const readJson = (file: string): any => { try { return JSON.parse(readText(file)); } catch { return null; } };
export const toJson = (value: object) => JSON.stringify(value, null, '\t') + '\n';

/** Makes the folders it needs */
export function writeFile(file: string, content: string | Buffer) {
	fs.mkdirSync(PathModule.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
}
export const inFolder = (root: string, file: string) => PathModule.join(root, ...file.split('/'));
/** Each by its path in the folder, with slashes */
export function writeFiles(root: string, files: [string, string | Buffer][]) {
	for (const [file, content] of files) writeFile(inFolder(root, file), content);
}

/** A picture as a PNG, in base64 */
export const toBase64 = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/png').split(',')[1];
export const toPngFile = (canvas: HTMLCanvasElement) => Buffer.from(toBase64(canvas), 'base64');

export function stored<T extends object>(key: string, fallback: T): T {
	try { return { ...fallback, ...JSON.parse(localStorage.getItem(key)) }; } catch { return fallback; }
}
export const store = (key: string, value: object) => localStorage.setItem(key, JSON.stringify(value));
