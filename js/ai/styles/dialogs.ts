/** Keeping a style, and looking after the ones that are there. */
import { Styles } from './library.ts';

const titleOf = (name: string) => { const words = name.replace(/[_-]+/g, ' ').trim(); return words && words[0].toUpperCase() + words.slice(1); };

export function askSaveStyle(then?: (id: string) => void) {
	if (!Styles.canSave()) return;
	new Dialog({
		id: 'lab_save_style',
		title: 'Enregistrer ce style',
		width: 480,
		form: {
			name: { label: 'Nom', type: 'text', value: titleOf((Project as any).name || '') || 'Mon style' },
			about: { type: 'info', text: "Claude reprendra les couleurs, les matières et le niveau de détail de ce modèle. Un style du même nom est remplacé." },
		},
		buttons: ['Enregistrer', 'dialog.cancel'],
		onConfirm({ name }: any) {
			if (!name.trim()) return false;
			try {
				const style = Styles.save(name);
				Blockbench.showQuickMessage(`Style « ${style.name} » enregistré`, 2000);
				then?.(style.id);
			} catch (error) {
				Blockbench.showMessageBox({ title: 'Style', message: String((error as Error).message), icon: 'error' } as any);
			}
		},
	} as any).show();
}

export function manageStyles() {
	new Dialog({
		id: 'lab_styles',
		title: 'Mes styles',
		width: 520,
		buttons: ['dialog.close'],
		component: {
			computed: { styles: () => Styles.all() },
			methods: {
				rename: (id: string, event: Event) => Styles.rename(id, (event.target as HTMLInputElement).value),
				remove: (id: string) => Styles.remove(id),
			},
			template: `
				<div class="lab_styles">
					<p v-if="!styles.length">Aucun style pour l'instant. Ouvre un modèle qui te plaît, puis choisis « Enregistrer ce modèle comme style » dans la liste Style du chat.</p>
					<div v-for="style in styles" :key="style.id" data-ai="style-row">
						<img :src="style.picture" alt="">
						<input type="text" class="dark_bordered" :value="style.name" aria-label="Nom du style" @change="rename(style.id, $event)">
						<span class="lab_style_colors"><i v-for="color in style.colors.slice(0, 6)" :style="{backgroundColor: color}"></i></span>
						<button type="button" data-ai="style-delete" title="Supprimer ce style" @click="remove(style.id)"><i class="material-icons">delete</i></button>
					</div>
				</div>`,
		},
	} as any).show();
}
