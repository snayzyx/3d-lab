/** Something to do once the work going on is over, however many times it is asked for until then. */
export function later(run: () => void, wait: (go: () => void) => void = go => { setTimeout(go, 0); }): () => void {
	let waiting = false;
	return () => {
		if (waiting) return;
		waiting = true;
		wait(() => { waiting = false; run(); });
	};
}
