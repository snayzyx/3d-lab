import { OutlinerElement } from "./outliner_element";

/** 3D-Lab: what locators and null objects share, a position without a shape */
export class PointElement extends OutlinerElement {
	constructor(data, uuid) {
		super(data, uuid);

		for (let key in this.constructor.properties) {
			this.constructor.properties[key].reset(this);
		}

		if (data) {
			this.extend(data);
		}
	}
	get origin() {
		return this.position;
	}
	extend(object) {
		if (object.from) this.position.V3_set(object.from);
		for (let key in this.constructor.properties) {
			this.constructor.properties[key].merge(this, object)
		}
		this.sanitizeName();
		Merge.boolean(this, object, 'export');
		return this;
	}
}
