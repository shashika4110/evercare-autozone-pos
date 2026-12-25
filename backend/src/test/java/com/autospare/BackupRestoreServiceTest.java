package com.autospare;

import com.autospare.entity.UserAccount;
import com.autospare.repository.UserAccountRepository;
import com.autospare.service.BackupRestoreService;
import com.autospare.service.BackupRestoreService.CommandResult;
import com.autospare.service.BackupRestoreService.CommandRunner;
import com.autospare.service.BackupRestoreService.GeneratedBackup;
import com.autospare.service.BackupRestoreService.RestoreResult;
import com.autospare.service.BackupRestoreService.ValidationResult;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class BackupRestoreServiceTest {
    private static final String CLOUD_URL = "jdbc:postgresql://ep-cool-host.neon.tech:5432/neondb?sslmode=require";

    @Test
    void requireOwnerRejectsUnauthenticatedOrInactiveUsersAndAllowsActiveOwner() {
        UserAccountRepository repo = mock(UserAccountRepository.class);
        UserAccount activeOwner = new UserAccount();
        activeOwner.setUsername("owner");
        activeOwner.setActive(true);

        UserAccount inactiveOwner = new UserAccount();
        inactiveOwner.setUsername("disabled");
        inactiveOwner.setActive(false);

        when(repo.findByUsernameIgnoreCase("owner")).thenReturn(Optional.of(activeOwner));
        when(repo.findByUsernameIgnoreCase("disabled")).thenReturn(Optional.of(inactiveOwner));
        when(repo.findByUsernameIgnoreCase("unknown")).thenReturn(Optional.empty());

        BackupRestoreService service = new BackupRestoreService(
                repo, new MockEnvironment(), CLOUD_URL, "neondb_owner", "secret123", (cmd, env) -> new CommandResult(true, "")
        );

        assertThrows(AccessDeniedException.class, () -> service.requireOwner(null));
        Authentication unknownAuth = new UsernamePasswordAuthenticationToken("unknown", null, Collections.emptyList());
        assertThrows(AccessDeniedException.class, () -> service.requireOwner(unknownAuth));

        Authentication disabledAuth = new UsernamePasswordAuthenticationToken("disabled", null, Collections.emptyList());
        assertThrows(AccessDeniedException.class, () -> service.requireOwner(disabledAuth));

        Authentication ownerAuth = new UsernamePasswordAuthenticationToken("owner", null, Collections.emptyList());
        assertEquals("owner", service.requireOwner(ownerAuth).getUsername());
    }

    @Test
    void cloudProfileRejectsLocalDatabaseAndNeverFallsBackToAutosparePos() {
        UserAccountRepository repo = mock(UserAccountRepository.class);
        MockEnvironment cloudEnv = new MockEnvironment();
        cloudEnv.setActiveProfiles("cloud");

        BackupRestoreService localhostService = new BackupRestoreService(
                repo, cloudEnv, "jdbc:postgresql://localhost:5432/autospare_pos", "postgres", "postgres",
                (cmd, env) -> new CommandResult(true, "")
        );
        assertFalse(localhostService.getStatus().available());
        assertThrows(IllegalStateException.class, localhostService::createBackupFile);

        BackupRestoreService loopbackService = new BackupRestoreService(
                repo, cloudEnv, "jdbc:postgresql://127.0.0.1:5432/autospare_pos", "postgres", "postgres",
                (cmd, env) -> new CommandResult(true, "")
        );
        assertThrows(IllegalStateException.class, loopbackService::createBackupFile);

        BackupRestoreService emptyUrlService = new BackupRestoreService(
                repo, cloudEnv, "", "postgres", "postgres",
                (cmd, env) -> new CommandResult(true, "")
        );
        assertThrows(IllegalStateException.class, emptyUrlService::createBackupFile);
    }

    @Test
    void createBackupRunsPgDumpWithCloudTargetAndSanitizesFailures() throws IOException {
        UserAccountRepository repo = mock(UserAccountRepository.class);
        MockEnvironment cloudEnv = new MockEnvironment();
        cloudEnv.setActiveProfiles("cloud");

        List<List<String>> recordedCommands = new ArrayList<>();
        List<Map<String, String>> recordedEnvs = new ArrayList<>();
        CommandRunner runner = (cmd, env) -> {
            recordedCommands.add(cmd);
            recordedEnvs.add(env);
            if ("pg_dump".equals(cmd.get(0))) {
                Path out = Path.of(cmd.get(cmd.size() - 1));
                try {
                    Files.write(out, new byte[128]);
                } catch (IOException e) {
                    throw new RuntimeException(e);
                }
            }
            return new CommandResult(true, "pg_dump (PostgreSQL) 17.0");
        };

        BackupRestoreService service = new BackupRestoreService(
                repo, cloudEnv, CLOUD_URL, "neondb_owner", "super-secret-pw", runner
        );
        GeneratedBackup backup = service.createBackupFile();
        try {
            assertTrue(Files.exists(backup.filePath()));
            assertTrue(backup.filename().startsWith("neondb_"));
            assertTrue(backup.filename().endsWith(".dump"));
            assertEquals(128L, backup.sizeBytes());
            assertEquals("ep-cool-host.neon.tech", recordedCommands.get(0).get(2));
            assertEquals("neondb", recordedCommands.get(0).get(8));
            assertEquals("super-secret-pw", recordedEnvs.get(0).get("PGPASSWORD"));
            assertEquals("require", recordedEnvs.get(0).get("PGSSLMODE"));
        } finally {
            BackupRestoreService.deleteQuietly(backup.filePath());
        }

        // Verify failure cleans up temp file and never leaks password
        BackupRestoreService failingService = new BackupRestoreService(
                repo, cloudEnv, CLOUD_URL, "neondb_owner", "super-secret-pw",
                (cmd, env) -> new CommandResult(false, "connection failed for super-secret-pw at " + CLOUD_URL)
        );
        IllegalStateException ex = assertThrows(IllegalStateException.class, failingService::createBackupFile);
        assertFalse(ex.getMessage().contains("super-secret-pw"));
        assertFalse(ex.getMessage().contains(CLOUD_URL));
    }

    @Test
    void validateBackupRejectsBadFilesAndAcceptsValidDump() {
        UserAccountRepository repo = mock(UserAccountRepository.class);
        BackupRestoreService service = new BackupRestoreService(
                repo, new MockEnvironment(), CLOUD_URL, "neondb_owner", "secret",
                (cmd, env) -> new CommandResult(true, "TOC")
        );

        MockMultipartFile wrongExt = new MockMultipartFile("file", "backup.sql", "application/octet-stream", new byte[128]);
        ValidationResult extResult = service.validateBackupUpload(wrongExt);
        assertFalse(extResult.valid());

        MockMultipartFile validDump = new MockMultipartFile("file", "backup.dump", "application/octet-stream", new byte[128]);
        ValidationResult okResult = service.validateBackupUpload(validDump);
        assertTrue(okResult.valid());
    }

    @Test
    void restoreRequiresConfirmationCreatesSafetyBackupAndCleansUpTempFiles() {
        UserAccountRepository repo = mock(UserAccountRepository.class);
        MockEnvironment cloudEnv = new MockEnvironment();
        cloudEnv.setActiveProfiles("cloud");

        MockMultipartFile validDump = new MockMultipartFile(
                "file", "cloud.dump", "application/octet-stream", "PGDMP".repeat(20).getBytes(StandardCharsets.UTF_8)
        );

        // Reject missing confirmation
        BackupRestoreService service = new BackupRestoreService(
                repo, cloudEnv, CLOUD_URL, "neondb_owner", "secret",
                (cmd, env) -> new CommandResult(true, "")
        );
        assertThrows(IllegalArgumentException.class, () -> service.restoreBackupUpload(validDump, "restore"));

        // Abort if safety backup fails (pg_restore must NOT run)
        AtomicInteger restoreCalls = new AtomicInteger(0);
        BackupRestoreService safetyFailService = new BackupRestoreService(
                repo, cloudEnv, CLOUD_URL, "neondb_owner", "secret",
                (cmd, env) -> {
                    if ("pg_dump".equals(cmd.get(0))) {
                        return new CommandResult(false, "pg_dump failed");
                    }
                    if ("pg_restore".equals(cmd.get(0)) && !"-l".equals(cmd.get(1))) {
                        restoreCalls.incrementAndGet();
                    }
                    return new CommandResult(true, "");
                }
        );
        assertThrows(IllegalStateException.class, () -> safetyFailService.restoreBackupUpload(validDump, "RESTORE"));
        assertEquals(0, restoreCalls.get());

        // Succeed when validation, safety backup, and pg_restore all succeed
        List<Path> createdTempFiles = new ArrayList<>();
        BackupRestoreService successService = new BackupRestoreService(
                repo, cloudEnv, CLOUD_URL, "neondb_owner", "secret",
                (cmd, env) -> {
                    if ("pg_dump".equals(cmd.get(0))) {
                        Path out = Path.of(cmd.get(cmd.size() - 1));
                        createdTempFiles.add(out);
                        try {
                            Files.write(out, new byte[128]);
                        } catch (IOException e) {
                            throw new RuntimeException(e);
                        }
                    } else if ("pg_restore".equals(cmd.get(0)) && "-l".equals(cmd.get(1))) {
                        createdTempFiles.add(Path.of(cmd.get(2)));
                    }
                    return new CommandResult(true, "ok");
                }
        );
        RestoreResult result = successService.restoreBackupUpload(validDump, "RESTORE");
        assertTrue(result.ok());
        assertNotNull(result.safetyBackupName());
        for (Path p : createdTempFiles) {
            assertFalse(Files.exists(p), "Temp file should be deleted: " + p);
        }
    }
}
