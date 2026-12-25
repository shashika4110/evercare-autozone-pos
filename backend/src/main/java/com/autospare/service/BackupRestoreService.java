package com.autospare.service;

import com.autospare.entity.UserAccount;
import com.autospare.repository.UserAccountRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class BackupRestoreService {
    private static final Pattern JDBC_POSTGRES_PATTERN =
            Pattern.compile("^jdbc:postgresql://([^/:?#]+)(?::(\\d+))?/([^?#]+)(?:\\?(.*))?$");
    private static final DateTimeFormatter FILENAME_STAMP =
            DateTimeFormatter.ofPattern("yyyy-MM-dd_HH-mm-ss").withZone(ZoneId.of("Asia/Colombo"));
    private static final long MIN_VALID_DUMP_BYTES = 64L;
    private static final long PROCESS_TIMEOUT_SECONDS = 300L;

    private final UserAccountRepository userRepository;
    private final Environment environment;
    private final String datasourceUrl;
    private final String datasourceUsername;
    private final String datasourcePassword;
    private final CommandRunner commandRunner;
    private final ReentrantLock operationLock = new ReentrantLock();

    @Autowired
    public BackupRestoreService(
            UserAccountRepository userRepository,
            Environment environment,
            @Value("${spring.datasource.url:}") String datasourceUrl,
            @Value("${spring.datasource.username:}") String datasourceUsername,
            @Value("${spring.datasource.password:}") String datasourcePassword
    ) {
        this(userRepository, environment, datasourceUrl, datasourceUsername, datasourcePassword, new ProcessCommandRunner());
    }

    public BackupRestoreService(
            UserAccountRepository userRepository,
            Environment environment,
            String datasourceUrl,
            String datasourceUsername,
            String datasourcePassword,
            CommandRunner commandRunner
    ) {
        this.userRepository = userRepository;
        this.environment = environment;
        this.datasourceUrl = datasourceUrl == null ? "" : datasourceUrl.trim();
        this.datasourceUsername = datasourceUsername == null ? "" : datasourceUsername.trim();
        this.datasourcePassword = datasourcePassword == null ? "" : datasourcePassword;
        this.commandRunner = commandRunner;
    }

    public UserAccount requireOwner(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated() || authentication.getName() == null) {
            throw new AccessDeniedException("Authentication required.");
        }
        UserAccount user = userRepository.findByUsernameIgnoreCase(authentication.getName().trim())
                .orElseThrow(() -> new AccessDeniedException("Owner account not found."));
        if (!user.isActive()) {
            throw new AccessDeniedException("Owner account is inactive.");
        }
        return user;
    }

    public BackupStatus getStatus() {
        boolean cloudMode = isCloudProfileActive();
        try {
            TargetDatabase target = resolveTargetDatabase();
            CommandResult dumpVersion = commandRunner.run(List.of("pg_dump", "--version"), Map.of());
            CommandResult restoreVersion = commandRunner.run(List.of("pg_restore", "--version"), Map.of());
            boolean available = dumpVersion.ok() && restoreVersion.ok();
            String message = available
                    ? "Backup and restore tools are ready."
                    : "PostgreSQL backup tools (pg_dump / pg_restore) are not installed on the server.";
            return new BackupStatus(available, cloudMode, target.database(), message);
        } catch (IllegalStateException ex) {
            return new BackupStatus(false, cloudMode, "", ex.getMessage());
        }
    }

    public GeneratedBackup createBackupFile() {
        if (!operationLock.tryLock()) {
            throw new IllegalStateException("Another backup or restore operation is already in progress.");
        }
        Path tempFile = null;
        try {
            TargetDatabase target = resolveTargetDatabase();
            tempFile = Files.createTempFile("evercare-backup-", ".dump");
            runPgDump(target, tempFile);
            String downloadName = target.database() + "_" + FILENAME_STAMP.format(Instant.now()) + ".dump";
            return new GeneratedBackup(tempFile, downloadName, Files.size(tempFile));
        } catch (IOException ex) {
            deleteQuietly(tempFile);
            throw new IllegalStateException("Unable to create temporary backup file.");
        } catch (RuntimeException ex) {
            deleteQuietly(tempFile);
            throw ex;
        } finally {
            operationLock.unlock();
        }
    }

    public ValidationResult validateBackupUpload(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            return new ValidationResult(false, "Select a non-empty .dump backup file.");
        }
        String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);
        if (!originalName.endsWith(".dump")) {
            return new ValidationResult(false, "Only PostgreSQL custom-format .dump backup files are supported.");
        }
        Path tempFile = null;
        try {
            tempFile = writeUploadToTempFile(file);
            validateDumpFile(tempFile);
            return new ValidationResult(true, "Backup file verified.");
        } catch (IllegalStateException | IOException ex) {
            return new ValidationResult(false, ex.getMessage());
        } finally {
            deleteQuietly(tempFile);
        }
    }

    public RestoreResult restoreBackupUpload(MultipartFile file, String confirmation) {
        if (confirmation == null || !"RESTORE".equals(confirmation.trim())) {
            throw new IllegalArgumentException("Type RESTORE in all caps to confirm replacing the current database.");
        }
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Select a valid .dump backup file before restoring.");
        }
        String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase(Locale.ROOT);
        if (!originalName.endsWith(".dump")) {
            throw new IllegalArgumentException("Only PostgreSQL custom-format .dump backup files are supported.");
        }
        if (!operationLock.tryLock()) {
            throw new IllegalStateException("Another backup or restore operation is already in progress.");
        }

        Path uploadedTemp = null;
        Path safetyTemp = null;
        try {
            TargetDatabase target = resolveTargetDatabase();
            uploadedTemp = writeUploadToTempFile(file);
            validateDumpFile(uploadedTemp);

            safetyTemp = Files.createTempFile("evercare-pre-restore-", ".dump");
            try {
                runPgDump(target, safetyTemp);
            } catch (RuntimeException ex) {
                throw new IllegalStateException(
                        "Restore aborted: could not create automatic pre-restore safety backup. " + ex.getMessage());
            }

            Map<String, String> env = buildPgEnv(target);
            CommandResult restoreResult = commandRunner.run(List.of(
                    "pg_restore",
                    "-h", target.host(),
                    "-p", String.valueOf(target.port()),
                    "-U", target.username(),
                    "-d", target.database(),
                    "--clean",
                    "--if-exists",
                    "--no-owner",
                    "--no-privileges",
                    "--single-transaction",
                    "--exit-on-error",
                    uploadedTemp.toAbsolutePath().toString()
            ), env);

            if (!restoreResult.ok()) {
                throw new IllegalStateException(
                        "Restore failed and was rolled back without partial changes. "
                                + sanitizeError(restoreResult.output(), target));
            }

            String safetyName = target.database() + "_pre_restore_" + FILENAME_STAMP.format(Instant.now()) + ".dump";
            return new RestoreResult(true, "Cloud database restored successfully.", safetyName);
        } catch (IOException ex) {
            throw new IllegalStateException("Unable to process uploaded backup file.");
        } finally {
            deleteQuietly(uploadedTemp);
            deleteQuietly(safetyTemp);
            operationLock.unlock();
        }
    }

    TargetDatabase resolveTargetDatabase() {
        if (datasourceUrl.isEmpty()) {
            throw new IllegalStateException("Database URL is not configured.");
        }
        Matcher matcher = JDBC_POSTGRES_PATTERN.matcher(datasourceUrl);
        if (!matcher.matches()) {
            throw new IllegalStateException("Configured datasource is not a valid PostgreSQL JDBC URL.");
        }
        String host = matcher.group(1);
        int port = matcher.group(2) != null ? Integer.parseInt(matcher.group(2)) : 5432;
        String database = matcher.group(3);
        String query = matcher.group(4) == null ? "" : matcher.group(4);

        if (isCloudProfileActive() && isLocalHost(host)) {
            throw new IllegalStateException("Cloud mode cannot target a local database.");
        }
        if (datasourceUsername.isEmpty() || datasourcePassword.isEmpty()) {
            throw new IllegalStateException("Database credentials are not configured.");
        }

        String sslMode = extractQueryParam(query, "sslmode");
        return new TargetDatabase(host, port, database, datasourceUsername, datasourcePassword, sslMode);
    }

    private void runPgDump(TargetDatabase target, Path outputFile) throws IOException {
        Map<String, String> env = buildPgEnv(target);
        CommandResult result = commandRunner.run(List.of(
                "pg_dump",
                "-h", target.host(),
                "-p", String.valueOf(target.port()),
                "-U", target.username(),
                "-d", target.database(),
                "-Fc",
                "-f", outputFile.toAbsolutePath().toString()
        ), env);
        if (!result.ok()) {
            throw new IllegalStateException("Database backup failed: " + sanitizeError(result.output(), target));
        }
        if (!Files.exists(outputFile) || Files.size(outputFile) < MIN_VALID_DUMP_BYTES) {
            throw new IllegalStateException("Backup file was empty and was discarded.");
        }
    }

    private void validateDumpFile(Path dumpFile) throws IOException {
        if (!Files.exists(dumpFile) || Files.size(dumpFile) < MIN_VALID_DUMP_BYTES) {
            throw new IllegalStateException("The selected file is empty or is not a valid backup file.");
        }
        CommandResult result = commandRunner.run(
                List.of("pg_restore", "-l", dumpFile.toAbsolutePath().toString()),
                Map.of()
        );
        if (!result.ok()) {
            throw new IllegalStateException("The selected file is not a valid Evercare Autozone PostgreSQL backup.");
        }
    }

    private Path writeUploadToTempFile(MultipartFile file) throws IOException {
        Path tempFile = Files.createTempFile("evercare-restore-", ".dump");
        try (InputStream in = file.getInputStream()) {
            Files.copy(in, tempFile, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException | RuntimeException ex) {
            deleteQuietly(tempFile);
            throw ex;
        }
        return tempFile;
    }

    private Map<String, String> buildPgEnv(TargetDatabase target) {
        if (target.sslMode() != null && !target.sslMode().isEmpty()) {
            return Map.of(
                    "PGPASSWORD", target.password(),
                    "PGSSLMODE", target.sslMode()
            );
        }
        return Map.of("PGPASSWORD", target.password());
    }

    private boolean isCloudProfileActive() {
        if (environment == null) return false;
        for (String profile : environment.getActiveProfiles()) {
            if ("cloud".equalsIgnoreCase(profile)) {
                return true;
            }
        }
        return false;
    }

    private static boolean isLocalHost(String host) {
        String normalized = host.toLowerCase(Locale.ROOT);
        return "localhost".equals(normalized)
                || "127.0.0.1".equals(normalized)
                || "::1".equals(normalized);
    }

    private static String extractQueryParam(String query, String key) {
        if (query == null || query.isEmpty()) return "";
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0 && pair.substring(0, eq).equalsIgnoreCase(key)) {
                return pair.substring(eq + 1);
            }
        }
        return "";
    }

    private String sanitizeError(String raw, TargetDatabase target) {
        if (raw == null || raw.isBlank()) {
            return "PostgreSQL utility returned an error.";
        }
        String sanitized = raw
                .replace(target.password(), "***")
                .replace(datasourceUrl, "[database]");
        return sanitized.length() > 500 ? sanitized.substring(0, 500) : sanitized;
    }

    public static void deleteQuietly(Path path) {
        if (path != null) {
            try {
                Files.deleteIfExists(path);
            } catch (IOException ignored) {
            }
        }
    }

    public interface CommandRunner {
        CommandResult run(List<String> command, Map<String, String> env);
    }

    public record CommandResult(boolean ok, String output) {
    }

    public record TargetDatabase(String host, int port, String database, String username, String password, String sslMode) {
    }

    public record BackupStatus(boolean available, boolean cloudMode, String database, String message) {
    }

    public record GeneratedBackup(Path filePath, String filename, long sizeBytes) {
    }

    public record ValidationResult(boolean valid, String message) {
    }

    public record RestoreResult(boolean ok, String message, String safetyBackupName) {
    }

    private static class ProcessCommandRunner implements CommandRunner {
        @Override
        public CommandResult run(List<String> command, Map<String, String> env) {
            ProcessBuilder pb = new ProcessBuilder(command);
            pb.redirectErrorStream(true);
            pb.environment().putAll(env);
            try {
                Process process = pb.start();
                byte[] outputBytes;
                try (InputStream stream = process.getInputStream()) {
                    outputBytes = stream.readAllBytes();
                }
                boolean finished = process.waitFor(PROCESS_TIMEOUT_SECONDS, TimeUnit.SECONDS);
                if (!finished) {
                    process.destroyForcibly();
                    return new CommandResult(false, "Database utility timed out.");
                }
                String output = new String(outputBytes, StandardCharsets.UTF_8).trim();
                return new CommandResult(process.exitValue() == 0, output);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return new CommandResult(false, "Database operation was interrupted.");
            } catch (IOException ex) {
                return new CommandResult(false, ex.getMessage() != null ? ex.getMessage() : "Unable to execute database utility.");
            }
        }
    }
}
