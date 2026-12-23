package fr.dlab.mixin;

import fr.dlab.Show;
import java.util.function.BooleanSupplier;
import net.minecraft.server.MinecraftServer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(MinecraftServer.class)
public class ServerMixin {
	@Inject(method = "tickServer", at = @At("RETURN"))
	private void lab$tick(BooleanSupplier hasTime, CallbackInfo info) { Show.tick((MinecraftServer) (Object) this); }
}
