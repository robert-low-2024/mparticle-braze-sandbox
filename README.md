# mParticle → Braze Web sandbox (TSMR-2492)

A single static page that reproduces Channel 4's setup: **three platforms (dotcom, Fire TV, Samsung TV) that share one mParticle Web input**, using the client-side Braze kit.

Open it as `?platform=dotcom`, `?platform=firetv` or `?platform=samsung`. It:

- loads the official mParticle Web SDK snippet (v3.1 loader) with your Web input key
- logs a user in (Customer ID → Braze `external_id`) and sends events that carry a `platform` property
- **intercepts every request** to mParticle and Braze, reads the Braze `api_key` in each payload, and shows which Braze app (mParticle 1 / 2 / 3) actually received the data
- lists the Braze kit connections that mParticle sent to the browser, including any forwarding rules

| Braze app   | Platform it should receive |
|-------------|----------------------------|
| mParticle 1 | dotcom                     |
| mParticle 2 | firetv                     |
| mParticle 3 | samsung                    |

No keys are stored in this repo. You enter them in the page's **Setup** panel, which saves them to the browser's localStorage. **Copy setup link** carries them to another browser.

## Files
- `index.html`: the page, the settings bootstrap and the mParticle snippet
- `wiretap.js`: wraps fetch, XHR and sendBeacon to log mParticle and Braze traffic. It doesn't change anything that's sent.
- `app.js`: the UI, payload parsing and verdict logic

## Simulating three devices
Every tab on the same site shares one mParticle and Braze device ID. To get three separate "devices", use separate browsers or profiles:
- dotcom: normal Chrome window
- firetv: Chrome Incognito window
- samsung: a different browser (Safari, Edge or Firefox), or a second Chrome profile

Use **Reset this "device"** to clear the SDK storage and start fresh.
