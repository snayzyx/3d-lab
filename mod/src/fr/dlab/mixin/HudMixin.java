package fr.dlab.mixin;

import fr.dlab.Panel;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Pseudo;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Since 26.2 the overlay is a class of its own */
@Pseudo
@Mixin(targets = "net.minecraft.client.gui.Hud")
public class HudMixin {
	@Inject(method = "extractRenderState(Lnet/minecraft/client/gui/GuiGraphicsExtractor;Lnet/minecraft/client/DeltaTracker;)V", at = @At("RETURN"), require = 1)
	private void lab$panel(GuiGraphicsExtractor to, DeltaTracker delta, CallbackInfo info) { Panel.overlay(to); }
}
