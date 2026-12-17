# F10 — Scan box QR

Phase: 3. Depends: F09. PoC: `02-qr-camera`. Home route.

## Requirements

- F10-01 `/scan` shows the lime viewfinder with a "start camera" button. The camera runs only after the tap, decodes continuously, and stops after a hit, after 60 s without a code, and when the app goes to the background (battery). The stream is not restarted while it runs.
- F10-02 Accept an HTTP(S) URL with exact path `/b/{code}` on any host, or the bare code (3–32 letters, digits, single hyphens; case-insensitive). The host may be the instance's former `BASE_URL`; the code identifies the label.
- F10-03 Every decoded code leaves the scanner and opens its own screen `/b/{code}`: known box → box; unused or valid unknown → create-box screen (name, section, location) with that exact code, then box page. Each has a link back to scan.
- F10-04 A malformed or unrelated payload → not our label. The screen shows the code, one sentence that says why, and the next steps: scan again (primary), type the code (a field on the same screen, shown on tap; a code that cannot be one is refused with a message), search.
- F10-05 Camera denied: explanation + text field for the code.
- F10-06 Last 3 scans as a strip (replica ids).
- F10-07 Torch button if `ImageCapture` / torch constraint exists; hide if not.
- F10-08 Does not upload frames. Decode on device.
- F10-09 "Upload a picture of the code": an image file is decoded on the device the same way (QR on `/scan`, EAN in the item scanner). No code in the picture → message, nothing else happens. Barcode scans are not added to the last-scans strip.

## Offline

Yes for replica hits and local unused stock.

## Edge cases

- Dim cellar: PoC must show a successful decode; if library fails, caveat + upstream, no "try harder" hacks.
- Multiple QR in frame: decode the most central.

## GOOD

One-handed, one second, box contents on screen, no signal.

## DONE

- [x] Fake-camera MJPEG decode opens the known box; unused code opens the create sheet; offline scan works
- [ ] PoC README: real phone photo of a printed label decoded
- [x] Permission-denied fallback works
