package fr.dlab;

import com.mojang.math.Transformation;
import net.minecraft.client.Minecraft;
import net.minecraft.world.entity.Display;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;
import org.joml.Matrix4f;
import org.joml.Quaternionf;
import org.joml.Vector3f;
import org.joml.Vector4f;

/** Where every bone is on the screen in this very frame, and which cube the player looks at. */
final class Sight {
	/** Where a bone stands in the world */
	record Frame(Vec3 at, Quaternionf turn, Vector3f size) {
		Vec3 point(Vector3f of) {
			Vector3f way = new Vector3f(of).div(16).mul(size).rotate(turn);
			return at.add(way.x, way.y, way.z);
		}
		boolean isFlat() { return Math.abs(size.x * size.y * size.z) < 1e-6; }
	}

	static Frame[] frames = {};
	static Vec3 origin = Vec3.ZERO, eye = Vec3.ZERO, way = Vec3.ZERO;
	static int bone = -1, shape = -1;
	static float distance;

	static void look(Minecraft game, View view, float partial) {
		frames = new Frame[view.ids().length];
		for (int i = 0; i < frames.length; i++) {
			if (!(game.level.getEntity(view.ids()[i]) instanceof Display display) || display.renderState() == null) continue;
			Stage.Bone bone = view.stage().bones[i];
			Transformation shown = display.renderState().transformation().get(display.calculateInterpolationProgress(partial));
			Quaternionf turn = new Quaternionf(shown.leftRotation());
			Vector3f size = new Vector3f(shown.scale()).div(bone.model == null ? 1 : bone.scale), place = new Vector3f(shown.translation());
			if (bone.middle != null) place.sub(new Vector3f(bone.middle).div(16).mul(size).rotate(turn));
			origin = display.getPosition(partial);
			frames[i] = new Frame(origin.add(place.x, place.y, place.z), turn, size);
		}
		eye = game.player.getEyePosition(partial);
		way = Mouse.open ? throughMouse(game) : game.player.getViewVector(partial);
		aim(view);
	}
	private static Vec3 throughMouse(Minecraft game) {
		eye = Versions.camera(game).position();
		Matrix4f back = Versions.camera(game).getViewRotationProjectionMatrix(new Matrix4f()).invert();
		Vector4f end = back.transform(new Vector4f(Mouse.across * 2 - 1, 1 - Mouse.down * 2, 0.5f, 1));
		Vec3 to = new Vec3(end.x / end.w, end.y / end.w, end.z / end.w).normalize();
		// Which end of the depth is the far one is up to the game
		return to.dot(Vec3.directionFromRotation(Versions.camera(game).xRot(), Versions.camera(game).yRot())) < 0 ? to.scale(-1) : to;
	}
	private static void aim(View view) {
		bone = shape = -1;
		distance = Float.POSITIVE_INFINITY;
		var window = Minecraft.getInstance().getWindow();
		if (Mouse.open && Panel.covers(Mouse.across * window.getGuiScaledWidth(), Mouse.down * window.getGuiScaledHeight())) return;
		for (int i = 0; i < frames.length; i++) {
			Frame frame = frames[i];
			Stage.Shape[] shapes = view.stage().bones[i].shapes;
			if (frame == null || shapes == null || frame.isFlat() || !view.shows(i)) continue;
			Quaternionf back = new Quaternionf(frame.turn).conjugate();
			Vec3 off = eye.subtract(frame.at);
			Vector3f from = new Vector3f((float) off.x, (float) off.y, (float) off.z).rotate(back).div(frame.size).mul(16);
			Vector3f to = new Vector3f((float) way.x, (float) way.y, (float) way.z).rotate(back).div(frame.size).mul(16);
			for (int j = 0; j < shapes.length; j++) {
				float far = shapes[j].hit(from, to);
				if (far < distance) { distance = far; bone = i; shape = j; }
			}
		}
	}

	/** Around all that shows, or null */
	static AABB around(View view) {
		double[] low = { 1e9, 1e9, 1e9 }, high = { -1e9, -1e9, -1e9 };
		for (int i = 0; i < frames.length; i++) {
			if (frames[i] == null || view.stage().bones[i].shapes == null || !view.shows(i)) continue;
			for (Stage.Shape cube : view.stage().bones[i].shapes) for (int j = 0; j < 8; j++) {
				Vec3 point = frames[i].point(cube.corner(j));
				double[] all = { point.x, point.y, point.z };
				for (int k = 0; k < 3; k++) { low[k] = Math.min(low[k], all[k]); high[k] = Math.max(high[k], all[k]); }
			}
		}
		return low[0] > high[0] ? null : new AABB(low[0], low[1], low[2], high[0], high[1], high[2]);
	}
	/** How far away the hitbox is met, or infinity */
	static double reach(AABB box) {
		if (box.contains(eye)) return 0;
		return box.clip(eye, eye.add(way.scale(64))).map(eye::distanceTo).orElse(Double.POSITIVE_INFINITY);
	}
}
