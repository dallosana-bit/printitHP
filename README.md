# printitHP

## TL;DR

A small Android app that prints PDFs on an HP Wi-Fi printer without HP's own
app. Pick a PDF, tap Print. It finds the printer on your Wi-Fi, talks to it
directly using the standard printing protocol, and needs no account, no cloud
and no internet connection.

Built with React Native (Expo) and a little Kotlin. Tested with an HP Ink Tank
Wireless 410.

| Home | Print | Printing |
| --- | --- | --- |
| <img src="docs/home.png" width="240" alt="Home screen showing the printer and its status"> | <img src="docs/print.png" width="240" alt="Print screen with page previews and options"> | <img src="docs/printing.png" width="240" alt="Progress while a document prints"> |

## Why

I was done with HP's proprietary app. All I wanted was to send a PDF from my
phone to a printer that sits on my own Wi-Fi, and that should not need a big
vendor app in between.

It turns out the printer already speaks an open, standard protocol on the local
network. This app is a thin client for that: it does one job, and everything
stays between the phone and the printer.

## What it does

- Finds printers on the Wi-Fi the phone is on, or takes an address typed by hand
- Shows the printer's live status: ready, printing, out of paper, unreachable
- Prints PDFs with page previews, copies, color or black and white, quality,
  Letter or A4, and page ranges like `1-3, 5`
- Shows progress sheet by sheet and can cancel
- Opens PDFs from other apps through Android's "Open with"
- Opens the printer's own built-in web page for settings and maintenance
- Finds the printer again by its built-in ID if the router gives it a new address

## The stack

| Piece | What it is used for |
| --- | --- |
| React Native 0.88 + Expo SDK 58 | The app itself, written in TypeScript |
| Expo Router | Navigation between the four screens |
| IPP over HTTP | Talking to the printer; the message format is implemented in this repo, with no printing library |
| Kotlin + Expo Modules API | A small native module that turns PDF pages into images |
| Android `PdfRenderer` | The PDF engine built into Android, used by that module |
| `react-native-webview` | Showing the printer's built-in web page |
| `expo-document-picker`, `expo-file-system` | Choosing the PDF and reading the rendered pages |
| `expo-network` | Learning the phone's address so the Wi-Fi can be scanned |
| AsyncStorage | Remembering the chosen printer and print settings |
| `expo-print` | Fallback to Android's own print dialog |

## How it works

### 1. Finding the printer

The app reads the phone's Wi-Fi address (say `192.168.1.57`) and asks every
address from `192.168.1.1` to `192.168.1.254` one question over HTTP: "are you
a printer?". Whatever answers properly is listed. It takes a few seconds and
needs no special permissions.

### 2. Talking to the printer: IPP

Network printers run the Internet Printing Protocol (IPP), the same thing
AirPrint and Android's built-in printing use. It is plain HTTP: a POST to

```
http://<printer>:631/ipp/print
```

whose body is a compact binary message: an operation ("get printer
attributes", "print job", "get job attributes", "cancel job"), a list of named
attributes, and for a print job the document bytes. `src/printer/ipp.ts`
encodes and decodes those messages; `src/printer/client.ts` turns them into
functions such as `getPrinterInfo()` and `printDocument()`.

### 3. Why PDFs are converted first

A PDF is a set of drawing instructions, and interpreting them takes software
that budget printers leave out. Asked what it accepts, the Ink Tank 410 lists
JPEG and a few raster formats, and reports no PDF support at all.

So the phone does the drawing. The Kotlin module in `modules/pdf-pages` uses
Android's `PdfRenderer` to draw each page onto a white canvas at 300 dpi
(2550 × 3300 pixels for Letter), turning landscape pages to fit, and saves it
as a JPEG.

### 4. Printing

This printer also refuses jobs with more than one document, so a PDF is sent as
a series of one-page jobs (`src/printer/printJob.ts`):

1. Render the page to a JPEG
2. Send it with the chosen copies, paper, color and quality
3. Ask the printer every 1.5 seconds how the job is doing, and show any
   complaint such as "out of paper"
4. When the sheet is done, move on to the next page

### 5. The printer's own web page

HP printers serve a small website at `http://<printer>/` (the Embedded Web
Server). The app does not depend on it for printing; it simply opens it in an
in-app browser so settings and maintenance are one tap away.

## Layout

| Path | What it is |
| --- | --- |
| `src/app/` | Screens: home, printer picker, print, printer page |
| `src/printer/` | Printer protocol, discovery, paper sizes, print loop |
| `src/hooks/` | Custom hooks holding each screen's state: chosen printer, Wi-Fi scan, opened PDF, page range, print run |
| `src/ui/` | Shared buttons, cards, colors, page thumbnail and progress panel |
| `modules/pdf-pages/` | Native Android code that turns PDF pages into JPEGs |
| `scripts/build-apk.sh` | Builds the installable APK |
| `scripts/printer-check.ts` | Talks to a printer from your computer with the app's own code |
| `scripts/mock-printer.ts` | A fake printer that saves the pages it receives, for testing without paper |

## Build and install

You need Node, Java 17 and the Android SDK. On a Mac with Homebrew:

```bash
brew install openjdk@17
brew install --cask android-commandlinetools
```

Then:

```bash
npm install
./scripts/build-apk.sh
```

The script writes `android/app/build/outputs/apk/release/app-release.apk`: a
standalone app with the JavaScript bundled in, signed with the standard debug
key. Send that file to your phone (Drive, WhatsApp, email) and tap it, or
serve it on your Wi-Fi and open the link in the phone's browser:

```bash
mkdir -p dist && cp android/app/build/outputs/apk/release/app-release.apk dist/printitHP.apk
python3 -m http.server 8080 --directory dist
```

Android asks once to allow installing apps from that browser or file manager.

If your computer sits behind a company proxy that inspects HTTPS (the script
handles Netskope), the first build creates `.certs/java-truststore.jks`: Java's
usual trusted certificates plus the proxy's certificates from the macOS
keychain. Without it Gradle downloads fail with "PKIX path building failed".

## Development

```bash
npm run typecheck                       # TypeScript
npx expo lint                           # lint
npm run printer-check -- <printer-ip>   # status and a dry run; prints nothing
npm run mock-printer                    # fake printer on port 8631
npx expo start                          # dev server
```

- `npm run printer-check -- <printer-ip> --print page.jpg` really prints one
  JPEG page.
- With the fake printer running, add it in the app by address: `10.0.2.2:8631`
  from the Android emulator, or `<your computer's IP>:8631` from a phone. Every
  page the app sends is saved to `dist/mock-printer/`.
- Expo Go can run the app, but it does not contain the Kotlin module, so there
  the print screen only offers Android's system print dialog.

## Status and limits

- Tested with one printer, an HP Ink Tank Wireless 410, and in an Android 16
  emulator. Other printers that speak IPP and accept JPEG should work, but
  have not been tried.
- Printers that do not accept JPEG (some lasers) are not supported yet; the
  app does not check for this before printing. The Android print dialog
  button still works for those.
- One sheet per job means the app waits for each page to finish before
  sending the next.
- No ink levels: this printer does not report them.
- One saved printer at a time. Android only.

## Not affiliated with HP

This is a personal project. It is not made, endorsed or supported by HP. "HP"
and "Ink Tank" are trademarks of their owner and are used here only to say
which printer the app was built for.
