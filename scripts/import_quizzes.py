"""Parse Quizizz / Wayground Excel (.xlsx) or CSV exports and compute
overall multi-day quiz rankings, updating:
  - data/quizzes.json & data/quizzes.js (per-day + combined quiz results)
  - data/scores.json  & data/scores.js  (syncs 'quizzes' column out of total possible Qs)

Usage:
    python scripts/import_quizzes.py path/to/quiz.xlsx
    python scripts/import_quizzes.py path/to/quiz.csv
    python scripts/import_quizzes.py --raw-csv path/to/combined_quizzes.csv --reset
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import os
import re
import sys
from typing import Dict, List, Optional, Tuple

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROSTER_CSV = os.path.join(ROOT_DIR, "data", "students.csv")
QUIZZES_JSON = os.path.join(ROOT_DIR, "data", "quizzes.json")
QUIZZES_JS = os.path.join(ROOT_DIR, "data", "quizzes.js")
SCORES_JSON = os.path.join(ROOT_DIR, "data", "scores.json")
SCORES_JS = os.path.join(ROOT_DIR, "data", "scores.js")

# Exact alias -> SRU Roll No overrides for Quizizz nicknames / alternate spellings
EXACT_ALIASES: Dict[str, str] = {
    # G.Amruthavarshini
    "gundarapu amruthavarshini": "2503A51117",
    # Podari Deekshitha
    "poodari deekshitha": "2503A51532",
    "podari deekshitha": "2503A51532",
    # P.Vaishnavi
    "palumaru vaishnavi": "2503A52856",
    # A.ShravikaReddy
    "aileni shravika reddy": "2503A51518",
    "aileni shravika": "2503A51518",
    "aileni reddy": "2503A51518",
    "shravika aileni": "2503A51518",
    # Jani Sai Mani Teja
    "saimaniteja": "2503A51544",
    "jana teja": "2503A51544",
    "jani sai mani teja": "2503A51544",
    # KOMALLA AKSHAY REDDY
    "akshay reddy": "2503A51510",
    "komalla reddy": "2503A51510",
    "komalla akshay reddy": "2503A51510",
    # Ch.Thanmay
    "chitamatathanmay": "2503A52027",
    "chitamata thanmay": "2503A52027",
    # G.Krushitha Reddy
    "krushitha": "2503A52619",
    "ganta reddy": "2503A52619",
    "ganta krushitha reddy": "2503A52619",
    "polimera rishitha": "2503A52619",
    # G.Tejaswini
    "gaddamidi tejaswini": "2503A52291",
    # Soma Likith
    "soma likith": "2503A51003",
    # Pritam Kumar
    "pritam kumar": "2503A52869",
    # Apuri Harshitha
    "apuri harshitha": "2503A51156",
    # Moola Chaitra Sai
    "moola chaitra sai": "2503A52919",
    "moola sai": "2503A52919",
    # Nitish Kumar Ishar
    "nitish ishar": "2503A51698",
    "nitish kumar ishar": "2503A51698",
    # Bachu Tharuni sai
    "bachu tharuni sai": "2503A51309",
    "bachu sai": "2503A51309",
    # Mohammad Sameer
    "mohammad sameer": "2503A52209",
    # ARSHIYA TASNEEM
    "arshiya tasneem": "2503A52618",
    # Polisetti Vikas Charan
    "polisetti charan": "2503A53049",
    "vikas": "2503A53049",
    "polisetti vikas charan": "2503A53049",
    # AKULA LAXMINARAYANA
    "akula laxminarayana": "2503A52830",
    # Mula Siri Chandana
    "mula chandana": "2503A52540",
    "mula siri chandana": "2503A52540",
    "sirichandana mula": "2503A52540",
    # Syed Rehanuddin
    "syed rehanuddin": "2503A51037",
    "syed rehan": "2503A51037",
    # Tejasri manthena
    "tejasri manthena": "2503A52920",
    "manthena tejasri": "2503A52920",
    # Varshitha reddy
    "varshitha reddy": "2503A52036",
    "julukuntla reddy": "2503A52036",
    # Pushkar kumar
    "pushkar kumar": "2503A52906",
    # K.Beebi Fathima
    "beebi fathima": "2503A52371",
    "kalagotla fathima": "2503A52371",
    # Nida Noorin
    "nida noorin": "2503A51193",
    # Jillapally Jahnavi
    "jillapally jahnavi": "2503A52612",
    "jilpally jahnavi": "2503A52612",
    # Chittem. Yogi
    "chittem yogi": "2503A51208",
    # Bandari Charanteja
    "bandari charanteja": "2503A52164",
    # Sanjana Jajamraju
    "jajamraju sanjana": "2503A52379",
    "sanjana jajamraju": "2503A52379",
    # V.Sana
    "vummagoni sana": "2503A51151",
    "v sana": "2503A51151",
    # Mallam Ashwitha
    "mallam ashwitha": "2503A51140",
    # SHIVANI ADEPU
    "shivani adepu": "2503A52794",
    # Mohammad afnan ahmed khan
    "mohammad afnan ahmed khan": "2503A52310",
    # Mohammad Arsalaan khan
    "ar khan": "2503A52222",
    "ar_khan": "2503A52222",
    "khursheed khan": "2503A52222",
    "mohammad arsalaan khan": "2503A52222",
    # GOKA RACHANASRI
    "goka rachanasri": "2503A52348",
    # JAVVALI / JAVVAJI KARTHIK
    "javvaji karthik": "2503A53036",
    "karthik javvaji": "2503A53036",
    "javvaji": "2503A53036",
    # GENTYALA BHANUTEJA
    "gentyala bhanuteja": "2503A51247",
    # SANGA ANUSHA
    "sanga anusha": "2503A52352",
    # MADIREDDY SAI CHARAN
    "saicharan madireddy": "2503A52088",
    "madireddy sai charan": "2503A52088",
    # SAFA MAHVEEN
    "safa mahveen": "2503A51365",
    # ILI SRINIDHI
    "ili srinidhi": "2503A52298",
    # PERKARI HIMANK RAO
    "happyperkari": "2503A54028",
    "happy perkari": "2503A54028",
    "perkari rao": "2503A54028",
    "perkari himank rao": "2503A54028",
    "happyverse": "2503A54028",
    # MOHD MUZAFFAR UDDIN
    "muzaffar": "2503A51304",
    "mohd muzaffar uddin": "2503A51304",
    "mohd uddin": "2503A51304",
    # VOLETI SPOORTHI
    "voleti spoorthi": "2503A52307",
    # AASRITHA MARTHA
    "martha aasritha": "2503A52791",
    "aasritha m": "2503A52791",
    "aasritha martha": "2503A52791",
    # SOMU RAJKUMAR
    "somu rajkumar": "2503A52538",
}


# Non-roster participant alias -> canonical display name (prevents split entries)
GUEST_ALIASES: Dict[str, str] = {
    "reddaboina sai charanya": "REDDABOINA SAI CHARANYA",
    "r sai charanya": "REDDABOINA SAI CHARANYA",
    "reddaboina charanya": "REDDABOINA SAI CHARANYA",
    "aman raj": "Aman Raj",
    "aman kumar": "Aman Raj",
    "deep seek": "Vishal Shukla (Deep Seek)",
    "vishal sukla": "Vishal Shukla (Deep Seek)",
}


def norm_key(name: str) -> str:
    """Normalize Quizizz player name (strip emojis, asterisks, extra spaces)."""
    s = (name or "").lower()
    s = re.sub(r"[^a-z0-9_.\s]", " ", s)
    s = s.replace(".", " ").replace("*", " ")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def match_student_roll(player_name: str, first_name: str, last_name: str, roster_map: Dict[str, str]) -> Optional[str]:
    candidates = [
        (player_name or "").strip().lower(),
        norm_key(player_name),
        norm_key(f"{first_name} {last_name}"),
    ]
    for c in candidates:
        if not c:
            continue
        if c in EXACT_ALIASES:
            return EXACT_ALIASES[c]
        if c in roster_map:
            return roster_map[c]
    # Note: handle "ar khan" vs "ar_khan"
    collapsed = norm_key(player_name).replace("_", " ")
    if collapsed in EXACT_ALIASES:
        return EXACT_ALIASES[collapsed]
    return None


def parse_quiz_date(started_at: str) -> Tuple[str, str]:
    """Parse 'Wed 23 Dec 2026,04:11 PM' -> ('2026-12-23', '23 Dec')."""
    raw = (started_at or "").strip()
    m = re.search(r"(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})", raw)
    if not m:
        return "unknown", raw or "Quiz"
    day, mon, year = int(m.group(1)), m.group(2), int(m.group(3))
    try:
        d = dt.datetime.strptime(f"{day} {mon} {year}", "%d %b %Y").date()
        return d.isoformat(), d.strftime("%d %b")
    except ValueError:
        return "unknown", f"{day} {mon}"


def parse_time_seconds(t: str) -> int:
    m = re.match(r"(\d+):(\d+):(\d+)", (t or "").strip())
    if not m:
        return 999999
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3))


def parse_quiz_blocks_from_rows(all_rows: List[List[str]]) -> List[Dict]:
    """Extract every Quizizz 'Participant Data' block from a list of CSV rows."""
    quizzes: List[Dict] = []
    i = 0
    n = len(all_rows)

    while i < n:
        row = all_rows[i]
        # Detect Participant Data header row
        if len(row) >= 10 and row[0].strip() == "Rank" and "Player Name" in [c.strip() for c in row]:
            hdr = [c.strip() for c in row]
            idx = {name: pos for pos, name in enumerate(hdr)}
            participants_raw = []
            j = i + 1
            while j < n:
                r = all_rows[j]
                if not r or not r[0].strip().isdigit():
                    break
                def get(col: str, default: str = "") -> str:
                    p = idx.get(col)
                    return r[p].strip() if p is not None and p < len(r) else default

                acc_str = get("Accuracy", "0%").replace("%", "").strip()
                try:
                    accuracy = float(acc_str) if acc_str else 0.0
                except ValueError:
                    accuracy = 0.0

                def to_int(col: str) -> int:
                    v = get(col, "0").replace(",", "").strip()
                    try:
                        return int(float(v)) if v else 0
                    except ValueError:
                        return 0

                participants_raw.append({
                    "rank": to_int("Rank"),
                    "firstName": get("First Name"),
                    "lastName": get("Last Name"),
                    "playerName": get("Player Name"),
                    "attempted": to_int("Total Questions Attempted"),
                    "accuracy": accuracy,
                    "score": to_int("Score"),
                    "correct": to_int("Correct"),
                    "incorrect": to_int("Incorrect"),
                    "unattempted": to_int("Unattempted"),
                    "time": get("Total Time Taken", "00:00:00"),
                    "timeSec": parse_time_seconds(get("Total Time Taken", "00:00:00")),
                    "startedAt": get("Started At"),
                    "points": to_int("Points"),
                    "totalPoints": to_int("Total Points"),
                })
                j += 1

            # Extract quiz date from first participant or nearby Game Started On metadata
            started_ref = participants_raw[0]["startedAt"] if participants_raw else ""
            # Also peek ahead up to 50 rows for "Game Started On"
            for k in range(j, min(n, j + 55)):
                if all_rows[k] and all_rows[k][0].strip() == "Game Started On" and len(all_rows[k]) >= 2:
                    started_ref = all_rows[k][1].strip()
                    break

            iso_date, short_label = parse_quiz_date(started_ref)
            total_q = max((p["totalPoints"] for p in participants_raw), default=0)
            if total_q == 0:
                total_q = max((p["attempted"] for p in participants_raw), default=0)

            quizzes.append({
                "id": f"{iso_date}_{re.sub(r'[^0-9A-Za-z]+', '', started_ref[-8:]) or len(quizzes)+1}",
                "date": iso_date,
                "label": short_label,
                "startedAt": started_ref,
                "totalQuestions": total_q,
                "participants": participants_raw,
            })
            i = j
        else:
            i += 1

    return quizzes


def load_roster() -> Tuple[Dict[str, Dict], Dict[str, str]]:
    by_roll: Dict[str, Dict] = {}
    by_name: Dict[str, str] = {}
    with open(ROSTER_CSV, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            roll = (row.get("rollNo") or "").strip()
            name = (row.get("name") or "").strip()
            if not roll:
                continue
            by_roll[roll] = {"rollNo": roll, "name": name, "section": (row.get("section") or "Batch 1").strip()}
            by_name[norm_key(name)] = roll
    return by_roll, by_name


def read_rows_from_file(path: str) -> List[List[str]]:
    ext = os.path.splitext(path)[1].lower()
    if ext in (".xlsx", ".xlsm"):
        try:
            import openpyxl  # type: ignore
        except ImportError:
            print("ERROR: openpyxl is required to read .xlsx files. Run: pip install openpyxl", file=sys.stderr)
            sys.exit(1)
        wb = openpyxl.load_workbook(path, data_only=True)
        rows: List[List[str]] = []
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            for r in ws.iter_rows(values_only=True):
                rows.append(["" if v is None else str(v) for v in r])
        return rows
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as f:
        return list(csv.reader(f))


def build_combined_quiz_data(raw_quizzes: List[Dict], by_roll: Dict[str, Dict], by_name: Dict[str, str]) -> Dict:
    # Sort chronologically by date + startedAt
    raw_quizzes = sorted(raw_quizzes, key=lambda q: (q["date"], q["startedAt"]))

    # Assign unique short labels (if two quizzes share the same date, add #1/#2)
    date_counts: Dict[str, int] = {}
    for q in raw_quizzes:
        date_counts[q["date"]] = date_counts.get(q["date"], 0) + 1
    seen_date: Dict[str, int] = {}

    quiz_meta = []
    # Map participantKey -> aggregated record
    agg: Dict[str, Dict] = {}

    for qi, q in enumerate(raw_quizzes):
        d = q["date"]
        seen_date[d] = seen_date.get(d, 0) + 1
        label = q["label"] if date_counts[d] == 1 else f"{q['label']} ({seen_date[d]})"
        qid = f"q{qi + 1}_{d}"
        total_q = q["totalQuestions"]

        # Deduplicate duplicate joins inside the SAME quiz -> keep BEST attempt (correct desc, score desc, timeSec asc)
        best_for_quiz: Dict[str, Dict] = {}
        for p in q["participants"]:
            roll = match_student_roll(p["playerName"], p["firstName"], p["lastName"], by_name)
            if roll:
                key = f"R:{roll}"
                display_name = by_roll[roll]["name"]
                is_roster = True
            else:
                raw_disp = (p["playerName"] or f"{p['firstName']} {p['lastName']}").strip()
                norm_g = norm_key(raw_disp)
                norm_fl = norm_key(f"{p['firstName']} {p['lastName']}")
                canon = GUEST_ALIASES.get(norm_g) or GUEST_ALIASES.get(norm_fl) or raw_disp
                key = f"G:{norm_key(canon)}"
                display_name = canon
                is_roster = False

            cand = {
                "key": key,
                "rollNo": roll,
                "name": display_name,
                "isRoster": is_roster,
                "playerName": p["playerName"],
                "correct": p["correct"],
                "total": p["totalPoints"] or total_q,
                "score": p["score"],
                "accuracy": p["accuracy"],
                "attempted": p["attempted"],
                "incorrect": p["incorrect"],
                "unattempted": p["unattempted"],
                "time": p["time"],
                "timeSec": p["timeSec"],
            }

            prev_best = best_for_quiz.get(key)
            if prev_best is None or (cand["correct"], cand["score"], -cand["timeSec"]) > (
                prev_best["correct"], prev_best["score"], -prev_best["timeSec"]
            ):
                best_for_quiz[key] = cand

        # Assign tie-aware rank within this quiz
        ranked_day = sorted(
            best_for_quiz.values(),
            key=lambda x: (-x["correct"], -x["score"], x["timeSec"]),
        )
        day_rank_map = {}
        for idx_r, item in enumerate(ranked_day):
            if idx_r > 0 and item["correct"] == ranked_day[idx_r - 1]["correct"] and item["score"] == ranked_day[idx_r - 1]["score"]:
                day_rank_map[item["key"]] = day_rank_map[ranked_day[idx_r - 1]["key"]]
            else:
                day_rank_map[item["key"]] = idx_r + 1

        # Store participant results for this quiz
        per_quiz_results = []
        for item in ranked_day:
            k = item["key"]
            per_quiz_results.append({
                "rank": day_rank_map[k],
                "rollNo": item["rollNo"],
                "name": item["name"],
                "isRoster": item["isRoster"],
                "correct": item["correct"],
                "total": item["total"],
                "accuracy": item["accuracy"],
                "score": item["score"],
                "time": item["time"],
            })

            # Accumulate into overall student map
            if k not in agg:
                agg[k] = {
                    "rollNo": item["rollNo"],
                    "name": item["name"],
                    "isRoster": item["isRoster"],
                    "attended": 0,
                    "totalCorrect": 0,
                    "totalQuestionsAttemptedDays": 0,
                    "totalScore": 0,
                    "totalTimeSec": 0,
                    "accuracySum": 0.0,
                    "byQuiz": {},
                }
            rec = agg[k]
            # Only count as attended if attempted > 0 (ignore accidental 0-question re-joins)
            if item["attempted"] > 0 or item["correct"] > 0:
                rec["attended"] += 1
                rec["totalCorrect"] += item["correct"]
                rec["totalQuestionsAttemptedDays"] += item["total"]
                rec["totalScore"] += item["score"]
                rec["totalTimeSec"] += item["timeSec"] if item["timeSec"] < 999999 else 0
                rec["accuracySum"] += item["accuracy"]
            rec["byQuiz"][qid] = {
                "correct": item["correct"],
                "total": item["total"],
                "accuracy": item["accuracy"],
                "score": item["score"],
                "rank": day_rank_map[k],
                "time": item["time"],
            }

        quiz_meta.append({
            "id": qid,
            "date": d,
            "label": label,
            "startedAt": q["startedAt"],
            "totalQuestions": total_q,
            "participants": len(per_quiz_results),
            "results": per_quiz_results,
        })

    # Include roster students who haven't taken any quiz yet (0 attended)
    for roll, info in by_roll.items():
        k = f"R:{roll}"
        if k not in agg:
            agg[k] = {
                "rollNo": roll,
                "name": info["name"],
                "isRoster": True,
                "attended": 0,
                "totalCorrect": 0,
                "totalQuestionsAttemptedDays": 0,
                "totalScore": 0,
                "totalTimeSec": 0,
                "accuracySum": 0.0,
                "byQuiz": {},
            }

    total_possible = sum(q["totalQuestions"] for q in quiz_meta)
    total_quizzes = len(quiz_meta)

    students_out = []
    for rec in agg.values():
        avg_acc = round(rec["accuracySum"] / rec["attended"], 1) if rec["attended"] else 0.0
        overall_pct = round((rec["totalCorrect"] / total_possible) * 100, 1) if total_possible else 0.0
        students_out.append({
            "rollNo": rec["rollNo"],
            "name": rec["name"],
            "isRoster": rec["isRoster"],
            "attended": rec["attended"],
            "totalCorrect": rec["totalCorrect"],
            "totalPossible": total_possible,
            "overallPct": overall_pct,
            "avgAccuracy": avg_acc,
            "totalScore": rec["totalScore"],
            "totalTimeSec": rec["totalTimeSec"],
            "byQuiz": rec["byQuiz"],
        })

    students_out.sort(key=lambda x: (-x["totalCorrect"], -x["totalScore"], x["totalTimeSec"]))
    for i, s in enumerate(students_out):
        if i > 0 and s["totalCorrect"] == students_out[i - 1]["totalCorrect"] and s["totalScore"] == students_out[i - 1]["totalScore"]:
            s["rank"] = students_out[i - 1]["rank"]
        else:
            s["rank"] = i + 1

    return {
        "updatedAt": dt.datetime.now(dt.timezone.utc).astimezone().isoformat(timespec="seconds"),
        "totalQuizzes": total_quizzes,
        "totalPossible": total_possible,
        "quizzes": quiz_meta,
        "students": students_out,
    }


def save_json_and_js(payload: Dict, json_path: str, js_path: str, var_name: str) -> None:
    os.makedirs(os.path.dirname(json_path), exist_ok=True)
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("// Auto-generated fallback so index.html works via file:// without CORS errors.\n")
        f.write(f"window.{var_name} = ")
        json.dump(payload, f, indent=2)
        f.write(";\n")


def sync_quizzes_into_scores(quiz_payload: Dict) -> None:
    if os.path.exists(SCORES_JSON):
        with open(SCORES_JSON, encoding="utf-8") as f:
            scores = json.load(f)
    else:
        scores = {
            "updatedAt": "",
            "weights": {"contest": 35, "quizzes": 25, "codechef": 20, "practice": 20},
            "maxScores": {"contest": 100, "codechef": 0, "quizzes": 215, "practice": 100},
            "scores": {},
        }

    scores.setdefault("maxScores", {})["quizzes"] = quiz_payload["totalPossible"]
    scores.setdefault("scores", {})
    for s in quiz_payload["students"]:
        if not s["isRoster"] or not s["rollNo"]:
            continue
        entry = scores["scores"].setdefault(
            s["rollNo"],
            {"contest": None, "quizzes": None, "practice": None},
        )
        entry["quizzes"] = s["totalCorrect"]

    scores["updatedAt"] = quiz_payload["updatedAt"]
    save_json_and_js(scores, SCORES_JSON, SCORES_JS, "BOOTCAMP_SCORES")


def main() -> int:
    parser = argparse.ArgumentParser(description="Import Quizizz Excel/CSV results into data/quizzes.json & data/scores.json.")
    parser.add_argument("files", nargs="*", help="Path(s) to Quizizz .xlsx or .csv file(s)")
    parser.add_argument("--reset", action="store_true", help="Ignore existing quizzes.json and rebuild from provided files")
    args = parser.parse_args()

    if not args.files:
        parser.print_help()
        return 1

    by_roll, by_name = load_roster()

    # Load existing raw quiz records if appending
    raw_quizzes: List[Dict] = []
    if not args.reset and os.path.exists(QUIZZES_JSON):
        with open(QUIZZES_JSON, encoding="utf-8") as f:
            prev = json.load(f)
        for q in prev.get("quizzes", []):
            raw_quizzes.append({
                "id": q["id"],
                "date": q["date"],
                "label": q["label"],
                "startedAt": q["startedAt"],
                "totalQuestions": q["totalQuestions"],
                "participants": [
                    {
                        "rank": p["rank"],
                        "firstName": "",
                        "lastName": "",
                        "playerName": p["name"],
                        "attempted": p["total"],
                        "accuracy": p["accuracy"],
                        "score": p["score"],
                        "correct": p["correct"],
                        "incorrect": max(0, p["total"] - p["correct"]),
                        "unattempted": 0,
                        "time": p["time"],
                        "timeSec": parse_time_seconds(p["time"]),
                        "startedAt": q["startedAt"],
                        "points": p["correct"],
                        "totalPoints": p["total"],
                    }
                    for p in q.get("results", [])
                ],
            })

    existing_keys = {(q["date"], q["startedAt"]) for q in raw_quizzes}
    added = 0
    for path in args.files:
        rows = read_rows_from_file(path)
        blocks = parse_quiz_blocks_from_rows(rows)
        if not blocks:
            print(f"WARN: No Participant Data table found in {path}")
            continue
        for b in blocks:
            key = (b["date"], b["startedAt"])
            if key in existing_keys:
                # Replace matching quiz
                raw_quizzes = [q for q in raw_quizzes if (q["date"], q["startedAt"]) != key]
            raw_quizzes.append(b)
            existing_keys.add(key)
            added += 1
            print(f"Parsed quiz: {b['date']} ({b['startedAt']}) — {b['totalQuestions']} Qs, {len(b['participants'])} rows")

    combined = build_combined_quiz_data(raw_quizzes, by_roll, by_name)
    save_json_and_js(combined, QUIZZES_JSON, QUIZZES_JS, "BOOTCAMP_QUIZZES")
    sync_quizzes_into_scores(combined)

    print(f"\nSaved {combined['totalQuizzes']} quiz(zes), {combined['totalPossible']} total questions.")
    print(f"Students ranked: {len(combined['students'])} ({sum(1 for s in combined['students'] if s['isRoster'])} roster, {sum(1 for s in combined['students'] if not s['isRoster'])} extra/guest).")
    print("\nTop 10 Overall Quiz Rankings:")
    for s in combined["students"][:10]:
        tag = f"[{s['rollNo']}]" if s["rollNo"] else "[guest]"
        print(f"  #{s['rank']:2d} {tag:12s} {s['name']:28s} {s['totalCorrect']:3d}/{s['totalPossible']} ({s['overallPct']:5.1f}%) | {s['attended']}/{combined['totalQuizzes']} days | avg {s['avgAccuracy']:4.1f}% | score {s['totalScore']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
