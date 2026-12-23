package fr.dlab.mixin;

import fr.dlab.Lines;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** The moment of a frame when the game gathers the lines it will draw */
@Mixin(GameRenderer.class)
public class FrameMixin {
	@Inject(method = "extract", at = @At("HEAD"))
	private void lab$lines(DeltaTracker delta, boolean level, CallbackInfo info) { Lines.draw(Minecraft.getInstance(), delta); }
}
