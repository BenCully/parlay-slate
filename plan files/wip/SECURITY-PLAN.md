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
