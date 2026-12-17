# Stocky — F&B inventory ERP (showcase)

Stocky is a multi-tenant SaaS for food-and-beverage brands: stock, recipes, sales upload, ordering, customers and staff in one place, for single shops and multi-store chains. An AI assistant, Mochi, answers questions from the brand's own data and prepares stock, order and item changes for one-click approval.

This repository is a **showcase**. It holds screenshots, an architecture overview and a few self-contained source excerpts. The full product code is private. Website: <https://usestocky.com>

Status: running in production and in a separate development environment since December 2026, before public launch. Screens below use demo data (a made-up chain with 120 stores). Last updated 17 December 2026.

## What it does

- **Today and dashboard:** what needs attention now (sales not uploaded, low stock, late orders, attendance), then net sales, cost rate, loss rate, average spend per receipt, labour cost rate and stock value, with tax, service charge and discounts kept apart from net sales. Every number card explains how it is calculated.
- **Mochi, the AI assistant (Claude):** asks about stock, low items, order suggestions, sales and vendors in plain words and answers from live data, limited to the stores the user may see. On opening it checks for missed work (days without sales, low stock, unsent orders) and offers to help. Changes such as stock adjustments, purchase orders, new vendors and new items only appear as cards; nothing is saved until the user presses the button, and the same checks run as on the screen. A monthly energy bar follows the real cost of each request, and a short activity log replaces long chat history.
- **Reading files with Claude:** invoices and receipts (PDF or up to 10 photos) become a stock-in with matched items, sales report PDFs become rows, and product lists in Excel, CSV or PDF become new items. Lines that do not match are asked about, never guessed.
- **AI order suggestions (learning):** for six months the AI forecasts each item's daily use next to the current method and is scored against what was actually used. An item is only unlocked when its error is at least 10% smaller without more waste or more stock-outs. Holidays and events from the calendar are learned as multipliers. See `excerpts/lib/aiorders.ts`.
- **Store calendar:** daily sales, national holidays per store country, events, promotions and closed days in one month view; days with missing uploads are marked. Lunch and dinner weather (forecast and actual) per store, compared with sales.
- **Inventory:** head-office and per-store stock, stock in and out per day, transfers between stores, waste, stocktakes and low-stock alerts. Quantities always show in the small unit (g, ml, mg) so nobody mixes up kg and g.
- **Menu and recipes:** menus, set menus and add-ons built from registered items only, so every sale deducts the right ingredients; per-store prices; takeaway and delivery packaging per menu.
- **Sales upload:** `.xlsx`, CSV or PDF export from any POS, columns matched automatically, preview, automatic stock deduction, duplicate guard, undo within 24 hours and approved corrections after that.
- **Tax rules for 18 countries:** per-business and per-store settings with effective dates, so reports use net sales.
- **Vendors and purchase orders:** suggested order → PDF purchase order → email or QR → waiting → receive. Stock only goes up when an order is received, and cost follows the weighted average of prices actually paid.
- **Customers and marketing mail:** consent-based customer mail with inline images, preview, test send, one-click unsubscribe, bounce and complaint handling, per-plan limits.
- **Staff:** invitations, roles and permissions per job, attendance with shifts, night work and Excel import, staff records and pay (admins only) that feed the labour cost rate.
- **Exchange rates:** pulled daily for every currency a brand uses; each store keeps its own currency and totals convert to the brand's base currency.
- **Plans and billing:** a fixed monthly price per plan, from one store to 50, with Enterprise above; free trials, referral codes; payments through a merchant of record.
- **Internal team console:** notices, team notes with mentions, schedule, shared mailbox, partner list, documents with watermarked and logged downloads, patch notes.
- **Ten languages:** Korean, English, Simplified and Traditional Chinese, Japanese, Malay, Thai, Vietnamese, Indonesian and Mongolian, including in-app help with animated guides, the service manual and Mochi.
- **Works on a phone and in dark mode:** every screen is checked at 390 px wide, with light, dark or device setting per browser.

## Screens

