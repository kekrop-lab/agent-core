# Report Host — an Instance Prerequisite

A GitLab instance that wants shared, browsable report hosting (Qodana's SARIF/HTML output, an
end-to-end test run's traces/video, an operational dashboard's static build, and whatever else follows
`core/publish-layout.md`) needs a host that serves the shared volume back over HTTP. That host is
**machine state, exactly like the runner's own `config.toml`** — a one-time act against this instance's
own Docker host, never something a `bootstrap.sh` run can reach into and change on your behalf. It is a
**prerequisite of the GitLab instance**, stood up once, the same way the instance and its runner
themselves are — never vendored into any project repository. Every project on that instance then
publishes into it with zero further setup: a single group-level `REPORTS_ROOT` CI/CD variable.

## The contract, before any implementation

What a producer job actually needs, stated independently of how you satisfy it: **a container (or any
other process) serving the shared volume over HTTP, with a directory listing, reachable at a known
URL.** That is the whole of it. `core/publish-layout.md` owns everything about the producer side — the
path shape, the tier switch, the retention semantics — and has no opinion on how the serving side is
implemented. If this instance already runs its own static file host that satisfies the sentence above,
it already satisfies this document and needs none of what follows; the compose block below is one way
to stand one up, not the definition of what "satisfies it" means. **You can verify the contract with
the probes in the section immediately below** — testing that directory listing and no surprises are in
place takes under a minute.

**Out of scope, on purpose.** Publishing a prebuilt image instead of the compose block below is the
nicer shape, and is the deliberate next step — but this instance's container registry is not configured
today, and standing one up would add its own prerequisite. The contract above is written so that
swapping the compose block for an image later changes this document, not any producer's job.

## Verifying an existing host

If a host already exists on this instance, test whether it satisfies the contract before proceeding
with the sections below. A host that fails any of these does **not** satisfy the contract, however well
its deep links work — that is exactly the state that can go unnoticed.

1. Root path serves directory listing without redirect:
   ```sh
   curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://<host>:<port>/
   ```
   Expected: `200` with an empty redirect URL. A `302` means a single-tenant shortcut is in the way.

2. Directory listing is actually shown:
   ```sh
   curl -s http://<host>:<port>/ | head
   ```
   Expected: lines showing `Index of /` autoindex listing. If it shows "Welcome to nginx!" instead,
   the volume root holds an auto-populated `index.html` (see "Migrating a host stood up before this document" below).

3. Mount target is correct:
   ```sh
   docker inspect <container> --format '{{range .Mounts}}{{.Destination}}{{end}}'
   ```
   Expected: `/srv/reports`, not `/usr/share/nginx/html`. The latter triggers Docker's auto-populate
   of the image's own files into the volume.

4. Volume root contains only tenant data:
   ```sh
   docker run --rm -v <volume>:/r alpine ls -1 /r
   ```
   Expected: only tenant directories (e.g. `qodana/`, `e2e-tests/`). No `index.html`, no `50x.html`,
   no image-shipped files.

## Compose block — self-contained

The nginx configuration is written by the container's own `command:`, inline — there is nothing else to
copy next to this block. Merge the `services:`/`volumes:` entries below into whatever compose file
already runs this instance's GitLab and runner. Every `<ANGLE-BRACKET>` value — the published port, the
service/container name, the volume name — is this instance's own choice, never a value pinned here; pick
concrete values once and reuse them consistently across this block, the runner-mount edit below, and
every consuming project's `REPORTS_ROOT` CI/CD variable.

