package com.autospare.controller;

import com.autospare.service.BackupRestoreService;
import com.autospare.service.BackupRestoreService.BackupStatus;
import com.autospare.service.BackupRestoreService.GeneratedBackup;
import com.autospare.service.BackupRestoreService.RestoreResult;
import com.autospare.service.BackupRestoreService.ValidationResult;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.io.InputStream;
import java.nio.file.Files;

@RestController
@RequestMapping("/api/backup")
public class BackupRestoreController {
    private final BackupRestoreService backupRestoreService;

    public BackupRestoreController(BackupRestoreService backupRestoreService) {
        this.backupRestoreService = backupRestoreService;
    }

    @GetMapping("/status")
    public BackupStatus status(Authentication authentication) {
        backupRestoreService.requireOwner(authentication);
        return backupRestoreService.getStatus();
    }

    @PostMapping("/download")
    public ResponseEntity<StreamingResponseBody> downloadBackup(Authentication authentication) {
        backupRestoreService.requireOwner(authentication);
        GeneratedBackup backup = backupRestoreService.createBackupFile();
        StreamingResponseBody body = outputStream -> {
            try (InputStream in = Files.newInputStream(backup.filePath())) {
                in.transferTo(outputStream);
                outputStream.flush();
            } finally {
                BackupRestoreService.deleteQuietly(backup.filePath());
            }
        };
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + backup.filename() + "\"")
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .contentLength(backup.sizeBytes())
                .body(body);
    }

    @PostMapping(value = "/validate", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ValidationResult validateBackup(
            Authentication authentication,
            @RequestParam("file") MultipartFile file
    ) {
        backupRestoreService.requireOwner(authentication);
        return backupRestoreService.validateBackupUpload(file);
    }

    @PostMapping(value = "/restore", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public RestoreResult restoreBackup(
            Authentication authentication,
            @RequestParam("file") MultipartFile file,
            @RequestParam("confirmation") String confirmation
    ) {
        backupRestoreService.requireOwner(authentication);
        try {
            return backupRestoreService.restoreBackupUpload(file, confirmation);
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage(), ex);
        }
    }
}
