package dev.solarclient.badge;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.ClientPlayNetworkHandler;
import net.minecraft.client.network.PlayerListEntry;

/** Кто из игроков в табе — наш. Кэш на 30 секунд, запросы в фоне. */
public final class Presence {
    public static final ThreadLocal<Boolean> RENDERING = ThreadLocal.withInitial(() -> Boolean.FALSE);

    private static final String API = "https://mc-launcher-api.solarclient-ru.workers.dev";
    private static final Pattern UUID_PATTERN = Pattern.compile("\"([0-9a-fA-F-]{36})\"");
    private static final HttpClient CLIENT = HttpClient.newHttpClient();
    private static final Set<UUID> OURS = ConcurrentHashMap.newKeySet();
    private static volatile long fetchedAtMs = 0L;

    private Presence() {
    }

    public static boolean isOurs(UUID uuid) {
        refreshIfNeeded();
        return OURS.contains(uuid);
    }

    private static void refreshIfNeeded() {
        long now = System.currentTimeMillis();
        if (now - fetchedAtMs < 30_000L) {
            return;
        }
        fetchedAtMs = now;

        MinecraftClient client = MinecraftClient.getInstance();
        ClientPlayNetworkHandler handler = client.getNetworkHandler();
        if (handler == null) {
            return;
        }

        List<UUID> ids = handler.getPlayerList().stream()
                .map(PlayerListEntry::getProfile)
                .filter(Objects::nonNull)
                .map(profile -> profile.getId())
                .filter(Objects::nonNull)
                .distinct()
                .toList();

        if (ids.isEmpty()) {
            return;
        }

        String query = ids.stream().map(UUID::toString).collect(Collectors.joining(","));

        CompletableFuture.runAsync(() -> {
            try {
                HttpRequest request = HttpRequest
                        .newBuilder(URI.create(API + "/players?uuids=" + query))
                        .timeout(Duration.ofSeconds(5))
                        .GET()
                        .build();
                HttpResponse<String> response = CLIENT.send(request, HttpResponse.BodyHandlers.ofString());
                if (response.statusCode() != 200) {
                    return;
                }

                Set<UUID> found = ConcurrentHashMap.newKeySet();
                Matcher matcher = UUID_PATTERN.matcher(response.body());
                while (matcher.find()) {
                    try {
                        found.add(UUID.fromString(matcher.group(1)));
                    } catch (IllegalArgumentException ignored) {
                        // не UUID — пропускаем
                    }
                }

                OURS.clear();
                OURS.addAll(found);
            } catch (Exception ignored) {
                // сети нет — значок просто не рисуется
            }
        });
    }
}
