# Shift Profit

A personal delivery-driver app (Android app and web version) that tells you, within seconds, what an offer is really worth per hour after fuel, maintenance and insurance, and learns from your shifts. It uses one workflow: **Automatic**, with as little typing as possible.

## How you use it

1. **Shift tab:** start your shift (the odometer is pre-filled from your last shift). Use *On a break* when you stop. GPS records automatically during the shift (Android).
2. **Offer tab:** screenshot a Just Eat offer and upload it. The app reads it on your phone and shows a big green / amber / red verdict with the profit per hour, the time it will take (from Just Eat's own arrival times), the usual wait at the pickup, and how far outside your zone the last drop-off leaves you. A short vibration gives the verdict without looking.
3. **End shift:** upload your Just Eat earnings summary (up to 5 screenshots). Its total is your shift total. The app matches each paid job to the offers you checked and to your GPS trace, records your pickup waits, and keeps any gap as "Other earnings". Add your end odometer and save.
4. **Areas tab:** a full-screen map of pickup areas coloured by profit per hour, with your work zone outlined.
5. **History tab:** every shift with its total earnings; open one for its jobs (pay only), costs and time breakdown. A shift saved without its summary is tagged "No summary" and can add it later.
6. **Settings:** your costs, the decision colours, order-time estimates, backup / restore / CSV export, and **How it's learning** (profit per hour by shift, time spent waiting at pickups, what it has learned).

## Where things live

- `app.js` – screens and storage (localStorage). Pure models: `calc.js`, `eta-model.js`, `summary-model.js`, `match-model.js`, `track-model.js`, `import-model.js`, `learning-model.js`, `zone-model.js`, `areas.js`.
- `offer-ocr.js` – screenshot reading (Android: ML Kit through the `ShiftTracker` plugin; browser: bundled tesseract.js in `vendor/`).
- `android/` – Capacitor Android project (GPS service, local SQLite trace, on-device text recognition).
- `tests/` – Playwright and Node tests (`cd tests && npm test`, with `python3 -m http.server 8765` running in the project folder).
- `docs/DEVELOPMENT_NOTES.md` – decisions and history; `docs/ANDROID_TRIAL.md` – building and installing the APK.

## Privacy

Everything is stored on the phone. Screenshots are read locally and never kept. Only postcodes are sent (to Postcodes.io, to place pickups on the map). See `privacy.html`.
