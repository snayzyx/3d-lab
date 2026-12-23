package fr.dlab;

import com.mojang.math.Transformation;
import fr.dlab.mixin.DisplayAccess;
import fr.dlab.mixin.ItemDisplayAccess;
import fr.dlab.mixin.TextDisplayAccess;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Queue;
import java.util.UUID;
import java.util.concurrent.ConcurrentLinkedQueue;
import net.minecraft.ChatFormatting;
import net.minecraft.core.BlockPos;
import net.minecraft.core.component.DataComponents;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.resources.Identifier;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerBossEvent;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.BossEvent;
import net.minecraft.world.MenuProvider;
import net.minecraft.world.entity.Display;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.Level;
import net.minecraft.world.phys.Vec3;
import org.joml.Intersectionf;
import org.joml.Quaternionf;
import org.joml.Vector2f;
import org.joml.Vector3f;

/** On the side of the world: the bones, their movement, and what the keys do. */
public final class Show {
	static final Queue<String> keys = new ConcurrentLinkedQueue<>();
	static volatile Stage next;
	/** The player has seen the world */
	static volatile boolean entered;

	private static final float[] SPEEDS = { 0.1f, 0.25f, 0.5f, 1, 2 };
	private static final Quaternionf HALF_TURN = new Quaternionf().rotationY((float) Math.PI);
	/** How long the end of an animation that does not loop stays, in seconds */
	private static final float PAUSE = 1;

	private static MinecraftServer home;
	private static Stage stage;
	private static final List<Part> parts = new ArrayList<>();
	private static final List<Tag> tags = new ArrayList<>();
	private static ServerBossEvent bar;
	private static int animation, speed = 3, opening;
	private static float time;
	private static boolean paused, bones, night;
	private static int aimed = -1;

	/** These are gone with the game: the next start makes them anew */
	private static class Part extends Display.ItemDisplay {
		Stage.Pose pose;
		Part(Level level) { super(Versions.entity("ITEM_DISPLAY"), level); }
		@Override public boolean shouldBeSaved() { return false; }
	}
	private static class Tag extends Display.TextDisplay {
		Tag(Level level) { super(Versions.entity("TEXT_DISPLAY"), level); }
		@Override public boolean shouldBeSaved() { return false; }
	}

	public static void tick(MinecraftServer server) {
		if (!server.getWorldData().getLevelName().equals("3D-Lab") || server.getPlayerList().getPlayers().isEmpty()) return;
		ServerPlayer player = server.getPlayerList().getPlayers().getFirst();
		if (home != server) { home = server; parts.clear(); tags.clear(); bar = null; if (next == null) next = stage; stage = null; }
		Stage fresh = next;
		if (fresh != null) { next = null; open(server, player, fresh); }
		if (stage == null) return;
		for (String key; (key = keys.poll()) != null;) press(server, player, key);
		if (stage.gui != null && opening > 0 && entered && --opening == 0) openWindow(server.overworld(), player);
		if (stage.bones.length == 0) return;
		if (!paused) advance(SPEEDS[speed] / 20);
		move(player);
	}

	private static void open(MinecraftServer server, ServerPlayer player, Stage fresh) {
		boolean first = stage == null;
		String before = first || animation < 0 || animation >= stage.animations.length ? null : stage.animations[animation].name;
		boolean resting = !first && animation < 0, sameModel = !first && stage.name.equals(fresh.name);
		if (!first) server.getCommands().performPrefixedCommand(server.createCommandSourceStack(), "reload");
		parts.forEach(Part::discard);
		tags.forEach(Tag::discard);
		parts.clear();
		tags.clear();
		stage = fresh;
		aimed = -1;
		// What the user was looking at stays, if it is still there
		int kept = -1, calm = stage.animations.length > 0 ? 0 : -1;
		for (int i = stage.animations.length - 1; i >= 0; i--) {
			if (stage.animations[i].name.equals(before)) kept = i;
			if (stage.animations[i].name.toLowerCase(Locale.ROOT).contains("idle")) calm = i;
		}
		boolean stays = sameModel && (resting || kept >= 0);
		if (!stays) { animation = calm; time = 0; paused = false; } else animation = kept;
		opening = first ? 20 : 40;
		ServerLevel level = server.overworld();
		for (Stage.Bone bone : stage.bones) {
			Part part = new Part(level);
			part.setPos(stage.at[0], stage.at[1], stage.at[2]);
			if (bone.model != null) {
				ItemStack stack = new ItemStack(Items.STICK);
				stack.set(DataComponents.ITEM_MODEL, Identifier.parse(bone.model));
				((ItemDisplayAccess) part).lab$show(stack);
			}
			((DisplayAccess) part).lab$seenFrom(4);
			parts.add(part);
		}
		place(false);
		parts.forEach(level::addFreshEntity);
		if (bones) addTags(level);
		if (bar != null) bar.removeAllPlayers();
		bar = null;
		if (stage.animations.length > 0) {
			bar = new ServerBossEvent(UUID.randomUUID(), Component.empty(), BossEvent.BossBarColor.BLUE, BossEvent.BossBarOverlay.PROGRESS);
			bar.addPlayer(player);
		}
		if (stage.bones.length > 0 && !sameModel) help(player);
	}

