# C Bootcamp — CodeChef Progress Dashboard

A **no-database** student progress dashboard built with plain **HTML, CSS, and JavaScript**.  
All historical totals live in `data/history.json` (with an automatic `data/history.js` fallback so you can double-click `index.html` directly without a local server or database).

## Included Files

```text
C_Bootcamp Dashboard/
├── index.html                  # Dashboard UI, KPIs, charts, table, modal
├── styles.css                  # Light/dark themes, responsive & print styles
├── app.js                      # Filters, sorting, charts, compare, Excel export, CSV/JSON import
├── data/
│   ├── students.csv            # Roster template (rollNo,name,section,handle)
│   ├── history.json            # Sample 140-student, 8-week snapshot dataset
│   └── history.js              # Auto-generated fallback for file:// usage
├── scripts/
│   ├── sync.py                 # Stdlib-only CodeChef scraper & snapshot updater
│   ├── auto_sync.py            # Continuous 24-hour auto-sync loop (logs to logs/sync.log)
│   ├── run_sync.bat            # Windows Task Scheduler runner (logs to logs/sync.log)
│   └── setup_daily_task.ps1    # Registers/removes the daily Windows scheduled task
└── .github/workflows/
    └── sync.yml                # Daily (every 24h) GitHub Actions scheduled sync
```

## Automatic 24-Hour Sync (Choose One)

1. **Windows Task Scheduler (recommended locally — survives reboots):**
   ```powershell
   .\scripts\setup_daily_task.ps1 -Time "22:00"
   ```
   Logs go to `logs/sync.log`. Remove anytime with `.\scripts\setup_daily_task.ps1 -Remove`.

2. **Python 24-hour loop (keep running in a terminal):**
   ```bash
   python scripts/auto_sync.py --run-now
   ```
   Runs immediately, then sleeps 24 hours and repeats automatically (configurable with `--interval-hours`).

3. **GitHub Actions (cloud — works even when your PC is off):**
   Push this folder to GitHub; `.github/workflows/sync.yml` runs automatically every 24 hours (`0 18 * * *` UTC / 23:30 IST) and commits updated `data/history.json` & `data/history.js`.

## Quick Start

1. **Open immediately:** Double-click `index.html` — works offline/locally with the 140-student sample dataset.
2. **Or serve locally:**
   ```bash
   python -m http.server 8000
   ```
   Then visit `http://localhost:8000`.

## Connect Your Real 140 Students (No Database)

1. Replace `data/students.csv` with your real roster using the columns:
   ```csv
   rollNo,name,section,handle
   24CSA01,Aarav Sharma,A,real_codechef_handle
   ```
2. Delete the sample `data/history.json` (or overwrite it on first sync) and test with a small batch first:
   ```bash
   python scripts/sync.py --limit 5 --dry-run
   ```
3. Run the full sync:
   ```bash
   python scripts/sync.py --delay 1.5
   ```
   If any CodeChef profile fails to load or has a typo, `sync.py` keeps the student's previous total and flags them in the dashboard's **Sync Issue** alert banner.
4. Push this folder to a GitHub repo and enable **GitHub Pages** (Settings → Pages → Deploy from branch).  
   `.github/workflows/sync.yml` automatically runs every Sunday, updates `data/history.json` & `data/history.js`, and commits the new snapshot.

## Browser-Only Option

You can also click **Import** in the top bar to load a custom `.json` or `.csv` file directly into your browser (`localStorage`), with a **Reset Data** button to return to the repository dataset.
