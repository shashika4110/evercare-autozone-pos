package com.autospare.controller;

import com.autospare.service.SyncEventService;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api/sync")
public class SyncController {
    private final SyncEventService syncEventService;

    public SyncController(SyncEventService syncEventService) {
        this.syncEventService = syncEventService;
    }

    @GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter events() {
        return syncEventService.subscribe();
    }
}
