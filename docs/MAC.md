# AGC Local for Mac

The native build targets macOS 14 and later on Apple silicon and Intel. It includes Node.js, the editor and Pine Island. Players can use local prompts in the [web editor](https://linobr.github.io/agc/) without installing anything.

## Using a published Mac app

1. When **Download for Mac** appears in **AI setup**, download the ZIP, extract it and double-click **AGC Local**. Keep its window open.
2. If you already have a scan open on the website and the app shows `127.0.0.1:41683`, return to that browser tab. Choose **AI setup → Use AGC Local for this tab** and continue in **AI Prompt**.
3. To start separately, choose **Open local editor** in the app, then **Try example** or **Open Project**. Use this route if the app reports a busy address. Keep your saved project and original GLB together. Drafts are specific to the browser and address.
4. Enter your own key only in the local editor or local confirmation window. Review the prompt before confirming a paid OpenAI request. Save your project before closing AGC Local. Closing the window stops the server and clears its in-memory sessions.

If macOS cannot verify the app, leave the warning in place and use free local prompts in the web editor. Report the download URL and version to the maintainer. Keep API keys out of reports.

## Local development

Use a Mac with Xcode Command Line Tools, Node.js 22+ and npm. From the repository root run

```sh
npm ci
npm run build:mac
npm run verify:mac
```

The builder uses the portable ZIP from the same build. It downloads [official Node.js archives](https://nodejs.org/dist/v24.24.0/) and checks their pinned [SHA-256 hashes](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt) on every build, including cache hits. When upgrading Node.js, update both hashes and check the minimum OS of each binary. Only Node and its licence ship from these archives. The launcher uses system libraries, an app-relative runtime and a clean process environment.

The development app at `build/mac/AGC Local.app` and `build/mac/agc-local-mac-dev.zip` use local ad hoc signing. Keep both out of public downloads. A local build cannot establish that Gatekeeper accepts a fresh download.

The verification command extracts the ZIP to a temporary home with spaces and Unicode, validates both architectures, launches the bundled server without a graphical window or a system Node on its path, checks the editor, example, same-origin protection and bundled HTTP client, and exercises a second launch, a crash, normal quit and restart. It sends no OpenAI requests. To run the full first-use flow locally, install WebKit with `./node_modules/.bin/playwright install webkit`, then run `AGC_TEST_WEBKIT=1 npm run verify:mac`. This launches the packaged editor in a fresh profile and tests the first prompt, Pine Island, gameplay and the key entry screen. External requests and all POSTs fail this test. With Rosetta already available on an Apple silicon test machine, use `AGC_TEST_ARCH=x86_64 npm run verify:mac` to exercise the Intel slice. The **Verify AGC Local for Mac** workflow runs the checks separately on Apple silicon and Intel with the default port expected to be free. If an independent WebGL2 probe confirms that the Intel VM cannot create a context or retrieve vertex shader precision and WebKit reports the same failure, the workflow reports the limitation and runs the entire editor test in Chromium with software rendering. This does not verify Safari on Intel.

## Signed release

Use a trusted checkout on a release Mac with an existing **Developer ID Application** signing identity and an existing `notarytool` Keychain profile. Supply their names as `AGC_MAC_IDENTITY` and `AGC_MAC_NOTARY_PROFILE`. Keep credentials and private keys in the Keychain. The explicit release command sends the app to Apple's [notary service](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).

```sh
npm ci
npm run build:mac
npm run verify:mac
node scripts/build-mac.mjs --release
node scripts/verify-mac.mjs --release
shasum -a 256 build/mac/agc-local-mac.zip
```

The release builder signs each runtime slice and the enclosing app with Hardened Runtime and secure timestamps. It submits a ZIP, staples and validates the ticket on the app, checks Gatekeeper, then creates the final ZIP. The release verification command repeats the signature, ticket and Gatekeeper checks after extraction.

After the clean Mac checks below, upload the verified **agc-local-mac.zip** as an asset of a versioned GitHub release. Set repository Actions variables `AGC_MAC_RELEASE_TAG` to its tag and `AGC_MAC_RELEASE_SHA256` to the lowercase SHA-256 recorded above. The Pages workflow downloads only that asset, checks its exact hash, builds with the Mac download enabled and places the ZIP at `dist/agc-local-mac.zip`. Missing or mismatched values prevent deployment. With both variables empty, the website offers only the portable ZIP. Keep the local development ZIP private.

### First launch on another Mac

- Use a fresh standard account without a user-installed Node, preferably on both a physical Intel Mac and an Apple silicon Mac.
- Download the signed ZIP in Safari, extract it and double-click the app in Finder. Confirm that macOS recognizes its developer. Leave system security settings enabled.
- Check that the app shows its address without Terminal, the existing browser tab retains its scan and **Open local editor** starts a separate working editor. Try a free local preview.
- Save, close and reopen AGC Local. Confirm the same address is available again. Repeat once with the default port occupied and follow the alternate address shown in the app.
