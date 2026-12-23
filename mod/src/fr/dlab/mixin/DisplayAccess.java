package fr.dlab.mixin;

import com.mojang.math.Transformation;
import net.minecraft.world.entity.Display;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Invoker;

@Mixin(Display.class)
public interface DisplayAccess {
	@Invoker("setTransformation") void lab$place(Transformation transformation);
	@Invoker("setTransformationInterpolationDuration") void lab$glide(int ticks);
	@Invoker("setTransformationInterpolationDelay") void lab$from(int ticks);
	@Invoker("setPosRotInterpolationDuration") void lab$glideAll(int ticks);
	@Invoker("setViewRange") void lab$seenFrom(float range);
	@Invoker("setBillboardConstraints") void lab$faces(Display.BillboardConstraints way);
}
