// 3D-Lab: shared by the two Bedrock model formats

/** Asks which of the models in a file to open, and hands it to `open` */
export function selectGeometry(geometries, open) {
	geometries.forEach(geo => {
		geo.uuid = guid();

		geo.bonecount = 0;
		geo.cubecount = 0;
		if (geo.object.bones instanceof Array) {
			geo.object.bones.forEach(bone => {
				geo.bonecount++;
				if (bone.cubes instanceof Array) geo.cubecount += bone.cubes.length;
			})
		}
	})

	let selected = null;
	new Dialog({
		id: 'bedrock_model_select',
		title: 'dialog.select_model.title',
		buttons: ['Import', 'dialog.cancel'],
		component: {
			data() {return {
				search_term: '',
				geometries,
				selected: null,
			}},
			computed: {
				filtered_geometries() {
					if (!this.search_term) return this.geometries;
					let term = this.search_term.toLowerCase();
					return this.geometries.filter(geo => {
						return geo.name.toLowerCase().includes(term)
					})
				}
			},
			methods: {
				selectGeometry(geo) {
					this.selected = selected = geo;
				},
				openGeometry(geo) {
					Dialog.open.hide();
					open(geo);
				},
				tl
			},
			template: `
				<div>
					<search-bar v-model="search_term"></search-bar>
					<ul class="list" id="model_select_list">
						<li v-for="geometry in filtered_geometries" :key="geometry.uuid" :class="{selected: geometry == selected}" @click="selectGeometry(geometry)" @dblclick="openGeometry(geometry)">
							<p>{{ geometry.name }}</p>
							<label>{{ geometry.bonecount+' ${tl('dialog.select_model.bones')}' }}, {{ geometry.cubecount+' ${tl('dialog.select_model.cubes')}' }}</label>
						</li>
					</ul>
				</div>
			`
		},
		onConfirm() {
			open(selected);
		}
	}).show();
}
