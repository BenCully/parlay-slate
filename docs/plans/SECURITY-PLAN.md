# Security plan

Reviewed `origin/main` at `cb837aa` from the worktree `parlay-slate-security` on branch `security/hardening`. The other checkout, `parlay-slate` on `bugfixs/12-02-26`, was not modified. Live EC2, the security group, Cognito pool settings, and `/usr/local/bin/parlay-deploy` were not read. Items that depend on them are marked unverified.

This is a single-operator app. The dangerous case is the Docker image: it listens on `0.0.0.0:8787`, and authentication turns itself off when Cognito is unset or only partly set. A stolen session, or a host with no Cognito, can spend TypeSafe credits, launch Chromium, and read every saved slate. There is one shared data directory. A signed-in account is an admin.

## Already in good shape

Leave these alone except where a later item extends them.

- Mutation requests need a same-site `Origin`, `Content-Type: application/json`, and an `X-CSRF-Token` that matches the `httpOnly` `ps_session` cookie (`server/app.ts`).
- Run ids, slip ids, and snapshot reads are pattern-checked or passed through `contained()` with a realpath and symlink check (`server/catalog.ts`, `server/jobs.ts`, `intelligence/store.ts`).
- Share fetches are HTTPS, port 443, no userinfo, host-allowlisted, redirect manual, 5 hops, 2 MB after buffering (`intelligence/url-guard.ts`). Playwright aborts requests whose host is not allowlisted and blocks downloads and service workers (`intelligence/browser-resolver.ts`).
- BetMGM's curl URL goes in on stdin with `-K -`, rejects a non-https URL, and does not pass `-L` (`odds/betmgm.ts`).
- Book and model errors are scrubbed for `TYPESAFE_API_KEY`, `AUTOJEV_API_KEY`, `AUTOJEV_URL`, `ODDS_API_KEY`, `apiKey=`, and `Bearer` (`scripts/scrub.ts`). The API error handler does not return stack traces.
- `.dockerignore` excludes `.env`, `.env.*`, caches, and `runs/`. Deploy uses GitHub OIDC to `parlay-slate-deploy` and does not pass image build-args. `pull_request_target` only labels and does not check out the pull request. Gitleaks runs on pull requests.
- The browser keeps the CSRF token in memory. `localStorage` holds display preferences only. React text rendering is used for slip and comment strings.

## 1. Fail closed when the server is reachable

`cognitoFromEnv()` returns `null` both when every Cognito variable is empty and when any one of them is empty (`server/auth.ts`). `registerAuth` runs only when that value is non-null. `Dockerfile` sets `HOST=0.0.0.0`. An instance that lost `COGNITO_CLIENT_SECRET`, or never received it, serves the API with no login.

Do this:

- Refuse to listen when `HOST` is not a loopback address, or when `PARLAY_PUBLIC_HOST` is set, unless all four Cognito values are present and valid. Print the missing names and exit. Do not treat a partial config as local mode.
- Validate `COGNITO_DOMAIN` with `new URL`. Require `https`, no username or password, no port other than 443, and a hostname that is exactly one tenant under `amazoncognito.com`.
- Validate `COGNITO_REDIRECT_URI` the same way. Require host `PARLAY_PUBLIC_HOST` and path `/auth/callback`.
- Keep local `npm run dev:web` and `npm run web` on `127.0.0.1` with Cognito unset. That path stays open on purpose.
- Add a test that a public host plus a missing Cognito field refuses to boot, and that `https://auth.example.test` is rejected as a domain. The current public-host test uses `auth.example.test` and would need a test-only override.

Unverified, check on the instance before calling the deployed app safe:

- The security group and any proxy expose 443 only. Port 8787 is not open to the internet.
- `parlay-deploy` does not run the container privileged, does not mount the Docker socket, and does not print the env file.
- The Cognito app client is a confidential client, self-registration is off, and only this operator's email can be created.

## 2. Make a session mean one person, for a while

