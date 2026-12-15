#!/usr/bin/env python3
"""Run scripts/sync.py automatically every 24 hours (configurable).

Logs output to both console and logs/sync.log.

Usage:
    python scripts/auto_sync.py                 # Waits 24h, then syncs every 24h
    python scripts/auto_sync.py --run-now       # Syncs immediately, then every 24h
    python scripts/auto_sync.py --interval-hours 12 --delay 2.5
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import subprocess
import sys
import time

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SYNC_SCRIPT = os.path.join(ROOT_DIR, "scripts", "sync.py")
LOG_DIR = os.path.join(ROOT_DIR, "logs")
LOG_FILE = os.path.join(LOG_DIR, "sync.log")


def write_log(text: str) -> None:
    os.makedirs(LOG_DIR, exist_ok=True)
    with open(LOG_FILE, "a", encoding="utf-8") as f:
        f.write(text)
    print(text, end="", flush=True)


def run_once(delay: float) -> int:
    started = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    write_log(f"\n{'=' * 50}\n[{started}] Starting automatic CodeChef sync\n")

    cmd = [sys.executable, SYNC_SCRIPT, "--delay", str(delay)]
    result = subprocess.run(
        cmd,
        cwd=ROOT_DIR,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )

    if result.stdout:
        write_log(result.stdout if result.stdout.endswith("\n") else result.stdout + "\n")
    if result.stderr:
        write_log(f"[STDERR]\n{result.stderr}\n")

    ended = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    write_log(f"[{ended}] Sync finished with exit code {result.returncode}\n")
    return result.returncode


def main() -> int:
    parser = argparse.ArgumentParser(description="Automatically fetch CodeChef data every 24 hours.")
    parser.add_argument(
        "--interval-hours",
        type=float,
        default=24.0,
        help="Hours between sync runs (default: 24)",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=2.5,
        help="Delay in seconds between student profile requests (default: 2.5)",
    )
    parser.add_argument(
        "--run-now",
        action="store_true",
        help="Run a sync immediately before starting the 24-hour countdown",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Run a single sync and exit (useful for testing)",
    )
    args = parser.parse_args()

    interval_seconds = max(60.0, args.interval_hours * 3600.0)

    if args.once:
        return run_once(args.delay)

    write_log(
        f"[{dt.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] "
        f"Auto-sync scheduler started (every {args.interval_hours:g} hour(s)). Press Ctrl+C to stop.\n"
    )

    try:
        if args.run_now:
            run_once(args.delay)

        while True:
            next_run = dt.datetime.now() + dt.timedelta(seconds=interval_seconds)
            write_log(
                f"[{dt.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] "
                f"Next CodeChef sync scheduled for {next_run.strftime('%Y-%m-%d %H:%M:%S')}\n"
            )
            time.sleep(interval_seconds)
            run_once(args.delay)
    except KeyboardInterrupt:
        write_log(f"\n[{dt.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Auto-sync stopped by user.\n")
        return 0


if __name__ == "__main__":
    sys.exit(main())
