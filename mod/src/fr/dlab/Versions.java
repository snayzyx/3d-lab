package fr.dlab;

import com.mojang.blaze3d.platform.InputConstants;
import java.lang.reflect.Method;
import java.util.Arrays;
import net.minecraft.client.Minecraft;
import net.minecraft.world.entity.EntityType;

/** The few things that are not called the same in every version of the game, looked up while it runs. */
final class Versions {
	private static final Method IS_DOWN = Arrays.stream(InputConstants.class.getMethods()).filter(method -> method.getName().equals("isKeyDown")).findFirst().orElseThrow();

	static boolean isDown(Minecraft game, String key) {
		try {
			int code = InputConstants.class.getField("KEY_" + key).getInt(null);
			return (boolean) (IS_DOWN.getParameterCount() == 1 ? IS_DOWN.invoke(null, code) : IS_DOWN.invoke(null, game.getWindow(), code));
		} catch (ReflectiveOperationException error) { throw new IllegalStateException(error); }
	}

	@SuppressWarnings("unchecked")
	static <T extends EntityType<?>> T entity(String name) {
		for (String home : new String[] { "net.minecraft.world.entity.EntityTypes", "net.minecraft.world.entity.EntityType" }) {
			try { return (T) Class.forName(home).getField(name).get(null); } catch (ReflectiveOperationException next) { /* the other one */ }
		}
		throw new IllegalStateException(name);
	}
}
