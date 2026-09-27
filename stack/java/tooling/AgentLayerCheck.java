/*
 * AgentLayerCheck.java -- the single source of the agent-layer build-time sanity check
 * (stack/java/agent-layer.md, "Build-time sanity check"; agent-core Task #657, parent Issue
 * #656, replacing the earlier Groovy validator embedded in this repository's own root pom.xml).
 * Vendored like any other stack/java/ file; a producer library's own pom.xml runs THIS file,
 * unmodified, via JEP 330 single-file source-launch
 * (`java AgentLayerCheck.java <layer-dir> [--marker-only]`) -- no compile step, no third-party
 * dependency, runs on any JDK 11+. The sibling consumer-side Task #658 makes
 * agent-layers-sync.sh call this SAME file, in --marker-only mode, so the marker/role-table
 * detection lives in exactly one place instead of twice (a Groovy validator on the producer
 * side, a hand-ported bash re-implementation of it on the consumer side) -- #656's "Decision"
 * point 3.
 *
 * Usage:
 *   java AgentLayerCheck.java <layer-dir>
 *       Full validation: <layer-dir> exists and is a directory; <layer-dir>/index.md exists;
 *       its role table (the "| role | file | when |" shape) names at least one file; every
 *       named file is actually present under <layer-dir>; and the optional compatibility
 *       marker, if present, is singular, exactly "<!-- agent-core-min-version: vX.Y.Z -->", and
 *       positioned before the role table's own header row (stack/java/agent-layer.md,
 *       "Compatibility marker"). On success: one "OK: ..." line to stdout, exit 0. On any
 *       failure: exactly one "ERROR: ..." line to stderr naming what is wrong, exit 1 --
 *       nothing else is printed either way.
 *
 *   java AgentLayerCheck.java <layer-dir> --marker-only
 *       Reports ONLY the compatibility marker, machine-readably, on stdout -- for a caller (the
 *       consumer-side sync script) that already trusts the layer's own file completeness
 *       (enforced by THIS check, in full mode, at the producer's own publish time) and only
 *       needs the marker's value to compare against its own agent-core pin, without re-parsing
 *       index.md itself. Skips the directory/file-completeness checks above; still validates the
 *       marker itself exactly as full mode does. Prints exactly one of:
 *         MARKER_ABSENT              on stdout, exit 0 -- no marker anywhere in index.md, or
 *                                     <layer-dir>/index.md (or <layer-dir> itself) does not
 *                                     exist (nothing to check either way).
 *         MARKER_VERSION=<X.Y.Z>     on stdout, exit 0 -- exactly one well-formed marker; the
 *                                     version is printed WITHOUT the leading 'v'.
 *       A malformed, duplicated, or misplaced marker is still an error here: exactly one
 *       "ERROR: ..." line to stderr, exit 1, nothing on stdout.
 *
 * Exit: 0 on success, 1 on any validation failure or bad usage (a usage error prints
 * "Usage: ..." to stderr instead of an "ERROR: ..." line).
 */
public final class AgentLayerCheck {

    private static final java.util.regex.Pattern MARKER_PATTERN =
            java.util.regex.Pattern.compile("^<!-- agent-core-min-version: v(\\d+\\.\\d+\\.\\d+) -->$");

    private AgentLayerCheck() {
    }

    public static void main(String[] args) {
        if (args.length < 1 || args.length > 2) {
            usageError();
        }
        boolean markerOnly = false;
        if (args.length == 2) {
            if (!"--marker-only".equals(args[1])) {
                usageError();
            }
            markerOnly = true;
        }
        java.io.File layerDir = new java.io.File(args[0]);
        if (markerOnly) {
            runMarkerOnly(layerDir);
        } else {
            runFullCheck(layerDir);
        }
    }

    private static void usageError() {
        System.err.println("Usage: java AgentLayerCheck.java <layer-dir> [--marker-only]");
        System.exit(1);
    }

    private static void runFullCheck(java.io.File layerDir) {
        if (!layerDir.isDirectory()) {
            throw fail("agent-layer packaging: " + layerDir.getPath() + " does not exist or is not a directory");
        }
        java.io.File indexFile = new java.io.File(layerDir, "index.md");
        if (!indexFile.isFile()) {
            throw fail("agent-layer packaging: " + indexFile.getPath() + " is missing");
        }

        ParseResult parsed = parse(indexFile);
        // Order mirrors the retired Groovy validator exactly (duplicate marker, then malformed
        // marker, then marker position, then empty table, then missing files) -- never
        // re-ordered, so a layer that failed the old check fails this one on the SAME grounds.
        checkMarker(parsed);

        if (parsed.referencedFiles.isEmpty()) {
            throw fail("agent-layer packaging: " + indexFile.getPath() + " names no files in its role table");
        }

        java.util.List<String> missing = new java.util.ArrayList<>();
        for (String name : parsed.referencedFiles) {
            if (!new java.io.File(layerDir, name).isFile()) {
                missing.add(name);
            }
        }
        if (!missing.isEmpty()) {
            throw fail("agent-layer packaging: " + indexFile.getPath() + " names file(s) not present under "
                    + layerDir.getPath() + ": " + String.join(", ", missing));
        }

        System.out.println("OK: " + layerDir.getPath() + " is a valid agent-layer directory");
    }