Today any user in the pool who finishes login gets a process-lifetime session and the same files as everyone else. The id token is decoded and checked for `aud` and `email` only. The signature, issuer, expiry, and `token_use` are not checked. The test in `test/api/public-host.test.ts` accepts a forged `h.<payload>.s` because the token endpoint is mocked. In production the token comes from Cognito's token endpoint, so this is defense in depth on top of TLS, not an open token forge. It still becomes a real hole if `COGNITO_DOMAIN` is wrong.

Do this:

- Verify the id token with Cognito's JWKS (`iss`, `aud`, `exp`, `token_use=id`). Refuse a token with no email.
- Allowlist the email. One address, from `PARLAY_ACCOUNT_EMAIL`, compared in a case-insensitive way. Anyone else gets the same "sign-in was rejected" response.
- Store sessions with `createdAt` and an absolute max age (8 hours is enough for a slate). Reject expired entries in the auth hook. Cap the map (for example 20). Logout already deletes the id.
- Set the session cookie `Max-Age` to that same lifetime. Use the `__Host-ps_session` name when `secure` is true (requires `Path=/`, `Secure`, and no `Domain`).
- Compare the CSRF token with `crypto.timingSafeEqual`.
- Add PKCE (`S256`) and a `nonce` on the authorize request. Check `nonce` in the id token.
- Call the token endpoint with `redirect: 'manual'` (or `'error'`). A 3xx is a failure. Do not follow it with the client secret.
- On logout, keep deleting the server session. Change `/auth/logout` so a cross-site GET cannot do it: require the CSRF header, or a `SameSite=Strict` cookie plus a POST from the Sign out control. A top-level GET from another site currently sends the `SameSite=Lax` cookie and logs the browser out.
- Do not put the id token, refresh token, or client secret in the session, the logs, or the slate files. Add `COGNITO_CLIENT_SECRET` and the BetMGM access id to `scrubText`.

There is still one data directory after this. That is acceptable while the allowlist has one email. Do not add a second person without splitting `runs/` by account.

## 3. Remove the ngrok host bypass on the public server

`isTunnelHost` accepts any subdomain of `ngrok-free.app`, `ngrok-free.dev`, `ngrok.app`, `ngrok.io`, and `ngrok.dev` (`server/app.ts`). `onRequest` then allows that `Host` even when `PARLAY_PUBLIC_HOST` is `parlay.bencully.com`. Mutations also accept an `Origin` on those domains.

A browser will not send the `parlay.bencully.com` cookie to an ngrok page. A client that can reach the listening port can still pass the host check by sending `Host: anything.ngrok-free.app`. Combined with section 1, that is an unauthenticated API.

Do this:

