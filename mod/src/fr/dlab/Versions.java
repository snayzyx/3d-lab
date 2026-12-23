package fr.dlab;

import com.mojang.blaze3d.platform.InputConstants;
import java.lang.reflect.Method;
import java.util.Arrays;
import net.minecraft.client.Camera;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.world.entity.EntityType;

/** The few things that are not called the same in every version of the game, looked up while it runs. */
final class Versions {
	private static final Method IS_DOWN = Arrays.stream(InputConstants.class.getMethods()).filter(method -> method.getName().equals("isKeyDown")).findFirst().orElseThrow();

	/** The number of a key or of a button of the mouse: never written in the mod, the compiler would freeze the one of a single version */
	static int input(String name) {
		try { return InputConstants.class.getField(name).getInt(null); } catch (ReflectiveOperationException error) { throw new IllegalStateException(error); }
	}
	static boolean isDown(Minecraft game, String key) {
		try {
			int code = input("KEY_" + key);
			return (boolean) (IS_DOWN.getParameterCount() == 1 ? IS_DOWN.invoke(null, code) : IS_DOWN.invoke(null, game.getWindow(), code));
		} catch (ReflectiveOperationException error) { throw new IllegalStateException(error); }
	}

	static Screen screen(Minecraft game) {
		try {
			try { return (Screen) game.getClass().getField("screen").get(game); }
			catch (NoSuchFieldException moved) { return (Screen) game.gui.getClass().getMethod("screen").invoke(game.gui); }
		} catch (ReflectiveOperationException error) { throw new IllegalStateException(error); }
	}
	/** `null` gives the game back */
	static void show(Minecraft game, Screen screen) {
		try {
			for (Object holder : new Object[] { game, game.gui }) for (Method method : holder.getClass().getMethods()) if (method.getName().equals("setScreen")) { method.invoke(holder, screen); return; }
		} catch (ReflectiveOperationException error) { throw new IllegalStateException(error); }
		throw new IllegalStateException("setScreen");
	}
	private static Method camera;
	static Camera camera(Minecraft game) {
		try {
			if (camera == null) camera = Arrays.stream(game.gameRenderer.getClass().getMethods()).filter(method -> method.getReturnType() == Camera.class && method.getParameterCount() == 0).findFirst().orElseThrow();
			return (Camera) camera.invoke(game.gameRenderer);
		} catch (ReflectiveOperationException error) { throw new IllegalStateException(error); }
	}
	/** Whether F1 took everything off the screen */
	static boolean isBare(Minecraft game) {
		try {
			try { return game.options.getClass().getField("hideGui").getBoolean(game.options); }
			catch (NoSuchFieldException moved) { Object hud = game.gui.getClass().getField("hud").get(game.gui); return (boolean) hud.getClass().getMethod("isHidden").invoke(hud); }
		} catch (ReflectiveOperationException error) { return false; }
	}

	@SuppressWarnings("unchecked")
	static <T extends EntityType<?>> T entity(String name) {
		for (String home : new String[] { "net.minecraft.world.entity.EntityTypes", "net.minecraft.world.entity.EntityType" }) {
			try { return (T) Class.forName(home).getField(name).get(null); } catch (ReflectiveOperationException next) { /* the other one */ }
		}
		throw new IllegalStateException(name);
	}
}
