package fr.dlab;

import net.minecraft.client.DeltaTracker;
import net.minecraft.client.Minecraft;
import net.minecraft.gizmos.GizmoStyle;
import net.minecraft.gizmos.Gizmos;
import net.minecraft.gizmos.TextGizmo;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;
import org.joml.Vector3f;

/** What the panel draws into the world, frame by frame: hitbox, cubes, pivots, ruler. */
public final class Lines {
	static final int PINK = 0xFFFF2BD6, BLUE = 0xFF3E90FF, WHITE = 0xFFFFFFFF, GREEN = 0xFF4FD18B, RED = 0xFFFF5555, YELLOW = 0xFFFFD23E, AQUA = 0xFF55E6FF;
	private static final int[][] EDGES = { { 0, 1 }, { 2, 3 }, { 4, 5 }, { 6, 7 }, { 0, 2 }, { 1, 3 }, { 4, 6 }, { 5, 7 }, { 0, 4 }, { 1, 5 }, { 2, 6 }, { 3, 7 } };
	private static final int[] AXES = { 0xFFFF4D5E, 0xFF6BE36B, 0xFF4D8DFF };

	static AABB hitbox;
	static double reach = Double.POSITIVE_INFINITY;

	public static void draw(Minecraft game, DeltaTracker delta) {
		View view = Show.view;
		hitbox = null;
		reach = Double.POSITIVE_INFINITY;
		Sight.bone = -1;
		if (view == null || game.level == null || game.player == null || !Panel.open || view.stage().bones.length == 0) return;
		Sight.look(game, view, delta.getGameTimeDeltaPartialTick(true));
		if (Panel.kept.hitbox) drawHitbox(view);
		if (Panel.kept.around) drawAround(view);
		if (Panel.kept.ruler) drawRuler(view);
		if (Panel.kept.cubes) for (int i = 0; i < Sight.frames.length; i++) if (Sight.frames[i] != null && view.shows(i) && view.stage().bones[i].shapes != null) for (Stage.Shape cube : view.stage().bones[i].shapes) drawCube(Sight.frames[i], cube, 0x90FFFFFF, 1.5f);
		if (Panel.kept.pivots) drawPivots(view);
		if (Sight.bone >= 0) drawCube(Sight.frames[Sight.bone], view.stage().bones[Sight.bone].shapes[Sight.shape], PINK, 3);
		int chosen = Panel.selected;
		if (chosen >= 0 && chosen < Sight.frames.length && Sight.frames[chosen] != null) drawAxes(Sight.frames[chosen]);
	}