- Allow an ngrok host only when `PARLAY_TUNNEL=1` and Cognito is off and the bind address is loopback. The public server accepts `PARLAY_PUBLIC_HOST` and loopback only.
- Keep `trustProxy: false` unless a local proxy is introduced. If one is, set `trustProxy` to that proxy's address, not `true`.
- Send `Strict-Transport-Security` when `secureCookie` is true. Send `Content-Security-Policy: frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, and `Permissions-Policy` that disables camera, microphone, and geolocation. `X-Content-Type-Options: nosniff` is already set. Framing matters because a framed page's own script can read the CSRF token from bootstrap and submit Start analysis.

## 4. Stop one session from exhausting the box or the model bill

Slate runs are serialized by `JobSupervisor`. Slip resolve and analyze are not. They run inside the request, and the mutation limit is 30 per session per minute (`server/app.ts`). Each resolve can launch Chromium for 12 seconds (`intelligence/browser-resolver.ts`). Each analyze calls TypeSafe or Autojev.

Do this:

- One Playwright launch at a time, with a short queue. Reject past that instead of starting another browser.
- A separate, smaller limit for `/parlay-intelligence/analyze` (a few model calls per hour is enough).
- A global in-flight cap on share fetches, independent of the session id.
- Bound the rate-limit map and the anonymous session map. Section 1 removes anonymous internet sessions. Localhost can still create a session per request today.
- Cap SSE clients per run (one is enough). On progress writes, stop when `reply.raw.write` returns false. The heartbeat already checks backpressure. Progress writes do not.
- Delete idempotency files older than `SUBMISSION_TTL_MS`. They currently accumulate under `runs/web/idempotency/`.
- Cap odds-cache, espn-cache, and slip JSON disk use, or at least refuse a new run when the data volume is over a chosen size.
- Stream share-response bodies and abort at 2 MB. `guardedRequest` buffers `arrayBuffer()` and checks the length afterward, so a compressed body is expanded first.

`PARLAY_ENGINE=fake` should be ignored unless the process is a test. A leftover env value on the host would silently stop real book and model calls.

## 5. Close the SSRF gaps around fetches the user can influence

The share allowlist is the right control. These are the holes around it.

- **DNS rebinding.** `assertPublicHost` resolves the name, then `fetch(url)` resolves it again (`intelligence/url-guard.ts`). Connect to the addresses that were checked, or re-check the address on the socket that was opened, and abort if it is private. Playwright does its own DNS. Block a request whose resolved address is private before `page.goto`, or keep Chromium off raw IPs and re-check in `page.route` is not enough because the route sees the hostname, not the address.
- **Private ranges the checker misses.** `isPrivateAddress` covers loopback, RFC 1918, link-local, and unique-local IPv6. It does not cover `100.64.0.0/10` (carrier-grade NAT, which is the Tailscale range this app's model server lives on), `192.0.0.0/24`, `198.18.0.0/15`, `224.0.0.0/4`, `240.0.0.0/4`, `255.255.255.255`, IPv6 multicast (`ff00::/8`), site-local `fec0::/10`, the unspecified address `::`, or NAT64 `64:ff9b::/96`. Add those. A share host that resolves into the tailnet must not be fetched. Autojev is reached only through `AUTOJEV_URL`.
- **Any subdomain of a book.** `bookFromHostname` allows every host under `draftkings.com`, `fanduel.com`, `betmgm.com`, and `hardrock.bet`. Playwright also allows `hardrocksportsbook.com`. Narrow this to the hosts the resolvers actually call, and keep that list next to the resolvers. A dangling subdomain of a book is an SSRF and a scripted browser.
- **BetMGM `cdsApiUrl`.** The config response is https-checked and then curled with the access id in the query (`odds/betmgm.ts`). Pin the host to the BetMGM CDS hosts already observed. Reject a URL whose host is not on that list before curl starts. Curl's 64 MB `maxBuffer` can be much smaller. The fixtures JSON does not need 64 MB.
- **Credentialed redirects.** `fetch` in `decisions/judge.ts`, `intelligence/judge.ts`, and `odds/http.ts` follows redirects. Autojev sends `Authorization: Bearer`. TypeSafe sends its key. Set `redirect: 'error'` on those clients. At startup, parse `AUTOJEV_URL` and reject a non-http(s) URL, a URL with userinfo, and a URL whose host is a public address. The tailnet host should be private or a Tailscale name. Do not log the URL.
- **FotMob.** `matchDetails?matchId=${id}` does not encode the id, and `fetch` follows redirects (`sports/soccer/fotmob.ts`). Encode the id, require it to be a number, and do not follow a redirect off `www.fotmob.com`.

Book clients whose URLs are string constants in the repo (FanDuel, DraftKings, Caesars, ESPN) are in better shape. ESPN cache writes are hash-named and limited to two ESPN hosts. Keep it that way. Do not add a caller that passes a user URL into `fetchJson`.

## 6. Shrink what the production image can do

`Dockerfile` installs curl and a full `npm ci`, including Vitest, Playwright, and tsx, then runs as root with `HOST=0.0.0.0`. Chromium is installed with its OS dependencies. `CMD` is the compiled server, so tsx is not needed at runtime.

Do this:

- `npm ci --omit=dev` for the runtime image. Install Playwright's browser in that image only if slip capture stays server-side. Prefer a second stage so the build tools are not in the final layers.
- Run as a non-root user. Do not add `--no-sandbox` to `chromium.launch`. Confirm the live process does not add it either. The repo launch does not.
- Keep the container read-only except for the data volume that holds `runs/`, `snapshots/`, `odds-cache/`, and `espn-cache/`. Drop `CAP_SYS_ADMIN` and do not pass `--privileged`.
- Leave `.dockerignore` excluding `.env`. Do not add secret build-args.
- Pin GitHub Actions to a commit SHA. Today `checkout`, `setup-node`, `configure-aws-credentials`, `labeler`, and `gitleaks-action` float on tags.
- Run gitleaks on push to `main` as well as on pull requests. A direct push does not open a pull request, so the current workflow does not scan it.
- Add `npm audit --omit=dev` to the check workflow, failing on high and critical. Re-run it when this plan is implemented and record the result. No audit was run for this review.
- Document `COGNITO_*`, `PARLAY_PUBLIC_HOST`, and `PARLAY_ACCOUNT_EMAIL` in `.env.example` with empty values. The example currently stops at the model keys, which hides the fail-open behavior.

## 7. Smaller items

These are real, and they are behind the items above.

- `scripts/view.ts` reads any path that ends in `.json` via `resolve(name)`. That is the operator's CLI. Do not reuse `slateFile` in the HTTP server.
- Worker and curl children inherit the full environment (`server/jobs.ts`). Pass the keys the child needs, not a copy of every variable, once the call sites are explicit enough to list them.
- Slip text is untrusted model input. The 4000 character cap is good. Keep model output behind the existing response schemas. Do not give the model a tool, a URL to fetch, or a path to write.
- Fastify's default request logging must not include the body, the cookie, or the `Authorization` header. Confirm the live process does not enable debug request logging.
- `jsonFiles` skips dotfiles and does not follow directory symlinks. Keep that. The symlink check in `contained` is stat-then-read. A local writer can race it. The HTTP API does not take a caller-chosen path, so this is not an internet bug. Re-open the file with `O_NOFOLLOW` if a path ever becomes user input.
- Dependency `allowScripts` permits esbuild and koffi. Keep new packages off that list unless they need a native install script.
- The repo is a personal private app. Do not put `TYPESAFE_API_KEY`, `AUTOJEV_*`, or Cognito secrets into `check.yml`. Fork pull requests run that workflow's tests.

## Suggested order

1. Fail closed on a non-loopback bind, and narrow the host allowlist. This is the internet-facing gate.
2. Verify the id token, allowlist the email, and expire the session.
3. Cap Playwright and model calls.
4. Pin share-fetch addresses and the BetMGM host. Extend the private-address list, including `100.64.0.0/10`.
5. Non-root image, production-only dependencies, action SHAs, gitleaks on `main`.
6. Headers, logout CSRF, PKCE, scrub list, cache disk caps.

Do not lower the 0.60 or 0.80 gates while doing this. Do not log a key, a Cognito secret, a BetMGM access id, or `AUTOJEV_URL`.

## Progress

Landed on `security/hardening`. The other checkout was not modified. Live EC2, the security group, Cognito pool settings, and `/usr/local/bin/parlay-deploy` were still not read.

1. Done. `assertExposure` runs before `listen`. A non-loopback `HOST`, or any `PARLAY_PUBLIC_HOST`, exits and prints the missing names unless all four Cognito values and `PARLAY_ACCOUNT_EMAIL` are set. A partial Cognito setup exits on loopback too. `COGNITO_DOMAIN` must be `https://<tenant>.auth.<region>.amazoncognito.com`, with no userinfo and no port other than 443. `COGNITO_REDIRECT_URI` must be `https://<PARLAY_PUBLIC_HOST>/auth/callback`. Local `npm run dev:web` and `npm run web` stay on `127.0.0.1` with Cognito unset. The public-host tests keep `auth.example.test` by setting `PARLAY_COGNITO_TEST_DOMAIN=1`. That flag is ignored unless Node's test runner set `NODE_TEST_CONTEXT`.

