import tinycolor from 'tinycolor2';

/** Calls `onMove` now and for every move until the pointer is let go */
function followPointer(event, onMove) {
	let onUp = () => {
		document.removeEventListener('pointermove', onMove);
		document.removeEventListener('pointerup', onUp);
	}
	document.addEventListener('pointermove', onMove);
	document.addEventListener('pointerup', onUp);
	onMove(event);
}

export const ColorPickerNormal = {
	template: `
		<div class="normal_map_color_picker" :style="{height: height + 'px'}" @pointerdown="pointerDown($event)">
			<div class="normal_map_color_picker--bg_x" ref="reference"></div>
			<div class="normal_map_color_picker--bg_y"></div>
			<div class="normal_map_color_picker--cursor"
				:style="{left: position.x + 'px', top: position.y + 'px'}"
			></div>
		</div>
	`,
	name: 'color-picker-normal',
	props: {
		width: Number,
		height: Number,
		value: String
	},
	computed: {
		position() {
			let color = new tinycolor(this.value);
			let rgb = color.toRgb();
			let square =  {
				x: (rgb.r/255 - 0.5) * 100,
				y: (rgb.g/255 - 0.5) * 100,
			};
			let angle = Math.atan2(square.y, square.x);
			let distance = Math.sqrt(Math.pow(square.x, 2) + Math.pow(square.y, 2));
			distance = Math.clamp(distance, -50, 50);
			return {
				x: (50 + Math.cos(angle) * distance) / 100 * (this.height-10) + 5,
				y: (50 - Math.sin(angle) * distance) / 100 * (this.width-10) + 5,
			}
		}
	},
	methods: {
		pointerDown(e1) {
			let bounding_box = this.$refs.reference.getBoundingClientRect();
			followPointer(e1, (e2) => {
				let snap = e2.ctrlOrCmd ? 1 : 5;
				let x = e2.clientX - bounding_box.x;
				let y = e2.clientY - bounding_box.y;
				x = Math.snapToValues(x, [bounding_box.width/2], snap);
				y = Math.snapToValues(y, [bounding_box.height/2], snap);
				let color = new tinycolor({
					r: (x / (this.width - 10)) * 255,
					g: (1 - y / (this.height - 10)) * 255,
					b: 255
				})
				this.$emit('input', '#'+color.toHex());
			})
		},
	},
}

function trianglePositionToSV(pt, top, bottomLeft, bottomRight) {
	// 1. Calculate standard barycentric coordinates (u, v, w) using determinants
	const det = (bottomLeft.y - bottomRight.y) * (top.x - bottomRight.x) + 
				(bottomRight.x - bottomLeft.x) * (top.y - bottomRight.y);

	// Weights associated with each vertex
	let wColor = ((bottomLeft.y - bottomRight.y) * (pt.x - bottomRight.x) + 
				(bottomRight.x - bottomLeft.x) * (pt.y - bottomRight.y)) / det;
				
	let wBlack = ((bottomRight.y - top.y) * (pt.x - bottomRight.x) + 
				(top.x - bottomRight.x) * (pt.y - bottomRight.y)) / det;
				
	let wWhite = 1 - wColor - wBlack;

	// 2. Clamp weights to keep the resulting point strictly inside the triangle boundaries
	if (wColor < 0) wColor = 0;
	if (wBlack < 0) wBlack = 0;
	if (wWhite < 0) wWhite = 0;
	
	const sum = wColor + wBlack + wWhite;
	wColor /= sum;
	wBlack /= sum;
	wWhite /= sum;

	// 3. Map the clamped barycentric weights back to HSV (S and V)
	// From forward formula: wBlack = 1 - V  ==>  V = 1 - wBlack
	const v = 1 - wBlack;

	// Avoid division by zero at absolute black (v = 0)
	// From forward formula: wColor = S * V ==> S = wColor / V
	const s = v === 0 ? 0 : wColor / v;

	return { 
		s: Math.clamp(s, 0, 1), 
		v: Math.clamp(v, 0, 1) 
	};
}

export const ColorPickerWheel = {
	template: `
		<div class="wheel_color_picker" :style="{height: height + 'px', '--size': height + 'px', '--hue': hsv.h + 'deg'}" @pointerdown="pointerDown($event, 'hue')">
			<div class="wheel_color_picker--ring" ref="reference">
				<div class="wheel_color_picker--island" :class="{rotate_with_hue: rotate}" @pointerdown.stop="pointerDown($event, 'triangle')">
					<div class="wheel_color_picker--triangle" ref="triangle"></div>
					<div class="wheel_color_picker--cursor"
						:style="{left: \`calc(7.5% + \${position.x}px)\`, top: position.y + 'px'}"
					></div>
				</div>
				<div class="wheel_color_picker--hue_cursor"></div>
			</div>
		</div>
	`,
	name: 'color-picker-wheel',
	props: {
		width: Number,
		height: Number,
		rotate: Boolean,
		hsv: Object
	},
	data() {return {
		update: 0
	}},
	computed: {
		position() {
			this.update;
			let hsv = this.hsv;
			let triangle = this.$refs.triangle;
			let dimensions = [
				triangle ? triangle.clientWidth : 20,
				triangle ? triangle.clientHeight : 20
			];

			const {s, v} = hsv;
			const top   = { x: dimensions[0]/2, y: 0  };
			const left  = { x: 0,  y: dimensions[1] };
			const right = { x: dimensions[0], y: dimensions[1] };

			const w_color = s * v;
			const w_white = (1 - s) * v;
			const w_black = 1 - v;

			return {
				x: w_color * top.x + w_black * left.x + w_white * right.x,
				y: w_color * top.y + w_black * left.y + w_white * right.y,
			}
		}
	},
	methods: {
		pointerDown(e1, channel) {
			let main_ref = this.$refs.reference;
			let triangle = this.$refs.triangle;
			let bounding_box = main_ref.getBoundingClientRect();
			followPointer(e1, (e2) => {
				let x = e2.clientX - bounding_box.x;
				let y = e2.clientY - bounding_box.y;
				let hsv = this.hsv;

				if (channel == 'hue') {
					let angle = Math.atan2(
						y - bounding_box.height/2,
						x - bounding_box.width/2,
					);
					let hue = Math.radToDeg(angle);
					hsv.h = (360 + 90 + hue) % 360;
				} else {
					const pos = new THREE.Vector2(x, y);
					if (this.rotate) {
						pos.rotateAround({x: bounding_box.width/2, y: bounding_box.height/2}, Math.degToRad(-this.hsv.h));
					}
					pos.y -= triangle.parentElement.offsetTop;
					pos.x -= triangle.parentElement.offsetLeft + triangle.offsetLeft;
					const top   = { x: triangle.clientWidth/2, y: 0  };
					const left  = { x: 0,  y: triangle.clientHeight };
					const right = { x: triangle.clientWidth, y: triangle.clientHeight };
					Object.assign(hsv, trianglePositionToSV(pos, top, left, right));

				}
				this.$emit('input', this.hsv);
			})
		},
	},
	mounted() {
		this.update++;
	}
}
