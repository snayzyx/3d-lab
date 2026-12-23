package fr.dlab;

import com.mojang.math.Transformation;
import fr.dlab.mixin.DisplayAccess;
import fr.dlab.mixin.ItemDisplayAccess;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.List;
import java.util.Locale;
import java.util.Queue;
import java.util.concurrent.ConcurrentLinkedQueue;
import net.minecraft.core.BlockPos;
import net.minecraft.core.component.DataComponents;
import net.minecraft.resources.Identifier;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.MenuProvider;
import net.minecraft.world.entity.Display;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.Level;
import org.joml.Quaternionf;
import org.joml.Vector3f;

/** On the side of the world: the bones and their movement. The panel asks, and reads the view. */
public final class Show {
	static volatile Stage next;
	static volatile View view;
	/** The player has seen the world */
	static volatile boolean entered;
	static final float[] SPEEDS = { 0.1f, 0.25f, 0.5f, 1, 2 };
	static final int NORMAL = 3;

	private static final Quaternionf HALF_TURN = new Quaternionf().rotationY((float) Math.PI);
	/** How long the end of an animation that does not loop stays, in seconds */
	private static final float PAUSE = 1;
	/** How far it walks before it turns round, in blocks */
	private static final float WAY = 7;
	private static final Queue<Runnable> wishes = new ConcurrentLinkedQueue<>();

	private static MinecraftServer home;
	private static ServerPlayer player;
	private static Stage stage;
	private static final List<Part> parts = new ArrayList<>();
	private static int animation, speed = NORMAL, opening, alone = -1, glowing = -1;
	private static float time, turn, size = 1, walk, walked;
	private static boolean paused, spins, night;
	private static BitSet hidden = new BitSet();
	private static double[] at;

	/** These are gone with the game: the next start makes them anew */
	private static class Part extends Display.ItemDisplay {
		Stage.Pose pose;
		boolean shown;
		Part(Level level) { super(Versions.entity("ITEM_DISPLAY"), level); }
		@Override public boolean shouldBeSaved() { return false; }
	}

	public static void tick(MinecraftServer server) {
		if (!server.getWorldData().getLevelName().equals("3D-Lab") || server.getPlayerList().getPlayers().isEmpty()) return;
		player = server.getPlayerList().getPlayers().getFirst();
		if (home != server) { home = server; parts.clear(); view = null; if (next == null) next = stage; stage = null; }
		Stage fresh = next;
		if (fresh != null) { next = null; wishes.clear(); open(server, fresh); }
		if (stage == null) return;
		for (Runnable wish; (wish = wishes.poll()) != null;) wish.run();
		if (stage.gui != null && opening > 0 && entered && --opening == 0) openWindow();
		if (stage.bones.length > 0) {
			if (!paused) advance(SPEEDS[speed] / 20);
			if (spins) turn += 2.5f;
			if (walk > 0) step();
			place(true);
		}
		tell();
	}
	private static void tell() {
		view = new View(stage, parts.stream().mapToInt(Part::getId).toArray(), animation, time, speed, paused, (BitSet) hidden.clone(), alone, turn, spins, size, walk, night);
	}

	private static void open(MinecraftServer server, Stage fresh) {
		boolean first = stage == null, sameModel = !first && stage.name.equals(fresh.name), resting = !first && animation < 0;
		String before = first || animation < 0 || animation >= stage.animations.length ? null : stage.animations[animation].name;
		// The bones keep their eye by name: their numbers may have changed
		List<String> unseen = sameModel ? hidden.stream().mapToObj(i -> stage.bones[i].name).toList() : List.of();
		String only = sameModel && alone >= 0 ? stage.bones[alone].name : null;
		if (!first) server.getCommands().performPrefixedCommand(server.createCommandSourceStack(), "reload");
		parts.forEach(Part::discard);
		parts.clear();
		stage = fresh;
		glowing = alone = -1;
		hidden = new BitSet();
		for (int i = 0; i < stage.bones.length; i++) {
			if (unseen.contains(stage.bones[i].name)) hidden.set(i);
			if (stage.bones[i].name.equals(only)) alone = i;
		}
		// What the user was looking at stays, if it is still there
		int kept = -1, calm = stage.animations.length > 0 ? 0 : -1;
		for (int i = stage.animations.length - 1; i >= 0; i--) {
			if (stage.animations[i].name.equals(before)) kept = i;
			if (stage.animations[i].name.toLowerCase(Locale.ROOT).contains("idle")) calm = i;
		}
		if (sameModel && (resting || kept >= 0)) animation = kept; else { animation = calm; time = 0; paused = false; }
		if (!sameModel || at == null) { at = stage.at.clone(); turn = walk = walked = 0; size = 1; spins = false; }
		opening = first ? 20 : 40;
		ServerLevel level = server.overworld();
		for (int i = 0; i < stage.bones.length; i++) {
			Part part = new Part(level);
			part.setPos(at[0], at[1], at[2]);
			((DisplayAccess) part).lab$seenFrom(4);
			((DisplayAccess) part).lab$glideAll(1);
			((DisplayAccess) part).lab$glowsIn(0xFF2BD6);
			parts.add(part);
		}
		dress();
		place(false);
		parts.forEach(level::addFreshEntity);
	}
	/** The item of every bone that shows */
	private static void dress() {
		tell();
		for (int i = 0; i < parts.size(); i++) {
			Part part = parts.get(i);
			boolean shown = stage.bones[i].model != null && view.shows(i);
			if (shown == part.shown) continue;
			part.shown = shown;
			ItemStack stack = shown ? new ItemStack(Items.STICK) : ItemStack.EMPTY;
			if (shown) stack.set(DataComponents.ITEM_MODEL, Identifier.parse(stage.bones[i].model));
			((ItemDisplayAccess) part).lab$show(stack);
		}
	}

