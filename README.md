# Seat With Us

Find-your-table pages for **Ashinsana & Pasindu**: the wedding on 10 December 2026 and the homecoming on 13 December 2026. A guest scans the QR code, types their name and sees their table number.

| | URL | QR code |
|---|---|---|
| Wedding | https://rukshan99.github.io/seat-with-us/wedding/ | `public/qr/wedding.png` |
| Homecoming | https://rukshan99.github.io/seat-with-us/homecoming/ | `public/qr/homecoming.png` |
| Either (chosen by today's date in Sri Lanka) | https://rukshan99.github.io/seat-with-us/ | `public/qr/site.png` |

The site is static: plain HTML, CSS and a little JavaScript, built with Vite and hosted on GitHub Pages. There's no server and no login, and it works offline once a phone has opened it.

- Design brief and the reasoning behind each decision: [`docs/DESIGN.md`](docs/DESIGN.md)
- Research that informed it: [`docs/inspiration/README.md`](docs/inspiration/README.md)

---

## Update the guest list

The site reads two generated files, `src/data/wedding.json` and `src/data/homecoming.json`, made from the seating spreadsheet:

```bash
npm run import-guests -- "/path/to/Wedding_Guest_List.xlsx"
```

Sheets whose names contain **Wedding** or **Homecoming** belong to that event. When a workbook has several for one event (a planning list, a draft, the final chart), the importer ignores sheets with no table numbers, prefers the one named **Final**, and otherwise changes nothing and asks you to choose with `--sheet "Sheet name"`. An event with no usable sheet is left as it is. The importer prints a summary and anything worth a second look, for example:

```
wedding  414 parties, 433 guests, 414 with a table (from "Wedding Final Table Arrangement", seating chart)
  ! table 3: reserved for band, not published
```

Check the result locally (see below), then commit and push the JSON. The site updates itself within a couple of minutes.

**Everything in the name column is public**, so write each name the way the guest would want to see it. The spreadsheet itself is never committed (`*.xlsx` is git-ignored). Two layouts are understood:

**Seating chart** (the final arrangement): blocks of tables side by side, a `Table No` / `Guest Name` header over each, the table number in the block's first row and one row per seat.

| In the chart | On the site |
|---|---|
| `Mr. Moji Jayamaha & Family` on three rows of table 2 | One entry, **party of three**, table 2 |
| `Mr& Mrs.Nelum`, `Mr.Asanka`, `Dinal withanage` | Tidied to `Mr. & Mrs. Nelum`, `Mr. Asanka`, `Dinal Withanage` |
| `For Band`, `For Camera Crew` | Not published (reserved table) |
| `Son of …`, `Daughter of …` | Not published; children find the table through their parent |
| The seat count beside each table | Checked against the names; a mismatch is printed |
| The same name at two tables | Both published; the guest sees both and chooses. Printed as a warning |

Guests don't need to type the title: "Iraj" finds **Mr. Iraj Gunathilaka**.

**Fixes the spreadsheet doesn't have yet** go in [`scripts/guest-corrections.json`](scripts/guest-corrections.json), so they survive the next import. For example, a guest listed at two tables:

```json
{ "remove": "Mr. Dhanushka Kumara", "table": "35", "why": "moved to 44 with Gehan Jayalath" }
```

Or a late guest who isn't in the spreadsheet (add `"party": 3` for a family):

```json
{ "add": "Ms. Rebecca Jayasundara", "table": "25", "why": "late addition" }
```

Each import prints the corrections it applied, and says when one no longer matches anything (the spreadsheet has caught up), so it can be deleted.

**Planning sheet** (the original guest list): parties under group headings, with `No.`, `Name / Relation`, `Quantity` and `Table No.` columns.

| In the spreadsheet | On the site |
|---|---|
| `Parakkarama / Achini` | **Parakkarama & Achini**. Either name finds them. |
| `Hichchi Ayya (Ranjith)` | **Hichchi Ayya**, with *Ranjith* shown underneath. Searching "Ranjith" finds them. |
| Quantity `0` | Left out (declined). |
| Empty table number | "Your seat is being arranged. An usher at the entrance will walk you to it." |
| Group heading, e.g. `Pasindu's Guests` | Not shown or published. Only used to keep each party's id stable between updates. |

Guests who looked themselves up earlier see their card again when they reopen the page. If their table changes in a later update, the card updates automatically.

## Run it locally

You need Node.js 20 or newer.

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173/seat-with-us/wedding/. To try the production build, which includes offline support:

```bash
npm run build && npm run preview
```

```bash
npm test
```

The tests check the name matching (typos, accents, Sri Lankan spellings, people with the same name, and that every guest can find themselves, with or without their title), the spreadsheet import, and decode every QR image (including the posters shrunk and blurred as if seen from a few metres) to confirm it points at the live URL.

To see the phone layout, use your browser's device toolbar, or open the dev server from your phone on the same Wi-Fi: run `npm run dev -- --host` and use the network address it prints.

## How deployment works

Every push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):

