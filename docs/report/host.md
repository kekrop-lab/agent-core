### REP-HOST-1 — The shared report host is an instance prerequisite, stood up once and never vendored
- **kind:** info

Shared, browsable report hosting (Qodana SARIF/HTML, end-to-end traces and video, dashboard builds, anything following `core/publish-layout.md`) needs a host that serves the shared volume over HTTP.
It is machine state, like the runner's `config.toml`: a one-time act against the instance's Docker host that a `bootstrap.sh` run cannot make.
Every project then publishes with one group-level `REPORTS_ROOT` CI/CD variable and no further setup.

### REP-HOST-2 — The host's contract is HTTP serving of the shared volume with a directory listing at a known URL
- **kind:** info
- **assets:** docs/assets/report-host/compose.yml

`core/publish-layout.md` owns the producer side (path shape, tier switch, retention) and has no opinion on the serving implementation.
An instance that already runs a static file host satisfying the sentence needs nothing else; the compose block (asset `compose.yml`, verbatim from the former document, with `<ANGLE-BRACKET>` placeholders) is one way to stand one up, not the definition.
Publishing a prebuilt image instead is deferred because the instance has no container registry; swapping later changes this document, not any producer job.

### REP-HOST-3 — Four probes show whether an existing host satisfies the contract
- **kind:** info
- **assets:** docs/assets/report-host/commands.sh

1. `curl` the root with `%{http_code} %{redirect_url}`: expect `200` and an empty redirect (a `302` is a single-tenant shortcut).
2. `curl` the root body: expect an `Index of /` autoindex, not "Welcome to nginx!".
3. `docker inspect` the mounts: expect destination `/srv/reports`, not `/usr/share/nginx/html`.
4. List the volume root in a throwaway container: expect only tenant directories, no `index.html`, `50x.html` or image-shipped files.
A host failing any probe does not satisfy the contract, however well deep links work.

### REP-HOST-4 — The volume is mounted at /srv/reports, read-only and with nocopy, never at the nginx web root
- **kind:** info
- **assets:** docs/assets/report-host/compose.yml

Docker populates a new named volume from the image's content at the mount target, and the nginx image ships `index.html` at `/usr/share/nginx/html`, so mounting there serves a plausible stock welcome page instead of the listing.
`/srv/reports` holds nothing in the image, so an empty volume stays empty; `nocopy: true` and `read_only: true` are belt-and-braces on top of the path choice.
The port binds to `127.0.0.1` unless off-box access is deliberate: it is a plain static server with no TLS and no authentication.

### REP-HOST-5 — The nginx configuration is written inline by the container's own command
- **kind:** info
- **assets:** docs/assets/report-host/compose.yml

Nothing needs copying next to the compose block: `listen 80`, `root /srv/reports`, `autoindex on`, `index index.html`, `try_files $$uri $$uri/ =404` (`$$` is Compose's escape for a literal `$`).
`absolute_redirect off` makes redirects relative, because nginx would otherwise rebuild scheme and host from the internal `listen 80` instead of the published port.
There is no redirect to any tenant's "latest", since a single-producer shortcut fails when a second tenant publishes.
A producer-written root `index.html` becomes the front page with no redeploy.
The service name, port and volume name are the instance's own choices, named after the shape and not after a first producer.

### REP-HOST-6 — The runner's config.toml must carry the volume mount, and no repository can ship that line
- **kind:** info
- **assets:** docs/assets/report-host/commands.sh

In `[[runners]]` > `[runners.docker]`, append `"<REPORTS_VOLUME>:<REPORTS_MOUNT_POINT>"` to the existing `volumes` list, keeping `/cache` and other entries, then restart the runner; a running job container keeps the old list.
`<REPORTS_MOUNT_POINT>` is the path every consuming project's `REPORTS_ROOT` points at, chosen once by the instance.
Under Git-Bash on Windows prefix `docker exec` with `MSYS_NO_PATHCONV=1`, or MSYS rewrites the in-container path.

### REP-HOST-7 — A missing runner mount loses every published byte while the job reports success
- **kind:** info

The mandatory fail-stop of `core/publish-layout.md` has each producer job check that `REPORTS_ROOT` is mounted before writing, and that check is what turns the absence into a loud failure, because the mount line lives where no repository can see it.
Without the mount a job writes to an ephemeral container path, reports success, and the bytes vanish when the container is torn down.

### REP-HOST-8 — A host is verified by container state, runner config, a real publish and the listing
- **kind:** info
- **assets:** docs/assets/report-host/commands.sh

Check that the service is `Up`, that the runner's `volumes` list carries the mount entry, that a producer job with `REPORTS_ROOT=<REPORTS_MOUNT_POINT>` set on one project succeeds instead of hitting the fail-stop, and that the host root shows a directory listing containing that producer's `<tool>/` or `<slot>/` directory.

### REP-HOST-9 — A second tenant needs no change to the host
- **kind:** info

A second producer sets the same `REPORTS_ROOT`, writes under its own `<tool>/` or `<slot>/` name, and appears in the same listing.
No new container, volume or runner-mount edit is needed, which is why the service is named after the shape.

### REP-HOST-10 — A host that fails the probes is migrated on the serving side only
- **kind:** info
- **assets:** docs/assets/report-host/commands.sh, docs/assets/report-host/compose.yml

Remount at `/srv/reports` with `nocopy: true` (the volume and its data are unchanged); delete the image-shipped `index.html` and `50x.html` from the volume root; remove any redirect of `/` to `/latest/` or another fixed path; delete a dead bind-mounted config file, since the config is now inline.
Then recreate the service and pass all four probes.
Producer jobs, the runner mount and every `REPORTS_ROOT` variable stay untouched.

### REP-HOST-11 — Renaming a single-tenant container is cheap, renaming its volume is not
- **kind:** info
- **depends:** REP-HOST-10
- **assets:** docs/assets/report-host/commands.sh

A container named after its first tenant misleads once a second tenant publishes: `docker rename` plus the compose service name and `container_name:` in the same pass, or the next `compose up` recreates the old name.
Docker has no in-place volume rename: create the new volume, copy every byte, repoint the runner mount, restart the runner, and remove the old volume only after the new mount is confirmed live, since removing it earlier destroys the last-successful-output floor of the publish-layout retention.
Fix the serving shape (REP-HOST-10) first.
It was done once, on the one instance that needed it, and is deliberately not a step-by-step procedure.
