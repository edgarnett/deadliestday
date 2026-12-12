"""Tests for local_data.py, reps_data.py and the letter files in build_site.py. Run: uv run pytest"""
import datetime, json, os, sys, importlib

import pandas as pd
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import local_data, reps_data  # noqa: E402


def fars(rows_acc, rows_per):
    return pd.DataFrame(rows_acc), pd.DataFrame(rows_per)


def test_deaths_counts_only_fatal_and_classifies_people():
    acc, per = fars(
        [dict(ST_CASE=1, STATE=6, STATENAME="California", COUNTY=67, COUNTYNAME="SACRAMENTO (67)"),
         dict(ST_CASE=2, STATE=6, STATENAME="California", COUNTY=999, COUNTYNAME="Unknown (999)")],
        [dict(ST_CASE=1, PER_TYP=1, INJ_SEV=4, AGE=40),   # driver killed
         dict(ST_CASE=1, PER_TYP=5, INJ_SEV=4, AGE=8),    # child pedestrian killed
         dict(ST_CASE=1, PER_TYP=2, INJ_SEV=3, AGE=30),   # injured, not killed
         dict(ST_CASE=2, PER_TYP=6, INJ_SEV=4, AGE=999)], # cyclist, age unknown
    )
    d = local_data.deaths(per, acc)
    assert len(d) == 3
    assert d.ped.sum() == 1 and d.bike.sum() == 1 and d.kids.sum() == 1 and d.kidped.sum() == 1


def test_summarize_keeps_unknown_counties_in_state_totals_only():
    acc, per = fars(
        [dict(ST_CASE=1, STATE=6, STATENAME="California", COUNTY=67, COUNTYNAME="SACRAMENTO (67)"),
         dict(ST_CASE=2, STATE=6, STATENAME="California", COUNTY=999, COUNTYNAME="Unknown (999)")],
        [dict(ST_CASE=1, PER_TYP=5, INJ_SEV=4, AGE=8), dict(ST_CASE=2, PER_TYP=1, INJ_SEV=4, AGE=50)],
    )
    d = local_data.deaths(per, acc)
    out = local_data.summarize({2023: d.iloc[0:0], 2024: d})
    assert out["years"] == [2023, 2024]
    assert out["states"]["06"]["y"] == [[0, 0, 0, 0, 0], [2, 1, 0, 1, 1]]
    assert out["states"]["06"]["name"] == "California"
    assert list(out["counties"]) == ["06067"]
    assert out["counties"]["06067"] == {"name": "Sacramento", "y": [[0, 0, 0, 0, 0], [1, 1, 0, 1, 1]]}


def test_county_name():
    assert local_data.county_name("LOS ANGELES (37)") == "Los Angeles"
    assert local_data.county_name(None) is None


@pytest.mark.parametrize("day,congress", [
    (datetime.date(2026, 12, 12), 119), (datetime.date(2027, 1, 2), 119),
    (datetime.date(2027, 1, 3), 120), (datetime.date(2025, 1, 3), 119), (datetime.date(2024, 6, 1), 118)])
def test_congress_number(day, congress):
    assert reps_data.congress_number(day) == congress


def test_state_legislator_uses_current_role_and_capitol_office():
    person = dict(
        name="Akilah Weber Pierson", family_name="Weber Pierson", email="senator.weber@senate.ca.gov",
        party=[{"name": "Democratic"}],
        roles=[dict(type="upper", district="39", start_date="2024-12-02"),
               dict(type="lower", district="79", start_date="2021-04-19", end_date="2024-12-01")],
        offices=[dict(classification="district", address="San Diego", voice="619"),
                 dict(classification="capitol", address="Sacramento", voice="916")],
        links=[{"url": "https://sd39.senate.ca.gov/"}])
    r = reps_data.state_legislator(person, "2026-12-12")
    assert r == dict(name="Akilah Weber Pierson", last="Weber Pierson", chamber="upper", district="39", party="Democratic",
                     email="senator.weber@senate.ca.gov", phone="916", address="Sacramento", url="https://sd39.senate.ca.gov/")
    assert reps_data.state_legislator(person, "2022-01-01")["district"] == "79"
    assert reps_data.state_legislator({**person, "roles": person["roles"][1:]}, "2026-12-12") is None


def test_federal_slims_records():
    rec = dict(name=dict(first="Maria", last="Cantwell", official_full="Maria Cantwell"),
               terms=[dict(type="rep", state="WA", district=2), dict(type="sen", state="WA", party="Democrat",
                      url="https://www.cantwell.senate.gov", contact_form="https://x/contact", phone="202")])
    assert reps_data.federal([rec]) == [dict(name="Maria Cantwell", last="Cantwell", chamber="sen", state="WA", party="Democrat",
                                              url="https://www.cantwell.senate.gov", contact_form="https://x/contact", phone="202")]


def test_letter_files_split_by_state():
    cwd = os.getcwd()
    os.chdir(ROOT)
    try:
        build_site = importlib.import_module("build_site")
    finally:
        os.chdir(cwd)
    local = dict(years=[2024], metrics=local_data.METRICS,
                 states={"06": {"name": "California", "y": [[5, 1, 0, 0, 0]]}, "11": {"name": "District of Columbia", "y": [[2, 1, 0, 0, 0]]}},
                 counties={"06067": {"name": "Sacramento", "y": [[3, 1, 0, 0, 0]]}, "11001": {"name": "District Of Columbia", "y": [[2, 1, 0, 0, 0]]}})
    reps = dict(built="2026-12-12", federal=[dict(name="A", state="CA", chamber="sen"), dict(name="B", state="DC", chamber="rep", district=0)],
                states={"CA": [dict(name="C", chamber="upper", district="8")], "DC": []})
    files = build_site.letter_files(local, reps)
    assert set(files) == {"CA", "DC"}
    assert list(files["CA"]["counties"]) == ["06067"]
    assert [p["name"] for p in files["CA"]["federal"]] == ["A"]
    assert files["DC"]["legislators"] == []


def test_checked_in_data_matches_national_totals():
    """local_data.json state totals add up to the same national totals as road_types.json."""
    local = json.load(open(os.path.join(ROOT, "local_data.json")))
    types = json.load(open(os.path.join(ROOT, "road_types.json")))
    for i, y in enumerate(local["years"]):
        assert sum(s["y"][i][0] for s in local["states"].values()) == sum(types["years"][str(y)].values())
