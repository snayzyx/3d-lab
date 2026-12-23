package fr.dlab.mixin;

import fr.dlab.Hands;
import net.minecraft.client.MouseHandler;
import net.minecraft.client.input.MouseButtonInfo;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** The panel is asked first, whatever is open below it */
@Mixin(MouseHandler.class)
public class MouseMixin {
	@Inject(method = "onButton", at = @At("HEAD"), cancellable = true)
	private void lab$button(long window, MouseButtonInfo button, int action, CallbackInfo info) { if (Hands.button(button, action)) info.cancel(); }
	@Inject(method = "onScroll", at = @At("HEAD"), cancellable = true)
	private void lab$scroll(long window, double sideways, double by, CallbackInfo info) { if (Hands.scroll(by)) info.cancel(); }
}
