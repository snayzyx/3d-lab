package fr.dlab;

import java.util.BitSet;

/** What the world shows right now, for whoever draws. Renewed every tick, never changed. */
record View(Stage stage, int[] ids, int animation, float time, int speed, boolean paused, BitSet hidden, int alone, float turn, boolean spins, float size, float walk, boolean night) {
	Stage.Animation playing() { return animation < 0 ? null : stage.animations[animation]; }
	/** A hidden bone takes what is inside it along */
	boolean shows(int bone) {
		if (alone >= 0 && !stage.within(bone, alone)) return false;
		for (int i = bone; i >= 0; i = stage.bones[i].parent) if (hidden.get(i)) return false;
		return true;
	}
}