1. installs dependencies (`npm ci`)
2. runs the tests. **If any fail, nothing is deployed.**
3. builds the site into `dist/`
4. publishes `dist/` to GitHub Pages

One-time setup: in the repository on GitHub, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**. You can watch each run under the **Actions** tab, and re-run the latest one from there with **Run workflow**.

The site lives under the `/seat-with-us/` path. That's set once as `base` in `vite.config.js`, and every link and asset path is built from it.

## Regenerate the QR codes

The QR codes and print signs are generated from the URL in `src/events.js` (`SITE_URL`).

```bash
npm run qr
```

To use a different address (for example after renaming the repository or adding a custom domain), update `SITE_URL` in `src/events.js` and `base` in `vite.config.js`, then:

```bash
npm run qr
```

```bash
npm test
```

The test decodes every QR image and fails if any still points at the old address. You can also generate codes for an address without changing the site, for example `npm run qr -- https://example.com/seat-with-us/`.

What you get in `public/qr/`:

| File | Use |
|---|---|
| `wedding.png`, `homecoming.png`, `site.png` (+ `.svg`) | Screens, WhatsApp, digital invitations |
| `print/<event>-qr.png` | 3000 px code for the invitation designer to place |
| `print/<event>-poster.pdf` | **Entrance poster. Send this to the printer.** A3, and prints sharp at A2 or A1 too (same proportions) |
| `print/<event>-poster.svg` / `.png` | The same poster as vector, and as an A3 300 dpi image for printers that prefer images |
| `print/<event>-sign.svg` / `.png` | A6 table sign (vector, and 300 dpi) |

The posters lead with "Find your table" and a code 17 cm wide at A3 (24 cm at A2). Phones scan from about ten times the code's width, so guests can scan from 1.5 to 2.5 m away; A2 is a good size on an easel. Ask for matt rather than glossy lamination: glare from venue lights is the most common reason a code won't scan.

`npm run qr` regenerates the SVG and PNG files. To remake a PDF after a change, open the poster SVG in Chrome, print with **Paper size: A3**, **Margins: None** and **Background graphics** on, and save as PDF.

Printing tips: print the code dark on light, even on the burgundy homecoming material (the posters and signs already include a light panel for this). Scan a test print with an older phone before printing the full run.

## Other generated assets

| Command | Regenerates |
|---|---|
| `npm run art` | `src/art/petals.svg` (the petal artwork) and `src/art/and.svg` (the script "and") |
| `npm run images` | Favicon, home-screen icon, link previews in `public/og/`, and the photos on the page in `src/photos/` |

All of them run in plain Node, with no browser or design tools needed.

### Photos

Each event uses up to three engagement photos, chosen in `src/events.js` under `photos`:

| Key | Where it appears |
|---|---|
| `preview` | The link preview when the URL is shared on WhatsApp or iMessage |
| `petal` | Printed on the large petal on the landing page, toned to the theme (olive at the wedding, rose at the homecoming). `petalBox` places it on the petal and `petalFaces` says where the faces are, so they stay in the soft focus. |
| `keepsake` | The small print under the result card, captioned "Thank you for celebrating with us". It loads only once a result is shown. |

The sources are `assets/photos/<id>.jpg`, 1800 px copies of the shoot. To use a different photo:
1. Add its 1800 px copy to `assets/photos/`.
2. Put its id in `src/events.js`.
3. Run `npm run images`.

## Project layout

```
index.html, wedding/, homecoming/   page shells; content comes from vite/template.js
src/
  main.js          search box, suggestions, escort-card reveal, remembered result
  search.js        forgiving name matching (pure functions, tested)
  events.js        names, dates, venues, site URL
  styles/main.css  both themes, layout, motion
  data/*.json      generated guest lists
  art/*.svg        generated artwork
vite/
  template.js      the HTML for each page
  plugins.js       page rendering, inlined CSS and font preloads, service worker
  sw-template.js   offline support
scripts/           guest import, artwork, icons, QR codes
tests/             name matching and QR tests
docs/              design brief, research, invitation references
```

## Copyright

© 2026 Rukshan Jayasekara. **All rights reserved.** This repository is public so the site can be hosted on GitHub Pages, but it is published for viewing only. The code, artwork and design may not be copied or reused without written permission. See [`LICENSE`](LICENSE).

The engagement photographs, guest data and invitation designs belong to their respective owners. The fonts (Cormorant Garamond, Jost, Pinyon Script) are by their authors under the SIL Open Font License 1.1.