	private static void openWindow() {
		BlockPos where = new BlockPos(stage.gui[0], stage.gui[1], stage.gui[2]);
		MenuProvider window = home.overworld().getBlockState(where).getMenuProvider(home.overworld(), where);
		if (window != null) player.openMenu(window);
	}

	private static void advance(float by) {
		Stage.Animation current = animation < 0 ? null : stage.animations[animation];
		if (current == null) return;
		time += by;
		boolean loops = current.loop.equals("loop");
		float end = loops ? current.length : current.length + PAUSE;
		if (end <= 0) time = 0;
		else if (time >= end) time = loops ? time % end : 0;
		else if (time < 0) time = loops ? time + end : 0;
	}
	private static Vector3f front() { return new Vector3f(0, 0, -1).rotateY((float) Math.toRadians(turn)); }
	private static void step() {
		float by = walk / 20;
		Vector3f way = front().mul(by);
		at[0] += way.x;
		at[2] += way.z;
		for (Part part : parts) part.setPos(at[0], at[1], at[2]);
		if ((walked += by) >= WAY) { walked = 0; turn += 180; }
	}

	private static void place(boolean gliding) {
		Quaternionf whole = new Quaternionf().rotationY((float) Math.toRadians(turn));
		for (int i = 0; i < parts.size(); i++) {
			Part part = parts.get(i);
			Stage.Bone bone = stage.bones[i];
			Stage.Pose in = stage.poseOf(animation, i, time), pose = new Stage.Pose(in.place().mul(size).rotate(whole), new Quaternionf(whole).mul(in.turn()), in.size().mul(size));
			if (pose.equals(part.pose)) continue;
			part.pose = pose;
			// A bone without cubes has no item, but the panel reads from here where it is
			Vector3f middle = (bone.middle == null ? new Vector3f() : new Vector3f(bone.middle)).div(16).mul(pose.size()).rotate(pose.turn()).add(pose.place());
			DisplayAccess display = (DisplayAccess) part;
			display.lab$from(0);
			display.lab$glide(gliding ? 1 : 0);
			// The game shows items from behind: half a turn puts the north back in the north
			display.lab$place(new Transformation(middle, pose.turn(), new Vector3f(pose.size()).mul(bone.model == null ? 1 : bone.scale), HALF_TURN));
		}
	}

	// What the panel can ask for. It happens at the next tick.
	/** -1 is the model without any animation */
	static void play(int which) { wishes.add(() -> { if (which < stage.animations.length) { animation = which; time = 0; } }); }
	static void playNext(int way) { wishes.add(() -> { animation = Math.floorMod(animation + 1 + way, stage.animations.length + 1) - 1; time = 0; }); }
	static void pause(boolean stop) { wishes.add(() -> paused = stop); }
	static void goTo(float moment) { wishes.add(() -> { paused = true; time = moment; }); }
	static void restart() { wishes.add(() -> time = 0); }
	static void nudge(int frames) { wishes.add(() -> { paused = true; advance(frames / Stage.FPS); }); }
	static void speed(int by) { wishes.add(() -> speed = Math.clamp(speed + by, 0, SPEEDS.length - 1)); }
	static void hide(int bone) { wishes.add(() -> { hidden.flip(bone); dress(); }); }
	static void isolate(int bone) { wishes.add(() -> { alone = bone; dress(); }); }
	static void showAll() { wishes.add(() -> { alone = -1; hidden.clear(); dress(); }); }
	static void turn(float by) { wishes.add(() -> turn += by); }
	static void spin(boolean on) { wishes.add(() -> spins = on); }
	static void resize(float to) { wishes.add(() -> size = to); }
	static void walk(float blocks) { wishes.add(() -> { walk = blocks; walked = 0; }); }
	static void glow(int bone) {
		wishes.add(() -> {
			if (glowing >= 0 && glowing < parts.size()) parts.get(glowing).setGlowingTag(false);
			if (bone >= 0 && bone < parts.size()) parts.get(bone).setGlowingTag(true);
			glowing = bone;
		});
	}
	static void night(boolean on) { wishes.add(() -> { night = on; home.getCommands().performPrefixedCommand(home.createCommandSourceStack(), "time set " + (on ? "midnight" : "noon")); }); }
	static void reopen() { wishes.add(Show::openWindow); }
	/** In front of the player, looking at them */
	static void bring() {
		wishes.add(() -> {
			double way = Math.toRadians(-player.getYRot()), x = Math.sin(way), z = Math.cos(way), far = (stage.at[2] - 0.5) * Math.max(1, size);
			at = new double[] { player.getX() + x * far, player.getY() + stage.at[1] + 60, player.getZ() + z * far };
			turn = (float) Math.toDegrees(way);
			walk = walked = 0;
			for (Part part : parts) part.setPos(at[0], at[1], at[2]);
		});
	}
}