	private static void openWindow(ServerLevel level, ServerPlayer player) {
		BlockPos where = new BlockPos(stage.gui[0], stage.gui[1], stage.gui[2]);
		MenuProvider window = level.getBlockState(where).getMenuProvider(level, where);
		if (window != null) player.openMenu(window);
	}

	private static Stage.Animation playing() { return animation < 0 ? null : stage.animations[animation]; }
	private static void advance(float by) {
		Stage.Animation current = playing();
		if (current == null) return;
		time += by;
		boolean loops = current.loop.equals("loop");
		float end = loops ? current.length : current.length + PAUSE;
		if (end <= 0) time = 0;
		else if (time >= end) time = loops ? time % end : 0;
		else if (time < 0) time = loops ? time + end : 0;
	}

	private static Stage.Pose poseOf(int bone) {
		Stage.Animation current = playing();
		boolean over = current != null && current.loop.equals("once") && time > current.length;
		return current == null || over ? Stage.Pose.read(stage.bones[bone].rest, 0) : current.at(stage.bones, bone, time);
	}
	private static void place(boolean gliding) {
		for (int i = 0; i < parts.size(); i++) {
			Part part = parts.get(i);
			Stage.Bone bone = stage.bones[i];
			Stage.Pose pose = poseOf(i);
			if (pose.equals(part.pose)) continue;
			part.pose = pose;
			if (bone.model == null) continue;
			Vector3f middle = new Vector3f(bone.middle).div(16).mul(pose.size()).rotate(pose.turn()).add(pose.place());
			DisplayAccess display = (DisplayAccess) part;
			display.lab$from(0);
			display.lab$glide(gliding ? 1 : 0);
			// The game shows items from behind: half a turn puts the north back in the north
			display.lab$place(new Transformation(middle, pose.turn(), new Vector3f(pose.size()).mul(bone.scale), HALF_TURN));
		}
	}

	private static void move(ServerPlayer player) {
		place(true);
		if (bar != null) {
			Stage.Animation current = playing();
			bar.setProgress(current == null || current.length <= 0 ? 0 : Math.clamp(time / current.length, 0, 1));
			bar.setName(Component.literal(current == null ? "Pose de base" : String.format(Locale.FRANCE, "%s   %.2f / %.2f s%s%s", current.name, Math.min(time, current.length), current.length, speed == 3 ? "" : "   ×" + number(SPEEDS[speed]), paused ? "   en pause" : "")));
		}
		if (!bones) return;
		int hit = aim(player);
		if (hit != aimed) {
			if (aimed >= 0) parts.get(aimed).setGlowingTag(false);
			if (hit >= 0) parts.get(hit).setGlowingTag(true);
			for (int i = 0; i < tags.size(); i++) if (i == hit || i == aimed) label(i, i == hit);
			aimed = hit;
		}
		for (int i = 0; i < tags.size(); i++) {
			Vector3f pivot = parts.get(i).pose.place();
			tags.get(i).setPos(stage.at[0] + pivot.x, stage.at[1] + pivot.y, stage.at[2] + pivot.z);
		}
		if (hit >= 0) {
			Stage.Bone bone = stage.bones[hit];
			Vector3f pivot = parts.get(hit).pose.place();
			String inside = bone.parent < 0 ? "" : "   dans " + stage.bones[bone.parent].name;
			player.sendOverlayMessage(Component.literal(nameOf(bone) + inside + "   " + bone.cubes + (bone.cubes > 1 ? " cubes" : " cube") + "   pivot " + number(pivot.x * 16) + " / " + number(pivot.y * 16) + " / " + number(pivot.z * 16)));
		}
	}