| Today | Dashboard |
|---|---|
| ![Today](docs/img/today.png) | ![Dashboard](docs/img/dashboard.png) |
| **Mochi, the AI assistant** | **AI order suggestions (learning)** |
| ![Mochi](docs/img/mochi.png) | ![AI order suggestions](docs/img/aiorders.png) |
| **Calendar** | **Sales upload** |
| ![Calendar](docs/img/calendar.png) | ![Upload](docs/img/upload.png) |
| **Inventory** | **Orders** |
| ![Inventory](docs/img/inventory.png) | ![Orders](docs/img/orders.png) |
| **Menu data** | **Attendance** |
| ![Menu data](docs/img/menudata.png) | ![Attendance](docs/img/attendance.png) |

<p align="center"><img src="docs/img/mobile.png" width="300" alt="Dashboard on a phone"></p>

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · PostgreSQL on PlanetScale · Vercel (Singapore) · Claude via the Anthropic API · next-intl · pdfkit · pdf-lib · nodemailer with Amazon SES · exceljs · Polar for billing. Local work and tests run on an embedded Postgres (PGlite), so nothing needs installing.

## Design choices worth reading

- **One Postgres database per environment, tenant id on every row.** Every query is scoped by tenant, SQL lives only in the library layer, and permissions are checked on the server for every action, not only in the UI.
- **The AI can suggest, not act.** Mochi reads through the same permission-scoped queries as the screens. Anything that changes data comes back as a card, and pressing it runs the normal action with its checks and change log. It does not reveal other stores, other brands or personal data, and does not invent numbers.
- **AI that has to earn its place.** Order suggestions stay locked until the AI beats the current method on that item's own history, because a wrong suggestion costs the owner money. Days that sold out are left out of learning, since sales understate demand on those days. See `excerpts/lib/aiorders.ts`.
- **Fast dashboards for big chains.** Dashboard results are cached per tenant and filter and dropped as soon as the database's newest write moves, from any server instance, so a 120-store brand does not recompute on every visit. See `excerpts/lib/dashcache.ts`.
- **A shared database that dev code cannot break.** The internal team console is shared by production and development, so its schema may only grow: anything that drops, renames or rewrites is refused before it runs, and a full copy is taken before a new schema version is applied. See `excerpts/lib/teamguard.ts`.
- **Security basics on by default.** Login attempts are limited per account and per address, unknown accounts take as long to reject as known ones, and the app sends a content security policy and the usual security headers.
- **Mail images are checked by their bytes, not by file name.** Uploads are sniffed for PNG, JPEG, GIF or WebP, size-capped, and sent inline as attachments. See `excerpts/lib/mailimages.ts`.
- **Logo handling is defensive.** Dimensions are read from the file header, SVG and WebP are converted to PNG before upload, and with no logo everything falls back to the default look. See `excerpts/lib/brand.ts`.
- **Plan limits are enforced where the action happens.** Marketing mail is counted per month and per send; order mail is logged but never blocked, so an order is never lost to a quota. Going over a limit only stops new additions; nothing that exists is deleted or locked.
- **Domain logic has tests.** About 690 tests cover stock math, purchasing, tax, plans, mail, the AI assistant's tools, AI order forecasts, the calendar, login limits and the team console, all on a real Postgres engine.

## Excerpts

| File | What it shows |
|---|---|
| `excerpts/lib/aiorders.ts` | AI order forecasts, stock-out masking and the per-item unlock rule |
| `excerpts/lib/units.ts` | Unit conversion helpers |
| `excerpts/lib/mailimages.ts` | Image sniffing, limits and storage for mail |
| `excerpts/lib/brand.ts` | Logo storage, size reading, limits |
| `excerpts/lib/dashcache.ts` | Per-tenant dashboard cache that empties itself when data changes |
| `excerpts/lib/teamguard.ts` | Add-only schema rule and automatic copies for a shared database |
| `excerpts/tests/*.test.ts` | Tests for the modules above |

These files depend on modules that are not included here, so they are for reading, not for running.

## License

Copyright © Stocky. All rights reserved. The excerpts and screenshots are shown for portfolio review only; please do not copy or redistribute them.