```yaml
services:
  <REPORTS_HOST_SERVICE>: # e.g. "reports-host" — name it after the shape, never after whichever producer needed it first
    image: nginx:1.27-alpine
    container_name: <REPORTS_HOST_SERVICE>
    restart: unless-stopped
    ports:
      # Bind to localhost only unless you deliberately want this reachable off-box — this is a plain
      # static file server: no TLS, no authentication, put it behind whatever this instance already uses
      # for that if it needs to be reachable beyond localhost.
      - "127.0.0.1:<REPORTS_HOST_PORT>:80"
    volumes:
      # Mounted at /srv/reports, deliberately NOT at /usr/share/nginx/html: Docker auto-populates a
      # brand-new named volume from whatever content the image already has at the mount target, and the
      # nginx image ships its own index.html at /usr/share/nginx/html. Mounting there would make a
      # genuinely fresh host serve nginx's stock welcome page instead of the directory listing below —
      # a plausible page, not an error, so it would go unnoticed. /srv/reports has nothing in the image,
      # so an empty volume mounted there stays empty. `nocopy: true` is belt-and-braces on top of that,
      # not the fix itself: it blocks the auto-populate step outright, but the path choice above is what
      # makes this correct even on an engine/compose version where `nocopy` is not honoured.
      - type: volume
        source: <REPORTS_VOLUME>
        target: /srv/reports
        read_only: true
        volume:
          nocopy: true
    command:
      - /bin/sh
      - -c
      - |
        cat > /etc/nginx/conf.d/default.conf <<'NGINX_CONF'
        server {
            listen 80;
            server_name _;
            root /srv/reports;
            # Relative Location header: nginx's default absolute_redirect reconstructs scheme://host
            # from the internal `listen 80` above, which is not the externally published port
            # (<REPORTS_HOST_PORT>). A relative redirect resolves against whatever host:port the
            # client actually requested instead.
            absolute_redirect off;
            # Directory listing for every tenant this host serves, with no further wiring per tenant.
            # Deliberately no redirect to any single tenant's own "latest" — a single-producer shortcut
            # stops making sense the moment a second tenant starts publishing.
            autoindex on;
            # No index.html exists at the volume root today (and, thanks to the /srv/reports mount
            # target above, none is auto-populated there either), so this changes nothing yet: "/" keeps
            # serving the directory listing above. The day a producer writes one there, it becomes the
            # front page automatically, with no redeploy and no edit to this file — the door stays open
            # for a generated portal without building one now.
            index index.html;
            location / {
                try_files $$uri $$uri/ =404;
            }
        }
        NGINX_CONF
        exec nginx -g 'daemon off;'

volumes:
  <REPORTS_VOLUME>:
    name: <REPORTS_VOLUME>
```

(`$$uri` — doubled — is Docker Compose's own escape for a literal `$`, needed only because this sits
inside a compose `command:` string; copy it verbatim.)

