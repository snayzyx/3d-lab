package fr.dlab.mixin;

import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.Display;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Invoker;

@Mixin(Display.TextDisplay.class)
public interface TextDisplayAccess {
	@Invoker("setText") void lab$say(Component text);
	@Invoker("setBackgroundColor") void lab$behind(int color);
	@Invoker("setFlags") void lab$flags(byte flags);
}
