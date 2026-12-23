package fr.dlab;

import com.google.gson.Gson;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.joml.Intersectionf;
import org.joml.Matrix4f;
import org.joml.Quaternionf;
import org.joml.Vector2f;
import org.joml.Vector3f;

/** What the editor sends, as it writes it in 3dlab/scene.json. */
final class Stage {
	String stamp, name;
	double[] at;
	/** The lowest and highest corner of the whole model at rest, in its units */
	float[][] bounds;
	Bone[] bones;
	Animation[] animations;
	int[] gui;

	static final class Bone {
		String name, model;
		int parent, cubes;
		/** The item is this much smaller than the bone, and its middle is there, in the units of the model */
		float scale;
		float[] middle, rest;
		Shape[] shapes;
	}
	/** A cube, by its eight corners in the units of its bone: x, then y, then z goes from one side to the other */
	static final class Shape {
		String name;
		float[] corners;
		private transient Matrix4f inside;

		Vector3f corner(int i) { return new Vector3f(corners[i * 3], corners[i * 3 + 1], corners[i * 3 + 2]); }
		/** How far along the ray it is, or infinity */
		float hit(Vector3f from, Vector3f way) {
			if (inside == null) {
				Vector3f start = corner(0), x = corner(1).sub(start), y = corner(2).sub(start), z = corner(4).sub(start);
				// Something flat still has to be found
				if (x.lengthSquared() < 1e-6f) y.cross(z, x).normalize(0.05f);
				if (y.lengthSquared() < 1e-6f) z.cross(x, y).normalize(0.05f);
				if (z.lengthSquared() < 1e-6f) x.cross(y, z).normalize(0.05f);
				inside = new Matrix4f(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, start.x, start.y, start.z, 1).invert();
			}
			Vector2f reach = new Vector2f();
			boolean met = Intersectionf.intersectRayAab(inside.transformPosition(from, new Vector3f()), inside.transformDirection(way, new Vector3f()), new Vector3f(), new Vector3f(1), reach);
			return met && reach.y > 0 ? Math.max(0, reach.x) : Float.POSITIVE_INFINITY;
		}
	}
	static final class Animation {
		String name, loop;
		float length;
		int count;
		/** For each bone: null when it stays as it is, one pose, or one for each of the moments */
		float[][] tracks;

		Pose at(Bone[] bones, int bone, float time) {
			float[] track = tracks[bone];
			if (track == null) return Pose.read(bones[bone].rest, 0);
			if (track.length == Pose.SIZE) return Pose.read(track, 0);
			float place = Math.clamp(time, 0, length) * FPS;
			int before = Math.min((int) place, count - 1), after = Math.min(before + 1, count - 1);
			// The last moment is the end itself, which may come early
			float span = after == count - 1 ? length * FPS - before : 1;
			return Pose.read(track, before).towards(Pose.read(track, after), span > 1e-4f ? Math.clamp((place - before) / span, 0, 1) : 0);
		}
	}
	record Pose(Vector3f place, Quaternionf turn, Vector3f size) {
		static final int SIZE = 10;
		static Pose read(float[] from, int index) {
			int i = index * SIZE;
			return new Pose(new Vector3f(from[i], from[i + 1], from[i + 2]), new Quaternionf(from[i + 3], from[i + 4], from[i + 5], from[i + 6]).normalize(), new Vector3f(from[i + 7], from[i + 8], from[i + 9]));
		}
		Pose towards(Pose next, float part) {
			return part == 0 ? this : new Pose(new Vector3f(place).lerp(next.place, part), new Quaternionf(turn).slerp(next.turn, part), new Vector3f(size).lerp(next.size, part));
		}
	}

	/** The model without any animation is -1 */
	Pose poseOf(int animation, int bone, float time) {
		Animation playing = animation < 0 ? null : animations[animation];
		boolean over = playing != null && playing.loop.equals("once") && time > playing.length;
		return playing == null || over ? Pose.read(bones[bone].rest, 0) : playing.at(bones, bone, time);
	}
	/** Whether `bone` is `other`, or somewhere inside it */
	boolean within(int bone, int other) {
		for (int i = bone; i >= 0; i = bones[i].parent) if (i == other) return true;
		return false;
	}
	String nameOf(int bone) { return bones[bone].name.isEmpty() ? "hors des groupes" : bones[bone].name; }

	static final float FPS = 20;
	static Stage read(Path file) throws IOException { return new Gson().fromJson(Files.readString(file), Stage.class); }
}