2. Done. The id token is verified with Cognito's JWKS (`iss`, `aud`, `exp`, `token_use=id`, `nonce`). A token with no email is refused. The email must match `PARLAY_ACCOUNT_EMAIL`, compared case-insensitively. Anyone else gets "Sign-in was rejected." Sessions store `createdAt`, last 8 hours, and the map caps at 20. The cookie `Max-Age` matches. A secure cookie is named `__Host-ps_session` with `Path=/`, `Secure`, and no `Domain`. CSRF uses `timingSafeEqual`. Login sends PKCE `S256` and a nonce. The token request uses `redirect: 'manual'`, and a 3xx is a failure. Logout is a POST that requires the CSRF header and a same-site origin. A GET does not delete the session. The session does not store the id token, refresh token, or client secret. `scrubText` also covers `COGNITO_CLIENT_SECRET`, `x-bwin-accessid`, and `client_secret`.

3. Done. An ngrok host is accepted only when `PARLAY_TUNNEL=1`, Cognito is off, and the listening address is loopback. `trustProxy` stays `false`. A secure cookie sends `Strict-Transport-Security`. Every response sends `Content-Security-Policy: frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, and a `Permissions-Policy` that disables camera, microphone, and geolocation.

4. Done. One Playwright browser runs at a time, with one request allowed to wait. A third capture is rejected. The slot is released when Playwright fails to load or the browser fails to close. `/parlay-intelligence/analyze` allows 6 calls an hour per session. Share fetches cap at 4 in flight. The mutation rate-limit map caps at 100, and anonymous sessions cap at 20. One SSE client is allowed per run. A progress write that returns false ends the stream. Idempotency files older than `SUBMISSION_TTL_MS` are deleted. A new run is refused when `odds-cache`, `espn-cache`, and slip JSON together pass 1 GiB. Share bodies are read from the socket and stopped at 2 MB. `PARLAY_ENGINE=fake` is ignored unless the process is a test. The e2e server sets `PARLAY_E2E=1` so its child can use the fake engine on loopback.

5. Done. A share request connects to the addresses that were checked, and aborts if the socket's address is private. `isPrivateAddress` now includes `100.64.0.0/10`, `192.0.0.0/24`, `198.18.0.0/15`, IPv4 multicast and reserved space, IPv6 multicast, site-local `fec0::/10`, `::`, and NAT64 `64:ff9b::/96`. The fetch allowlist is the exact hosts the resolvers call, kept in `shared/share-link.ts` and re-exported from `intelligence/resolvers/hosts.ts`, plus BetMGM's `www`, `promo`, and `sports` state sites. BetMGM curl accepts only `https://www.il.betmgm.com/cds-api...`, buffers at most 8 MB, and does not inherit the server environment. Autojev, the TypeSafe client, and `odds/http.ts` use `redirect: 'error'`. `AUTOJEV_URL` must be http(s), with no userinfo, and must be a real private address. That check is `isTailnetAddress`, not the share-fetch denylist. An IPv4-mapped address counts only when the embedded IPv4 is private, so `::ffff:808:808` (8.8.8.8) is rejected. NAT64 (`64:ff9b::/96`) and 6to4 are rejected even though share fetches treat NAT64 as non-public. A lookup that returns either address is rejected. `isPrivateAddress` treats `fe80::/10` as link-local and classifies `2002::/16` by the embedded IPv4. The URL is not logged. FotMob match ids have to be digits, and a redirect is not followed.

