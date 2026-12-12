# DeadliestDay.org

Halloween (October 31) is the deadliest day of the year for child pedestrians in the US.
This repo holds the analysis and the static site behind [deadliestday.org](https://deadliestday.org).

Data: NHTSA [Fatality Analysis Reporting System (FARS)](https://www.nhtsa.gov/research-data/fatality-analysis-reporting-system-fars), National CSV files, 2000–2024.

## Reproduce

The FARS zips (about 600 MB) are not in the repo. Download one National CSV zip per year into a folder:

```
https://static.nhtsa.gov/nhtsa/downloads/FARS/<year>/National/FARS<year>NationalCSV.zip
```

Then, with [uv](https://docs.astral.sh/uv/):

```
uv run python halloween_deadliest.py <folder>   # per-day child pedestrian deaths, weekday table -> site_data.json
uv run python halloween_all.py <folder>         # all road deaths, map points -> site_data_all.json
uv run python halloween_compare.py <folder>     # Halloween vs other days (prints)
uv run python local_data.py <folder>            # road deaths by state and county, last 10 years -> local_data.json
uv run python reps_data.py                      # current legislators -> reps.json (needs network and git)
uv run python build_site.py                     # -> site/index.html and site/letter/<state>.json
uv run python build_social.py                   # -> social/bluesky.png (needs Microsoft Edge)
```

`halloween_ped_all.py` is the all-ages version of the original child-pedestrian script. The `site_data*.json` files are checked in, so `build_site.py` runs without the zips.

The site is `site/index.html` plus one small JSON file per state in `site/letter/`, which the letter tool loads on demand. Copy both to `deploy/`, which also holds `og.png`, (`cp site/index.html deploy/ && cp -r site/letter deploy/`).

## Deploy

The live site is a Cloudflare Worker that serves the files in `deploy/` (see `wrangler.jsonc`). It is connected to this repo through Cloudflare Workers Builds, so a merge to `main` publishes `deploy/` within a minute or two. Pushes to any other branch, including pull request branches, only build a preview on a workers.dev link, which Cloudflare posts on the pull request; nothing goes live until the pull request is merged. There is no build step on Cloudflare: after changing the site, run `build_site.py` and copy `site/index.html` and `site/letter/` into `deploy/` before committing.

## Letter tool

The "Write to your representatives" section turns a street address into an editable letter:

1. The browser sends the address to the [U.S. Census geocoder](https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html) (free, no key; called with JSONP because it does not allow CORS). It returns the county, congressional district and state legislative districts. A ZIP code alone does not geocode; without an address the user can pick a state and get statewide figures and senators.
2. The page loads `letter/<state>.json`: FARS deaths for the state and each county, 2015–2024 (`local_data.py`), plus members of Congress from [congress-legislators](https://github.com/unitedstates/congress-legislators) and state legislators from [Open States](https://github.com/openstates/people) (`reps_data.py`).
3. The letter cites only figures from those files and the site's own Halloween data. Tests check that every number in a drafted letter comes from the data (`node --test tests/*.test.mjs`, `uv run pytest`).

Maintenance:

- The letter's specific asks are in `ASKS` in `site/letter.js`: the Complete Streets Act of 2025 (S. 1953 / H.R. 3712, 119th Congress) for members of Congress, and AAMVA's model Intelligent Speed Assistance Act (approved January 2026) for state legislators. Bills in the 119th Congress die on January 3, 2027; update the bill numbers once they are reintroduced.
- Rerun `reps_data.py` and `build_site.py` when legislators change, and at least when a new Congress is sworn in (next: January 3, 2027).
- `GEOCODER_VINTAGE` in `reps_data.py` pins the geocoder vintage whose congressional districts match the sitting Congress, because the default vintage switches to the next Congress's lines before it takes office. If the lines do not match, the page leaves out the House member rather than guess.
- Connecticut's current Census counties are planning regions, while FARS still codes the old eight counties, so Connecticut letters use statewide figures. The same fallback applies to any county code FARS does not have.
- State legislative districts are matched by name. Most states use plain numbers; New Hampshire floterial districts and a few oddly named districts may not match, in which case the page says so.

## Method notes

- Deaths are people with injury severity "fatal" (died within 30 days), counted by crash date.
- Pedestrians are FARS person type 5. Children are under 18; unknown ages are not counted as children.
- Single-weekday comparisons rest on 3–4 Halloweens each, so they are suggestive only.
- The 6 pm–midnight ratios in the site's comparison chart are typed in from the output of `halloween_compare.py`.

## Licenses

Code: MIT, see `LICENSE`. FARS data is a US government work in the public domain. State outlines in `us_states.json` come from [PublicaMundi/MappingAPI](https://github.com/PublicaMundi/MappingAPI) and derive from US Census boundaries.
