package dev.solarclient.badge.mixin;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Invoker;

import net.minecraft.client.render.VertexConsumerProvider;
import net.minecraft.client.render.entity.EntityRenderer;
import net.minecraft.client.util.math.MatrixStack;
import net.minecraft.entity.Entity;
import net.minecraft.text.Text;

/** Открывает доступ к protected-методу рендера неймтега. */
@Mixin(EntityRenderer.class)
public interface EntityRendererInvoker {

    @Invoker("renderLabelIfPresent")
    void solar$renderLabel(Entity entity, Text text, MatrixStack matrices,
                           VertexConsumerProvider vertexConsumers, int light, float tickDelta);
}