6. Done in the repo. The Dockerfile builds in one stage and runs from a second. The runtime image uses `npm ci --omit=dev`, copies Playwright so share capture still works, installs Chromium, and runs as user `parlay`. It does not add `--no-sandbox`. The image comment says to keep the container read-only except a volume at `/data`, and not to pass `--privileged` or `CAP_SYS_ADMIN`. The deploy job builds the arm64 image on `ubuntu-24.04-arm` and does not start a privileged emulator. The app container is still not privileged. GitHub Actions are pinned to commit SHAs. Gitleaks also runs on a push to `main`. The check workflow runs `npm audit --omit=dev --audit-level=high`. A local audit on 2026-12-03 found 0 vulnerabilities. `.env.example` documents `COGNITO_*`, `PARLAY_PUBLIC_HOST`, `PARLAY_ACCOUNT_EMAIL`, and `PARLAY_TUNNEL` with empty values.

7. The worker now receives the book and model variables it needs, not a copy of every environment variable. Fastify is constructed with `logger: false`, so request logs do not include the body, the cookie, or `Authorization`. `scripts/view.ts` was not reused by the HTTP server. Slip text is still untrusted and the model was not given a tool. `jsonFiles` and `allowScripts` were left as they were. No Cognito or model secret was added to `check.yml`.

