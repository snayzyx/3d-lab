package fr.dlab;

import com.google.gson.Gson;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.joml.Quaternionf;
import org.joml.Vector3f;

/** What the editor sends, as it writes it in 3dlab/scene.json. */
final class Stage {
	String stamp, name;
	double[] at;
	Bone[] bones;
	Animation[] animations;
	int[] gui;

	static final class Bone {
		String name, model;
		int parent, cubes;
		/** The item is this much smaller than the bone, and its middle is there, in the units of the model */
		float scale;
		float[] middle, rest;
		float[][] box;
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

	static final float FPS = 20;
	static Stage read(Path file) throws IOException { return new Gson().fromJson(Files.readString(file), Stage.class); }
}
