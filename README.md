# Seattle Power

A small, unofficial Seattle City Light outage checker for GitHub Pages. Enter a street address such as `400 Broad St` or use the location button. No application server, package install, API key, map tiles, or third-party fonts are needed.

## Run locally

Use Node.js 22 or later, Rust 1.70 or later, and any static file server. The first build needs internet access.

```sh
node scripts/build.mjs
node scripts/outage-index.mjs
node --check docs/app.mjs && node --test
rustc --test scripts/index.rs -o .cache/index-test && .cache/index-test
python3 -m http.server 18743 --bind 127.0.0.1 --directory docs
```

Open [the local site](http://127.0.0.1:18743/). To rebuild from the downloaded address points, run `node scripts/build.mjs --cached`. After changing data sources, run a full build once to refresh the cache. Generated data is ignored by git. The integration tests require a completed build.

## Publish

Set the repository’s **Settings → Pages → Source** to **GitHub Actions**. The workflow tests and builds on pushes to main, on manual dispatch and monthly to refresh addresses and boundaries. It publishes only `docs/`. Use HTTPS for device location.

An additional job is scheduled every five minutes to check for changed outage boundaries. It skips publishing when the index is unchanged. For changed data it reuses the address files from a Pages artifact built from the same commit, rebuilding them if unavailable. Scheduled runs can be delayed. The browser always uses the live feed to decide which reports to check. Rerun `node scripts/outage-index.mjs` to refresh the local copy. Generated files stay out of git.

## Visit counts

Sign in to the [GoatCounter dashboard](https://seattlepower.goatcounter.com/) to see estimated visits by date. A visit means someone opened the page. The dashboard can’t tell how many searches they completed or identify individual people. [Sessions](https://www.goatcounter.com/help/sessions) use IP and browser information in memory for up to eight hours. A shared connection, a new device, privacy settings and content blockers can affect totals.

On the public HTTPS hosts `seattlepower.bariskasikci.org` and `power.bariskasikci.org`, a visible tab makes one low-priority [count request](https://www.goatcounter.com/help/pixel) after load and idle time. It uses a fixed path and omits cookies, referrer, URL parameters, locations, searches and results. The site loads no external analytics script. Local previews, Global Privacy Control and Do Not Track are excluded. There are no retries. Dashboard access is restricted to signed-in users. The only enabled collection option is Sessions. Individual pageviews, referrers, browser and OS breakdowns, location, language and screen size are disabled.

## How it works

- The build downloads [King County address points](https://www5.kingcounty.gov/sdc/?Layer=address_point) within the service region’s bounding box. It fills gaps from [Seattle’s Master Address File](https://www.arcgis.com/home/item.html?id=5ef414c3cf73436a84bff413129e67e7), excluding canceled and retired addresses and requiring a utility billing indicator for draft entries. County records take precedence. Rust groups the points into 259 small files. The first two digits share a single file. Three-digit numbers use 43 groups. Longer numbers subdivide those groups by the fourth digit, so earlier requests reveal no extra digits. Each compressed file is tested against a 32 KiB budget.
- Typing starts the outage and service-boundary requests in parallel. Suggestions appear as soon as the first digit matches, with Seattle addresses first for number-only searches. The browser fetches up to three shared address files as you type a house number, or one when you paste a full address. It reuses files when you backspace and filters streets and cities locally. Street abbreviations, common long forms and ZIP+4 codes work. Partial entries, missing directions or ordinals and single-letter street name corrections require selection. The [Allen School’s published address](https://www.cs.washington.edu/who-we-are/contact-us/) at 185 E Stevens Way NE uses the county point for the [same building](https://gis.maps.uw.edu/federated/rest/services/PublicData/PublicData/MapServer/12) at 3785 East Stevens Way NE. When buildings share a street address, the checker uses their spread to flag uncertain boundaries. The site sends no typed street, exact coordinates or apartment number to a search service. Like any web host, GitHub Pages can see file requests.
- **Remember this address on this device** saves one selected street address in this browser’s local storage. Anyone using the browser profile can see it. There is no search history, apartment number, location fix or result in the saved entry. On your next visit, press **Check** to look it up again. A new search leaves the saved address unchanged until you choose to replace it. **Forget** removes it.
- The [public outage feed](https://utilisocial.io/datacapable/v2/p/scl/map/events) describes reported areas. The browser checks the point against all rings, including holes. It reuses the response for at most a minute when you search again. An open result stays at the displayed check time until you run another check. **Check again** requests fresh data.
- During heavy activity City Light can supply pins without boundaries. The shared index holds full-precision polygon rings keyed by report ID, update time, start time, pin coordinates and customer count. Live polygons take precedence. New, changed or unindexed reports are resolved from City Light by ID, up to four requests at a time or eight when at least 16 boundaries are missing. The tab caches these extra public rings in session storage. They can be reused on reload only when the live feed confirms the same report version. These requests depend on the feed and do not contain the searched address.
- One matching area can confirm a reported outage. **No outage reported** requires a valid feed and a complete check of every active area at a covered location. Missing or invalid boundaries leave the result unverified. When the index is unavailable, resolving hundreds of reports individually can take longer.
- Coverage uses City Light’s [service area](https://www.arcgis.com/home/item.html?id=10cf67329cf641919d31ab1ca9bcc60a) and [electrical network boundaries](https://www.arcgis.com/home/item.html?id=501c4a9dd5714b0aa73edbc7d706d6c3). The app flags uncertain edges and limited network coverage. Addresses outside the downloaded region may simply have no match.

[City Light’s map](https://www.seattle.gov/city-light/outages) is approximate, updates about every five minutes and omits some underground networks. A report cannot confirm an individual meter’s power. Call Seattle City Light at (206) 684-3000 to report an outage.

Inspired by [codeforkjeff/scl-outage](https://github.com/codeforkjeff/scl-outage). Public data comes from Seattle City Light, the City of Seattle and [King County GIS](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights). Data is provided as available without warranties. Do not resell King County data.
