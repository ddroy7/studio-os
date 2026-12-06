# Brand guidelines

## Status: branding verification PENDING

The official Dialogue Studio logo and brand colours **could not be verified** during development:

| Source checked | Result |
|---|---|
| Facebook page | Not readable by the developer's tools; no logo or colours obtained |
| LinkedIn company page | Gave only the name "Dialogue Studio", the line "Listening to spaces, designing with purpose." and the industry (architecture) |
| Brief | Name, address (2/5 Block G Lalmatia, Dhaka 1207), founding year (2020), tagline "Architecture. People. Projects." |

Therefore the application **does not contain an invented logo or invented brand colours**. It uses a neutral black-and-white palette and a text-only placeholder mark until the office supplies its official assets. The settings record this as `brand.verified = false`, and the Settings page shows a "Branding verification pending" notice while it is false.

## Current (placeholder) identity

| Element | Value | Where |
|---|---|---|
| Company name | Dialogue Studio | setting `company_name` |
| Application name | Dialogue Studio OS | setting `app_name` |
| Tagline | Architecture. People. Projects. | setting `tagline`; launcher window |
| Primary colour | `#1F1F1F` (near-black) | setting `brand.primary` |
| Accent colour | `#5A5A5A` (mid grey) | setting `brand.accent` |
| Background | `#FFFFFF` | setting `brand.background` |
| Surface | `#F5F5F4` | setting `brand.surface` |
| Mark | Text "DS" in a square (placeholder, not a logo) | Sidebar and login page; tray icon (white "DS" on `#1F1F1F`) |
| Favicon | Simple white outline shape on `#1F1F1F` (`frontend/public/favicon.svg`), generic placeholder | Browser tab |
| PDF header | Company name in capitals, document title, thin rule | `reports/pdf.py` |

The "DS" letters are a typographic placeholder only. They must not be presented as Dialogue Studio's logo.

## How an administrator applies the official branding

Requires `settings.manage` (Super Administrator by default).

1. *Settings → Company & branding*.
2. **Logo**: upload a PNG, JPG or WebP file under 2 MB. It is checked with Pillow and saved as `<data>/configuration/logo.<ext>`; the app serves it at `/api/branding/logo`. (Known issue: a WebP logo is served with the `image/jpeg` content type.)
3. **Colours**: enter primary, accent, background and surface as `#RRGGBB` (other formats are rejected).
4. **Mark as verified**: once the official assets are in place, set `brand.verified` to `true` (e.g. `PATCH /api/settings {"values": {"brand": {"verified": true}}}`) so the pending notice disappears.
5. Optionally update company name, app name and tagline.

All changes are audited (`settings.update`, `settings.logo`).

### PDF fonts

PDFs use Helvetica (Latin-1 only) unless `brand/fonts/NotoSans-Regular.ttf` (and optionally `NotoSans-Bold.ttf`) are present in the application bundle. With Noto Sans bundled, Bangla and other Unicode text renders in transmittals and reports; without it, unsupported characters are replaced. The `brand/` folder is currently empty.

## Usage rules until verification

* Do not create, generate or approximate a Dialogue Studio logo.
* Do not use colours from third-party photographs or project images as "brand colours".
* Use the neutral palette above for any new UI work; keep contrast high (text `#1F1F1F` on white/`#F5F5F4`).
* Demo data and screenshots must not imply real clients or real financials.
