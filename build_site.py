"""Merge the analysis outputs and US state outlines into site/template.html -> site/index.html,
and write one data file per state for the letter tool -> site/letter/<USPS>.json."""
import json, os

ped = json.load(open("site_data.json", encoding="utf8"))        # halloween_deadliest.py
road = json.load(open("site_data_all.json", encoding="utf8"))   # halloween_all.py
states = json.load(open("us_states.json", encoding="utf8"))
users = json.load(open("road_types.json", encoding="utf8"))                # road_types.py
local = json.load(open("local_data.json", encoding="utf8"))     # local_data.py
reps = json.load(open("reps.json", encoding="utf8"))            # reps_data.py

FIPS = {"AL": "01", "AK": "02", "AZ": "04", "AR": "05", "CA": "06", "CO": "08", "CT": "09", "DE": "10", "DC": "11",
        "FL": "12", "GA": "13", "HI": "15", "ID": "16", "IL": "17", "IN": "18", "IA": "19", "KS": "20", "KY": "21",
        "LA": "22", "ME": "23", "MD": "24", "MA": "25", "MI": "26", "MN": "27", "MS": "28", "MO": "29", "MT": "30",
        "NE": "31", "NV": "32", "NH": "33", "NJ": "34", "NM": "35", "NY": "36", "NC": "37", "ND": "38", "OH": "39",
        "OK": "40", "OR": "41", "PA": "42", "RI": "44", "SC": "45", "SD": "46", "TN": "47", "TX": "48", "UT": "49",
        "VT": "50", "VA": "51", "WA": "53", "WV": "54", "WI": "55", "WY": "56"}


def rnd(c):
    return [rnd(x) for x in c] if isinstance(c[0], list) else [round(c[0], 2), round(c[1], 2)]


def letter_files(local, reps):
    """{usps: dict} with the state's FARS figures, its counties and its representatives."""
    out = {}
    for usps, fips in FIPS.items():
        st = local["states"].get(fips)
        if not st:
            continue
        out[usps] = dict(
            usps=usps, fips=fips, years=local["years"], metrics=local["metrics"],
            state=st, counties={k: v for k, v in local["counties"].items() if k[:2] == fips},
            federal=[p for p in reps["federal"] if p["state"] == usps],
            legislators=reps["states"].get(usps, []),
            reps_built=reps["built"],
        )
    return out


def main():
    for f in states["features"]:
        f["geometry"]["coordinates"] = rnd(f["geometry"]["coordinates"])
    os.makedirs("site/letter", exist_ok=True)
    for usps, d in letter_files(local, reps).items():
        json.dump(d, open(f"site/letter/{usps}.json", "w", encoding="utf8"), separators=(",", ":"), ensure_ascii=False)
    data = dict(pedcal=ped["cal"], weekday=ped["weekday"], years=ped["years"],
                roadcal=road["cal"], pts=road["pts"], types=road["types"], n_days=road["n_days"],
                states=states, usertypes=users,
                letter=dict(congress=reps["congress"], vintage=reps["geocoder_vintage"], built=reps["built"]))
    t = open("site/template.html", encoding="utf8").read()
    t = t.replace("__SHARE__", open("site/share.js", encoding="utf8").read())
    t = t.replace("__LETTER__", open("site/letter.js", encoding="utf8").read())
    open("site/index.html", "w", encoding="utf8").write(t.replace("__DATA__", json.dumps(data, separators=(",", ":"))))


if __name__ == "__main__":
    main()
