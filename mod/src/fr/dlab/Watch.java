package fr.dlab;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import net.minecraft.client.Minecraft;
import org.slf4j.LoggerFactory;

/** On the side of the player: the keys, and the file of the editor. */
public final class Watch {
	private static final List<String> KEYS = List.of("LALT", "LEFT", "RIGHT", "UP", "DOWN", "K", "R", "B", "N", "H", "J");
	private static final Set<String> down = new HashSet<>();
	private static String stamp;
	private static long seen;
	private static int wait;
	private static boolean loading;

	public static void tick(Minecraft game) {
		if (game.getSingleplayerServer() == null || game.player == null) return;
		boolean playing = game.mouseHandler.isMouseGrabbed() || Mouse.open;
		if (playing) Show.entered = true;
		Panel.load(game);
		for (String key : KEYS) {
			if (!playing || !Versions.isDown(game, key)) down.remove(key);
			else if (down.add(key) && Show.view != null) Panel.key(game, key);
		}
		Panel.tick();
		if (loading || ++wait < 10) return;
		wait = 0;
		Path file = game.gameDirectory.toPath().resolve("3dlab").resolve("scene.json");
		try {
			long time = Files.getLastModifiedTime(file).toMillis();
			if (time == seen) return;
			Stage stage = Stage.read(file);
			seen = time;
			if (stage == null || stage.stamp.equals(stamp)) return;
			boolean first = stamp == null;
			stamp = stage.stamp;
			if (first) { Show.next = stage; return; }
			loading = true;
			game.reloadResourcePacks().whenComplete((done, error) -> { loading = false; Show.next = stage; });
		} catch (Exception error) {
			LoggerFactory.getLogger("3D-Lab").warn("Scene not read", error);
		}
	}
	/** A blow meets the model, not the ground behind it */
	public static boolean strike(Minecraft game) {
		if (!Panel.open || Show.view == null || game.player == null) return false;
		boolean hurt = Lines.reach <= Panel.REACH;
		if (Sight.bone < 0 && !hurt) return false;
		if (hurt) Panel.hurt();
		if (Sight.bone >= 0) Panel.select(Sight.bone);
		return true;
	}
	public static boolean aims() { return Panel.open && Show.view != null && (Sight.bone >= 0 || Lines.reach <= Panel.REACH); }
}
