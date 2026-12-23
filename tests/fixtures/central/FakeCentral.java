// A loopback stand-in for the Maven Central portal and repository, for tests/central-publish.test.sh.
// Usage: java FakeCentral.java <dir>. Writes its port to <dir>/port. Every request re-reads <dir>/scenario
// (key=value lines) and appends one line "METHOD path?query auth=<header>" to <dir>/requests. The last uploaded
// multipart body goes to <dir>/upload. Scenario keys: repo, published, upload, publish, delete (HTTP codes, or
// true/false for published), status and after (comma lists of deploymentState, one per call, the last repeats;
// "after" is used once the publish request was made). Until the upload, "before" (default: status) and "statuscode"
// (the HTTP status of the status call) answer: they are what a retry asks about an earlier deployment. An emptied
// <dir>/requests starts a new run.

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.StringReader;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.util.Properties;

public final class FakeCentral {

    private static Path dir;
    private static int statusCalls;
    private static boolean published;
    private static boolean uploaded;

    public static void main(String[] args) throws IOException {
        dir = Path.of(args[0]);
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", FakeCentral::handle);
        server.start();
        Files.writeString(dir.resolve("port.tmp"), Integer.toString(server.getAddress().getPort()));
        Files.move(dir.resolve("port.tmp"), dir.resolve("port"), StandardCopyOption.ATOMIC_MOVE);
    }

    private static synchronized void handle(HttpExchange exchange) throws IOException {
        Properties scenario = new Properties();
        scenario.load(new StringReader(Files.readString(dir.resolve("scenario"))));
        String method = exchange.getRequestMethod();
        String path = exchange.getRequestURI().getPath();
        byte[] request = exchange.getRequestBody().readAllBytes();
        String query = exchange.getRequestURI().getQuery();
        String auth = exchange.getRequestHeaders().getFirst("Authorization");
        Path log = dir.resolve("requests");
        if (!Files.exists(log) || Files.size(log) == 0) {
            statusCalls = 0;
            published = false;
            uploaded = false;
        }
        Files.writeString(log, method + " " + path + (query == null ? "" : "?" + query) + " auth=" + auth + "\n",
                StandardOpenOption.CREATE, StandardOpenOption.APPEND);

        int code = 500;
        String body = "{\"error\":\"unexpected request\"}";
        if (path.endsWith(".pom")) {
            code = Integer.parseInt(scenario.getProperty("repo", "404"));
            body = "";
        } else if (path.equals("/api/v1/publisher/published")) {
            String answer = scenario.getProperty("published", "false");
            code = answer.matches("[0-9]+") ? Integer.parseInt(answer) : 200;
            body = "{\"published\":" + answer + "}";
        } else if (path.equals("/api/v1/publisher/upload")) {
            Files.write(dir.resolve("upload"), request);
            statusCalls = 0;
            published = false;
            uploaded = true;
            code = Integer.parseInt(scenario.getProperty("upload", "201"));
            // A real portal would not echo the header; this one does, to prove that the script blanks it.
            body = code == 201 ? "d1" : "{\"error\":\"refused " + auth + "\"}";
        } else if (path.equals("/api/v1/publisher/status")) {
            String list = published ? scenario.getProperty("after", "PUBLISHED") : scenario.getProperty("status", "VALIDATED");
            boolean earlier = !uploaded && !published;
            String[] states = (earlier ? scenario.getProperty("before", list) : list).split(",");
            String state = states[Math.min(statusCalls++, states.length - 1)];
            code = earlier ? Integer.parseInt(scenario.getProperty("statuscode", "200")) : 200;
            body = "{\"deploymentId\":\"d1\",\"deploymentState\":\"" + state + "\",\"errors\":{\"pom\":[\"reason-from-portal\"]}}";
        } else if (path.equals("/api/v1/publisher/deployment/d1")) {
            boolean post = method.equals("POST");
            code = Integer.parseInt(scenario.getProperty(post ? "publish" : "delete", "204"));
            if (post && code == 204) {
                published = true;
                statusCalls = 0;
            }
            body = code == 204 ? "" : "{\"error\":\"refused\"}";
        }
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(code, code == 204 || bytes.length == 0 ? -1 : bytes.length);
        if (code != 204 && bytes.length > 0) {
            exchange.getResponseBody().write(bytes);
        }
        exchange.close();
    }
}
