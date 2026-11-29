# V11 suite (point 15) : la réponse « estimated-timetable » de PRIM → les rames en circulation
from datetime import datetime, timezone

import rames as R

NOW = datetime(2026, 11, 30, 18, 46, 41, tzinfo=timezone.utc).timestamp()
QUAYS = {"1": (2.3375, 48.8824, "Pigalle"), "2": (2.3377, 48.8785, "Saint-Georges"), "3": (2.3385, 48.8761, "Notre-Dame-de-Lorette"),
         "4": (2.3325, 48.8765, "Trinité - d'Estienne d'Orves")}
LINES = {"C01382": {"id": "line:IDFM:C01382", "code": "12", "mode": "metro", "color": "#00643C", "text_color": "#FFFFFF"}}


def iso(sec):
    return datetime.fromtimestamp(NOW + sec, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def call(q, sec, aimed=None):
    return {"StopPointRef": {"value": f"STIF:StopPoint:Q:{q}:"}, "ExpectedArrivalTime": iso(sec), "ExpectedDepartureTime": iso(sec + 20),
            "AimedArrivalTime": iso(aimed if aimed is not None else sec)}


def et(*journeys):
    return {"Siri": {"ServiceDelivery": {"EstimatedTimetableDelivery": [{"EstimatedJourneyVersionFrame": [{"EstimatedVehicleJourney": list(journeys)}]}]}}}


def journey(ref, calls, line="C01382", dest="Mairie d'Issy"):
    return {"LineRef": {"value": f"STIF:Line::{line}:"}, "DestinationName": [{"value": dest}],
            "FramedVehicleJourneyRef": {"DatedVehicleJourneyRef": ref}, "EstimatedCalls": {"EstimatedCall": calls}}


def test_rame_between_previous_and_next_stop():
    data = et(journey("RATP:1", [call(1, -50), call(2, 40, aimed=-80), call(3, 160), call(4, 280)]))
    [r] = R.parse_et(data, QUAYS, LINES, NOW)
    assert r["code"] == "12" and r["dest"] == "Mairie d'Issy"
    assert r["prev"]["name"] == "Pigalle" and r["next"]["name"] == "Saint-Georges" and r["after"]["name"] == "Notre-Dame-de-Lorette"
    assert r["delay"] == 2
    assert [c["name"] for c in r["calls"]][:2] == ["Saint-Georges", "Notre-Dame-de-Lorette"]


def test_unknown_lines_and_quays_are_skipped():
    data = et(journey("BUS:1", [call(1, 30), call(2, 90)], line="C00001"), journey("RATP:2", [{"StopPointRef": {"value": "STIF:StopPoint:Q:999:"}, "ExpectedArrivalTime": iso(30)}]))
    assert R.parse_et(data, QUAYS, LINES, NOW) == []


def test_not_yet_left_its_terminus():
    data = et(journey("RATP:3", [call(1, 600), call(2, 700)]))
    assert R.parse_et(data, QUAYS, LINES, NOW) == []


def test_load_quays_keeps_rail_metro_tram():
    rows = [{"arrid": "1", "arrtype": "metro", "arrname": "Pigalle", "arrgeopoint": {"lon": 2.3, "lat": 48.8}},
            {"arrid": "2", "arrtype": "bus", "arrname": "X", "arrgeopoint": {"lon": 2.3, "lat": 48.8}}]
    assert R.load_quays(rows) == {"1": (2.3, 48.8, "Pigalle")}


def test_in_box():
    r = {"prev": None, "next": {"lon": 2.33, "lat": 48.87}}
    assert R.in_box(r, (2.3, 48.8, 2.4, 48.9)) and not R.in_box(r, (2.0, 48.0, 2.1, 48.1))
