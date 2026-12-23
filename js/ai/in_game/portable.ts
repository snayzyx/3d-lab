/** The Minecraft of 3D-Lab's own, for computers where none is ready: fetched once, in the background. The work is in electron/ai/minecraft.js. */
import { ipcRenderer } from '../../native_apis';
import { launcherFolders } from './runtimes.ts';

/** Same as VERSION in electron/ai/minecraft.js */
export const PORTABLE = '26.3';
export const TITLE = 'Tester en jeu (clic droit : réglages)', TOAST = 'lab_minecraft_fetch', MB = 1e6;
interface Result { ok: boolean, stopped?: boolean, error?: string }

let going = false, said = '';
export const isFetching = () => going;
export const stopFetching = () => ipcRenderer.send('minecraft:stop');

const toast = () => document.querySelector<HTMLElement>('.toast_notification.lab_fetching > span');
function update({ done, total }: { done: number, total: number }) {
	if (!going) return;
	const percent = total ? Math.floor(done / total * 100) : 0, button = document.getElementById('lab_in_game_open');
	said = `Minecraft se télécharge : ${percent} %${total ? ` (${Math.round(done / MB)} sur ${Math.round(total / MB)} Mo)` : ''}. Une seule fois, et le jeu s'ouvrira tout seul.`;
	button.title = said;
	button.style.setProperty('--lab-fetched', percent + '%');
	if (toast()) toast().textContent = said;
}
/** Brings the message back after the user closed it */
export function showFetching() {
	const { node } = Blockbench.showToastNotification({
		id: TOAST, text: said, icon: 'downloading',
		click() {
			Blockbench.showMessageBox({ title: 'Tester en jeu', message: 'Arrêter le téléchargement de Minecraft ? Ce qui est déjà arrivé est gardé pour la prochaine fois.', icon: 'downloading', buttons: ['Arrêter', 'Continuer'], confirm: 0, cancel: 1 } as any, (button: any) => { if (button == 0) stopFetching(); });
			return false;
		},
	} as any) as any;
	node.classList.add('lab_fetching');
}

ipcRenderer.on('minecraft:progress', (event, progress) => update(progress));
export async function fetchGame(then: (result: Result) => void) {
	if (going) return;
	going = true;
	const button = document.getElementById('lab_in_game_open');
	button.classList.add('lab_fetching');
	update({ done: 0, total: 0 });
	showFetching();
	let result: Result;
	try { result = await ipcRenderer.invoke('minecraft:fetch', launcherFolders()); } catch (error) { result = { ok: false, error: String(error) }; }
	going = false;
	button.classList.remove('lab_fetching');
	button.title = TITLE;
	(window as any).ToastNotification.notifications[TOAST]?.delete();
	then(result);
}