	private static void drawHitbox(View view) {
		Panel.Hitbox box = Panel.hitbox(view.stage());
		double half = box.width * view.size() / 2, high = box.height * view.size(), floor = Sight.origin.y;
		Vec3 at = Sight.origin;
		hitbox = new AABB(at.x - half, floor, at.z - half, at.x + half, floor + high, at.z + half);
		reach = Sight.reach(hitbox);
		int color = Panel.isHurt() ? RED : reach <= Panel.REACH ? GREEN : WHITE;
		Gizmos.cuboid(hitbox, GizmoStyle.strokeAndFill(color, 3, (color & 0xFFFFFF) | (Panel.isHurt() ? 0x60000000 : 0x18000000)));
		// The height of the eyes, as the game shows it with F3 + B
		double eyes = floor + box.eyes * view.size();
		Vec3[] ring = { new Vec3(at.x - half, eyes, at.z - half), new Vec3(at.x + half, eyes, at.z - half), new Vec3(at.x + half, eyes, at.z + half), new Vec3(at.x - half, eyes, at.z + half) };
		for (int i = 0; i < 4; i++) Gizmos.line(ring[i], ring[(i + 1) % 4], RED, 2.5f);
		say(Panel.number(box.width * view.size()) + " × " + Panel.number(box.height * view.size()), new Vec3(at.x, floor + high + 0.2, at.z), color);
	}
	private static void drawAround(View view) {
		AABB all = Sight.around(view);
		if (all == null) return;
		Gizmos.cuboid(all, GizmoStyle.stroke(YELLOW, 2));
		say(Panel.number(all.getXsize()) + " × " + Panel.number(all.getYsize()) + " × " + Panel.number(all.getZsize()), new Vec3((all.minX + all.maxX) / 2, all.maxY + 0.45, (all.minZ + all.maxZ) / 2), YELLOW);
	}
	private static void drawRuler(View view) {
		Vec3 at = Sight.origin;
		double floor = at.y + 0.02;
		for (int i = -2; i <= 3; i++) {
			Gizmos.line(new Vec3(at.x - 2.5, floor, at.z - 3 + i + 0.5), new Vec3(at.x + 2.5, floor, at.z - 3 + i + 0.5), 0x60FFFFFF, 1.5f);
			Gizmos.line(new Vec3(at.x - 3 + i + 0.5, floor, at.z - 2.5), new Vec3(at.x - 3 + i + 0.5, floor, at.z + 2.5), 0x60FFFFFF, 1.5f);
		}
		Gizmos.arrow(new Vec3(at.x, floor, at.z), new Vec3(at.x + 1, floor, at.z), AXES[0], 3);
		Gizmos.arrow(new Vec3(at.x, floor, at.z), new Vec3(at.x, floor, at.z + 1), AXES[2], 3);
		// A ruler and a player next to it
		AABB all = Sight.around(view);
		double side = (all == null ? at.x + 0.5 : all.maxX) + 0.4, high = all == null ? 2 : Math.ceil(all.maxY - at.y);
		Gizmos.line(new Vec3(side, floor, at.z), new Vec3(side, at.y + high, at.z), AXES[1], 3);
		for (int i = 1; i <= high; i++) {
			Gizmos.line(new Vec3(side - 0.12, at.y + i, at.z), new Vec3(side + 0.12, at.y + i, at.z), AXES[1], 3);
			say(String.valueOf(i), new Vec3(side + 0.25, at.y + i + 0.08, at.z), AXES[1]);
		}
		Gizmos.cuboid(new AABB(side + 0.6, at.y, at.z - 0.3, side + 1.2, at.y + 1.8, at.z + 0.3), GizmoStyle.strokeAndFill(0xFFB9C4D0, 2, 0x20B9C4D0));
		say("joueur 1,8", new Vec3(side + 0.9, at.y + 2, at.z), 0xFFB9C4D0);
	}
	private static void drawPivots(View view) {
		for (int i = 0; i < Sight.frames.length; i++) {
			Sight.Frame frame = Sight.frames[i];
			if (frame == null || !view.shows(i) || view.stage().bones[i].name.isEmpty()) continue;
			int parent = view.stage().bones[i].parent;
			if (parent >= 0 && Sight.frames[parent] != null) Gizmos.line(Sight.frames[parent].at(), frame.at(), 0xA055E6FF, 2).setAlwaysOnTop();
			boolean named = i == Sight.bone || i == Panel.selected;
			Gizmos.point(frame.at(), named ? PINK : AQUA, named ? 12 : 8).setAlwaysOnTop();
			if (named) say(view.stage().nameOf(i), frame.at().add(0, 0.55, 0), WHITE);
		}
	}
	/** Which way the chosen bone points */
	private static void drawAxes(Sight.Frame frame) {
		for (int i = 0; i < 3; i++) {
			Vector3f way = new Vector3f().setComponent(i, 0.45f).rotate(frame.turn());
			Gizmos.arrow(frame.at(), frame.at().add(way.x, way.y, way.z), AXES[i], 3).setAlwaysOnTop();
		}
	}
	private static void drawCube(Sight.Frame frame, Stage.Shape cube, int color, float width) {
		Vec3[] points = new Vec3[8];
		for (int i = 0; i < 8; i++) points[i] = frame.point(cube.corner(i));
		for (int[] edge : EDGES) Gizmos.line(points[edge[0]], points[edge[1]], color, width);
	}
	private static void say(String text, Vec3 where, int color) { Gizmos.billboardText(text, where, TextGizmo.Style.forColorAndCentered(color)).setAlwaysOnTop(); }
}
