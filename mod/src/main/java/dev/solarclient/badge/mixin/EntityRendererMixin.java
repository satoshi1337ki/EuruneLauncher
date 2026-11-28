package dev.solarclient.badge.mixin;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import dev.solarclient.badge.Presence;
import net.minecraft.client.render.VertexConsumerProvider;
import net.minecraft.client.render.entity.EntityRenderer;
import net.minecraft.client.util.math.MatrixStack;
import net.minecraft.entity.Entity;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.text.MutableText;
import net.minecraft.text.Style;
import net.minecraft.text.Text;
import net.minecraft.util.Identifier;

/**
 * Дорисовывает значок перед ником игроков нашего лаунчера.
 * Проще всего оказалось подменить сам Text: добавляем глиф из своего шрифта.
 */
@Mixin(EntityRenderer.class)
public abstract class EntityRendererMixin {

    private static final Identifier BADGE_FONT = Identifier.of("solar-badge", "badge");

    @Inject(method = "renderLabelIfPresent", at = @At("HEAD"), cancellable = true)
    private void solar$addBadge(Entity entity, Text text, MatrixStack matrices,
                                VertexConsumerProvider vertexConsumers, int light, float tickDelta,
                                CallbackInfo info) {
        if (!(entity instanceof PlayerEntity player)) {
            return;
        }
        if (!Presence.isOurs(player.getUuid())) {
            return;
        }
        if (Presence.RENDERING.get()) {
            return;
        }

        MutableText decorated = Text.literal("\uE000 ")
                .setStyle(Style.EMPTY.withFont(BADGE_FONT))
                .append(text);

        Presence.RENDERING.set(true);
        try {
            ((EntityRendererInvoker) this).solar$renderLabel(
                    entity, decorated, matrices, vertexConsumers, light, tickDelta);
        } finally {
            Presence.RENDERING.set(false);
        }

        info.cancel();
    }
}
