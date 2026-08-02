# DEJA — LinkedIn & X Duplicate Post Filter

**Free Chrome extension** that detects **duplicate LinkedIn posts**, **X (Twitter) spam templates**, and paraphrased echoes — locally on your device.

[Website](https://ayaanrustagi.github.io/deja/) · [Privacy](https://ayaanrustagi.github.io/deja/privacy.html) · [Store listing copy](./STORE_LISTING.md)

## Why DEJA

Social feeds repeat. Engagement bait and near-duplicates waste attention. DEJA is an **ambient spam & duplication filter** — not another AI chat sidebar.

| Mark | Meaning |
|------|---------|
| **seen** | Same post already in local memory |
| **echo** | Near-duplicate / paraphrase |
| **pattern** | Template structure farming the feed |

## Install (developer)

1. Clone this repo  
2. Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → repo root  
3. Pin DEJA → **begin**  
4. Open [linkedin.com/feed](https://www.linkedin.com/feed/) → hard refresh (`⌘⇧R`)

## Features

- LinkedIn + X feed scanning (profile pages ignored)
- Exact hash, simhash, Jaccard, template skeletons
- Optional bring-your-own-key embeddings
- Density + dim controls
- Manifest V3, no backend

## Website

Marketing site lives in [`web/`](./web/) and deploys to GitHub Pages:

```
https://ayaanrustagi.github.io/deja/
```

## Privacy

Local by default. See [privacy policy](./privacy.html) and [web/privacy.html](./web/privacy.html).

## License

All rights reserved unless otherwise noted.
