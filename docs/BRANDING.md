# Branding a company edition

This repository is the **neutral template** of Studio OS. No company, client or real project is named in the code,
demo data or documentation. Each office ("company edition") gets its identity from **settings**, not from code changes.

## What each office sets

| Element | Default in the template | Where it is set |
|---|---|---|
| Company name | `Your Studio` | First-run setup wizard (required field), later *Settings → Company & branding* |
| Application name | `Studio OS` | *Settings → Company & branding* |
| Tagline | `People. Projects. Files.` | *Settings → Company & branding* |
| Logo | none — a two-letter mark from the company name is shown | *Settings → Company & branding → Logo* (PNG, JPG or WebP, under 2 MB) |
| Colours | neutral monochrome (`#1F1F1F`, `#5A5A5A`, `#FFFFFF`, `#F5F5F4`) | *Settings → Company & branding → Brand colours* (`#RRGGBB`, light theme only) |
| Project code format | `PRJ-{year}-{seq:03d}` | *Settings → Projects* |
| Project cover photos | none | Project page → *Add cover photo* (project manager or administrator) |

The sign-in page reads these through the public `GET /api/branding` endpoint (company name, application name,
tagline, whether a logo exists — nothing sensitive). The sidebar, browser tab and PDF headers use the same settings.

While `brand.verified` is `false`, *Settings* shows a reminder that official branding has not been confirmed.
After the office's real logo and colours are in place, set it to `true`
(`PATCH /api/settings {"values": {"brand": {"verified": true}}}`).

All branding changes are audited (`settings.update`, `settings.logo`, `project.cover`).

## Rules for company editions

* Use only the company's own published logo and colours, with its permission. Never invent or approximate a logo.
* Keep company-specific material (logos, photos, client names, staff lists, demo videos) **out of this repository**.
  Keep it in the company edition's own folder or installation.
* Real project photos are uploaded as cover photos inside that office's installation, not committed here.
* Demo data in the template stays fictional ("DEMO …" projects, "Demo …" people).
* New features are built in this template first and then carried into the company editions, so every edition
  gets the same fixes.

## PDF fonts

PDFs use Helvetica (Latin-1 only) unless `brand/fonts/NotoSans-Regular.ttf` (and optionally `NotoSans-Bold.ttf`)
are present in the application bundle. With Noto Sans bundled, Bangla and other Unicode text renders in transmittals
and reports; without it, unsupported characters are replaced.
