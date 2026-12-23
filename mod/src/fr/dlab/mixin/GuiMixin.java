package fr.dlab.mixin;

import fr.dlab.Panel;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Pseudo;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Before 26.2 */
@Pseudo
@Mixin(targets = "net.minecraft.client.gui.Gui")
public class GuiMixin {
	@Inject(method = "extractRenderState(Lnet/minecraft/client/gui/GuiGraphicsExtractor;Lnet/minecraft/client/DeltaTracker;)V", at = @At("RETURN"), require = 0)
	private void lab$panel(GuiGraphicsExtractor to, DeltaTracker delta, CallbackInfo info) { Panel.overlay(to); }
}
