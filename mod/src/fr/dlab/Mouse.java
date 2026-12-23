package fr.dlab;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

/** Alt: the mouse is free for the panel and the model, and the player can still walk. */
final class Mouse extends Screen {
	/** Degrees for each point the mouse is dragged, in the measure of the game */
	private static final double PULL = 2.5;
	static boolean open;
	/** Where it is, from 0 to 1 */
	static float across = 0.5f, down = 0.5f;
	private boolean looking, moved;

	Mouse() { super(Component.literal("3D-Lab")); }
	@Override public void added() { super.added(); open = true; }
	@Override public void removed() { super.removed(); open = false; Panel.drop(); }
	@Override public boolean isPauseScreen() { return false; }
	@Override public void extractBackground(GuiGraphicsExtractor to, int x, int y, float partial) { /* the world stays as it is */ }
	@Override public void extractRenderState(GuiGraphicsExtractor to, int x, int y, float partial) {
		across = (x + 0.5f) / width;
		down = (y + 0.5f) / height;
		Panel.draw(Minecraft.getInstance(), to, x, y);
	}

	@Override public boolean mouseClicked(MouseButtonEvent event, boolean twice) {
		if (event.button() == 0 && Panel.press(event.x(), event.y(), event.hasShiftDown())) return true;
		looking = !Panel.covers((float) event.x() / width, (float) event.y() / height);
		moved = false;
		return true;
	}
	@Override public boolean mouseDragged(MouseButtonEvent event, double x, double y) {
		if (Panel.slide(event.x())) return true;
		if (looking) {
			if (Math.abs(x) + Math.abs(y) > 0.5) moved = true;
			Minecraft.getInstance().player.turn(x * PULL, y * PULL);
		}
		return true;
	}
	@Override public boolean mouseReleased(MouseButtonEvent event) {
		Panel.drop();
		if (looking && !moved && event.button() == 0) Panel.select(Sight.bone);
		looking = false;
		return true;
	}
	@Override public boolean mouseScrolled(double x, double y, double sideways, double by) { return Panel.wheel(x, y, by > 0 ? 1 : -1); }
	@Override public boolean keyPressed(KeyEvent event) {
		if (event.isEscape()) onClose(); else KeyMapping.set(InputConstants.getKey(event), true);
		return true;
	}
	@Override public boolean keyReleased(KeyEvent event) { KeyMapping.set(InputConstants.getKey(event), false); return true; }
}
