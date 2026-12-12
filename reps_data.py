"""Current members of Congress and state legislators, for the advocacy letter.

Usage: uv run python reps_data.py [openstates_people_folder] -> reps.json

Sources (both public domain):
  Congress:  unitedstates/congress-legislators, legislators-current.json
             https://github.com/unitedstates/congress-legislators
  States:    Open States people data, one YAML file per legislator
             https://github.com/openstates/people  (data/<state>/legislature/*.yml)

Without a folder argument the script makes a shallow, sparse clone of openstates/people
into ./.cache/openstates-people (needs git). Rerun it whenever legislators change, then
rerun build_site.py.
"""
import sys, os, glob, json, datetime, subprocess, urllib.request
import yaml

LEGISLATORS_URL = "https://raw.githubusercontent.com/unitedstates/congress-legislators/gh-pages/legislators-current.json"
OPENSTATES_GIT = "https://github.com/openstates/people.git"

# The Census geocoder's default ("Current") vintage moves to the next Congress's district
# lines before that Congress is sworn in. Pin the vintage whose congressional-district layer
# matches the members in legislators-current.json. Vintages: geocoding.geo.census.gov/geocoder/vintages?benchmark=4
GEOCODER_VINTAGE = {119: "ACS2025_Current", 120: "ACS2026_Current"}

STATES = {  # USPS code -> FIPS
    "AL": "01", "AK": "02", "AZ": "04", "AR": "05", "CA": "06", "CO": "08", "CT": "09", "DE": "10", "DC": "11",
    "FL": "12", "GA": "13", "HI": "15", "ID": "16", "IL": "17", "IN": "18", "IA": "19", "KS": "20", "KY": "21",
    "LA": "22", "ME": "23", "MD": "24", "MA": "25", "MI": "26", "MN": "27", "MS": "28", "MO": "29", "MT": "30",
    "NE": "31", "NV": "32", "NH": "33", "NJ": "34", "NM": "35", "NY": "36", "NC": "37", "ND": "38", "OH": "39",
    "OK": "40", "OR": "41", "PA": "42", "RI": "44", "SC": "45", "SD": "46", "TN": "47", "TX": "48", "UT": "49",
    "VT": "50", "VA": "51", "WA": "53", "WV": "54", "WI": "55", "WY": "56",
}


def congress_number(day):
    """The Congress sitting on a given date (a Congress starts on Jan 3 of an odd year)."""
    y = day.year - 1 if day.year % 2 == 1 and (day.month, day.day) < (1, 3) else day.year
    return (y - 1789) // 2 + 1


def federal(legislators):
    out = []
    for p in legislators:
        t = p["terms"][-1]
        out.append({k: v for k, v in dict(
            name=p["name"].get("official_full") or f'{p["name"]["first"]} {p["name"]["last"]}',
            last=p["name"]["last"],
            chamber=t["type"],  # sen | rep
            state=t["state"],
            district=t.get("district"),  # House only; 0 = at large
            party=t.get("party"),
            url=t.get("url"),
            contact_form=t.get("contact_form"),
            phone=t.get("phone"),
            address=t.get("address"),
        ).items() if v is not None})
    return out


def current_role(person, today):
    for r in person.get("roles", []):
        start, end = str(r.get("start_date") or "0000"), str(r.get("end_date") or "9999")
        if start <= today <= end and r.get("type") in ("upper", "lower", "legislature"):
            return r
    return None


def state_legislator(person, today):
    r = current_role(person, today)
    if not r:
        return None
    offices = person.get("offices") or []
    cap = next((o for o in offices if o.get("classification") == "capitol"), offices[0] if offices else {})
    party = (person.get("party") or [{}])[0].get("name")
    links = person.get("links") or []
    return {k: v for k, v in dict(
        name=person["name"],
        last=person.get("family_name") or person["name"].split()[-1],
        chamber=r["type"],  # upper | lower | legislature (unicameral: Nebraska, DC council)
        district=str(r["district"]),
        party=party,
        email=person.get("email") or cap.get("email"),
        phone=cap.get("voice"),
        address=cap.get("address"),
        url=links[0]["url"] if links else None,
    ).items() if v}


def states(folder, today):
    out = {}
    for st, fips in STATES.items():
        rows = []
        for f in sorted(glob.glob(os.path.join(folder, "data", st.lower(), "legislature", "*.yml"))):
            with open(f, encoding="utf8") as fh:
                rec = state_legislator(yaml.safe_load(fh), today)
            if rec:
                rows.append(rec)
        out[st] = rows
    return out


def clone_openstates(dest):
    if not os.path.isdir(os.path.join(dest, ".git")):
        subprocess.run(["git", "clone", "--depth", "1", "--filter=blob:none", "--sparse", OPENSTATES_GIT, dest], check=True)
    else:
        subprocess.run(["git", "-C", dest, "pull", "--depth", "1"], check=True)
    subprocess.run(["git", "-C", dest, "sparse-checkout", "set", "--no-cone", "/data/*/legislature/"], check=True)
    return dest


def main(folder=None):
    today = datetime.date.today()
    with urllib.request.urlopen(LEGISLATORS_URL) as r:
        fed = federal(json.load(r))
    folder = folder or clone_openstates(os.path.join(".cache", "openstates-people"))
    st = states(folder, today.isoformat())
    congress = congress_number(today)
    out = dict(built=today.isoformat(), congress=congress, geocoder_vintage=GEOCODER_VINTAGE.get(congress, "Current_Current"),
               federal=fed, states=st)
    json.dump(out, open("reps.json", "w", encoding="utf8"), separators=(",", ":"), ensure_ascii=False)
    print(len(fed), "members of Congress,", sum(len(v) for v in st.values()), "state legislators -> reps.json")


if __name__ == "__main__":
    main(*sys.argv[1:2])
