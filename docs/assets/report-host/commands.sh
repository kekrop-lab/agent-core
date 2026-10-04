# Commands of the report-host runbook, verbatim from the former report-host document (see REP-HOST-1..11).
# Placeholders in angle brackets are the instance's own choices. Not meant to run as one script.

# --- Verification probes (REP-HOST-3) ---
# 1. Root path serves directory listing without redirect. Expected: 200 with an empty redirect URL (a 302 means a single-tenant shortcut).
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://<host>:<port>/
# 2. Directory listing is actually shown. Expected: "Index of /" autoindex lines, not "Welcome to nginx!".
curl -s http://<host>:<port>/ | head
# 3. Mount target. Expected: /srv/reports, not /usr/share/nginx/html.
docker inspect <container> --format '{{range .Mounts}}{{.Destination}}{{end}}'
# 4. Volume root contains only tenant data. Expected: only tenant directories (e.g. qodana/, e2e-tests/); no index.html, no 50x.html.
docker run --rm -v <volume>:/r alpine ls -1 /r

# --- Bring the service up (compose.yml merged into the instance's compose file) ---
docker compose up -d <REPORTS_HOST_SERVICE>

# --- Runner-side mount (REP-HOST-6) ---
# In [[runners]] > [runners.docker] of config.toml, add to the existing volumes list:
#   volumes = [<... your existing entries ...>, "<REPORTS_VOLUME>:<REPORTS_MOUNT_POINT>"]
docker exec -it <runner-container-name> vi /etc/gitlab-runner/config.toml
# On Windows under Git-Bash/MSYS, prefix the docker exec commands with MSYS_NO_PATHCONV=1.
# Restart the runner so the new volumes entry takes effect:
docker restart <runner-container-name>

# --- Verify the setup (REP-HOST-8) ---
docker ps
docker exec <runner-container-name> cat /etc/gitlab-runner/config.toml

# --- Migrating a host that fails the probes (REP-HOST-10) ---
# Delete the image-shipped placeholders from the volume root:
docker run --rm -v <volume>:/r alpine rm -f /r/index.html /r/50x.html
# After remounting at /srv/reports with nocopy: true, redirect removal and dead-config removal, bring the service up:
docker compose up -d <REPORTS_HOST_SERVICE>

# --- Renaming a single-tenant container (REP-HOST-11) ---
docker rename <old-name> <REPORTS_HOST_SERVICE>
