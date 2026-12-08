# printitHP

An Android app (React Native + Expo) that prints PDFs on an HP network printer
and shows the printer's status and built-in web page.

## How it talks to the printer

- **Status and printing** use IPP, the standard printing protocol, as plain
  HTTP POSTs to `http://<printer>:631/ipp/print`. The protocol code is in
  `src/printer/ipp.ts` (binary encoding) and `src/printer/client.ts`
  (operations: status, validate, print, job status, cancel).
- **The printer's own web page** (HP's Embedded Web Server, at
  `http://<printer>/`) is shown in an in-app browser.
- **PDFs are converted to images first.** The HP Ink Tank Wireless 410 does not
  accept PDF; it accepts JPEG. Each page is rendered at 300 dpi by a small
  Kotlin module (`modules/pdf-pages`) and sent as its own print job, one sheet
  at a time (`src/printer/print-job.ts`).
- **Finding the printer** is done by asking every address on the phone's Wi-Fi
  subnet whether it is a printer (`src/printer/discovery.ts`).

## Layout

| Path | What it is |
| --- | --- |
| `src/app/` | Screens (Expo Router): home, printer picker, print, printer page |
| `src/printer/` | Printer protocol, discovery, paper sizes, print loop |
| `src/state/` | Saved printer and saved print settings |
| `src/ui/` | Shared buttons, cards and colours |
| `modules/pdf-pages/` | Native Android code that turns PDF pages into JPEGs |
| `scripts/printer-check.ts` | Talks to a printer from your computer with the app's own code |
| `scripts/build-apk.sh` | Builds the installable APK |
| `scripts/mock-printer.ts` | A fake printer that saves the pages it receives, for testing without paper |

## Commands

```bash
npm run typecheck                       # TypeScript
npx expo lint                           # lint
npm run printer-check -- <printer-ip>   # status + dry-run, prints nothing
npm run mock-printer                    # fake printer on port 8631, saves received pages
./scripts/build-apk.sh                  # build the installable APK
npx expo start                          # dev server (Expo Go: Android print dialog only)
```

`npm run printer-check -- <printer-ip> --print page.jpg` really prints one
JPEG page.

## Building and installing

`./scripts/build-apk.sh` needs Java 17 and the Android SDK (installed with
Homebrew: `openjdk@17` and the `android-commandlinetools` cask). It writes
`android/app/build/outputs/apk/release/app-release.apk`: a standalone app with
the JavaScript bundled in, signed with the standard debug key.

To get it onto a phone without a USB cable, either send the file to yourself
(Drive, WhatsApp, email) and tap it, or serve it on your Wi-Fi and open the
link in the phone's browser:

```bash
cp android/app/build/outputs/apk/release/app-release.apk dist/printitHP.apk
python3 -m http.server 8080 --directory dist
```

Then open `http://<this-computer's-ip>:8080/printitHP.apk` on the phone.
Android asks once to allow installing apps from that browser or file manager.

Behind a company proxy that inspects HTTPS (Netskope here), the build script
creates `.certs/java-truststore.jks`: Java's usual trusted certificates plus
the proxy's certificates from the macOS keychain. Without it Gradle downloads
fail with "PKIX path building failed".

## Expo Go versus the full build

Expo Go is a ready-made app that loads this project's JavaScript, so it runs
without building anything. It does not contain `modules/pdf-pages`, so there
the print screen offers only Android's system print dialog. Page previews and
direct printing need a build that includes the native module.
