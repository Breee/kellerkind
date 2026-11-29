# F10 — Scan box QR

Phase: 3. Depends: F09. PoC: `02-qr-camera`. Home route.

## Requirements

- F10-01 `/scan` is live camera, lime viewfinder, shutter optional (continuous decode preferred).
- F10-02 Accept payload `{BASE_URL}/b/{code}` or the bare code (10 Crockford).
- F10-03 Known box → navigate to box. Unused → create-box sheet (name, section, location) then box page.
- F10-04 Unknown + online → not our label. Unknown + offline → "Ohne Netz, Code nicht auf diesem Gerät".
- F10-05 Camera denied: explanation + text field for the code.
- F10-06 Last 3 scans as a strip (replica ids).
- F10-07 Torch button if `ImageCapture` / torch constraint exists; hide if not.
- F10-08 Does not upload frames. Decode on device.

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
