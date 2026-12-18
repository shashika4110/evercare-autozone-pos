package com.autospare.service;

import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

@Service
public class SyncEventService {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private final List<SseEmitter> emitters = new CopyOnWriteArrayList<>();

    public SseEmitter subscribe() {
        SseEmitter emitter = new SseEmitter(30 * 60 * 1000L);
        emitters.add(emitter);
        emitter.onCompletion(() -> emitters.remove(emitter));
        emitter.onTimeout(() -> emitters.remove(emitter));
        emitter.onError((ignored) -> emitters.remove(emitter));
        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data(Map.of("at", OffsetDateTime.now(SHOP_ZONE).toString())));
        } catch (IOException ex) {
            emitters.remove(emitter);
        }
        return emitter;
    }

    public void publish(String eventType) {
        if (emitters.isEmpty()) {
            return;
        }
        Map<String, String> payload = Map.of(
                "type", eventType,
                "at", OffsetDateTime.now(SHOP_ZONE).toString()
        );
        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(SseEmitter.event().name("sync").data(payload));
            } catch (IOException ex) {
                emitters.remove(emitter);
            }
        }
    }
}
