package fr.dlab;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonInfo;

/** The mouse and the keys as they come from the computer. The panel can be clicked as soon as there is a cursor on the screen. */
public final class Hands {
	/** Buttons and keys do not have the same numbers in every version of the game */
	static final int LEFT = Versions.input("MOUSE_BUTTON_LEFT");
	private static final Map<Integer, String> KEYS = new HashMap<>();
	static { for (String key : List.of("LALT", "LEFT", "RIGHT", "UP", "DOWN", "K", "R", "B", "N", "H", "J")) KEYS.put(Versions.input("KEY_" + key), key); }
	/** The button that went down on the panel, until it comes up again */
	private static int pressed = -1;
	/** Alt went down, and nothing else since: Alt and Tab together are for the computer */
	private static boolean alone;

	private static double x(Minecraft game) { return game.mouseHandler.getScaledXPos(game.getWindow()); }
	private static double y(Minecraft game) { return game.mouseHandler.getScaledYPos(game.getWindow()); }

	/** `true` when it was for the panel, and the game must not see it */
	public static boolean button(MouseButtonInfo button, int action) {
		Minecraft game = Minecraft.getInstance();
		if (action == 0) {
			if (button.button() != pressed) return false;
			pressed = -1;
			Panel.drop();
			return true;
		}
		alone = false;
		// Opening a screen may move the cursor: this is where it was clicked
		double x = x(game), y = y(game);
		if (!Panel.isUnderMouse(game) || !Panel.covers(x, y)) return false;
		pressed = button.button();
		// Nothing moves while the game is paused, and a cursor without a screen would be taken back by the game
		Screen screen = Versions.screen(game);
		if (screen == null || screen instanceof PauseScreen) Versions.show(game, new Mouse());
		if (pressed == LEFT) Panel.press(x, y, Versions.isDown(game, "LSHIFT") || Versions.isDown(game, "RSHIFT"));
		return true;
	}
	public static boolean scroll(double by) {
		Minecraft game = Minecraft.getInstance();
		if (!Panel.isUnderMouse(game) || !Panel.covers(x(game), y(game))) return false;
		if (by != 0) Panel.wheel(x(game), y(game), by > 0 ? 1 : -1);
		return true;
	}

	public static void key(KeyEvent event, int action) {
		Minecraft game = Minecraft.getInstance();
		String key = KEYS.get(event.key());
		boolean alt = "LALT".equals(key);
		if (action == 0) {
			if (alt && alone && Panel.isReady(game)) freeOrPlay(game);
			if (alt) alone = false;
			return;
		}
		if (action != 1) return;
		alone = alt;
		if (key == null || alt || !Panel.isReady(game) || Versions.isDown(game, "F3")) return;
		Screen screen = Versions.screen(game);
		if (screen == null || screen instanceof Mouse) Panel.key(key);
	}
	private static void freeOrPlay(Minecraft game) {
		Screen screen = Versions.screen(game);
		if (screen instanceof Mouse) Versions.show(game, null);
		else if (screen == null || screen instanceof PauseScreen) { Panel.show(); Versions.show(game, new Mouse()); }
	}
}
