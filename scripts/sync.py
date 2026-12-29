#!/usr/bin/env python3
"""Fetch public CodeChef solved counts AND exact 100%/AC solved problem lists.

Updates data/history.json & data/history.js (no database required).
Strictly excludes partially accepted submissions (score < 100).

Usage:
    python scripts/sync.py                  # Full sync (counts + solved problems)
    python scripts/sync.py --problems-only  # Backfill solved problem lists for existing 'ok' students
    python scripts/sync.py --retry-errors   # Re-fetch only students currently marked as error
    python scripts/sync.py --reset          # Discard previous history and start fresh
    python scripts/sync.py --limit 5 --dry-run
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import html as html_lib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from typing import Dict, List, Optional, Tuple

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_ROSTER = os.path.join(ROOT_DIR, "data", "students.csv")
DEFAULT_HISTORY_JSON = os.path.join(ROOT_DIR, "data", "history.json")
DEFAULT_HISTORY_JS = os.path.join(ROOT_DIR, "data", "history.js")

HTML_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}

JSON_HEADERS = {
    "User-Agent": HTML_HEADERS["User-Agent"],
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
}

SOLVED_PATTERNS = [
    re.compile(r"Total\s+Problems\s+Solved\s*:\s*(\d+)", re.IGNORECASE),
    re.compile(r"Fully\s+Solved\s*\(\s*(\d+)\s*\)", re.IGNORECASE),
    re.compile(r'"fully_solved"\s*:\s*\{\s*"count"\s*:\s*(\d+)', re.IGNORECASE),
    re.compile(r"Problems\s+Solved\s*</[^>]+>\s*<[^>]+>\s*(\d+)", re.IGNORECASE),
    re.compile(r"problems-solved[^>]*>.*?(\d+)", re.IGNORECASE | re.DOTALL),
]

RATING_PATTERN = re.compile(r'class=["\']rating-number["\'][^>]*>\s*(\d+)', re.IGNORECASE)
TITLE_PATTERN = re.compile(r"<title>(.*?)</title>", re.IGNORECASE | re.DOTALL)


def extract_handle(raw_handle: str, raw_url: str = "") -> str:
    """Extract a clean CodeChef username from a handle or profile URL."""
    val = (raw_handle or raw_url or "").strip()
    if not val:
        return ""
    match = re.search(r"codechef\.com/users/([^/?#\s]+)", val, re.IGNORECASE)
    if match:
        return match.group(1).strip()
    if "codechef.com/" in val.lower():
        return ""
    return val.split("/")[0].strip()


def parse_solved_count(html: str) -> Optional[int]:
    plain = html_lib.unescape(re.sub(r"<[^>]+>", " ", html))
    plain = re.sub(r"\s+", " ", plain)
    for pattern in SOLVED_PATTERNS:
        match = pattern.search(plain) if "Total" in pattern.pattern or "Fully" in pattern.pattern else pattern.search(html)
        if not match:
            match = pattern.search(html) or pattern.search(plain)
        if match:
            try:
                return int(match.group(1))
            except ValueError:
                continue
    return None


def parse_rating(html: str) -> Optional[int]:
    match = RATING_PATTERN.search(html)
    if match:
        try:
            return int(match.group(1))
        except ValueError:
            return None
    return None


def parse_profile_title(html: str) -> str:
    match = TITLE_PATTERN.search(html)
    if not match:
        return ""
    return re.sub(r"\s+", " ", html_lib.unescape(match.group(1))).strip()


def _http_get(url: str, headers: Dict[str, str], timeout: int = 18, retries: int = 2) -> Tuple[Optional[str], str, str]:
    """Perform GET with retry/backoff for HTTP 429 and transient errors.
    Returns (body, final_url, error_message).
    """
    last_error = ""
    for attempt in range(1, retries + 2):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read().decode("utf-8", errors="ignore"), resp.geturl(), ""
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return None, "", "HTTP 404: CodeChef handle not found"
            if exc.code == 429:
                retry_after = exc.headers.get("Retry-After")
                wait_s = int(retry_after) if retry_after and retry_after.isdigit() else (5 * attempt)
                last_error = "HTTP 429: Too Many Requests"
                if attempt <= retries:
                    time.sleep(min(wait_s, 10))
                    continue
                break
            last_error = f"HTTP {exc.code}: {exc.reason}"
        except urllib.error.URLError as exc:
            last_error = f"Network error: {exc.reason}"
        except Exception as exc:  # noqa: BLE001
            last_error = str(exc)

        if attempt <= retries:
            time.sleep(1.5 * attempt)

    return None, "", last_error or "Unknown fetch error"


def parse_skill_tests(html: str) -> List[Dict]:
    """Parse public CodeChef 'Skill tests' cards from a user profile page."""
    results: List[Dict] = []
    heading = re.search(r"<h4>\s*Skill tests\s*</h4>", html, re.I)
    if not heading:
        return results

    section = html[heading.end():]
    end_m = re.search(r"<div[^>]*class=['\"]widget\s+(?:badges|recent-activity)['\"]", section, re.I)
    if end_m:
        section = section[:end_m.start()]

    blocks = re.findall(
        r"<div[^>]*class=['\"]skill-tests__block['\"][^>]*>(.*?)</div>\s*(?=<div[^>]*class=['\"]skill-tests__block['\"]|<a[^>]*class=['\"]view-all__cta['\"]|$)",
        section,
        re.S | re.I,
    )
    for blk in blocks:
        pct_m = re.search(r"score__percentage['\"]>\s*(\d+(?:\.\d+)?)\s*%", blk, re.I)
        link_m = re.search(r"<a[^>]*href=['\"]([^'\"]+)['\"][^>]*>\s*<p[^>]*class=['\"]skill-tests__title['\"][^>]*>(.*?)</p>", blk, re.S | re.I)
        desc_m = re.search(r"skill-tests__description['\"]>(.*?)</div>", blk, re.S | re.I)
        if not link_m:
            continue
        href = html_lib.unescape(link_m.group(1)).strip()
        slug = href.rstrip("/").split("/")[-1] if href else ""
        t_text = re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", "", link_m.group(2)))).strip()
        desc = re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", "", desc_m.group(1)))).strip() if desc_m else ""
        score_val: Optional[int] = None
        if pct_m:
            fval = float(pct_m.group(1))
            score_val = int(fval) if fval.is_integer() else round(fval)
        full_url = f"https://www.codechef.com{href}" if href.startswith("/") else href
        results.append({
            "slug": slug,
            "title": t_text,
            "score": score_val,
            "date": desc,
            "url": full_url,
        })
    return results


def extract_c_skill_test(skill_tests: List[Dict]) -> Optional[Dict]:
    """Return the main C language skill test entry if present."""
    for st in skill_tests:
        slug = (st.get("slug") or "").lower()
        title = (st.get("title") or "").lower()
        if slug == "basic-c-language" or "c language" in title:
            return dict(st)
    return None


def fetch_codechef_profile_full(
    handle: str, timeout: int = 18, retries: int = 2
) -> Tuple[Optional[int], Optional[int], str, List[Dict], str]:
    clean_handle = extract_handle(handle)
    if not clean_handle:
        return None, None, "", [], "Empty or invalid CodeChef handle"

    url = f"https://www.codechef.com/users/{urllib.request.quote(clean_handle)}"
    html, final_url, err = _http_get(url, HTML_HEADERS, timeout=timeout, retries=retries)
    if err or html is None:
        return None, None, "", [], err

    title = parse_profile_title(html)
    if "/users/" not in final_url.lower():
        return None, None, title, [], "CodeChef handle not found (redirected)"

    count = parse_solved_count(html)
    rating = parse_rating(html)
    skill_tests = parse_skill_tests(html)
    if count is None:
        return None, rating, title, skill_tests, "Could not parse solved count from profile page"
    return count, rating, title, skill_tests, ""


def fetch_codechef_profile(handle: str, timeout: int = 18, retries: int = 2) -> Tuple[Optional[int], Optional[int], str, str]:
    count, rating, title, _, err = fetch_codechef_profile_full(handle, timeout=timeout, retries=retries)
    return count, rating, title, err


def parse_recent_submission_rows(content_html: str) -> List[Dict]:
    """Parse rows from CodeChef /recent/user HTML fragment."""
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", content_html, re.S | re.I)
    parsed: List[Dict] = []

    for row_html in rows:
        tds = re.findall(r"<td[^>]*>(.*?)</td>", row_html, re.S | re.I)
        if len(tds) < 4:
            continue

        # Time string (tooltip preferred)
        t_m = re.search(r"tooltiptext'>([^<]+)<", tds[0])
        time_str = html_lib.unescape(t_m.group(1)).strip() if t_m else ""

        # Problem code and URL
        p_m = re.search(r"href=['\"]([^'\"]+)['\"][^>]*>([^<]+)</a>", tds[1], re.I)
        if not p_m:
            continue
        prob_path = html_lib.unescape(p_m.group(1)).strip()
        prob_code = html_lib.unescape(p_m.group(2)).strip()
        if not prob_code:
            continue
        prob_url = f"https://www.codechef.com{prob_path}" if prob_path.startswith("/") else prob_path

        # Result status & numeric score (strictly distinguish 100/AC vs partial)
        res_m = re.search(r"<span[^>]*title=['\"]([^'\"]*)['\"]", tds[2], re.I)
        res_status = html_lib.unescape(res_m.group(1)).strip().lower() if res_m else ""
        score_m = re.search(r"\((\d+(?:\.\d+)?)\)", tds[2])
        score_val: Optional[float] = float(score_m.group(1)) if score_m else None

        # Language
        lang = html_lib.unescape(re.sub(r"<[^>]+>", "", tds[3])).strip()

        # Solution link
        sol_url = ""
        if len(tds) >= 5:
            sol_m = re.search(r"href=['\"](/viewsolution/\d+)['\"]", tds[4], re.I)
            if sol_m:
                sol_url = f"https://www.codechef.com{sol_m.group(1)}"

        parsed.append({
            "code": prob_code,
            "url": prob_url,
            "status": res_status,
            "score": score_val,
            "lang": lang,
            "time": time_str,
            "solutionUrl": sol_url,
        })

    return parsed


def is_full_score_submission(sub: Dict) -> bool:
    """Return True ONLY for accepted full-score submissions (score 100 or binary AC).
    Strictly rejects 'partially accepted' and any score < 100.
    """
    status = (sub.get("status") or "").lower()
    score = sub.get("score")

    if "partial" in status:
        return False
    if status != "accepted":
        return False
    if score is not None and score < 100:
        return False
    return True


def fetch_solved_problems(
    handle: str,
    existing: Optional[List[Dict]] = None,
    page_delay: float = 0.75,
    max_pages_cap: int = 20,
) -> Tuple[List[Dict], List[str], int, str]:
    """Fetch all available accepted 100%/binary-AC problems for a handle.

    Returns (merged_solved_problems, partial_only_codes, pages_fetched, error_message).
    """
    clean_handle = extract_handle(handle)
    if not clean_handle:
        return list(existing or []), [], 0, "Empty handle"

    # Keep previously recorded 100%/AC problems so daily syncs never lose older solves
    solved_map: Dict[str, Dict] = {}
    for item in (existing or []):
        if isinstance(item, dict) and item.get("code"):
            solved_map[item["code"]] = dict(item)

    partial_codes = set()
    page = 0
    total_pages = 1
    first_error = ""

    while page < total_pages and page < max_pages_cap:
        url = f"https://www.codechef.com/recent/user?page={page}&user_handle={urllib.request.quote(clean_handle)}"
        body, _, err = _http_get(url, JSON_HEADERS, timeout=15, retries=1)
        if err or body is None:
            if page == 0:
                first_error = err
            else:
                first_error = f"Stopped at page {page}/{total_pages}: {err}"
            break

        try:
            data = json.loads(body)
        except json.JSONDecodeError:
            if page == 0:
                first_error = "Invalid JSON from /recent/user"
            break

        if page == 0:
            raw_max = data.get("max_page", 1)
            try:
                total_pages = max(1, int(raw_max))
            except (TypeError, ValueError):
                total_pages = 1

        content = data.get("content", "")
        if not content:
            break

        rows = parse_recent_submission_rows(content)
        for sub in rows:
            code = sub["code"]
            if is_full_score_submission(sub):
                score_num = 100 if sub["score"] == 100.0 else None
                entry = {
                    "code": code,
                    "score": score_num,  # 100 for subtask problems, None for binary AC
                    "lang": sub["lang"],
                    "time": sub["time"],
                    "url": sub["url"],
                    "solutionUrl": sub["solutionUrl"],
                }
                # Keep newest full-score submission (API returns newest-first)
                if code not in solved_map or (solved_map[code].get("score") is None and score_num == 100):
                    solved_map[code] = entry
            elif "partial" in (sub["status"] or "") or (sub["score"] is not None and 0 < sub["score"] < 100):
                partial_codes.add(code)

        page += 1
        if page < total_pages and page < max_pages_cap and page_delay > 0:
            time.sleep(page_delay)

    # Partial-only problems are those NEVER solved with 100/AC
    partial_only = sorted(partial_codes - set(solved_map.keys()))

    # Preserve order: keep solved_map insertion order (newest pages fetched first)
    merged = list(solved_map.values())
    return merged, partial_only, page, first_error


def load_roster(path: str) -> List[Dict[str, str]]:
    with open(path, mode="r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        rows = []
        for row in reader:
            roll = (row.get("rollNo") or row.get("roll_no") or row.get("RollNo") or "").strip()
            name = (row.get("name") or row.get("Name") or "").strip()
            email = (row.get("email") or row.get("Email") or "").strip()
            section = (row.get("section") or row.get("Section") or "Batch 1").strip()
            raw_url = (row.get("profileUrl") or row.get("url") or row.get("URL") or "").strip()
            raw_handle = (row.get("handle") or row.get("Handle") or row.get("codechef") or "").strip()
            handle = extract_handle(raw_handle, raw_url)
            if not roll:
                continue
            rows.append({
                "rollNo": roll,
                "name": name or roll,
                "email": email,
                "section": section,
                "handle": handle,
                "profileUrl": raw_url,
            })
        return rows


def load_history(path: str) -> Dict:
    if not os.path.exists(path):
        return {
            "cohort": "C Bootcamp — SRU",
            "lastSynced": "",
            "source": "codechef",
            "weeks": [],
            "students": [],
        }
    with open(path, mode="r", encoding="utf-8") as f:
        return json.load(f)


def save_outputs(payload: Dict, json_path: str, js_path: str) -> None:
    os.makedirs(os.path.dirname(json_path), exist_ok=True)
    with open(json_path, mode="w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    with open(js_path, mode="w", encoding="utf-8") as f:
        f.write("// Auto-generated fallback so index.html works directly via file:// without CORS errors.\n")
        f.write("window.BOOTCAMP_DATA = ")
        json.dump(payload, f, indent=2)
        f.write(";\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync CodeChef counts and 100%/AC solved problem lists.")
    parser.add_argument("--roster", default=DEFAULT_ROSTER, help="Path to students.csv")
    parser.add_argument("--history", default=DEFAULT_HISTORY_JSON, help="Path to history.json")
    parser.add_argument("--history-js", default=DEFAULT_HISTORY_JS, help="Path to history.js fallback")
    parser.add_argument("--date", default=dt.date.today().isoformat(), help="Snapshot date (YYYY-MM-DD)")
    parser.add_argument("--delay", type=float, default=2.0, help="Seconds between student requests")
    parser.add_argument("--page-delay", type=float, default=0.7, help="Seconds between submission pages")
    parser.add_argument("--limit", type=int, default=0, help="Only sync first N students (testing)")
    parser.add_argument("--reset", action="store_true", help="Discard previous history and start fresh")
    parser.add_argument("--retry-errors", action="store_true", help="Only re-fetch students currently marked as error")
    parser.add_argument("--problems-only", action="store_true", help="Fetch solved problem lists for existing 'ok' students")
    parser.add_argument("--skip-existing-problems", action="store_true", help="With --problems-only, skip students who already have solvedProblems")
    parser.add_argument("--skip-problems", action="store_true", help="Only fetch total counts (skip problem list)")
    parser.add_argument("--dry-run", action="store_true", help="Do not write output files")
    args = parser.parse_args()

    roster = load_roster(args.roster)
    if args.limit > 0:
        roster = roster[: args.limit]

    history = {
        "cohort": "C Bootcamp — SRU",
        "lastSynced": "",
        "source": "codechef",
        "weeks": [],
        "students": [],
    } if args.reset else load_history(args.history)

    weeks: List[str] = list(history.get("weeks", []))
    existing_map: Dict[str, Dict] = {s["rollNo"]: s for s in history.get("students", [])}

    if args.problems_only and weeks:
        week_idx = len(weeks) - 1
        is_new_week = False
    elif args.date in weeks:
        week_idx = weeks.index(args.date)
        is_new_week = False
    else:
        weeks.append(args.date)
        week_idx = len(weeks) - 1
        is_new_week = True

    updated_students: List[Dict] = []
    ok_count = 0
    err_count = 0
    missing_count = 0

    print(f"Syncing {len(roster)} students for snapshot {weeks[week_idx]} ...")
    for idx, entry in enumerate(roster, start=1):
        roll = entry["rollNo"]
        handle = entry["handle"]
        prev = existing_map.get(roll)

        if prev and isinstance(prev.get("totals"), list):
            totals = list(prev["totals"])
        else:
            totals = [0] * (len(weeks) - (1 if is_new_week else 0))

        last_known = totals[-1] if totals else 0
        while len(totals) < len(weeks):
            totals.append(last_known)

        rating = prev.get("rating") if prev else None
        solved_problems: List[Dict] = list(prev.get("solvedProblems", [])) if prev else []
        partial_only: List[str] = list(prev.get("partialOnly", [])) if prev else []
        skill_tests: List[Dict] = list(prev.get("skillTests", [])) if prev else []
        c_skill_test: Optional[Dict] = dict(prev["cSkillTest"]) if prev and isinstance(prev.get("cSkillTest"), dict) else None

        if not handle:
            totals[week_idx] = last_known
            status = "missing"
            err_msg = (
                "Dashboard URL provided instead of profile URL"
                if "dashboard" in entry.get("profileUrl", "").lower()
                else "No CodeChef profile URL provided"
            )
            missing_count += 1
            print(f"[{idx:03d}/{len(roster):03d}] MISS {roll} ({entry['name']}) -> {err_msg}")
        elif args.problems_only:
            if prev and prev.get("status") == "ok":
                status = "ok"
                err_msg = ""
                if args.skip_existing_problems and solved_problems:
                    print(f"[{idx:03d}/{len(roster):03d}] SKIP {roll} ({handle}) -> already has {len(solved_problems)} problems", flush=True)
                else:
                    merged, partials, pages, perr = fetch_solved_problems(
                        handle, existing=solved_problems, page_delay=args.page_delay
                    )
                    if perr and not merged:
                        print(f"[{idx:03d}/{len(roster):03d}] WARN {roll} ({handle}) -> {perr}", flush=True)
                    else:
                        solved_problems = merged
                        partial_only = partials
                        score100 = sum(1 for p in solved_problems if p.get("score") == 100)
                        warn_tail = f" [{perr}]" if perr else ""
                        print(
                            f"[{idx:03d}/{len(roster):03d}] OK   {roll} ({handle}) -> "
                            f"{len(solved_problems)} full ({score100} score=100, {len(solved_problems) - score100} AC) "
                            f"| {len(partial_only)} partial excl. | {pages}p{warn_tail}",
                            flush=True,
                        )
                    if idx < len(roster) and args.delay > 0:
                        time.sleep(args.delay)
                ok_count += 1
            else:
                status = prev.get("status", "error") if prev else "error"
                err_msg = prev.get("errorMessage", "") if prev else ""
                if status == "error":
                    err_count += 1
                else:
                    missing_count += 1
                print(f"[{idx:03d}/{len(roster):03d}] SKIP {roll} ({handle}) -> status={status}", flush=True)
        elif args.retry_errors and prev and prev.get("status") == "ok":
            status = "ok"
            err_msg = ""
            ok_count += 1
            print(f"[{idx:03d}/{len(roster):03d}] SKIP {roll} ({handle}) -> already ok ({totals[week_idx]} solved)")
        else:
            solved, fetched_rating, title, fetched_skills, error = fetch_codechef_profile_full(handle)
            if solved is not None:
                totals[week_idx] = max(solved, 0)
                if fetched_rating is not None:
                    rating = fetched_rating
                skill_tests = fetched_skills
                c_skill_test = extract_c_skill_test(skill_tests)
                skill_note = f" | C-test: {c_skill_test['score']}%" if c_skill_test and c_skill_test.get("score") is not None else ""
                if not skill_note and skill_tests:
                    skill_note = f" | {len(skill_tests)} skill test(s)"
                status = "ok"
                err_msg = ""
                ok_count += 1
                prob_note = ""
                if not args.skip_problems:
                    time.sleep(args.page_delay)
                    merged, partials, pages, perr = fetch_solved_problems(
                        handle, existing=solved_problems, page_delay=args.page_delay
                    )
                    if not perr or merged:
                        solved_problems = merged
                        partial_only = partials
                        prob_note = f" | {len(solved_problems)} problems listed ({len(partial_only)} partial excl., {pages}p)"
                    else:
                        prob_note = f" | problems warn: {perr}"
                print(f"[{idx:03d}/{len(roster):03d}] OK   {roll} ({handle}) -> {solved} solved{skill_note}{prob_note}", flush=True)
            else:
                prev_val = totals[week_idx - 1] if week_idx > 0 else totals[week_idx]
                totals[week_idx] = prev_val
                status = "error"
                err_msg = error
                err_count += 1
                print(f"[{idx:03d}/{len(roster):03d}] ERR  {roll} ({handle}) -> {error} (kept {prev_val})")

            if idx < len(roster) and args.delay > 0:
                time.sleep(args.delay)

        record = {
            "rollNo": roll,
            "name": entry["name"],
            "email": entry.get("email", ""),
            "section": entry["section"],
            "handle": handle,
            "status": status,
            "errorMessage": err_msg,
            "totals": totals[: len(weeks)],
            "solvedProblems": solved_problems,
            "partialOnly": partial_only,
            "skillTests": skill_tests,
            "cSkillTest": c_skill_test,
        }
        if rating is not None:
            record["rating"] = rating
        updated_students.append(record)

        # Checkpoint save during full runs so progress is never lost
        if not args.dry_run and args.limit == 0 and (args.problems_only or not args.skip_problems):
            merged_checkpoint = list(updated_students)
            seen_rolls = {x["rollNo"] for x in merged_checkpoint}
            for s in history.get("students", []):
                if s["rollNo"] not in seen_rolls:
                    merged_checkpoint.append(s)
            save_outputs(
                {
                    "cohort": "C Bootcamp — SRU",
                    "lastSynced": dt.datetime.now(dt.timezone.utc).astimezone().isoformat(timespec="seconds"),
                    "source": "codechef",
                    "weeks": weeks,
                    "students": merged_checkpoint,
                },
                args.history,
                args.history_js,
            )

    # Preserve students not included when --limit is used during testing
    if args.limit > 0 and not args.reset:
        synced_rolls = {s["rollNo"] for s in updated_students}
        for s in history.get("students", []):
            if s["rollNo"] not in synced_rolls:
                kept = dict(s)
                t = list(kept.get("totals", []))
                last_val = t[-1] if t else 0
                while len(t) < len(weeks):
                    t.append(last_val)
                kept["totals"] = t[: len(weeks)]
                updated_students.append(kept)

    payload = {
        "cohort": "C Bootcamp — SRU",
        "lastSynced": dt.datetime.now(dt.timezone.utc).astimezone().isoformat(timespec="seconds"),
        "source": "codechef",
        "weeks": weeks,
        "students": updated_students,
    }

    print(f"\nDone: {ok_count} ok, {missing_count} missing handle, {err_count} failed.")
    if args.dry_run:
        print("Dry run enabled — no files written.")
        return 0

    save_outputs(payload, args.history, args.history_js)
    print(f"Updated {args.history} and {args.history_js}.")

    # Auto-sync CodeChef C Skill Test scores into data/scores.json & data/scores.js ('practice' / Tests pillar)
    scores_json = os.path.join(os.path.dirname(args.history), "scores.json")
    scores_js = os.path.join(os.path.dirname(args.history), "scores.js")
    if os.path.exists(scores_json):
        with open(scores_json, mode="r", encoding="utf-8") as f:
            sc_data = json.load(f)
        sc_data.setdefault("maxScores", {})["practice"] = 100
        sc_map = sc_data.setdefault("scores", {})
        tests_updated = 0
        for s in payload["students"]:
            cs = s.get("cSkillTest")
            val = cs.get("score") if isinstance(cs, dict) and cs.get("score") is not None else None
            if val is not None:
                entry = sc_map.setdefault(s["rollNo"], {"contest": None, "quizzes": None, "practice": None})
                entry["practice"] = val
                tests_updated += 1
        sc_data["updatedAt"] = payload["lastSynced"]
        with open(scores_json, mode="w", encoding="utf-8") as f:
            json.dump(sc_data, f, indent=2)
        with open(scores_js, mode="w", encoding="utf-8") as f:
            f.write("// Auto-generated fallback so index.html works via file:// without CORS errors.\n")
            f.write("window.BOOTCAMP_SCORES = ")
            json.dump(sc_data, f, indent=2)
            f.write(";\n")
        print(f"Synced {tests_updated} C Skill Test score(s) into {scores_json} and {scores_js}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
