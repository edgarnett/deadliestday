"""Road deaths by state and county per year, for the advocacy letter.

Usage: uv run python local_data.py folder_with_zips [first_year] -> local_data.json

Reads the FARS National CSV zips in the folder (default: the 10 most recent years found)
and counts people fatally injured (INJ_SEV 4) by crash state and county:
  all     every road death
  ped     pedestrians (PER_TYP 5)
  bike    bicyclists and other cyclists (PER_TYP 6, 7)
  kids    under 18 (AGE < 18; unknown ages, coded 998/999, are not counted as children)
  kidped  pedestrians under 18
County keys are 5-digit state+county codes. FARS county codes 997-999 (unknown) are counted
in the state totals but not in any county.
"""
import sys, zipfile, glob, os, re, json
import pandas as pd

METRICS = ["all", "ped", "bike", "kids", "kidped"]


def read(z, name, cols):
    m = next(n for n in z.namelist() if os.path.basename(n).upper() == name)
    with z.open(m) as f:
        df = pd.read_csv(f, encoding="latin-1", low_memory=False, usecols=lambda c: c.replace("\xef\xbb\xbf", "").upper() in cols)
    df.columns = [c.replace("\xef\xbb\xbf", "").upper() for c in df.columns]  # some years start with a byte-order mark
    return df


def deaths(per, acc):
    """One row per person killed, with the crash's state, county and names."""
    d = per[per.INJ_SEV == 4][["ST_CASE", "PER_TYP", "AGE"]].merge(acc, on="ST_CASE", how="left")
    out = pd.DataFrame({"state": d.STATE.astype(int), "county": d.COUNTY.astype(int)})
    out["all"] = 1
    out["ped"] = (d.PER_TYP == 5).astype(int)
    out["bike"] = d.PER_TYP.isin([6, 7]).astype(int)
    out["kids"] = (d.AGE < 18).astype(int)
    out["kidped"] = out.ped & out.kids
    out["statename"] = d.get("STATENAME")
    out["countyname"] = d.get("COUNTYNAME")
    return out


def county_name(raw):
    """'LOS ANGELES (37)' -> 'Los Angeles'. FARS appends the code in parentheses."""
    if not isinstance(raw, str):
        return None
    s = re.sub(r"\s*\(\d+\)\s*$", "", raw).strip()
    return s.title() or None


def summarize(frames):
    """frames: {year: deaths DataFrame} -> dict for local_data.json."""
    years = sorted(frames)
    states, counties = {}, {}
    for i, y in enumerate(years):
        d = frames[y]
        for st, g in d.groupby("state"):
            k = f"{st:02d}"
            rec = states.setdefault(k, {"name": None, "y": [[0] * len(METRICS) for _ in years]})
            rec["y"][i] = [int(g[m].sum()) for m in METRICS]
            if isinstance(g.statename.iloc[0], str):
                rec["name"] = g.statename.iloc[0]
        known = d[(d.county > 0) & (d.county < 997)]
        for (st, co), g in known.groupby(["state", "county"]):
            k = f"{st:02d}{co:03d}"
            rec = counties.setdefault(k, {"name": None, "y": [[0] * len(METRICS) for _ in years]})
            rec["y"][i] = [int(g[m].sum()) for m in METRICS]
            n = county_name(g.countyname.iloc[0])
            if n:
                rec["name"] = n  # latest year's spelling wins
    return dict(source="NHTSA FARS National CSV files", years=years, metrics=METRICS, states=states, counties=counties)


def main(folder, first=None):
    paths = sorted(glob.glob(os.path.join(folder, "*.zip")))
    year_of = lambda p: int(re.search(r"(\d{4})", os.path.basename(p)).group(1))
    years = sorted(year_of(p) for p in paths)
    first = int(first) if first else years[-10] if len(years) >= 10 else years[0]
    frames = {}
    for p in paths:
        y = year_of(p)
        if y < first:
            continue
        with zipfile.ZipFile(p) as z:
            acc = read(z, "ACCIDENT.CSV", {"ST_CASE", "STATE", "STATENAME", "COUNTY", "COUNTYNAME"})
            per = read(z, "PERSON.CSV", {"ST_CASE", "PER_TYP", "INJ_SEV", "AGE"})
        frames[y] = deaths(per, acc)
        print(y, len(frames[y]), "deaths")
    out = summarize(frames)
    json.dump(out, open("local_data.json", "w"), separators=(",", ":"))
    print(len(out["states"]), "states,", len(out["counties"]), "counties ->", "local_data.json")


if __name__ == "__main__":
    main(*sys.argv[1:3])