    private static void runMarkerOnly(java.io.File layerDir) {
        java.io.File indexFile = new java.io.File(layerDir, "index.md");
        if (!layerDir.isDirectory() || !indexFile.isFile()) {
            // Mirrors the retired bash check_min_version's own "no index.md -> nothing to check"
            // rule (agent-layers.md point 5): absence is never itself an error in this mode.
            System.out.println("MARKER_ABSENT");
            return;
        }
        ParseResult parsed = parse(indexFile);
        String version = checkMarker(parsed);
        if (version == null) {
            System.out.println("MARKER_ABSENT");
        } else {
            System.out.println("MARKER_VERSION=" + version);
        }
    }

    /**
     * Validates the marker collected by {@link #parse} and returns its version (WITHOUT the
     * leading 'v'), or {@code null} when no marker line was found at all. Never returns on a
     * duplicate, malformed, or misplaced marker -- {@link #fail} prints the one ERROR line and
     * terminates the process first.
     */
    private static String checkMarker(ParseResult parsed) {
        if (parsed.markerLines.isEmpty()) {
            return null;
        }
        if (parsed.markerLines.size() > 1) {
            throw fail("agent-layer packaging: index.md declares the agent-core-min-version marker "
                    + parsed.markerLines.size() + " times; at most one is allowed");
        }
        String markerLine = parsed.markerLines.get(0);
        java.util.regex.Matcher matcher = MARKER_PATTERN.matcher(markerLine);
        if (!matcher.matches()) {
            throw fail("agent-layer packaging: index.md declares a malformed agent-core-min-version marker ("
                    + markerLine + "); expected exactly <!-- agent-core-min-version: vX.Y.Z -->");
        }
        if (parsed.markerAfterTableStarted) {
            throw fail("agent-layer packaging: the agent-core-min-version marker must appear before the role "
                    + "table header row, not after");
        }
        return matcher.group(1);
    }

    /**
     * One pass over index.md, collecting exactly what the retired Groovy validator collected in
     * its own single {@code eachLine} pass (see that script's own former comment, carried over
     * here in spirit): every occurrence of a marker-shaped line, whether the role table has
     * already started by the time each marker line is seen, and every "file" column of the role
     * table itself (skipping the header row and the "---" separator row). A trimmed line counts
     * as a marker ATTEMPT only when it STARTS WITH the literal "<!-- agent-core-min-version:"
     * prefix -- never a substring match anywhere in the line, so ordinary prose that merely
     * mentions the term is silently ignored. The role table's own boundary is the FIRST trimmed
     * line that both starts with "|" and ends with "|" -- a generic shape, never a literal match
     * against the canonical "| role | file | when |" header text, so a differently-spaced header
     * still marks the boundary.
     */
    private static ParseResult parse(java.io.File indexFile) {
        ParseResult result = new ParseResult();
        boolean tableStarted = false;
        try (java.io.BufferedReader reader = new java.io.BufferedReader(new java.io.InputStreamReader(
                new java.io.FileInputStream(indexFile), java.nio.charset.StandardCharsets.UTF_8))) {
            String rawLine;
            while ((rawLine = reader.readLine()) != null) {
                String trimmed = rawLine.strip();
                if (trimmed.startsWith("<!-- agent-core-min-version:")) {
                    result.markerLines.add(trimmed);
                    if (tableStarted) {
                        result.markerAfterTableStarted = true;
                    }
                } else if (trimmed.length() >= 2 && trimmed.startsWith("|") && trimmed.endsWith("|")) {
                    tableStarted = true;
                    String inner = trimmed.substring(1, trimmed.length() - 1);
                    String[] cells = inner.split("\\|");
                    if (cells.length >= 2) {
                        String fileCell = cells[1].strip();
                        if (!fileCell.isEmpty() && !fileCell.equals("file") && !fileCell.matches("-+")) {
                            result.referencedFiles.add(fileCell);
                        }
                    }
                }
            }
        } catch (java.io.IOException e) {
            throw fail("agent-layer packaging: failed to read " + indexFile.getPath() + ": " + e.getMessage());
        }
        return result;
    }

    /**
     * Prints one "ERROR: ..." line to stderr and terminates the process with exit code 1 --
     * {@link System#exit} never returns in practice, but every call site still writes
     * {@code throw fail(...)} so the compiler's own flow analysis (which does not know that
     * about {@code System.exit}) accepts a caller that must otherwise return a value on every
     * path. The thrown exception is never actually reached at runtime.
     */
    private static RuntimeException fail(String message) {
        System.err.println("ERROR: " + message);
        System.exit(1);
        throw new AssertionError("unreachable: System.exit does not return");
    }

    private static final class ParseResult {
        final java.util.List<String> markerLines = new java.util.ArrayList<>();
        final java.util.LinkedHashSet<String> referencedFiles = new java.util.LinkedHashSet<>();
        boolean markerAfterTableStarted = false;
    }
}
