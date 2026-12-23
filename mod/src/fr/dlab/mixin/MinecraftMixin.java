package fr.dlab.mixin;

import fr.dlab.Watch;
import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(Minecraft.class)
public class MinecraftMixin {
	@Inject(method = "tick", at = @At("RETURN"))
	private void lab$tick(CallbackInfo info) { Watch.tick((Minecraft) (Object) this); }
	@Inject(method = "startAttack", at = @At("HEAD"), cancellable = true)
	private void lab$strike(CallbackInfoReturnable<Boolean> info) { if (Watch.strike((Minecraft) (Object) this)) info.setReturnValue(false); }
	@Inject(method = "continueAttack", at = @At("HEAD"), cancellable = true)
	private void lab$keep(boolean held, CallbackInfo info) { if (Watch.aims()) info.cancel(); }
}