Bring the service up: `docker compose up -d <REPORTS_HOST_SERVICE>` (or your stack's own equivalent).

## The runner-side mount — documented, never shipped

The one piece that cannot ship as a file in any repository: GitLab Runner's own `config.toml` — a file
that lives inside a running container's persistent config, not under version control anywhere — must
carry the mount line connecting a CI job container to the named volume the compose block above declares.
Inside `[[runners]] > [runners.docker]`, add it to the existing `volumes` list (do not replace whatever
is already there — `/cache` and any other entry stay):

```toml
[[runners]]
  [runners.docker]
    volumes = [<... your existing entries ...>, "<REPORTS_VOLUME>:<REPORTS_MOUNT_POINT>"]
```

`<REPORTS_VOLUME>` is the same named volume the compose block declares. `<REPORTS_MOUNT_POINT>` is the
path a producer job's `REPORTS_ROOT` CI/CD variable must point at (`core/publish-layout.md`) — e.g.
`/reports`; nothing pins its spelling, it is this instance's own choice, made once here and then set as
`REPORTS_ROOT` in every consuming project's own CI/CD variables.

Reach `config.toml` with a shell into the running container:

```sh
docker exec -it <runner-container-name> vi /etc/gitlab-runner/config.toml
```

(On Windows, running this through Git-Bash/MSYS, prefix with `MSYS_NO_PATHCONV=1` — MSYS silently
rewrites a POSIX-looking in-container path into a Windows one before Docker ever sees it, and the
command then fails with a confusing "no such file" pointing at a path on your own machine.)

Restart the runner for the new `volumes` entry to take effect — an already-running job container was
started with the old list and does not pick up the change:

```sh
docker restart <runner-container-name>
```

**Why this matters.** `core/publish-layout.md`'s mandatory fail-stop requires every publishing producer
job to check that `REPORTS_ROOT` is actually mounted before writing, and fail loudly rather than report
success on a run that wrote nothing. That check catches this line's absence as a loud failure only
because the check lives in the producer job — the mount line itself lives nowhere a repository can
verify or even see it. Skip this step and every producer job whose `REPORTS_ROOT` resolves to an
unmounted directory writes into an ordinary, ephemeral job-container filesystem path instead: the job
reports success, and every byte vanishes the moment the container is torn down.

## Verify it

1. `docker ps` — `<REPORTS_HOST_SERVICE>` is `Up`.
2. `docker exec <runner-container-name> cat /etc/gitlab-runner/config.toml` (same `MSYS_NO_PATHCONV=1`
   caveat as above) — the `volumes` list under `[runners.docker]` carries
   `"<REPORTS_VOLUME>:<REPORTS_MOUNT_POINT>"`.
3. Set `REPORTS_ROOT=<REPORTS_MOUNT_POINT>` as a CI/CD variable on one project and trigger a producer job
   that publishes; confirm it succeeds rather than hitting the mandatory fail-stop above.
4. Browse `http://<REPORTS_HOST_ADDRESS>:<REPORTS_HOST_PORT>/` and confirm a directory listing appears,
   with that producer's `<tool>/` (or `<slot>/`) directory in it.

## Adding a second tenant

Nothing here changes: a second producer job sets the same `REPORTS_ROOT` on its own project, writes
under its own `<tool>/` (or `<slot>/`) name per `core/publish-layout.md`'s path shape, and shows up in
the same directory listing next to the first — no new container, no new volume, no new runner-mount
edit. This is the whole point of naming the service after the shape (above) instead of after whichever
producer happened to need this host first.

## Migrating a host stood up before this document

If a host already exists on this instance and fails any of the verification probes above, migrate it to
satisfy the contract. The changes are to the serving side only; producer jobs and runner configuration
stay unchanged.

1. **Mount target:** change the volume mount to `/srv/reports` and add `nocopy: true` to the compose
   block (see the compose example above for the syntax). The volume itself is unchanged; no data moves.

2. **Clear auto-populated files:** delete `index.html` and `50x.html` from the volume root. They are
   image-shipped placeholders, not actual data — they were put there by mounting at
   `/usr/share/nginx/html` instead of `/srv/reports`.
   ```sh
   docker run --rm -v <volume>:/r alpine rm -f /r/index.html /r/50x.html
   ```

3. **Remove single-tenant redirect:** if the nginx configuration (compose `command:` or a bind-mounted
   config file) redirects `/` to `/latest/` or any other fixed path, remove that redirect entirely.
   A redirect that worked as a shortcut when there was one producer becomes a blindfold the moment a
   second tenant publishes.

4. **Remove dead bind-mounted config file:** if the configuration was previously bind-mounted from a
   file next to the compose file, that file is now dead — the documented shape writes the config inline
   in the compose `command:`. Remove it to avoid confusion.

Bring the service up with the updated compose block:
```sh
docker compose up -d <REPORTS_HOST_SERVICE>
```

Verify the migration with the probes in "Verifying an existing host" above — all four must pass. The
runner-side mount and every consumer's `REPORTS_ROOT` CI/CD variable are untouched by this migration.

## Migrating an existing single-tenant container

If this instance already runs a plain static-file container named after its first tenant (a name like
`<tool>-reports`), that name actively misleads the moment a second tenant starts publishing to the same
host. Kept here in outline only, not as a step-by-step procedure: **the container rename is cheap**
(`docker rename <old-name> <REPORTS_HOST_SERVICE>`, plus updating the compose service name and
`container_name:` on the same pass, or the next `docker compose up -d` recreates it under the old name).
**The volume rename, if the volume carries the old tenant's name too, is not cheap** — Docker has no
in-place volume rename, so it means create the new volume, copy every byte across, repoint the runner's
`config.toml` mount at the new name and restart the runner, and only then remove the old volume, never
before the new mount is confirmed live (Verify it, above) — removing it earlier destroys the
last-successful-output floor `core/publish-layout.md`'s retention semantics guarantee. Budget the copy
proportionally to what the old volume already holds.

This section applies to an instance where the container and/or volume themselves carry a single-tenant
name (e.g. `qodana-reports`). The previous section, "Migrating a host stood up before this document",
applies when the serving setup itself does not match this document's contract (wrong mount target,
auto-populated files, or redirect shortcuts). Both may apply: follow the order, serve at the correct
target `/srv/reports`, and ensure the root listing is clean before renaming the container/volume.

This is deliberately not spelled out step-by-step here, unlike the rest of this document: it is a
one-time migration for an instance that already made the single-tenant naming mistake, not part of
standing up a fresh host, and it has already been carried out — once — on the one instance that needed
it.
