# Optional web planner

The default editor runs built-in rules locally. AGC Local is a separate optional path. Neither needs the web planner. The web planner accepts only a game description and returns a short language hint. The browser keeps the original description, validates the hint and builds the game with local mechanics.

## Build modes

Leave both settings unset for the standard build. Choose at most one for a web-enabled build.

| Build setting | Use |
| --- | --- |
| `VITE_AGC_PLANNER_URL` | An explicit HTTPS URL ending in `/v1/plan`. External mode uses a service pass and omits cookies. Loopback HTTP is permitted for development. |
| `VITE_AGC_PRIVATE_ORIGIN` | A single exact HTTPS origin. The editor uses the authenticated session only at that origin and sends requests to `/v1/plan`. The application needs a trusted authentication layer. |

Only public endpoint information belongs in Vite variables. Keep credentials out of frontend builds, projects, logs and version control.

## Editing a scene

On an authenticated private build, **AI preview** is the primary action after import, reopening a project or creating a game with Web AI. One deliberate click sends the current message once, up to 8,000 characters. Typing, pressing Enter in the text field, picking a library model and using scan tools spend no credits. Use **Local · Free** for one local preview or select built-in rules before starting to keep them as the default.

AGC checks the interpretation against the original request and runs the same local placement, collision and gameplay tools as the free editor. For a compound change the preview lists what will happen. Independent parts can still work when one part is unsupported. If a route cannot be validated, the editor offers free alternatives where possible. Review the preview before applying. Discard it to keep editing your original message.

An interrupted session, invalid reply or exhausted budget triggers local planning without another provider attempt. Cancelling the request stops the preview. Cancellation cannot refund a previously reserved attempt.

## Local development

With Node.js 22 or later, use a fresh synthetic pass for a loopback simulation. The mock never calls a model and always returns the same sample brief. Use the displayed pass only with this mock.

```sh
export AGC_WEB_TOKENS="$(node -p "require('node:crypto').randomBytes(32).toString('hex')")"
printf '%s\n' "$AGC_WEB_TOKENS"
AGC_WEB_ORIGIN=http://127.0.0.1:4188 node scripts/web-planner.mjs --mock
```

In a second terminal, run the editor from the repository root.

```sh
VITE_AGC_PLANNER_URL=http://127.0.0.1:4197/v1/plan npm run dev -- --host 127.0.0.1 --port 4188
```

Open [the editor](http://127.0.0.1:4188/agc/), choose Web AI and enter the synthetic service pass. Stop the mock to try local fallback. End both processes after use.

For isolated production-build tests, use the reserved test origin below. The browser tests intercept requests and use a simulated provider.

```sh
VITE_AGC_PRIVATE_ORIGIN=https://editor.example.invalid VITE_AGC_MAC_APP=0 npm run build -- --outDir dist-test
node scripts/package-private.mjs dist-test ./agc-test-package https://editor.example.invalid
```

The package script requires an unused destination. Set `AGC_TEST_BUILD` to the resulting absolute dist directory for `tests/brief-delivery.spec.js`. Set `AGC_TEST_SERVER` to its server directory to exercise the isolated planner implementation.

## Service interface

The Node service binds to loopback. Use `node scripts/web-planner.mjs` for external bearer mode or add `--private` for authenticated same-origin use. The private mode requires an HTTPS origin and persistent state. Authentication must cover the app and the API. A trusted intermediary must check the session and exact origin, reject invalid CSRF markers, discard any client-supplied authorization and provide the service bearer. Keep the loopback service inaccessible to clients.

| Server setting | Purpose |
| --- | --- |
| `AGC_WEB_ORIGIN` | Exact editor origin without a trailing slash. |
| `AGC_WEB_TOKENS` | Comma-separated independent random service tokens. Use a separate bearer per user for individual limits. |
| `AGC_WEB_ENABLED` | Only the value 1 enables the provider. |
| `AGC_WEB_PROVIDER_KEY` | Provider credential supplied to the server at runtime only. |
| `AGC_WEB_MODEL` | Compatible model supporting the Responses API and strict JSON schema. Check compatibility before use. |
| `AGC_WEB_BUDGET` | Integer from 1 to 100, counting attempts including failures and cancellations. This is a request limit. Control monetary spending separately. |
| `AGC_WEB_STATE_DIR` | Absolute path to a persistent directory owned by the process and accessible only to it. Without persistent state, restarting external mode resets the budget. |
| `AGC_WEB_PORT` | Optional loopback port. |

A confirmed request may cost credits. The JSON body contains only `prompt`. Anything typed in that field goes to the provider. AGC sends no model files, scan geometry, project or history. The response contains only `brief`. No generated code is run. The planner rejects oversized payloads and invalid responses. It never retries an upstream call automatically.

The editor accepts 8,000 Unicode characters per game idea. A provider hint is limited to 1,200 characters. The original idea remains available for built-in rules when the service is unavailable. Existing short AGC Local chat commands have separate limits.