Live-checked read-only on 2026-12-16 (AWS CLI profile `bensaws`, `us-east-1`; SSM `AWS-RunShellScript` read-only host commands; no secret, token, client-secret value, email value, or env-file content was read or printed). Resources: EC2 `i-0a548b80abda53720` (`parlay-bencully`, `t4g.small`), security group `sg-0f56738ba7d379a5c` (`parlay-bencully`), Cognito pool `us-east-1_SQXQ5CFaG` (`parlay-bencully`), client `4gtnmncn4t1jllfdrmf9i14n0j` (`parlay-web`).

- **Port 8787 verified loopback-only; "443 only" reworded.** SG `sg-0f56738ba7d379a5c` ingress is exactly `tcp/80` (`0.0.0.0/0`, "HTTP for the certificate challenge") and `tcp/443` (`0.0.0.0/0`, "HTTPS") — no 8787 rule and no 22 rule. Live host listeners: Caddy on `*:80`/`*:443`, `127.0.0.1:8787` docker-proxy. Live Caddyfile for `parlay.bencully.com` is `reverse_proxy 127.0.0.1:8787`; port 80 answers `308` to HTTPS with no app content. Container `PortBindings=map[8787/tcp:[{127.0.0.1 8787}]]`. So the internet-facing ports are 80 (redirect/challenge) and 443; 8787 is not open to the internet.
- **`parlay-deploy` verified live.** `docker inspect` of the `parlay` container: `Privileged=false`, `CapAdd=[]`, `Binds=[/var/lib/parlay:/data]`, `PortBindings` loopback 8787 as above, no `docker.sock` in binds or mounts. `/usr/local/bin/parlay-deploy` grep counts: `privileged=0 docker.sock=0 CAP_SYS_ADMIN=0 cap-add=0 printenv=0 set -x=0`; it runs `docker run -d … --env-file /etc/parlay/env -p 127.0.0.1:8787:8787 -v /var/lib/parlay:/data` (env-file contents never read or printed).
- **Cognito verified live.** Pool `AdminCreateUserConfig={AllowAdminCreateUserOnly:true, UnusedAccountValidityDays:7}` — self-registration is off; only an admin can create users. Client: `ClientType=REGULAR`, `ClientSecretPresent=true`, `AllowedOAuthFlows=["code"]`, callbacks `https://parlay.bencully.com/auth/callback` — a confidential client. Pool has 2 enabled CONFIRMED users and the on-host allowlist count is also 2 (email values were not retrieved or compared); the app-side allowlist in `server/auth.ts` still rejects any non-listed email at sign-in, so only listed operator addresses can get a session.
- **No `--no-sandbox` verified live.** Host `ps` probe count `0` (no Chromium capture was in flight at the audit instant). Live container code `/app/build/intelligence/browser-resolver.js` launches Chromium with only `--host-resolver-rules=MAP …`; `grep -R --no-sandbox /app/build` found no matches in the app build or the Playwright libraries checked.

Checks after the change: `npm test` passed 134, `npm run test:api` passed 10, `npm run test:web` passed 86, and `npm run typecheck` passed. After the review fixes, `npm test` passed 139, `npm run test:api` passed 10, and `npm run typecheck` passed. The 0.60 and 0.80 gates were not changed.