	/** The bone under the crosshair, the nearest one */
	private static int aim(ServerPlayer player) {
		Vec3 eye = player.getEyePosition(), look = player.getLookAngle();
		float best = Float.MAX_VALUE;
		int hit = -1;
		for (int i = 0; i < parts.size(); i++) {
			Stage.Bone bone = stage.bones[i];
			Stage.Pose pose = parts.get(i).pose;
			if (bone.model == null || Math.abs(pose.size().x * pose.size().y * pose.size().z) < 1e-6) continue;
			Quaternionf back = new Quaternionf(pose.turn()).conjugate();
			Vector3f from = new Vector3f((float) (eye.x - stage.at[0]), (float) (eye.y - stage.at[1]), (float) (eye.z - stage.at[2])).sub(pose.place()).rotate(back).div(pose.size()).mul(16);
			Vector3f way = new Vector3f((float) look.x, (float) look.y, (float) look.z).rotate(back).div(pose.size()).mul(16);
			Vector2f reach = new Vector2f();
			if (Intersectionf.intersectRayAab(from, way, new Vector3f(bone.box[0]), new Vector3f(bone.box[1]), reach) && reach.y > 0 && reach.x < best) { best = reach.x; hit = i; }
		}
		return hit;
	}

	private static void addTags(ServerLevel level) {
		for (int i = 0; i < stage.bones.length; i++) {
			Tag tag = new Tag(level);
			Vector3f pivot = parts.get(i).pose.place();
			tag.setPos(stage.at[0] + pivot.x, stage.at[1] + pivot.y, stage.at[2] + pivot.z);
			DisplayAccess display = (DisplayAccess) tag;
			display.lab$faces(Display.BillboardConstraints.CENTER);
			display.lab$glideAll(1);
			display.lab$seenFrom(4);
			((TextDisplayAccess) tag).lab$flags(Display.TextDisplay.FLAG_SEE_THROUGH);
			((TextDisplayAccess) tag).lab$behind(0);
			tags.add(tag);
			label(i, false);
			level.addFreshEntity(tag);
		}
	}
	/** A point on the pivot, with the name of the bone looked at */
	private static void label(int i, boolean named) {
		Tag tag = tags.get(i);
		float size = named ? 0.7f : 0.45f;
		((TextDisplayAccess) tag).lab$say(named ? Component.literal(nameOf(stage.bones[i]) + "\n◆").withStyle(ChatFormatting.YELLOW) : Component.literal("◆").withStyle(ChatFormatting.AQUA));
		// The text stands on its place; the point has to be in the middle of it
		((DisplayAccess) tag).lab$place(new Transformation(new Vector3f(0, -0.125f * size, 0), new Quaternionf(), new Vector3f(size), new Quaternionf()));
	}
	private static String nameOf(Stage.Bone bone) { return bone.name.isEmpty() ? "hors des groupes" : bone.name; }
	private static String number(float value) { return String.format(Locale.FRANCE, "%.2f", value).replaceAll(",?0+$", "").replaceAll("^-?$|^-0$", "0"); }

	private static void press(MinecraftServer server, ServerPlayer player, String key) {
		int count = stage.animations.length;
		switch (key) {
			// -1 is the model without any animation
			case "LEFT", "RIGHT" -> { if (count > 0) { animation = Math.floorMod(animation + 1 + (key.equals("RIGHT") ? 1 : -1), count + 1) - 1; time = 0; } }
			case "UP", "DOWN" -> {
				int way = key.equals("UP") ? 1 : -1;
				if (paused) advance(way / 20f); else speed = Math.clamp(speed + way, 0, SPEEDS.length - 1);
			}
			case "K" -> paused = !paused;
			case "R" -> time = 0;
			case "B" -> {
				bones = !bones;
				if (stage.bones.length > 0 && bones) addTags(server.overworld());
				else { tags.forEach(Tag::discard); tags.clear(); if (aimed >= 0) parts.get(aimed).setGlowingTag(false); aimed = -1; }
			}
			case "N" -> { night = !night; server.getCommands().performPrefixedCommand(server.createCommandSourceStack(), "time set " + (night ? "midnight" : "noon")); }
			default -> help(player);
		}
	}

	private static void help(ServerPlayer player) {
		MutableComponent text = Component.empty();
		if (stage.animations.length > 0) {
			line(text, "← →", "animation (" + stage.animations.length + ")");
			line(text, "↑ ↓", "vitesse, ou image par image en pause");
			line(text, "K", "pause");
			line(text, "R", "reprendre au début");
		}
		if (stage.bones.length > 0) line(text, "B", "os et pivots : vise une partie pour la reconnaître");
		line(text, "N", "jour ou nuit");
		line(text, "H", "revoir ces touches");
		player.sendSystemMessage(text);
	}
	private static void line(MutableComponent text, String key, String what) {
		if (!text.getSiblings().isEmpty()) text.append("\n");
		text.append(Component.literal(key).withStyle(ChatFormatting.AQUA)).append(Component.literal("  " + what).withStyle(ChatFormatting.GRAY));
	}
}
