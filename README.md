# Stocky — F&B inventory ERP (showcase)

Stocky is a multi-tenant SaaS for food-and-beverage brands: stock, recipes, sales upload, ordering and customer mail in one place, for single shops and multi-store chains.

This repository is a **showcase**. It holds screenshots, an architecture overview and a few self-contained source excerpts. The full product code is private. Website: <https://usestocky.com>

Status: in development, not deployed yet. Screens below use demo data.

## What it does

- **Inventory:** head-office and per-store stock, receipts, waste, counts, low-stock status.
- **Menu and recipes:** recipes built from registered items only, so every sale can deduct the right ingredients.
- **Sales upload:** `.xlsx` upload with column mapping, preview, automatic stock deduction, duplicate guard and undo.
- **Vendors and orders:** vendors with their supplied items (pack size, price), order sheets as PDF and email.
- **Customers and marketing mail:** customer list, mail with inline images, preview, test send, per-plan sending limits.
- **Brand logo:** one upload replaces the Stocky mark in the side menu, every PDF and every mail header.
- **Plans and billing:** tiered plans with seat and mail limits; Stripe billing tested in sandbox only.
- **Five languages:** Korean, English, Chinese, Japanese, Malay, including in-app help and a chatbot FAQ.

## Screens

| Dashboard | Inventory |
|---|---|
| ![Dashboard](docs/img/dashboard.png) | ![Inventory](docs/img/inventory.png) |
| **Vendors** | **Menu and recipes** |
| ![Vendors](docs/img/vendors.png) | ![Menu](docs/img/menu.png) |
| **Orders** | **Sales upload** |
| ![Orders](docs/img/orders.png) | ![Upload](docs/img/upload.png) |
| **Menu data** | |
| ![Menu data](docs/img/menudata.png) | |

## Stack

Next.js 16 (App Router) · TypeScript · SQLite via `node:sqlite` · next-intl · pdfkit · nodemailer · exceljs · Stripe · Amazon SES (SMTP, planned for sending).

## Design choices worth reading

- **One database file per deployment, tenant id on every row.** Every query is scoped by tenant, and permissions are checked on the server for every action, not only in the UI.
- **Mail images are checked by their bytes, not by file name.** Uploads are sniffed for PNG, JPEG, GIF or WebP, size-capped, and sent inline as attachments. The preview renders in a sandboxed iframe. See `excerpts/lib/mailimages.ts`.
- **Logo handling is defensive.** Dimensions are read from the file header, the browser converts SVG and WebP to PNG before upload, and with no logo everything falls back to the default look. See `excerpts/lib/brand.ts`.
- **Plan limits are enforced where the action happens.** Marketing mail is counted per month and per send; order mail is logged but never blocked, so an order is never lost to a quota.
- **Domain logic has tests.** About 160 tests cover stock math, purchasing, plans, mail images and logos.

## Excerpts

| File | What it shows |
|---|---|
| `excerpts/lib/units.ts` | Unit conversion helpers |
| `excerpts/lib/mailimages.ts` | Image sniffing, limits and storage for mail |
| `excerpts/lib/brand.ts` | Logo storage, size reading, limits |
| `excerpts/tests/*.test.ts` | Tests for the two modules above |

These files depend on modules that are not included here, so they are for reading, not for running.

## License

Copyright © Stocky. All rights reserved. The excerpts and screenshots are shown for portfolio review only; please do not copy or redistribute them.
