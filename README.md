# Stocky — F&B inventory ERP (showcase)

Stocky is a multi-tenant SaaS for food-and-beverage brands: stock, recipes, sales upload, ordering, customers and staff in one place, for single shops and multi-store chains.

This repository is a **showcase**. It holds screenshots, an architecture overview and a few self-contained source excerpts. The full product code is private. Website: <https://usestocky.com>

Status: running in production and in a separate development environment since December 2026, before public launch. Screens below use demo data (a made-up chain with 120 stores).

## What it does

- **Today and dashboard:** what needs attention now (sales not uploaded, low stock, attendance), then sales, cost rate, loss rate and best sellers, with tax and service charge kept apart from net sales.
- **Inventory:** head-office and per-store stock, waste and counts, low-stock alerts, cost history per item with the prices actually paid.
- **Menu and recipes:** menus, set menus and add-ons built from registered items only, so every sale deducts the right ingredients; takeaway and delivery packaging per menu.
- **Sales upload:** `.xlsx` export from any POS, column matching with a spreadsheet-style guide, preview, automatic stock deduction, duplicate guard and undo. Tax, service charge, returns and serving type (dine-in, takeaway, delivery, pickup) are read from the file.
- **Tax rules for 18 countries:** per-business and per-store settings with effective dates, so reports use net sales.
- **Vendors and purchase orders:** order sheet → PDF purchase order → email or QR → waiting → receive. Stock only goes up when an order is received.
- **Customers and marketing mail:** consent-based customer mail with inline images, preview, test send, one-click unsubscribe, bounce and complaint handling, per-plan limits.
- **Staff:** staff information, roles and permissions per job, daily and monthly attendance.
- **Brand logo:** one upload replaces the Stocky mark in the side menu, every PDF and every mail header.
- **Plans and billing:** per-store plans, annual billing first, referral codes; payments through a merchant of record.
- **Internal team console:** notices, team notes with mentions, schedule, documents with watermarked and logged downloads, patch notes.
- **Ten languages:** Korean, English, Simplified and Traditional Chinese, Japanese, Malay, Thai, Vietnamese, Indonesian and Mongolian, including in-app help, manuals and a chatbot FAQ.
- **Works on a phone:** every screen is checked at 390 px wide.

## Screens

| Today | Dashboard |
|---|---|
| ![Today](docs/img/today.png) | ![Dashboard](docs/img/dashboard.png) |
| **Menu data** | **Sales upload** |
| ![Menu data](docs/img/menudata.png) | ![Upload](docs/img/upload.png) |
| **Inventory** | **Vendors** |
| ![Inventory](docs/img/inventory.png) | ![Vendors](docs/img/vendors.png) |
| **Menu and recipes** | **Orders** |
| ![Menu](docs/img/menu.png) | ![Orders](docs/img/orders.png) |

<p align="center"><img src="docs/img/mobile.png" width="300" alt="Dashboard on a phone"></p>

## Stack

Next.js 16 (App Router) · TypeScript · SQLite via `node:sqlite` · next-intl · pdfkit · pdf-lib · nodemailer with Amazon SES · exceljs · Caddy on a single Linux server.

## Design choices worth reading

- **One database file per environment, tenant id on every row.** Every query is scoped by tenant, and permissions are checked on the server for every action, not only in the UI.
- **Continuous backups.** The databases are replicated continuously to encrypted, versioned object storage with a retention lock, on top of daily server snapshots; restores are tested.
- **Statistics without personal data.** Cross-brand statistics use business data only, and a figure is kept only when enough different brands stand behind it and no single brand dominates.
- **Fast dashboards for big chains.** Dashboard results are cached per tenant and filter and dropped as soon as the data changes, so a 120-store brand does not recompute on every visit. See `excerpts/lib/dashcache.ts`.
- **A shared database that dev code cannot break.** The internal team console is shared by production and development, so its schema may only grow: anything that drops, renames or rewrites is refused before it touches the file, and a full copy is taken before a new schema version is applied. See `excerpts/lib/teamguard.ts`.
- **Security basics on by default.** Login attempts are limited per account and per address, unknown accounts take as long to reject as known ones, and the app sends a content security policy and the usual security headers.
- **Mail images are checked by their bytes, not by file name.** Uploads are sniffed for PNG, JPEG, GIF or WebP, size-capped, and sent inline as attachments. See `excerpts/lib/mailimages.ts`.
- **Logo handling is defensive.** Dimensions are read from the file header, SVG and WebP are converted to PNG before upload, and with no logo everything falls back to the default look. See `excerpts/lib/brand.ts`.
- **Plan limits are enforced where the action happens.** Marketing mail is counted per month and per send; order mail is logged but never blocked, so an order is never lost to a quota.
- **Domain logic has tests.** About 270 tests cover stock math, purchasing, tax, plans, mail, statistics, login limits and the team console.

## Excerpts

| File | What it shows |
|---|---|
| `excerpts/lib/units.ts` | Unit conversion helpers |
| `excerpts/lib/mailimages.ts` | Image sniffing, limits and storage for mail |
| `excerpts/lib/brand.ts` | Logo storage, size reading, limits |
| `excerpts/lib/dashcache.ts` | Per-tenant dashboard cache that empties itself when data changes |
| `excerpts/lib/teamguard.ts` | Add-only schema rule and automatic copies for a shared database |
| `excerpts/tests/*.test.ts` | Tests for the modules above |

These files depend on modules that are not included here, so they are for reading, not for running.

## License

Copyright © Stocky. All rights reserved. The excerpts and screenshots are shown for portfolio review only; please do not copy or redistribute them.
