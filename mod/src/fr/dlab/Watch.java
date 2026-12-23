package fr.dlab;

import java.nio.file.Files;
import java.nio.file.Path;
import net.minecraft.client.Minecraft;
import org.slf4j.LoggerFactory;

/** On the side of the player: the file of the editor, and the blows. */
public final class Watch {
	/** In ticks: the game itself still closes its screens when the player arrives */
	private static final int WELCOME = 10;
	private static String stamp;
	private static long seen;
	private static int wait;
	private static boolean loading;
	/** How long the player has been in the world with nothing open, up to the welcome */
	private static int alone;

	public static void tick(Minecraft game) {
		if (game.getSingleplayerServer() == null || game.player == null) return;
		if (game.mouseHandler.isMouseGrabbed() || Mouse.open) Show.entered = true;
		Panel.load(game);
		Panel.tick();
		// The test starts with the mouse free: the panel can be clicked at once
		if (alone < WELCOME && Panel.isReady(game) && Versions.screen(game) == null && ++alone == WELCOME && Panel.open && Show.view.stage().bones.length > 0) Versions.show(game, new Mouse());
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
