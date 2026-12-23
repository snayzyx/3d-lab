/** The chat's own drop-down list, in place of the one Windows draws. Focus stays on the button; the arrows move inside the list. */
export interface Choice {
	id: string
	name: string
	/** One line that helps choosing */
	hint?: string
	/** Shorter or fuller name for the button */
	short?: string
	/** Small picture beside the name */
	picture?: string
	/** Material icon, for an entry that does something */
	icon?: string
}

const MARGIN = 8;
let counter = 0;

export const Picker = {
	props: { value: String, choices: Array, label: String, quiet: Boolean },
	data: () => ({ id: 'ai_list_' + counter++, open: false, active: 0, place: {}, typed: '', typed_at: 0 }),
	computed: {
		current(): Choice { return this.choices.find((choice: Choice) => choice.id == this.value) ?? this.choices[0]; },
	},
	methods: {
		show() {
			this.active = Math.max(0, this.choices.indexOf(this.current));
			// Fixed, so that nothing around the button can cut the list off
			const button = this.$refs.button.getBoundingClientRect(), chat = this.$el.closest('#ai_chat').getBoundingClientRect();
			const above = button.top - MARGIN * 2, below = window.innerHeight - button.bottom - MARGIN * 2;
			const width = Math.min(chat.width - MARGIN * 2, Math.max(button.width, this.choices.some((choice: Choice) => choice.hint || choice.picture) ? 280 : 0));
			this.place = {
				minWidth: width + 'px', maxWidth: chat.width - MARGIN * 2 + 'px',
				...(button.left + width > chat.right - MARGIN ? { right: window.innerWidth - Math.max(button.right, chat.left + MARGIN + width) + 'px' } : { left: button.left + 'px' }),
				...(above > below ? { bottom: window.innerHeight - button.top + 4 + 'px', maxHeight: above + 'px' } : { top: button.bottom + 4 + 'px', maxHeight: below + 'px' }),
			};
			this.open = true;
			this.reveal();
		},
		reveal() {
			this.$nextTick(() => this.$refs.list.children[this.active]?.scrollIntoView({ block: 'nearest' }));
		},
		choose(choice: Choice) {
			this.open = false;
			if (choice.id != this.value) this.$emit('input', choice.id);
		},
		onKey(event: KeyboardEvent) {
			const { key } = event;
			if (event.ctrlKey || event.metaKey || event.altKey) return;
			const last = this.choices.length - 1;
			const steps: Record<string, number> = { ArrowDown: this.active + 1, ArrowUp: this.active - 1, Home: 0, End: last };
			if (!this.open) {
				if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) return;
				this.show();
			} else if (key in steps) {
				this.active = Math.max(0, Math.min(last, steps[key]));
				this.reveal();
			} else if (key == 'Enter' || key == ' ') {
				this.choose(this.choices[this.active]);
			} else if (key == 'Escape') {
				this.open = false;
			} else if (key.length == 1) {
				this.typed = event.timeStamp - this.typed_at < 700 ? this.typed + key : key;
				this.typed_at = event.timeStamp;
				const found = this.choices.findIndex((choice: Choice) => choice.name.toLowerCase().startsWith(this.typed.toLowerCase()));
				if (found < 0) return;
				this.active = found;
				this.reveal();
			} else return;
			event.preventDefault();
		},
	},
	template: `
		<span class="ai_pick" :class="{quiet}">
			<button type="button" ref="button" role="combobox" aria-haspopup="listbox" :aria-label="label" :title="label" :aria-expanded="String(open)" :aria-controls="id"
				:aria-activedescendant="open ? id + '_' + active : null" @click="open ? open = false : show()" @keydown="onKey" @blur="open = false">
				<span>{{ current.short || current.name }}</span><i class="material-icons" aria-hidden="true">expand_more</i>
			</button>
			<ul v-show="open" ref="list" :id="id" role="listbox" :aria-label="label" :style="place" @mousedown.prevent>
				<li v-for="(choice, i) in choices" :key="choice.id" :id="id + '_' + i" role="option" :data-value="choice.id" :aria-selected="String(choice.id == value)"
					:class="{active: i == active}" @mousemove="active = i" @click="choose(choice)">
					<i class="material-icons" aria-hidden="true">{{ choice.id == value ? 'check' : choice.icon || '' }}</i>
					<img v-if="choice.picture" :src="choice.picture" alt="">
					<span>{{ choice.name }}<small v-if="choice.hint">{{ choice.hint }}</small></span>
				</li>
			</ul>
		</span>`,
} as any;
