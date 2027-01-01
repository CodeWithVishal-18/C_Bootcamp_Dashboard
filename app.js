/* =========================================================
   C Bootcamp — CodeChef Progress Dashboard (Vanilla JS)
   Zero database required: reads data/history.json (with
   automatic fallback to data/history.js for file:// mode)
   ========================================================= */

(() => {
  "use strict";

  // Set readOnly: false locally only when you (faculty/admin) want to edit scores/import files.
  // Keep readOnly: true and blockInspect: true when sharing this dashboard with students.
  const APP_CONFIG = Object.freeze({
    readOnly: true,
    blockInspect: true,
  });

  const STORAGE_KEYS = {
    theme: "cb_theme_v2",
    target: "cb_weekly_target_v1",
    pinned: "cb_pinned_rolls_v1",
    notes: "cb_mentor_notes_v1",
    customData: "cb_custom_dataset_v1",
    scores: "cb_scores_v1",
  };

  const DEFAULT_WEIGHTS = {
    contest: 55,
    quizzes: 20,
    codechef: 5,
    practice: 20,
  };

  const DEFAULT_MAX_SCORES = {
    contest: 100,
    quizzes: 274,
    codechef: 0, // 0 = auto (max CodeChef solved in cohort)
    practice: 100,
  };

  const COMPARE_COLORS = ["#a855f7", "#22d3ee", "#34d399"];

  const XP_LEVELS = [
    { level: 1, title: "Novice", min: 0 },
    { level: 2, title: "Apprentice", min: 150 },
    { level: 3, title: "Coder", min: 300 },
    { level: 4, title: "Solver", min: 500 },
    { level: 5, title: "Challenger", min: 800 },
    { level: 6, title: "Pro", min: 1200 },
    { level: 7, title: "Master", min: 1800 },
    { level: 8, title: "Legend", min: 2500 },
    { level: 9, title: "Grandmaster", min: 3300 },
    { level: 10, title: "Champion", min: 4200 },
    { level: 11, title: "Tactician", min: 5200 },
    { level: 12, title: "Architect", min: 6300 },
    { level: 13, title: "Vanguard", min: 7500 },
    { level: 14, title: "Ace", min: 8800 },
    { level: 15, title: "Prodigy", min: 10200 },
    { level: 16, title: "Titan", min: 11700 },
    { level: 17, title: "Mythic", min: 13300 },
    { level: 18, title: "Immortal", min: 15000 },
    { level: 19, title: "Sovereign", min: 16800 },
    { level: 20, title: "Supreme", min: 18800 },
  ];

  function computeXP({ total, delta, streak, isBaseline, target }) {
    const baseXP = total * 10;
    const deltaXP = isBaseline ? 0 : delta * 5;
    const streakXP = !isBaseline && streak >= 2 ? streak * 25 : 0;
    const goalXP = !isBaseline && delta >= target ? 50 : 0;
    let milestoneXP = 0;
    const milestonesHit = [];
    if (total >= 25) { milestoneXP += 50; milestonesHit.push("25+"); }
    if (total >= 50) { milestoneXP += 100; milestonesHit.push("50+"); }
    if (total >= 100) { milestoneXP += 200; milestonesHit.push("100+"); }
    if (total >= 150) { milestoneXP += 300; milestonesHit.push("150+"); }

    const xp = baseXP + deltaXP + streakXP + goalXP + milestoneXP;

    let tierIdx = 0;
    for (let i = XP_LEVELS.length - 1; i >= 0; i--) {
      if (xp >= XP_LEVELS[i].min) {
        tierIdx = i;
        break;
      }
    }
    const curr = XP_LEVELS[tierIdx];
    const next = XP_LEVELS[tierIdx + 1] || null;
    const progressPct = next
      ? Math.min(100, Math.round(((xp - curr.min) / (next.min - curr.min)) * 100))
      : 100;
    const xpToNext = next ? Math.max(0, next.min - xp) : 0;

    return {
      xp,
      baseXP,
      deltaXP,
      streakXP,
      goalXP,
      milestoneXP,
      milestonesHit,
      level: curr.level,
      title: curr.title,
      nextLevel: next ? next.level : null,
      nextMin: next ? next.min : null,
      currMin: curr.min,
      progressPct,
      xpToNext,
    };
  }

  const state = {
    data: null,
    isCustomData: false,
    weekIndex: 0,
    target: loadJSON(STORAGE_KEYS.target, 5),
    theme: localStorage.getItem(STORAGE_KEYS.theme) || "light",
    pinned: new Set(loadJSON(STORAGE_KEYS.pinned, [])),
    notes: loadJSON(STORAGE_KEYS.notes, {}),
    compare: [],
    activeTab: "leaderboard",
    section: "Batch 1",
    status: "all",
    search: "",
    sortKey: "rank",
    sortDir: "asc",
    podiumMode: "weekly",
    trendMode: "delta",
    modalRoll: null,
    modalChartMode: "total",
    modalProbMode: "all",
    modalProbSearch: "",
    scoresData: {
      weights: { ...DEFAULT_WEIGHTS },
      maxScores: { ...DEFAULT_MAX_SCORES },
      scores: {},
      contestMeta: {},
    },
    overallBoard: "overall",
    overallSearch: "",
    quizzesData: null,
    certsData: null,
    selectedCertRoll: "",
    quizDay: "ALL",
    quizIncludeGuests: true,
    alertDismissed: false,
  };

  const charts = {
    weekly: null,
    section: null,
    dist: null,
    student: null,
    compare: null,
  };

  let derivedRows = [];

  // ---------- Utility Helpers ----------
  function $(id) {
    return document.getElementById(id);
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota errors
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDateShort(isoDate) {
    if (!isoDate) return "";
    const parts = isoDate.split("-");
    if (parts.length !== 3) return isoDate;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (Number.isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  }

  function formatTimestamp(iso) {
    if (!iso) return "Unknown";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  function getMilestone(total) {
    if (total >= 200) return "200+";
    if (total >= 150) return "150+";
    if (total >= 100) return "100+";
    if (total >= 50) return "50+";
    return "";
  }

  function getThemeChartColors() {
    const dark = state.theme === "dark";
    return {
      text: dark ? "#e2e8f0" : "#1e1b4b",
      muted: dark ? "#a5b4fc" : "#64748b",
      grid: dark ? "rgba(167, 139, 250, 0.14)" : "rgba(109, 40, 217, 0.08)",
      primary: dark ? "#a855f7" : "#7c3aed",
      primaryFill: dark ? "rgba(168, 85, 247, 0.22)" : "rgba(124, 58, 237, 0.14)",
      accent: dark ? "#22d3ee" : "#06b6d4",
      success: dark ? "#34d399" : "#10b981",
      warning: dark ? "#fbbf24" : "#f59e0b",
      danger: dark ? "#fb7185" : "#e11d48",
    };
  }

  // ---------- Theme ----------
  function applyTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem(STORAGE_KEYS.theme, state.theme);
    if (state.data) {
      renderCharts();
      if (state.modalRoll) renderModalChart();
      if (state.activeTab === "compare") renderComparePanel();
    }
  }

  // ---------- Data Loading & Normalization ----------
  function normalizeDataset(raw) {
    if (!raw || !Array.isArray(raw.students)) {
      throw new Error("Invalid dataset: missing students array.");
    }
    const weeks = Array.isArray(raw.weeks) && raw.weeks.length
      ? raw.weeks.map(String)
      : ["Current"];

    const students = raw.students.map((s) => {
      const totalsRaw = Array.isArray(s.totals) ? s.totals : [Number(s.total ?? 0)];
      const totals = [];
      let last = 0;
      for (let i = 0; i < weeks.length; i++) {
        const val = totalsRaw[i] !== undefined ? Number(totalsRaw[i]) : last;
        const clean = Number.isFinite(val) && val >= 0 ? Math.round(val) : last;
        totals.push(clean);
        last = clean;
      }
      return {
        rollNo: String(s.rollNo || "").trim(),
        name: String(s.name || s.rollNo || "Unknown").trim(),
        email: String(s.email || "").trim(),
        section: String(s.section || "Batch 1").trim(),
        handle: String(s.handle || "").trim(),
        rating: s.rating !== undefined && s.rating !== null ? Number(s.rating) : null,
        status: s.status === "error" ? "error" : (s.status === "missing" ? "missing" : "ok"),
        errorMessage: String(s.errorMessage || "").trim(),
        totals,
        solvedProblems: Array.isArray(s.solvedProblems)
          ? s.solvedProblems
            .filter((p) => p && p.code && (p.score === 100 || p.score === null || p.score === undefined))
            .map((p) => ({
              code: String(p.code).trim(),
              score: p.score === 100 ? 100 : null,
              lang: String(p.lang || "").trim(),
              time: String(p.time || "").trim(),
              url: String(p.url || `https://www.codechef.com/problems/${encodeURIComponent(p.code)}`).trim(),
              solutionUrl: String(p.solutionUrl || "").trim(),
            }))
          : [],
        partialOnly: Array.isArray(s.partialOnly) ? s.partialOnly.map(String) : [],
        skillTests: Array.isArray(s.skillTests)
          ? s.skillTests
              .filter((t) => t && t.title)
              .map((t) => ({
                slug: String(t.slug || "").trim(),
                title: String(t.title || "").trim(),
                score: t.score !== null && t.score !== undefined && Number.isFinite(Number(t.score)) ? Number(t.score) : null,
                date: String(t.date || "").trim(),
                url: String(t.url || "").trim(),
              }))
          : [],
        cSkillTest: s.cSkillTest && typeof s.cSkillTest === "object"
          ? {
              slug: String(s.cSkillTest.slug || "basic-c-language").trim(),
              title: String(s.cSkillTest.title || "C language skill test").trim(),
              score: s.cSkillTest.score !== null && s.cSkillTest.score !== undefined && Number.isFinite(Number(s.cSkillTest.score))
                ? Number(s.cSkillTest.score)
                : null,
              date: String(s.cSkillTest.date || "").trim(),
              url: String(s.cSkillTest.url || "https://www.codechef.com/skill-test/basic-c-language").trim(),
            }
          : null,
      };
    }).filter((s) => s.rollNo);

    return {
      cohort: String(raw.cohort || "C Bootcamp Dashboard"),
      lastSynced: String(raw.lastSynced || ""),
      source: String(raw.source || "json"),
      weeks,
      students,
    };
  }

  async function loadInitialData() {
    if (!APP_CONFIG.readOnly) {
      const custom = loadJSON(STORAGE_KEYS.customData, null);
      if (custom) {
        try {
          state.data = normalizeDataset(custom);
          state.isCustomData = true;
          return;
        } catch {
          localStorage.removeItem(STORAGE_KEYS.customData);
        }
      }
    }

    // Prefer fresh fetch over HTTP / GitHub Pages
    if (window.location.protocol !== "file:") {
      try {
        const resp = await fetch("./data/history.json", { cache: "no-store" });
        if (resp.ok) {
          const json = await resp.json();
          state.data = normalizeDataset(json);
          state.isCustomData = false;
          return;
        }
      } catch {
        // Fall through to window.BOOTCAMP_DATA
      }
    }

    // Fallback loaded via <script src="data/history.js"> for file:// usage
    if (window.BOOTCAMP_DATA) {
      state.data = normalizeDataset(window.BOOTCAMP_DATA);
      state.isCustomData = false;
      return;
    }

    throw new Error("Could not load data/history.json or data/history.js.");
  }

  // ---------- Overall Multi-Leaderboard Scores ----------
  function normalizeScores(raw) {
    const weights = {
      contest: Number(raw?.weights?.contest ?? DEFAULT_WEIGHTS.contest),
      quizzes: Number(raw?.weights?.quizzes ?? DEFAULT_WEIGHTS.quizzes),
      codechef: Number(raw?.weights?.codechef ?? DEFAULT_WEIGHTS.codechef),
      practice: Number(raw?.weights?.practice ?? DEFAULT_WEIGHTS.practice),
    };
    const maxScores = {
      contest: Math.max(0, Number(raw?.maxScores?.contest ?? DEFAULT_MAX_SCORES.contest)),
      quizzes: Math.max(0, Number(raw?.maxScores?.quizzes ?? DEFAULT_MAX_SCORES.quizzes)),
      codechef: Math.max(0, Number(raw?.maxScores?.codechef ?? DEFAULT_MAX_SCORES.codechef)),
      practice: Math.max(0, Number(raw?.maxScores?.practice ?? DEFAULT_MAX_SCORES.practice)),
    };
    const cleanNumOrNull = (v) => {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    const scores = {};
    if (raw?.scores && typeof raw.scores === "object") {
      Object.entries(raw.scores).forEach(([roll, entry]) => {
        if (!roll) return;
        scores[String(roll).trim()] = {
          contest: cleanNumOrNull(entry?.contest),
          quizzes: cleanNumOrNull(entry?.quizzes),
          practice: cleanNumOrNull(entry?.practice),
        };
      });
    }
    const contestMeta = {};
    if (raw?.contestMeta && typeof raw.contestMeta === "object") {
      Object.entries(raw.contestMeta).forEach(([roll, entry]) => {
        if (!roll || !entry || typeof entry !== "object") return;
        contestMeta[String(roll).trim()] = {
          handle: String(entry.handle || ""),
          rawScore: cleanNumOrNull(entry.rawScore),
          time: String(entry.time || ""),
          rank: cleanNumOrNull(entry.rank),
          basePoints: cleanNumOrNull(entry.basePoints),
          note: String(entry.note || ""),
        };
      });
    }
    return {
      updatedAt: String(raw?.updatedAt || ""),
      weights,
      maxScores,
      scores,
      contestMeta,
    };
  }

  async function loadScoresData() {
    if (!APP_CONFIG.readOnly) {
      const local = loadJSON(STORAGE_KEYS.scores, null);
      if (local) {
        state.scoresData = normalizeScores(local);
        return;
      }
    }
    if (window.location.protocol !== "file:") {
      try {
        const resp = await fetch("./data/scores.json", { cache: "no-store" });
        if (resp.ok) {
          state.scoresData = normalizeScores(await resp.json());
          return;
        }
      } catch {
        // Fall through to window.BOOTCAMP_SCORES
      }
    }
    if (window.BOOTCAMP_SCORES) {
      state.scoresData = normalizeScores(window.BOOTCAMP_SCORES);
      return;
    }
    state.scoresData = normalizeScores({});
  }

  function saveScoresLocal() {
    if (APP_CONFIG.readOnly) return;
    state.scoresData.updatedAt = new Date().toISOString();
    saveJSON(STORAGE_KEYS.scores, state.scoresData);
  }

  async function loadQuizzesData() {
    if (window.location.protocol !== "file:") {
      try {
        const resp = await fetch("./data/quizzes.json", { cache: "no-store" });
        if (resp.ok) {
          state.quizzesData = await resp.json();
          return;
        }
      } catch {
        // Fall through to window.BOOTCAMP_QUIZZES
      }
    }
    if (window.BOOTCAMP_QUIZZES) {
      state.quizzesData = window.BOOTCAMP_QUIZZES;
    }
  }

  function getEffectiveMaxScores(rows) {
    const ms = state.scoresData.maxScores;
    const autoMax = (getter, fallback) => {
      let mx = 0;
      rows.forEach((r) => {
        const v = getter(r);
        if (v !== null && v !== undefined && Number.isFinite(v) && v > mx) mx = v;
      });
      return mx > 0 ? mx : fallback;
    };
    const getS = (roll) => state.scoresData.scores[roll] || {};
    return {
      contest: ms.contest > 0 ? ms.contest : autoMax((r) => getS(r.rollNo).contest, 100),
      quizzes: ms.quizzes > 0 ? ms.quizzes : autoMax((r) => getS(r.rollNo).quizzes, 274),
      codechef: ms.codechef > 0 ? ms.codechef : autoMax((r) => r.total, 100),
      practice: ms.practice > 0 ? ms.practice : autoMax((r) => getS(r.rollNo).practice, 100),
    };
  }

  function includesTestsPillar(batch) {
    return batch !== "Batch 2";
  }

  function computeOverallRows(scopedRows) {
    const allRows = scopedRows || derivedRows;
    const rawW = state.scoresData.weights;
    const useTests = includesTestsPillar(allRows[0]?.section || state.section);
    const w = useTests ? rawW : { ...rawW, practice: 0 };
    const wSum = w.contest + w.quizzes + w.codechef + w.practice;
    const normFactor = wSum > 0 ? 100 / wSum : 0;
    const effMax = getEffectiveMaxScores(allRows);

    const calcPct = (val, maxVal) => {
      if (val === null || val === undefined || maxVal <= 0) return 0;
      return Math.min(100, Math.max(0, (val / maxVal) * 100));
    };

    const items = allRows.map((r) => {
      const sc = state.scoresData.scores[r.rollNo] || {};
      const contestMeta = state.scoresData.contestMeta?.[r.rollNo] || null;
      const contest = sc.contest ?? null;
      const quizzes = sc.quizzes ?? null;
      const practice = sc.practice ?? null;
      const codechef = r.total;

      const pctContest = calcPct(contest, effMax.contest);
      const pctQuizzes = calcPct(quizzes, effMax.quizzes);
      const pctCodechef = calcPct(codechef, effMax.codechef);
      const pctPractice = calcPct(practice, effMax.practice);

      const cContest = (pctContest * w.contest * normFactor) / 100;
      const cQuizzes = (pctQuizzes * w.quizzes * normFactor) / 100;
      const cCodechef = (pctCodechef * w.codechef * normFactor) / 100;
      const cPractice = (pctPractice * w.practice * normFactor) / 100;

      const overallScore = Number((cContest + cQuizzes + cCodechef + cPractice).toFixed(2));

      return {
        ...r,
        contest,
        contestMeta,
        quizzes,
        practice,
        codechef,
        pctContest,
        pctQuizzes,
        pctCodechef,
        pctPractice,
        cContest,
        cQuizzes,
        cCodechef,
        cPractice,
        overallScore,
        effMax,
      };
    });

    // Assign tie-aware overall rank
    const sorted = [...items].sort((a, b) => b.overallScore - a.overallScore || b.codechef - a.codechef);
    const rankMap = new Map();
    sorted.forEach((it, idx) => {
      if (idx > 0 && it.overallScore === sorted[idx - 1].overallScore) {
        rankMap.set(it.rollNo, rankMap.get(sorted[idx - 1].rollNo));
      } else {
        rankMap.set(it.rollNo, idx + 1);
      }
    });
    return items.map((it) => ({ ...it, overallRank: rankMap.get(it.rollNo) || 0 }));
  }

  // ---------- Derived Metrics per Selected Week ----------
  function computeDerivedRows() {
    const { students, weeks } = state.data;
    const wi = state.weekIndex;
    const prevIdx = wi > 0 ? wi - 1 : -1;

    // Batch-scoped tie-aware CodeChef rank computation (Batch 1 ranked 1..N separately from Batch 2)
    const activeBatch = state.section !== "ALL" ? state.section : (students[0]?.section || "Batch 1");
    const rankStudents = students.filter((s) => s.section === activeBatch);
    const currOrder = [...rankStudents].sort((a, b) => (b.totals[wi] ?? 0) - (a.totals[wi] ?? 0));
    const currRankMap = new Map();
    currOrder.forEach((s, i) => {
      const val = s.totals[wi] ?? 0;
      if (i > 0 && val === (currOrder[i - 1].totals[wi] ?? 0)) {
        currRankMap.set(s.rollNo, currRankMap.get(currOrder[i - 1].rollNo));
      } else {
        currRankMap.set(s.rollNo, i + 1);
      }
    });

    const prevRankMap = new Map();
    if (prevIdx >= 0) {
      const prevOrder = [...rankStudents].sort((a, b) => (b.totals[prevIdx] ?? 0) - (a.totals[prevIdx] ?? 0));
      prevOrder.forEach((s, i) => {
        const val = s.totals[prevIdx] ?? 0;
        if (i > 0 && val === (prevOrder[i - 1].totals[prevIdx] ?? 0)) {
          prevRankMap.set(s.rollNo, prevRankMap.get(prevOrder[i - 1].rollNo));
        } else {
          prevRankMap.set(s.rollNo, i + 1);
        }
      });
    }

    const isLatestWeek = wi === weeks.length - 1;

    derivedRows = students.map((s) => {
      const total = s.totals[wi] ?? 0;
      const prevTotal = prevIdx >= 0 ? (s.totals[prevIdx] ?? 0) : total;
      const delta = prevIdx >= 0 ? Math.max(0, total - prevTotal) : 0;

      const deltas = [];
      for (let k = 1; k <= wi; k++) {
        deltas.push(Math.max(0, (s.totals[k] ?? 0) - (s.totals[k - 1] ?? 0)));
      }

      // Active streak ending at selected week
      let streak = 0;
      for (let k = deltas.length - 1; k >= 0; k--) {
        if (deltas[k] > 0) streak++;
        else break;
      }

      // Consecutive zero weeks ending at selected week
      let inactiveWeeks = 0;
      for (let k = deltas.length - 1; k >= 0; k--) {
        if (deltas[k] === 0) inactiveWeeks++;
        else break;
      }

      const activeWeeksCount = deltas.filter((d) => d > 0).length;
      const consistency = deltas.length ? Math.round((activeWeeksCount / deltas.length) * 100) : (total > 0 ? 100 : 0);
      const bestWeek = deltas.length ? Math.max(...deltas) : 0;
      const avgPerWeek = deltas.length ? (deltas.reduce((a, b) => a + b, 0) / deltas.length) : 0;

      const rank = currRankMap.get(s.rollNo) || 0;
      const prevRank = prevIdx >= 0 ? (prevRankMap.get(s.rollNo) || rank) : rank;
      const rankChange = prevIdx >= 0 ? (prevRank - rank) : 0; // positive = moved up

      const syncError = isLatestWeek && s.status === "error";
      const missingHandle = !s.handle || s.status === "missing";
      const xpInfo = computeXP({
        total,
        delta,
        streak,
        isBaseline: prevIdx < 0,
        target: state.target,
      });

      let statusCategory = "active";
      if (syncError) statusCategory = "error";
      else if (missingHandle) statusCategory = "missing";
      else if (prevIdx < 0) statusCategory = total > 0 ? "active" : "zero";
      else if (inactiveWeeks >= 2) statusCategory = "inactive2";
      else if (delta === 0) statusCategory = "zero";
      else if (delta >= state.target) statusCategory = "goal";

      return {
        ...s,
        total,
        prevTotal,
        delta,
        deltas,
        streak,
        inactiveWeeks,
        consistency,
        bestWeek,
        avgPerWeek,
        rank,
        prevRank,
        rankChange,
        xp: xpInfo.xp,
        xpInfo,
        cSkillScore: s.cSkillTest && s.cSkillTest.score !== null ? s.cSkillTest.score : null,
        syncError,
        missingHandle,
        statusCategory,
        milestone: getMilestone(total),
        pinned: state.pinned.has(s.rollNo),
      };
    });
  }

  function getSectionScopedRows() {
    if (state.section === "ALL") return derivedRows;
    return derivedRows.filter((r) => r.section === state.section);
  }

  function getFilteredRows() {
    let rows = getSectionScopedRows();

    // Tab scoping
    if (state.activeTab === "top10") {
      rows = [...rows].sort((a, b) => b.delta - a.delta || b.total - a.total).slice(0, 10);
    } else if (state.activeTab === "improved") {
      rows = [...rows].filter((r) => r.delta > 0).sort((a, b) => b.delta - a.delta || b.rankChange - a.rankChange);
    } else if (state.activeTab === "inactive") {
      rows = state.weekIndex === 0
        ? rows.filter((r) => r.total === 0 && !r.syncError)
        : rows.filter((r) => r.delta === 0 && !r.syncError && !r.missingHandle);
    } else if (state.activeTab === "pinned") {
      rows = rows.filter((r) => r.pinned);
    }

    // Status chip filter (only on general/list tabs)
    if (state.status !== "all") {
      rows = rows.filter((r) => {
        if (state.status === "active") return state.weekIndex === 0 ? r.total > 0 : r.delta > 0;
        if (state.status === "goal") return r.delta >= state.target;
        if (state.status === "zero") return state.weekIndex === 0 ? r.total === 0 : r.delta === 0;
        if (state.status === "inactive2") return r.inactiveWeeks >= 2;
        if (state.status === "missing") return r.missingHandle;
        if (state.status === "error") return r.syncError;
        return true;
      });
    }

    // Search query
    const q = state.search.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (r) =>
          r.rollNo.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q) ||
          r.handle.toLowerCase().includes(q)
      );
    }

    // Sort
    const dir = state.sortDir === "desc" ? -1 : 1;
    rows = [...rows].sort((a, b) => {
      switch (state.sortKey) {
        case "rank":
          return (a.rank - b.rank) * dir || a.rollNo.localeCompare(b.rollNo);
        case "name":
          return a.name.localeCompare(b.name) * dir;
        case "section":
          return a.section.localeCompare(b.section) * dir || (a.rank - b.rank);
        case "total":
          return (a.total - b.total) * dir || a.rollNo.localeCompare(b.rollNo);
        case "delta":
          return (a.delta - b.delta) * dir || (b.total - a.total);
        case "xp":
          return (a.xp - b.xp) * dir || (b.total - a.total);
        case "cSkill": {
          const av = a.cSkillScore;
          const bv = b.cSkillScore;
          if (av === null && bv === null) return (a.rank - b.rank);
          if (av === null) return 1;
          if (bv === null) return -1;
          return (av - bv) * dir || (a.rank - b.rank);
        }
        case "streak":
          return (a.streak - b.streak) * dir || (b.delta - a.delta);
        default:
          return (a.rank - b.rank) * dir;
      }
    });

    return rows;
  }

  // ---------- Populate Controls ----------
  function populateHeaderControls() {
    $("cohortTitle").textContent = state.data.cohort || "C Bootcamp Dashboard";

    const syncErrors = derivedRows.filter((r) => r.syncError);
    const missingHandles = derivedRows.filter((r) => r.missingHandle);
    const syncBadge = $("syncBadge");
    if (syncErrors.length > 0 || missingHandles.length > 0) {
      syncBadge.classList.add("warn");
      const parts = [];
      if (syncErrors.length) parts.push(`${syncErrors.length} sync error${syncErrors.length > 1 ? "s" : ""}`);
      if (missingHandles.length) parts.push(`${missingHandles.length} missing URL${missingHandles.length > 1 ? "s" : ""}`);
      $("syncText").textContent = `Last synced: ${formatTimestamp(state.data.lastSynced)} (${parts.join(", ")})`;
    } else {
      syncBadge.classList.remove("warn");
      $("syncText").textContent = `Last synced: ${formatTimestamp(state.data.lastSynced)}`;
    }

    const sourceMap = {
      sample: "Demo Data",
      codechef: `CodeChef Live (${state.data.students.length} students)`,
      imported: "Imported File",
    };
    $("sourceBadge").textContent = state.isCustomData
      ? "Imported (Local)"
      : (sourceMap[state.data.source] || "No-DB JSON");

    $("resetDataBtn").classList.toggle("hidden", !state.isCustomData);

    // Sync health alert banner
    const alertEl = $("syncAlert");
    if ((syncErrors.length > 0 || missingHandles.length > 0) && !state.alertDismissed) {
      const msgParts = [];
      if (syncErrors.length > 0) {
        const sampleRolls = syncErrors.slice(0, 4).map((r) => r.rollNo).join(", ");
        msgParts.push(`${syncErrors.length} profile${syncErrors.length > 1 ? "s" : ""} failed to fetch (${sampleRolls}${syncErrors.length > 4 ? "…" : ""})`);
      }
      if (missingHandles.length > 0) {
        msgParts.push(`${missingHandles.length} student${missingHandles.length > 1 ? "s have" : " has"} no valid CodeChef URL`);
      }
      $("syncAlertText").textContent = `${msgParts.join(" • ")}.`;
      $("viewErrorsBtn").textContent = syncErrors.length > 0 ? "Filter sync issues" : "Filter missing URLs";
      $("viewErrorsBtn").dataset.target = syncErrors.length > 0 ? "error" : "missing";
      alertEl.classList.remove("hidden");
    } else {
      alertEl.classList.add("hidden");
    }

    // Week dropdown
    const weekSelect = $("weekSelect");
    const prevSelected = state.weekIndex;
    weekSelect.innerHTML = "";
    state.data.weeks.forEach((w, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      const label = idx === state.data.weeks.length - 1
        ? `Day ${idx + 1} · ${formatDateShort(w)} (Latest)`
        : `Day ${idx + 1} · ${formatDateShort(w)}`;
      opt.textContent = label;
      if (idx === prevSelected) opt.selected = true;
      weekSelect.appendChild(opt);
    });

    // Batch dropdown (strictly separated: Batch 1 OR Batch 2 — never mixed together)
    const sections = [...new Set(state.data.students.map((s) => s.section))].sort();
    if (sections.length && !sections.includes(state.section)) {
      state.section = sections[0];
    }
    const keepSec = state.section;
    const populateBatchSelect = (selEl) => {
      if (!selEl) return;
      selEl.innerHTML = "";
      sections.forEach((sec) => {
        const opt = document.createElement("option");
        opt.value = sec;
        opt.textContent = sec;
        if (sec === keepSec) opt.selected = true;
        selEl.appendChild(opt);
      });
    };
    populateBatchSelect($("sectionFilter"));
    populateBatchSelect($("overallBatchFilter"));

    $("targetInput").value = state.target;

    // Print meta
    const wLabel = state.data.weeks[state.weekIndex] || "";
    $("printTitle").textContent = `${state.data.cohort} — Progress Report`;
    $("printMeta").textContent = `Snapshot: Week ${state.weekIndex + 1} (${wLabel}) · Batch: ${state.section === "ALL" ? "All Batches" : state.section} · Weekly Goal: ${state.target} problems`;
  }

  // ---------- Render KPI Cards ----------
  function renderKPIs() {
    const rows = getSectionScopedRows();
    const isBaseline = state.weekIndex === 0;
    const n = rows.length || 1;
    const totalSolved = rows.reduce((sum, r) => sum + r.total, 0);
    const weeklySolved = rows.reduce((sum, r) => sum + r.delta, 0);
    const activeCount = isBaseline
      ? rows.filter((r) => r.total > 0).length
      : rows.filter((r) => r.delta > 0).length;
    const goalMetCount = rows.filter((r) => r.delta >= state.target).length;
    const zeroCount = isBaseline
      ? rows.filter((r) => r.total === 0 && !r.syncError).length
      : rows.filter((r) => r.delta === 0 && !r.syncError && !r.missingHandle).length;
    const missingCount = rows.filter((r) => r.missingHandle).length;
    const inactive2Count = rows.filter((r) => r.inactiveWeeks >= 2 && !r.syncError && !r.missingHandle).length;

    const mostImproved = isBaseline
      ? [...rows].sort((a, b) => b.total - a.total)[0]
      : [...rows].sort((a, b) => b.delta - a.delta || b.rankChange - a.rankChange)[0];

    $("kpiTotalStudents").textContent = rows.length.toLocaleString();
    $("kpiTotalStudentsSub").textContent = missingCount > 0
      ? `${rows.length - missingCount} with CodeChef URL · ${missingCount} missing`
      : (state.section === "ALL"
        ? `Across ${new Set(rows.map((r) => r.section)).size} section${new Set(rows.map((r) => r.section)).size === 1 ? "" : "s"}`
        : `Section ${state.section} (of ${derivedRows.length})`);

    $("kpiTotalSolved").textContent = totalSolved.toLocaleString();
    const fetchedCount = rows.filter((r) => !r.missingHandle).length || 1;
    const totalXP = rows.reduce((sum, r) => sum + r.xp, 0);
    $("kpiAvgSolved").textContent = `Avg ${Math.round(totalSolved / fetchedCount)} solved · ⚡ ${totalXP.toLocaleString()} XP`;

    if (isBaseline) {
      $("kpiWeeklySolved").textContent = "Baseline";
      $("kpiWeeklySub").textContent = "Sync again next week for deltas";
      $("kpiGoalBar").style.width = "0%";
    } else {
      $("kpiWeeklySolved").textContent = `+${weeklySolved.toLocaleString()}`;
      const goalPct = Math.round((goalMetCount / n) * 100);
      $("kpiWeeklySub").textContent = `${goalMetCount} hit goal (${goalPct}% of ${state.target}/wk)`;
      $("kpiGoalBar").style.width = `${Math.min(100, goalPct)}%`;
    }

    $("kpiActiveCount").textContent = activeCount.toLocaleString();
    $("kpiActiveRate").textContent = isBaseline
      ? `${Math.round((activeCount / n) * 100)}% have solved ≥1`
      : `${Math.round((activeCount / n) * 100)}% engagement rate`;

    $("kpiInactiveCount").textContent = zeroCount.toLocaleString();
    $("kpiInactiveSub").textContent = isBaseline
      ? `${missingCount} missing CodeChef URL`
      : `${inactive2Count} inactive 2+ weeks`;

    if (mostImproved && (isBaseline ? mostImproved.total > 0 : mostImproved.delta > 0)) {
      $("kpiMostImprovedName").textContent = mostImproved.name;
      $("kpiMostImprovedDelta").textContent = isBaseline ? `${mostImproved.total} total` : `+${mostImproved.delta}`;
      $("kpiMostImprovedMeta").textContent = isBaseline
        ? `Top solver · ${mostImproved.rollNo}`
        : `${mostImproved.rollNo} · ${mostImproved.section}`;
      $("kpiMostImprovedCard").dataset.roll = mostImproved.rollNo;
    } else {
      $("kpiMostImprovedName").textContent = "—";
      $("kpiMostImprovedDelta").textContent = "+0";
      $("kpiMostImprovedMeta").textContent = "No new solves this week";
      delete $("kpiMostImprovedCard").dataset.roll;
    }
  }

  // ---------- Render Top 3 Podium ----------
  function renderPodium() {
    const rows = getSectionScopedRows();
    const medals = ["🥇", "🥈", "🥉"];
    let sorted = [];
    let subText = "";

    if (state.podiumMode === "weekly") {
      sorted = [...rows].sort((a, b) => b.delta - a.delta || b.total - a.total);
      subText = "Highest new solves this week";
    } else if (state.podiumMode === "overall") {
      sorted = [...rows].sort((a, b) => b.total - a.total || b.delta - a.delta);
      subText = "All-time highest problems solved";
    } else if (state.podiumMode === "xp") {
      sorted = [...rows].sort((a, b) => b.xp - a.xp || b.total - a.total);
      subText = "Highest XP points earned";
    } else {
      sorted = [...rows].sort((a, b) => b.rankChange - a.rankChange || b.delta - a.delta);
      subText = "Biggest leaderboard rank jump";
    }

    $("podiumSub").textContent = subText;
    const top3 = sorted.slice(0, 3);
    const container = $("podiumContainer");

    if (!top3.length) {
      container.innerHTML = '<div class="panel-sub">No students in this filter.</div>';
      return;
    }

    container.innerHTML = top3
      .map((s, idx) => {
        let scoreMain = `+${s.delta}`;
        let scoreSub = `${s.total} total`;
        if (state.podiumMode === "overall") {
          scoreMain = `${s.total}`;
          scoreSub = `${s.xp.toLocaleString()} XP`;
        } else if (state.podiumMode === "xp") {
          scoreMain = `${s.xp.toLocaleString()} XP`;
          scoreSub = `Lv.${s.xpInfo.level} ${s.xpInfo.title}`;
        } else if (state.podiumMode === "rankJump") {
          scoreMain = s.rankChange > 0 ? `▲ ${s.rankChange}` : "—";
          scoreSub = `Now #${s.rank} (+${s.delta})`;
        }

        return `
          <div class="podium-item ${idx === 0 ? "rank-1" : ""}" data-roll="${escapeHtml(s.rollNo)}">
            <div class="podium-medal">${medals[idx]}</div>
            <div class="podium-info">
              <div class="podium-name">${escapeHtml(s.name)}</div>
              <div class="podium-meta">${escapeHtml(s.rollNo)} · Sec ${escapeHtml(s.section)} · #${s.rank}</div>
            </div>
            <div class="podium-score">
              <strong>${escapeHtml(scoreMain)}</strong>
              <span>${escapeHtml(scoreSub)}</span>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // ---------- Render Charts ----------
  function destroyChart(key) {
    if (charts[key]) {
      charts[key].destroy();
      charts[key] = null;
    }
  }

  function renderCharts() {
    const hasChart = typeof window.Chart !== "undefined";
    ["weeklyChartFallback", "sectionChartFallback", "distChartFallback"].forEach((id) => {
      $(id).classList.toggle("hidden", hasChart);
    });
    if (!hasChart) return;

    const c = getThemeChartColors();
    const { weeks } = state.data;
    const labels = weeks.map((w, idx) => `W${idx + 1} (${formatDateShort(w)})`);

    // 1. Weekly Class Performance Chart
    const isBaseline = weeks.length <= 1;
    const effectiveTrendMode = isBaseline ? "total" : state.trendMode;
    const cohortSeries = [];
    const sectionSeries = [];
    for (let i = 0; i < weeks.length; i++) {
      if (effectiveTrendMode === "total") {
        cohortSeries.push(state.data.students.reduce((s, st) => s + (st.totals[i] ?? 0), 0));
        sectionSeries.push(
          state.data.students
            .filter((st) => st.section === state.section)
            .reduce((s, st) => s + (st.totals[i] ?? 0), 0)
        );
      } else {
        const deltaSum = (list) =>
          i === 0 ? 0 : list.reduce((s, st) => s + Math.max(0, (st.totals[i] ?? 0) - (st.totals[i - 1] ?? 0)), 0);
        cohortSeries.push(deltaSum(state.data.students));
        sectionSeries.push(deltaSum(state.data.students.filter((st) => st.section === state.section)));
      }
    }

    const startIdx = effectiveTrendMode === "delta" && weeks.length > 1 ? 1 : 0;
    const trendDatasets = [
      {
        label: state.section === "ALL" ? "All Sections" : "Whole Cohort",
        data: cohortSeries.slice(startIdx),
        borderColor: c.primary,
        backgroundColor: c.primaryFill,
        fill: true,
        tension: 0.35,
        borderWidth: 2.5,
        pointRadius: 4,
        pointBackgroundColor: c.primary,
      },
    ];
    if (state.section !== "ALL") {
      trendDatasets.push({
        label: `Section ${state.section}`,
        data: sectionSeries.slice(startIdx),
        borderColor: c.accent,
        backgroundColor: "transparent",
        tension: 0.35,
        borderWidth: 2.5,
        borderDash: [5, 4],
        pointRadius: 4,
        pointBackgroundColor: c.accent,
      });
    }

    destroyChart("weekly");
    charts.weekly = new Chart($("weeklyChart"), {
      type: "line",
      data: { labels: labels.slice(startIdx), datasets: trendDatasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: state.section !== "ALL", labels: { color: c.text, boxWidth: 12 } },
        },
        scales: {
          x: { ticks: { color: c.muted }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: c.muted }, grid: { color: c.grid } },
        },
      },
    });

    // 2. Section Comparison Bar Chart
    const sections = [...new Set(derivedRows.map((r) => r.section))].sort();
    const secAvgTotal = sections.map((sec) => {
      const list = derivedRows.filter((r) => r.section === sec);
      return list.length ? Math.round(list.reduce((s, r) => s + r.total, 0) / list.length) : 0;
    });
    const secAvgWeekly = sections.map((sec) => {
      const list = derivedRows.filter((r) => r.section === sec);
      return list.length ? Number((list.reduce((s, r) => s + r.delta, 0) / list.length).toFixed(1)) : 0;
    });

    destroyChart("section");
    charts.section = new Chart($("sectionChart"), {
      type: "bar",
      data: {
        labels: sections.map((s) => `Section ${s}`),
        datasets: [
          {
            label: "Avg Total Solved",
            data: secAvgTotal,
            backgroundColor: c.primary,
            borderRadius: 6,
            yAxisID: "y",
          },
          {
            label: "Avg Solved This Week",
            data: secAvgWeekly,
            backgroundColor: c.success,
            borderRadius: 6,
            yAxisID: "y1",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { color: c.text, boxWidth: 12 } },
        },
        scales: {
          x: { ticks: { color: c.text }, grid: { display: false } },
          y: {
            beginAtZero: true,
            position: "left",
            title: { display: true, text: "Avg Total", color: c.muted, font: { size: 11 } },
            ticks: { color: c.muted },
            grid: { color: c.grid },
          },
          y1: {
            beginAtZero: true,
            position: "right",
            title: { display: true, text: "Avg Weekly", color: c.muted, font: { size: 11 } },
            ticks: { color: c.muted },
            grid: { display: false },
          },
        },
      },
    });

    // 3. Distribution Chart (Weekly deltas, or Total solved buckets on Day-1 baseline)
    const scoped = getSectionScopedRows();
    const useTotalBuckets = state.weekIndex === 0;
    const buckets = [0, 0, 0, 0];
    scoped.forEach((r) => {
      const val = useTotalBuckets ? r.total : r.delta;
      if (useTotalBuckets) {
        if (val === 0) buckets[0]++;
        else if (val <= 10) buckets[1]++;
        else if (val <= 30) buckets[2]++;
        else buckets[3]++;
      } else {
        if (val === 0) buckets[0]++;
        else if (val <= 5) buckets[1]++;
        else if (val <= 15) buckets[2]++;
        else buckets[3]++;
      }
    });

    destroyChart("dist");
    charts.dist = new Chart($("distChart"), {
      type: "bar",
      data: {
        labels: useTotalBuckets ? ["0", "1–10", "11–30", "31+"] : ["0", "1–5", "6–15", "16+"],
        datasets: [
          {
            label: "Students",
            data: buckets,
            backgroundColor: [c.warning, c.accent, c.primary, c.success],
            borderRadius: 7,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: {
            title: { display: true, text: useTotalBuckets ? "Total problems solved (baseline)" : "Problems solved this week", color: c.muted, font: { size: 11 } },
            ticks: { color: c.text },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { precision: 0, color: c.muted },
            grid: { color: c.grid },
          },
        },
      },
    });
  }

  // ---------- Render Table & Tabs ----------
  function updateTabCounts() {
    const scoped = getSectionScopedRows();
    $("countLeaderboard").textContent = scoped.length;
    $("countInactive").textContent = state.weekIndex === 0
      ? scoped.filter((r) => r.total === 0 && !r.syncError).length
      : scoped.filter((r) => r.delta === 0 && !r.syncError && !r.missingHandle).length;
    $("countPinned").textContent = derivedRows.filter((r) => r.pinned).length;
    $("countCompare").textContent = state.compare.length;
    if ($("countCertificates")) {
      $("countCertificates").textContent = Object.keys(state.certsData?.approved || {}).length;
    }
  }

  function renderStatusPill(r) {
    if (r.syncError) {
      return `<span class="status-pill error" title="${escapeHtml(r.errorMessage)}">⚠ Sync Issue</span>`;
    }
    if (r.missingHandle) {
      return `<span class="status-pill missing" title="${escapeHtml(r.errorMessage || "No CodeChef URL provided")}">No Handle</span>`;
    }
    if (state.weekIndex === 0) {
      return r.total > 0
        ? `<span class="status-pill active">Tracked</span>`
        : `<span class="status-pill zero">0 Solved</span>`;
    }
    if (r.inactiveWeeks >= 2) {
      return `<span class="status-pill inactive2">Inactive ${r.inactiveWeeks}w</span>`;
    }
    if (r.delta === 0) {
      return `<span class="status-pill zero">Zero This Wk</span>`;
    }
    if (r.delta >= state.target) {
      return `<span class="status-pill goal">✓ Goal Met</span>`;
    }
    return `<span class="status-pill active">Active</span>`;
  }

  function getBatchClass(batch) {
    const b = String(batch || "").toLowerCase();
    if (b.includes("2")) return "batch-2";
    if (b.includes("1")) return "batch-1";
    return "";
  }

  function renderBatchBadge(batch, inline = false) {
    const label = batch || "Batch 1";
    const cls = getBatchClass(label);
    return `<span class="sec-badge ${cls}${inline ? " batch-inline" : ""}">${escapeHtml(label)}</span>`;
  }

  function renderSkillPill(cSkillTest) {
    if (!cSkillTest || cSkillTest.score === null || cSkillTest.score === undefined) {
      return '<span class="skill-pill none">—</span>';
    }
    const sc = Number(cSkillTest.score);
    const cls = sc >= 80 ? "high" : sc >= 50 ? "mid" : "low";
    const tip = `${cSkillTest.title || "C language skill test"}${cSkillTest.date ? " · " + cSkillTest.date : ""}`;
    return `<span class="skill-pill ${cls}" title="${escapeHtml(tip)}">${sc}%</span>`;
  }

  function renderTable() {
    updateTabCounts();

    const isCompare = state.activeTab === "compare";
    const isOverall = state.activeTab === "overall";
    const isCerts = state.activeTab === "certificates";
    $("overallPanel").classList.toggle("hidden", !isOverall);
    $("comparePanel").classList.toggle("hidden", !isCompare);
    $("certificatesPanel").classList.toggle("hidden", !isCerts);
    $("tableToolbar").classList.toggle("hidden", isCompare || isOverall || isCerts);
    $("tableWrapper").classList.toggle("hidden", isCompare || isOverall || isCerts);
    $("inactiveActions").classList.toggle("hidden", state.activeTab !== "inactive");

    if (isCerts) {
      $("emptyState").classList.add("hidden");
      renderCertificatesPanel();
      return;
    }

    if (isOverall) {
      $("emptyState").classList.add("hidden");
      renderOverallPanel();
      return;
    }

    if (isCompare) {
      $("emptyState").classList.add("hidden");
      renderComparePanel();
      return;
    }

    // Update sort headers
    document.querySelectorAll("th.sortable").forEach((th) => {
      th.classList.remove("sort-asc", "sort-desc");
      if (th.dataset.sort === state.sortKey) {
        th.classList.add(state.sortDir === "desc" ? "sort-desc" : "sort-asc");
      }
    });

    const rows = getFilteredRows();
    const hasActiveFilter = state.status !== "all" || state.search.trim() !== "";
    $("clearFiltersBtn").classList.toggle("hidden", !hasActiveFilter);
    $("showingCount").textContent = `Showing ${rows.length} student${rows.length === 1 ? "" : "s"}`;

    const tbody = $("tableBody");
    if (!rows.length) {
      tbody.innerHTML = "";
      $("emptyState").classList.remove("hidden");
      if (state.activeTab === "pinned" && state.pinned.size === 0) {
        $("emptyTitle").textContent = "Your watchlist is empty";
        $("emptySub").textContent = "Click the ★ icon next to any student to pin them here for quick follow-up.";
      } else {
        $("emptyTitle").textContent = "No matching students";
        $("emptySub").textContent = "Try changing your search query, section filter, or status chip.";
      }
      return;
    }

    $("emptyState").classList.add("hidden");
    const target = Math.max(1, state.target);

    tbody.innerHTML = rows
      .map((r) => {
        let rankChangeHtml = '<span class="rank-delta flat">—</span>';
        if (r.rankChange > 0) rankChangeHtml = `<span class="rank-delta up">▲${r.rankChange}</span>`;
        else if (r.rankChange < 0) rankChangeHtml = `<span class="rank-delta down">▼${Math.abs(r.rankChange)}</span>`;

        const pct = Math.min(100, Math.round((r.delta / target) * 100));
        const deltaClass = r.delta === 0 ? "zero" : (r.delta >= target ? "goal" : "pos");
        const hasNote = Boolean((state.notes[r.rollNo] || "").trim());
        const checked = state.compare.includes(r.rollNo) ? "checked" : "";
        const ccUrl = r.handle ? `https://www.codechef.com/users/${encodeURIComponent(r.handle)}` : "#";

        return `
          <tr class="clickable-row" data-roll="${escapeHtml(r.rollNo)}">
            <td class="col-check no-print">
              <input type="checkbox" class="cmp-check" data-roll="${escapeHtml(r.rollNo)}" ${checked} aria-label="Compare ${escapeHtml(r.name)}" />
            </td>
            <td class="col-pin no-print">
              <button type="button" class="pin-btn ${r.pinned ? "pinned" : ""}" data-roll="${escapeHtml(r.rollNo)}" title="${r.pinned ? "Unpin student" : "Pin to watchlist"}">
                ${r.pinned ? "★" : "☆"}
              </button>
            </td>
            <td>
              <span class="rank-cell">#${r.rank} ${rankChangeHtml}</span>
            </td>
            <td>
              <div class="student-cell">
                <div class="student-name">
                  ${escapeHtml(r.name)}
                  ${hasNote ? '<span class="note-dot" title="Has saved mentor note"></span>' : ""}
                </div>
                <div class="student-sub">
                  <span>${escapeHtml(r.rollNo)}</span>
                  <span>·</span>
                  <span>@${escapeHtml(r.handle || "missing")}</span>
                </div>
              </div>
            </td>
            <td>${renderBatchBadge(r.section)}</td>
            <td class="num">
              <strong>${r.total}</strong>
              ${r.milestone ? `<span class="milestone-tag">${r.milestone}</span>` : ""}
              ${r.solvedProblems && r.solvedProblems.length ? `<span class="view-probs-hint">${r.solvedProblems.length} listed</span>` : ""}
            </td>
            <td class="num">
              <div class="delta-wrap">
                <span class="delta-val ${deltaClass}">+${r.delta}</span>
                <div class="delta-bar"><span class="${deltaClass}" style="width:${pct}%"></span></div>
              </div>
            </td>
            <td class="num">
              <div class="xp-cell">
                <span class="xp-val">⚡ ${r.xp.toLocaleString()}</span>
                <span class="lv-badge ${r.xpInfo.level >= 5 ? "high" : ""}">Lv.${r.xpInfo.level} ${escapeHtml(r.xpInfo.title)}</span>
              </div>
            </td>
            <td class="num">${renderSkillPill(r.cSkillTest)}</td>
            <td class="num">
              <span class="streak-badge ${r.streak >= 4 ? "hot" : ""}">
                ${r.streak >= 2 ? `🔥 ${r.streak}w` : r.streak === 1 ? "1w" : "—"}
              </span>
            </td>
            <td>${renderStatusPill(r)}</td>
            <td class="no-print">
              ${r.handle
            ? `<a class="handle-link" href="${ccUrl}" target="_blank" rel="noopener noreferrer">CodeChef ↗</a>`
            : '<span class="muted-tag">N/A</span>'}
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // ---------- Overall Multi-Leaderboard Panel ----------
  function syncWeightsUI() {
    const rawW = state.scoresData.weights;
    const useTests = includesTestsPillar(state.section);
    const w = useTests ? rawW : { ...rawW, practice: 0 };
    const ms = state.scoresData.maxScores;
    const sum = w.contest + w.quizzes + w.codechef + w.practice;
    const f = sum > 0 ? 100 / sum : 0;

    const useCodechef = w.codechef > 0;
    const summaryParts = [];
    if (w.contest > 0) summaryParts.push("Contest");
    if (w.quizzes > 0) summaryParts.push("Quizzes");
    if (useCodechef) summaryParts.push("CodeChef");
    if (w.practice > 0) summaryParts.push("Tests");
    $("overallWeightSummary").textContent =
      `Combined score from ${summaryParts.join(" · ")}`;

    const segs = [
      ["wsContest", "Contest", w.contest],
      ["wsQuizzes", "Quizzes", w.quizzes],
      ["wsCodechef", "CodeChef", w.codechef],
      ["wsPractice", "Tests", w.practice],
    ];
    segs.forEach(([id, label, val]) => {
      const el = $(id);
      el.style.width = `${(val * f).toFixed(2)}%`;
      el.textContent = val >= 8 ? `${label} ${val}%` : `${val}%`;
      el.classList.toggle("hidden", val <= 0);
    });

    // Update subboard chip labels dynamically without exposing weight percentages
    const chipLabels = {
      contest: "Contest",
      quizzes: "Quizzes",
      codechef: "CodeChef",
      practice: "Tests",
    };
    Object.entries(chipLabels).forEach(([key, text]) => {
      const btn = document.querySelector(`#subboardSwitcher .chip[data-board="${key}"]`);
      if (btn) {
        btn.textContent = text;
        if (key === "practice") btn.classList.toggle("hidden", !useTests);
        if (key === "codechef") btn.classList.toggle("hidden", !useCodechef);
      }
    });
    if ((!useTests && state.overallBoard === "practice") || (!useCodechef && state.overallBoard === "codechef")) {
      state.overallBoard = "overall";
      document.querySelectorAll("#subboardSwitcher .chip").forEach((c) => c.classList.toggle("active", c.dataset.board === "overall"));
    }

    $("wContest").value = w.contest;
    $("wQuizzes").value = w.quizzes;
    $("wCodechef").value = w.codechef;
    $("wPractice").value = w.practice;

    $("mContest").value = ms.contest;
    $("mQuizzes").value = ms.quizzes;
    $("mCodechef").value = ms.codechef;
    $("mPractice").value = ms.practice;

    updateWeightTotalStatus();
  }

  function updateWeightTotalStatus() {
    const sum =
      Number($("wContest").value || 0) +
      Number($("wQuizzes").value || 0) +
      Number($("wCodechef").value || 0) +
      Number($("wPractice").value || 0);
    const el = $("weightTotalStatus");
    el.textContent = `Total Weight: ${sum}%${sum === 100 ? " ✓" : " (will auto-normalize to 100%)"}`;
    el.classList.toggle("invalid", sum !== 100);
  }

  function renderOverallPanel() {
    syncWeightsUI();
    const scoped = getSectionScopedRows();
    let rows = computeOverallRows(scoped);

    // Dynamic notice listing only pillars that still have no scores
    const useTests = includesTestsPillar(state.section);
    const w = state.scoresData.weights;
    const useCodechef = w.codechef > 0;
    const missingPillars = [];
    if (w.contest > 0 && !rows.some((r) => r.contest !== null)) missingPillars.push("Contest");
    if (w.quizzes > 0 && !rows.some((r) => r.quizzes !== null)) missingPillars.push("Quizzes");
    if (useTests && w.practice > 0 && !rows.some((r) => r.practice !== null)) missingPillars.push("Tests");
    const noticeEl = $("overallEmptyNotice");
    if (missingPillars.length > 0) {
      const liveParts = [];
      if (useCodechef) liveParts.push("CodeChef");
      if (rows.some((r) => r.quizzes !== null)) liveParts.push("Quizzes");
      if (rows.some((r) => r.contest !== null)) liveParts.push("Contest");
      if (useTests && rows.some((r) => r.practice !== null)) liveParts.push("Tests");
      noticeEl.innerHTML = `<div class="sync-alert-left"><span>ℹ️</span><span><strong>${escapeHtml(missingPillars.join(", "))}</strong> not published yet${liveParts.length ? ` — currently showing live <strong>${escapeHtml(liveParts.join(" & "))}</strong> scores` : ""}.</span></div>`;
      noticeEl.classList.remove("hidden");
    } else {
      noticeEl.classList.add("hidden");
    }

    const q = state.overallSearch.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (r) =>
          r.rollNo.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          (r.handle || "").toLowerCase().includes(q)
      );
    }

    const board = (APP_CONFIG.readOnly && state.overallBoard === "edit") ? "overall" : state.overallBoard;
    const showQuizBar = board === "quizzes" && Boolean(state.quizzesData && state.quizzesData.quizzes?.length);
    $("quizControlsBar").classList.toggle("hidden", !showQuizBar);
    const thead = $("overallTableHead");
    const tbody = $("overallTableBody");
    const effMax = getEffectiveMaxScores(scoped);
    if ($("overallHeading")) {
      $("overallHeading").textContent = `Overall Leaderboard — ${state.section} (${scoped.length} students)`;
    }
    const fmt = (v) => (v === null || v === undefined ? "—" : v);

    if (showQuizBar) {
      renderQuizzesBoard(thead, tbody, q);
      return;
    }

    if (board === "edit") {
      thead.innerHTML = `
        <tr>
          <th>Roll No</th>
          <th>Student</th>
          <th>Batch</th>
          <th class="num">CodeChef<br><small style="font-weight:500;">(auto · live)</small></th>
          <th class="num">Contest<br><small style="font-weight:500;">(/${effMax.contest})</small></th>
          <th class="num">Quizzes<br><small style="font-weight:500;">(/${effMax.quizzes})</small></th>
          <th class="num">Tests<br><small style="font-weight:500;">(/${effMax.practice})</small></th>
          <th class="num">Overall<br><small style="font-weight:500;">(/100)</small></th>
        </tr>
      `;
      const editRows = [...rows].sort((a, b) => a.rollNo.localeCompare(b.rollNo));
      tbody.innerHTML = editRows
        .map(
          (r) => `
          <tr data-roll="${escapeHtml(r.rollNo)}">
            <td><span class="mono-badge">${escapeHtml(r.rollNo)}</span></td>
            <td><strong>${escapeHtml(r.name)}</strong></td>
            <td>${renderBatchBadge(r.section)}</td>
            <td class="num"><strong>${r.codechef}</strong></td>
            <td class="num"><input class="score-input" type="number" min="0" step="any" data-field="contest" data-roll="${escapeHtml(r.rollNo)}" value="${r.contest ?? ""}" placeholder="—" /></td>
            <td class="num"><input class="score-input" type="number" min="0" step="any" data-field="quizzes" data-roll="${escapeHtml(r.rollNo)}" value="${r.quizzes ?? ""}" placeholder="—" /></td>
            <td class="num"><input class="score-input" type="number" min="0" step="any" data-field="practice" data-roll="${escapeHtml(r.rollNo)}" value="${r.practice ?? ""}" placeholder="—" /></td>
            <td class="num overall-score-cell" id="ov-cell-${escapeHtml(r.rollNo)}">${r.overallScore.toFixed(1)}</td>
          </tr>`
        )
        .join("");
      return;
    }

    if (board === "overall") {
      rows.sort((a, b) => a.overallRank - b.overallRank || b.codechef - a.codechef);
      const w = state.scoresData.weights;
      const showCC = w.codechef > 0;
      thead.innerHTML = `
        <tr>
          <th>Rank</th>
          <th>Student</th>
          <th>Batch</th>
          <th class="num">Contest</th>
          <th class="num">Quizzes</th>
          ${showCC ? `<th class="num">CodeChef</th>` : ""}
          ${useTests ? `<th class="num">Tests</th>` : ""}
          <th class="num">Overall (/100)</th>
        </tr>
      `;
      tbody.innerHTML = rows
        .map(
          (r) => `
          <tr class="clickable-row" data-roll="${escapeHtml(r.rollNo)}">
            <td><strong>#${r.overallRank}</strong></td>
            <td>
              <div class="student-cell">
                <div class="student-name">${escapeHtml(r.name)}</div>
                <div class="student-sub">${escapeHtml(r.rollNo)}</div>
              </div>
            </td>
            <td>${renderBatchBadge(r.section)}</td>
            <td class="num">${r.contest !== null ? Number(r.contest).toFixed(1) : "—"}</td>
            <td class="num">${fmt(r.quizzes)}</td>
            ${showCC ? `<td class="num"><strong>${r.codechef}</strong></td>` : ""}
            ${useTests ? `<td class="num">${fmt(r.practice)}</td>` : ""}
            <td class="num">
              <div class="overall-score-cell">${r.overallScore.toFixed(1)}</div>
              <div class="contrib-bar" title="Contest ${r.cContest.toFixed(1)} | Quizzes ${r.cQuizzes.toFixed(1)}${showCC ? ` | CodeChef ${r.cCodechef.toFixed(1)}` : ""}${useTests ? ` | Tests ${r.cPractice.toFixed(1)}` : ""}">
                <span class="c-contest" style="width:${r.cContest.toFixed(1)}%"></span>
                <span class="c-quizzes" style="width:${r.cQuizzes.toFixed(1)}%"></span>
                ${showCC ? `<span class="c-codechef" style="width:${r.cCodechef.toFixed(1)}%"></span>` : ""}
                ${useTests ? `<span class="c-practice" style="width:${r.cPractice.toFixed(1)}%"></span>` : ""}
              </div>
            </td>
          </tr>`
        )
        .join("");
      return;
    }

    // Individual pillar leaderboard (contest, codechef, quizzes, practice)
    const isContestBoard = board === "contest";
    const meta = {
      contest: { title: "Contest Pts", key: "contest", pctKey: "pctContest", contribKey: "cContest", weight: state.scoresData.weights.contest, max: effMax.contest },
      quizzes: { title: "Quizzes Score", key: "quizzes", pctKey: "pctQuizzes", contribKey: "cQuizzes", weight: state.scoresData.weights.quizzes, max: effMax.quizzes },
      codechef: { title: "CodeChef Solved", key: "codechef", pctKey: "pctCodechef", contribKey: "cCodechef", weight: state.scoresData.weights.codechef, max: effMax.codechef },
      practice: { title: "C Skill Test (%)", key: "practice", pctKey: "pctPractice", contribKey: "cPractice", weight: state.scoresData.weights.practice, max: effMax.practice },
    }[board];

    rows.sort((a, b) => {
      const av = a[meta.key] ?? -1;
      const bv = b[meta.key] ?? -1;
      return bv - av || b.overallScore - a.overallScore;
    });

    thead.innerHTML = `
      <tr>
        <th>Rank</th>
        <th>Student</th>
        <th>Batch</th>
        ${isContestBoard ? `<th class="num">Raw (/700)</th><th class="num">Time</th>` : ""}
        <th class="num">${meta.title} <small style="font-weight:500;">(/${meta.max})</small></th>
        <th class="num">Normalized %</th>
        <th class="num">Weighted Pts</th>
        <th class="num">Overall (/100)</th>
      </tr>
    `;

    let lastVal = null;
    let lastRank = 0;
    tbody.innerHTML = rows
      .map((r, i) => {
        const val = r[meta.key];
        const rank = val === null ? "—" : (i > 0 && val === lastVal ? lastRank : (lastRank = i + 1));
        lastVal = val;
        const cm = r.contestMeta;
        const rawCell = isContestBoard
          ? `<td class="num">${cm && cm.rawScore !== null ? cm.rawScore.toFixed(2) : "—"}</td><td class="num"><span class="mono-badge">${cm && cm.time ? escapeHtml(cm.time) : "—"}</span></td>`
          : "";
        return `
          <tr class="clickable-row" data-roll="${escapeHtml(r.rollNo)}">
            <td><strong>${rank === "—" ? "—" : `#${rank}`}</strong></td>
            <td>
              <div class="student-cell">
                <div class="student-name">${escapeHtml(r.name)}</div>
                <div class="student-sub">${escapeHtml(r.rollNo)}</div>
              </div>
            </td>
            <td>${renderBatchBadge(r.section)}</td>
            ${rawCell}
            <td class="num"><strong>${isContestBoard && val !== null ? Number(val).toFixed(1) : fmt(val)}</strong>${isContestBoard && cm && cm.note ? `<div class="student-sub" style="color:var(--danger,#e11d48);font-weight:600;">${escapeHtml(cm.note)}</div>` : ""}</td>
            <td class="num">${r[meta.pctKey].toFixed(1)}%</td>
            <td class="num"><strong>+${r[meta.contribKey].toFixed(1)}</strong></td>
            <td class="num overall-score-cell">${r.overallScore.toFixed(1)}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderQuizzesBoard(thead, tbody, searchQuery) {
    const qd = state.quizzesData;
    const quizList = qd.quizzes || [];

    // Populate quiz day dropdown once (or when quiz count changes)
    const sel = $("quizDaySelect");
    if (sel.options.length !== quizList.length + 1) {
      const keep = state.quizDay;
      sel.innerHTML = `<option value="ALL">All ${quizList.length} Days Combined (${qd.totalPossible} Qs)</option>`;
      quizList.forEach((qz) => {
        const opt = document.createElement("option");
        opt.value = qz.id;
        opt.textContent = `${qz.label} (${qz.totalQuestions} Qs · ${qz.participants} players)`;
        if (qz.id === keep) opt.selected = true;
        sel.appendChild(opt);
      });
    }

    $("quizIncludeGuests").checked = state.quizIncludeGuests;
    const batchByRoll = new Map(state.data.students.map((st) => [st.rollNo, st.section]));

    const filterFn = (item) => {
      if (!state.quizIncludeGuests && !item.isRoster) return false;
      if (state.section !== "ALL") {
        const itemBatch = item.rollNo ? batchByRoll.get(item.rollNo) : null;
        if (itemBatch !== state.section) return false;
      }
      if (!searchQuery) return true;
      return (
        (item.name || "").toLowerCase().includes(searchQuery) ||
        (item.rollNo || "").toLowerCase().includes(searchQuery)
      );
    };

    // Single-day Quizizz leaderboard
    if (state.quizDay !== "ALL") {
      const dayQuiz = quizList.find((qz) => qz.id === state.quizDay);
      if (!dayQuiz) {
        state.quizDay = "ALL";
        renderQuizzesBoard(thead, tbody, searchQuery);
        return;
      }
      const results = (dayQuiz.results || []).filter(filterFn);
      $("quizSummaryMeta").textContent = `${dayQuiz.startedAt} · ${dayQuiz.totalQuestions} Questions · ${results.length} shown`;

      thead.innerHTML = `
        <tr>
          <th>Rank</th>
          <th>Student</th>
          <th class="num">Correct (/${dayQuiz.totalQuestions})</th>
          <th class="num">Accuracy</th>
          <th class="num">Quiz Score</th>
          <th class="num">Time Taken</th>
        </tr>
      `;
      tbody.innerHTML = results
        .map(
          (p) => `
          <tr ${p.rollNo ? `class="clickable-row" data-roll="${escapeHtml(p.rollNo)}"` : ""}>
            <td><strong>#${p.rank}</strong></td>
            <td>
              <div class="student-cell">
                <div class="student-name">
                  ${escapeHtml(p.name)}
                  ${p.rollNo && batchByRoll.get(p.rollNo) ? renderBatchBadge(batchByRoll.get(p.rollNo), true) : ""}
                  ${!p.isRoster ? '<span class="guest-tag">Guest</span>' : ""}
                </div>
                <div class="student-sub">${escapeHtml(p.rollNo || "Not in CodeChef roster")}</div>
              </div>
            </td>
            <td class="num"><strong>${p.correct}</strong>/${p.total}</td>
            <td class="num">${Number(p.accuracy).toFixed(0)}%</td>
            <td class="num">${Number(p.score).toLocaleString()}</td>
            <td class="num" style="color:var(--text-muted);">${escapeHtml(p.time || "—")}</td>
          </tr>`
        )
        .join("");
      return;
    }

    // Combined All-Days Quiz Leaderboard
    const combined = (qd.students || []).filter(filterFn);
    // Re-rank cleanly when guests are toggled off
    let lastC = null;
    let lastS = null;
    let lastR = 0;
    const ranked = combined.map((s, idx) => {
      const rank = (idx > 0 && s.totalCorrect === lastC && s.totalScore === lastS) ? lastR : (lastR = idx + 1);
      lastC = s.totalCorrect;
      lastS = s.totalScore;
      return { ...s, displayRank: rank };
    });

    $("quizSummaryMeta").textContent = `${qd.totalQuizzes} Quizzes · ${qd.totalPossible} Total Questions · ${ranked.length} shown`;

    thead.innerHTML = `
      <tr>
        <th>Rank</th>
        <th>Student</th>
        <th class="num">Days</th>
        ${quizList.map((qz) => `<th class="num" title="${escapeHtml(qz.startedAt)} (${qz.totalQuestions} Qs)">${escapeHtml(qz.label)}</th>`).join("")}
        <th class="num">Total<br><small style="font-weight:500;">(/${qd.totalPossible})</small></th>
        <th class="num">Overall %</th>
        <th class="num">Avg Acc</th>
        <th class="num">Quiz Score</th>
      </tr>
    `;

    tbody.innerHTML = ranked
      .map((s) => {
        const dayCells = quizList
          .map((qz) => {
            const entry = s.byQuiz?.[qz.id];
            if (!entry || (entry.correct === 0 && entry.score === 0 && entry.accuracy === 0)) {
              return `<td class="num quiz-cell absent">—</td>`;
            }
            const pct = entry.total ? (entry.correct / entry.total) * 100 : 0;
            const cls = pct >= 75 ? "high" : pct >= 50 ? "mid" : "low";
            return `<td class="num quiz-cell ${cls}" title="Rank #${entry.rank} · ${entry.accuracy}% · ${entry.time}">${entry.correct}/${entry.total}</td>`;
          })
          .join("");

        return `
          <tr ${s.rollNo ? `class="clickable-row" data-roll="${escapeHtml(s.rollNo)}"` : ""}>
            <td><strong>#${s.displayRank}</strong></td>
            <td>
              <div class="student-cell">
                <div class="student-name">
                  ${escapeHtml(s.name)}
                  ${s.rollNo && batchByRoll.get(s.rollNo) ? renderBatchBadge(batchByRoll.get(s.rollNo), true) : ""}
                  ${!s.isRoster ? '<span class="guest-tag">Guest</span>' : ""}
                </div>
                <div class="student-sub">${escapeHtml(s.rollNo || "Not in CodeChef roster")}</div>
              </div>
            </td>
            <td class="num"><strong>${s.attended}</strong>/${qd.totalQuizzes}</td>
            ${dayCells}
            <td class="num overall-score-cell">${s.totalCorrect}</td>
            <td class="num"><strong>${Number(s.overallPct).toFixed(1)}%</strong></td>
            <td class="num">${Number(s.avgAccuracy).toFixed(1)}%</td>
            <td class="num">${Number(s.totalScore).toLocaleString()}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderModalPillars(rollNo) {
    const el = $("modalPillars");
    if (!el) return;
    const target = derivedRows.find((x) => x.rollNo === rollNo);
    const peerRows = target ? derivedRows.filter((x) => x.section === target.section) : derivedRows;
    const item = computeOverallRows(peerRows).find((x) => x.rollNo === rollNo);
    if (!item) {
      el.innerHTML = "";
      return;
    }
    const w = state.scoresData.weights;
    const useTests = includesTestsPillar(item.section);
    const useCC = w.codechef > 0;
    const fmt = (v) => (v === null || v === undefined ? "—" : v);
    const cm = item.contestMeta;
    const contestHint = cm && cm.rawScore !== null
      ? `+${item.cContest.toFixed(1)} pts · ${cm.rawScore}/700 (${cm.time})${cm.note ? ` · ${cm.note}` : ""}`
      : `+${item.cContest.toFixed(1)} pts`;
    el.innerHTML = `
      <div class="pillar-box"><span>Contest</span><strong>${item.contest !== null ? Number(item.contest).toFixed(1) : "—"}</strong><small>${escapeHtml(contestHint)}</small></div>
      <div class="pillar-box"><span>Quizzes</span><strong>${fmt(item.quizzes)}</strong><small>+${item.cQuizzes.toFixed(1)} pts</small></div>
      ${useCC ? `<div class="pillar-box"><span>CodeChef</span><strong>${item.codechef}</strong><small>+${item.cCodechef.toFixed(1)} pts</small></div>` : ""}
      ${useTests ? `<div class="pillar-box"><span>Tests</span><strong>${fmt(item.practice)}</strong><small>+${item.cPractice.toFixed(1)} pts</small></div>` : ""}
      <div class="pillar-box overall-box"><span>Overall #${item.overallRank}</span><strong>${item.overallScore.toFixed(1)}</strong><small>out of 100</small></div>
    `;
  }

  function downloadScoresTemplate() {
    const headers = ["rollNo", "name", "contest", "quizzes", "practice"];
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = derivedRows.map((r) => {
      const sc = state.scoresData.scores[r.rollNo] || {};
      return [r.rollNo, r.name, sc.contest ?? "", sc.quizzes ?? "", sc.practice ?? ""].map(cell).join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    a.download = "bootcamp_scores_template.csv";
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("Downloaded CSV template for all students");
  }

  function handleScoresImport(file) {
    if (APP_CONFIG.readOnly || !file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || "");
        let importedCount = 0;
        if (file.name.toLowerCase().endsWith(".json")) {
          const parsed = JSON.parse(text);
          state.scoresData = normalizeScores(parsed);
          importedCount = Object.keys(state.scoresData.scores).length;
        } else {
          const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
          if (lines.length < 2) throw new Error("CSV has no data rows.");
          const splitLine = (line) => {
            const out = []; let cur = ""; let q = false;
            for (let i = 0; i < line.length; i++) {
              const ch = line[i];
              if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
              else if (ch === "," && !q) { out.push(cur.trim()); cur = ""; }
              else cur += ch;
            }
            out.push(cur.trim());
            return out;
          };
          const hdr = splitLine(lines[0]).map((h) => h.toLowerCase());
          const idxOf = (...names) => hdr.findIndex((h) => names.some((n) => h.includes(n)));
          const iRoll = idxOf("rollno", "roll_no", "roll");
          if (iRoll === -1) throw new Error("CSV needs a 'rollNo' column.");
          const iCon = idxOf("contest");
          const iQuiz = idxOf("quiz");
          const iPrac = idxOf("practice");
          const toNum = (v) => {
            if (v === undefined || v === "") return null;
            const n = Number(v);
            return Number.isFinite(n) && n >= 0 ? n : null;
          };
          lines.slice(1).forEach((line) => {
            const c = splitLine(line);
            const roll = (c[iRoll] || "").trim();
            if (!roll) return;
            const prev = state.scoresData.scores[roll] || {};
            state.scoresData.scores[roll] = {
              contest: iCon >= 0 ? toNum(c[iCon]) : (prev.contest ?? null),
              quizzes: iQuiz >= 0 ? toNum(c[iQuiz]) : (prev.quizzes ?? null),
              practice: iPrac >= 0 ? toNum(c[iPrac]) : (prev.practice ?? null),
            };
            importedCount++;
          });
        }
        saveScoresLocal();
        renderOverallPanel();
        if (state.modalRoll) renderModalPillars(state.modalRoll);
        showToast(`Imported scores for ${importedCount} students`);
      } catch (err) {
        showToast(`Scores import failed: ${err.message}`);
      }
    };
    reader.readAsText(file);
  }

  function exportScoresJson() {
    saveScoresLocal();
    const blob = new Blob([JSON.stringify(state.scoresData, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "scores.json";
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("Downloaded scores.json — replace data/scores.json to save permanently");
  }

  // ---------- Compare Panel ----------
  function renderComparePanel() {
    const selected = state.compare
      .map((roll) => derivedRows.find((r) => r.rollNo === roll))
      .filter(Boolean);

    $("compareEmpty").classList.toggle("hidden", selected.length > 0);
    $("compareContent").classList.toggle("hidden", selected.length === 0);
    if (!selected.length) {
      destroyChart("compare");
      return;
    }

    $("compareSelectedPills").innerHTML = selected
      .map(
        (s, i) => `
        <span class="cmp-pill">
          <span class="cmp-swatch" style="background:${COMPARE_COLORS[i % COMPARE_COLORS.length]}"></span>
          <span>${escapeHtml(s.name)} (${escapeHtml(s.rollNo)})</span>
          <button type="button" class="cmp-remove" data-roll="${escapeHtml(s.rollNo)}" title="Remove">×</button>
        </span>`
      )
      .join("");

    // Metrics table
    $("compareTable").innerHTML = `
      <thead>
        <tr>
          <th>Student</th>
          <th>Sec</th>
          <th class="num">Rank</th>
          <th class="num">Total</th>
          <th class="num">XP</th>
          <th class="num">This Week</th>
          <th class="num">Best Week</th>
          <th class="num">Streak</th>
          <th class="num">Consistency</th>
        </tr>
      </thead>
      <tbody>
        ${selected
        .map(
          (s) => `
          <tr>
            <td><strong>${escapeHtml(s.name)}</strong> <span class="muted-tag">${escapeHtml(s.rollNo)}</span></td>
            <td><span class="sec-badge">${escapeHtml(s.section)}</span></td>
            <td class="num">#${s.rank}</td>
            <td class="num"><strong>${s.total}</strong></td>
            <td class="num"><span class="xp-val">⚡ ${s.xp.toLocaleString()}</span></td>
            <td class="num">+${s.delta}</td>
            <td class="num">+${s.bestWeek}</td>
            <td class="num">${s.streak}w</td>
            <td class="num">${s.consistency}%</td>
          </tr>`
        )
        .join("")}
      </tbody>
    `;

    const hasChart = typeof window.Chart !== "undefined";
    $("compareChartFallback").classList.toggle("hidden", hasChart);
    if (!hasChart) return;

    const c = getThemeChartColors();
    const labels = state.data.weeks.slice(0, state.weekIndex + 1).map((w, idx) => `W${idx + 1} (${formatDateShort(w)})`);

    destroyChart("compare");
    charts.compare = new Chart($("compareChart"), {
      type: "line",
      data: {
        labels,
        datasets: selected.map((s, i) => ({
          label: `${s.name} (${s.rollNo})`,
          data: s.totals.slice(0, state.weekIndex + 1),
          borderColor: COMPARE_COLORS[i % COMPARE_COLORS.length],
          backgroundColor: "transparent",
          tension: 0.3,
          borderWidth: 2.5,
          pointRadius: 4,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { color: c.text } } },
        scales: {
          x: { ticks: { color: c.muted }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: c.muted }, grid: { color: c.grid } },
        },
      },
    });
  }

  // ---------- Student Detail Modal ----------
  function openStudentModal(rollNo) {
    const r = derivedRows.find((s) => s.rollNo === rollNo);
    if (!r) return;
    state.modalRoll = rollNo;

    $("modalRoll").textContent = r.rollNo;
    $("modalSection").textContent = r.section;
    $("modalSection").className = `sec-badge ${getBatchClass(r.section)}`;
    $("modalSyncPill").innerHTML = renderStatusPill(r);
    $("modalName").textContent = r.name;
    $("modalEmail").textContent = r.email || "";

    const link = $("modalHandleLink");
    if (r.handle) {
      link.textContent = `codechef.com/users/${r.handle}${r.rating ? ` · Rating ${r.rating}` : ""} ↗`;
      link.href = `https://www.codechef.com/users/${encodeURIComponent(r.handle)}`;
      link.classList.remove("hidden");
    } else {
      link.classList.add("hidden");
    }

    $("modalPinBtn").textContent = r.pinned ? "★ Pinned" : "☆ Pin";

    const errBox = $("modalErrorBox");
    if (r.syncError) {
      errBox.textContent = `⚠️ Sync Error: ${r.errorMessage || "Unable to fetch CodeChef profile."}`;
      errBox.classList.remove("hidden");
    } else {
      errBox.classList.add("hidden");
    }

    $("mkRank").textContent = `#${r.rank}`;
    $("mkRankChange").textContent =
      r.rankChange > 0 ? `▲ Up ${r.rankChange}` : r.rankChange < 0 ? `▼ Down ${Math.abs(r.rankChange)}` : "No change";
    $("mkTotal").textContent = r.total;
    $("mkMilestone").textContent = r.milestone ? `Badge: ${r.milestone} solved` : `${50 - r.total > 0 ? 50 - r.total + " to 50+" : ""}`;
    $("mkDelta").textContent = `+${r.delta}`;
    $("mkGoalStatus").textContent = r.delta >= state.target ? `✓ Hit goal (${state.target})` : `Goal: ${state.target}/wk`;
    $("mkStreak").textContent = `${r.streak}w`;
    $("mkConsistency").textContent = `${r.consistency}% weeks active`;
    $("mkBest").textContent = `+${r.bestWeek}`;
    $("mkAvg").textContent = `Avg ${r.avgPerWeek.toFixed(1)}/w`;

    // XP & Level card
    const xi = r.xpInfo;
    const lvBadge = $("mxLevelBadge");
    lvBadge.textContent = `Lv. ${xi.level}`;
    lvBadge.classList.toggle("high", xi.level >= 5);
    $("mxTitle").textContent = xi.title;
    $("mxTotalXp").textContent = `⚡ ${xi.xp.toLocaleString()} XP`;
    $("mxNextLabel").textContent = xi.nextLevel
      ? `${xi.xpToNext.toLocaleString()} XP to Lv. ${xi.nextLevel}`
      : "Max level reached!";
    $("mxBarFill").style.width = `${xi.progressPct}%`;

    const chips = [`+${xi.baseXP} from ${r.total} solved`];
    if (xi.deltaXP > 0) chips.push(`+${xi.deltaXP} new solves bonus`);
    if (xi.streakXP > 0) chips.push(`+${xi.streakXP} streak (${r.streak}w)`);
    if (xi.goalXP > 0) chips.push(`+${xi.goalXP} goal met`);
    if (xi.milestoneXP > 0) chips.push(`+${xi.milestoneXP} milestones (${xi.milestonesHit.join(", ")})`);
    $("mxBreakdown").innerHTML = chips.map((c) => `<span class="xp-chip">${escapeHtml(c)}</span>`).join("");

    renderModalPillars(r.rollNo);

    // Show Certificate button only for approved students
    const certEntry = getApprovedCert(r.rollNo);
    const certBtn = $("modalCertBtn");
    if (certBtn) {
      certBtn.classList.toggle("hidden", !certEntry);
      certBtn.dataset.roll = certEntry ? r.rollNo : "";
    }

    // CodeChef Skill Tests section
    const skillBox = $("modalSkillTests");
    const allSkills = Array.isArray(r.skillTests) ? r.skillTests : [];
    if (allSkills.length > 0 || r.cSkillTest) {
      const list = allSkills.length > 0 ? allSkills : [r.cSkillTest];
      skillBox.innerHTML = `
        <div class="modal-skills-head">
          <strong>🧪 CodeChef Skill Tests</strong>
          <span class="panel-sub">${list.length} attempted</span>
        </div>
        <div class="modal-skills-list">
          ${list.map((st) => {
            const sc = st.score;
            const cls = sc === null ? "none" : (sc >= 80 ? "high" : sc >= 50 ? "mid" : "low");
            const safeUrl = st.url || "https://www.codechef.com/skill-tests";
            return `
              <a class="skill-card-chip" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">
                <span class="skill-pill ${cls}">${sc !== null ? `${sc}%` : "—"}</span>
                <span>
                  <div><strong>${escapeHtml(st.title)}</strong></div>
                  ${st.date ? `<small>${escapeHtml(st.date)}</small>` : ""}
                </span>
              </a>
            `;
          }).join("")}
        </div>
      `;
      skillBox.classList.remove("hidden");
    } else {
      skillBox.innerHTML = "";
      skillBox.classList.add("hidden");
    }

    // Breakdown table (newest first)
    const rowsHtml = [];
    for (let i = state.weekIndex; i >= 0; i--) {
      const val = r.totals[i] ?? 0;
      const d = i > 0 ? Math.max(0, val - (r.totals[i - 1] ?? 0)) : null;
      rowsHtml.push(`
        <tr>
          <td>Week ${i + 1} · ${escapeHtml(formatDateShort(state.data.weeks[i]))}</td>
          <td class="num"><strong>${val}</strong></td>
          <td class="num">${d === null ? "—" : `<span class="delta-val ${d === 0 ? "zero" : "pos"}">+${d}</span>`}</td>
        </tr>
      `);
    }
    $("modalHistoryBody").innerHTML = rowsHtml.join("");

    $("modalNote").value = state.notes[r.rollNo] || "";
    $("noteSavedStatus").textContent = "";

    state.modalProbMode = "all";
    state.modalProbSearch = "";
    $("modalProbSearch").value = "";
    document.querySelectorAll("#modalProbFilter .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === "all"));
    renderModalProblems();

    $("studentModal").classList.remove("hidden");
    renderModalChart();
  }

  function getFilteredModalProblems(r) {
    if (!r) return [];
    let list = r.solvedProblems || [];
    if (state.modalProbMode === "100") {
      list = list.filter((p) => p.score === 100);
    }
    const q = state.modalProbSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.code.toLowerCase().includes(q) ||
          (p.lang || "").toLowerCase().includes(q) ||
          (p.time || "").toLowerCase().includes(q)
      );
    }
    return list;
  }

  function renderModalProblems() {
    const r = derivedRows.find((s) => s.rollNo === state.modalRoll);
    if (!r) return;
    const all = r.solvedProblems || [];
    const score100Count = all.filter((p) => p.score === 100).length;
    const acCount = all.length - score100Count;
    const partialExcl = (r.partialOnly || []).length;

    const metaParts = [];
    if (all.length === 0) {
      metaParts.push(r.missingHandle ? "No CodeChef handle provided" : "No 100%/AC problems fetched yet");
    } else {
      metaParts.push(`${all.length} verified (${score100Count} scored 100${acCount ? `, ${acCount} binary AC` : ""})`);
      if (partialExcl > 0) metaParts.push(`${partialExcl} partial-only excluded`);
      if (r.total > all.length) metaParts.push(`profile shows ${r.total}; older solves may be outside CodeChef's recent history`);
    }
    $("modalProblemsMeta").textContent = metaParts.join(" · ");

    const list = getFilteredModalProblems(r);
    const body = $("modalProblemsBody");
    if (!list.length) {
      body.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:18px;">${all.length ? "No problems match your filter." : "No verified 100%/AC problems available for this student."
        }</td></tr>`;
      return;
    }

    body.innerHTML = list
      .map((p, idx) => {
        const scoreBadge = p.score === 100
          ? `<span class="score-pill">100</span>`
          : `<span class="score-pill ac" title="Binary-judged classic problem (Accepted, no subtask score)">AC</span>`;
        const safeUrl = escapeHtml(p.url || `https://www.codechef.com/problems/${encodeURIComponent(p.code)}`);
        const solHtml = p.solutionUrl
          ? `<a class="handle-link" href="${escapeHtml(p.solutionUrl)}" target="_blank" rel="noopener noreferrer">View ↗</a>`
          : '<span class="muted-tag">—</span>';
        return `
          <tr>
            <td style="color:var(--text-muted);">${idx + 1}</td>
            <td><a class="handle-link prob-code" href="${safeUrl}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.code)}</a></td>
            <td>${scoreBadge}</td>
            <td><span class="lang-pill">${escapeHtml(p.lang || "—")}</span></td>
            <td style="color:var(--text-muted);white-space:nowrap;">${escapeHtml(p.time || "—")}</td>
            <td>${solHtml}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderModalChart() {
    const r = derivedRows.find((s) => s.rollNo === state.modalRoll);
    if (!r) return;

    const hasChart = typeof window.Chart !== "undefined";
    $("studentChartFallback").classList.toggle("hidden", hasChart);
    if (!hasChart) return;

    const c = getThemeChartColors();
    const isTotal = state.modalChartMode === "total";
    const labels = [];
    const values = [];

    for (let i = isTotal ? 0 : 1; i <= state.weekIndex; i++) {
      labels.push(`W${i + 1} (${formatDateShort(state.data.weeks[i])})`);
      values.push(isTotal ? (r.totals[i] ?? 0) : Math.max(0, (r.totals[i] ?? 0) - (r.totals[i - 1] ?? 0)));
    }

    destroyChart("student");
    charts.student = new Chart($("studentChart"), {
      type: isTotal ? "line" : "bar",
      data: {
        labels,
        datasets: [
          {
            label: isTotal ? "Cumulative Solved" : "Weekly Solved",
            data: values,
            borderColor: c.primary,
            backgroundColor: isTotal ? c.primaryFill : c.success,
            fill: isTotal,
            tension: 0.3,
            borderWidth: 2.5,
            borderRadius: 6,
            pointRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: c.muted }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { precision: 0, color: c.muted }, grid: { color: c.grid } },
        },
      },
    });
  }

  function closeModal() {
    state.modalRoll = null;
    $("studentModal").classList.add("hidden");
    destroyChart("student");
  }

  // ---------- Pin / Compare Actions ----------
  function togglePin(rollNo) {
    if (APP_CONFIG.readOnly) return;
    if (state.pinned.has(rollNo)) {
      state.pinned.delete(rollNo);
      showToast(`Removed ${rollNo} from watchlist`);
    } else {
      state.pinned.add(rollNo);
      showToast(`Pinned ${rollNo} to watchlist`);
    }
    saveJSON(STORAGE_KEYS.pinned, [...state.pinned]);
    computeDerivedRows();
    renderTable();
    if (state.modalRoll === rollNo) {
      $("modalPinBtn").textContent = state.pinned.has(rollNo) ? "★ Pinned" : "☆ Pin";
    }
  }

  function toggleCompare(rollNo, checked) {
    if (checked) {
      if (state.compare.includes(rollNo)) return;
      if (state.compare.length >= 3) {
        showToast("You can compare up to 3 students at once.");
        renderTable();
        return;
      }
      state.compare.push(rollNo);
    } else {
      state.compare = state.compare.filter((r) => r !== rollNo);
    }
    updateTabCounts();
    if (state.activeTab === "compare") renderComparePanel();
  }

  // ---------- Copy Helpers for Inactive Students ----------
  async function copyToClipboard(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(successMsg);
    }
  }

  // ---------- Export Excel (with offline CSV fallback) ----------
  function exportReport() {
    const weekDate = state.data.weeks[state.weekIndex] || "latest";
    const fileBase = `C_Bootcamp_Progress_${weekDate}`;
    const scoped = getSectionScopedRows();
    const filtered = getFilteredRows();
    const inactive = scoped.filter((r) => r.delta === 0 && !r.syncError);

    const toRowObj = (r) => ({
      Rank: r.rank,
      "Rank Change": r.rankChange,
      "Roll No": r.rollNo,
      Name: r.name,
      Email: r.email || "",
      Section: r.section,
      "CodeChef Handle": r.handle,
      "CodeChef Rating": r.rating ?? "",
      "Total Solved": r.total,
      "Weekly Solved": r.delta,
      "XP Points": r.xp,
      "Level": r.xpInfo.level,
      "Rank Title": r.xpInfo.title,
      "C Skill Test (%)": r.cSkillScore ?? "",
      "C Skill Test Date": r.cSkillTest?.date || "",
      "Streak (Weeks)": r.streak,
      "Inactive Weeks": r.inactiveWeeks,
      "Consistency (%)": r.consistency,
      "Status": r.syncError
        ? "Sync Issue"
        : r.missingHandle
          ? "No Handle"
          : state.weekIndex === 0
            ? (r.total > 0 ? "Tracked" : "0 Solved")
            : r.inactiveWeeks >= 2
              ? `Inactive ${r.inactiveWeeks}w`
              : r.delta === 0
                ? "Zero This Week"
                : r.delta >= state.target
                  ? "Goal Met"
                  : "Active",
      "Mentor Note": state.notes[r.rollNo] || "",
    });

    if (typeof window.XLSX !== "undefined") {
      const wb = XLSX.utils.book_new();

      const totalSolved = scoped.reduce((s, r) => s + r.total, 0);
      const weeklySolved = scoped.reduce((s, r) => s + r.delta, 0);
      const activeCount = scoped.filter((r) => r.delta > 0).length;
      const summary = [
        { Metric: "Cohort", Value: state.data.cohort },
        { Metric: "Snapshot Week", Value: `Week ${state.weekIndex + 1} (${weekDate})` },
        { Metric: "Section Filter", Value: state.section === "ALL" ? "All Sections" : `Section ${state.section}` },
        { Metric: "Total Students", Value: scoped.length },
        { Metric: "Total Problems Solved", Value: totalSolved },
        { Metric: "Total Cohort XP", Value: scoped.reduce((s, r) => s + r.xp, 0) },
        { Metric: "Average Problems / Student", Value: scoped.length ? Math.round(totalSolved / scoped.length) : 0 },
        { Metric: "Weekly Problems Solved", Value: weeklySolved },
        { Metric: "Active Students This Week", Value: activeCount },
        { Metric: "Zero New Solves", Value: inactive.length },
        { Metric: "Weekly Target Goal", Value: state.target },
        { Metric: "Last Synced", Value: state.data.lastSynced },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "Summary");

      const leaderboard = [...scoped].sort((a, b) => a.rank - b.rank).map(toRowObj);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(leaderboard), "CodeChef Leaderboard");

      const overallSheet = computeOverallRows(scoped)
        .sort((a, b) => a.overallRank - b.overallRank || b.codechef - a.codechef)
        .map((r) => ({
          "Overall Rank": r.overallRank,
          "Roll No": r.rollNo,
          Name: r.name,
          Email: r.email || "",
          [`Contest (/${r.effMax.contest})`]: r.contest ?? "",
          [`Quizzes (/${r.effMax.quizzes})`]: r.quizzes ?? "",
          [`CodeChef (/${r.effMax.codechef})`]: r.codechef,
          [`Tests (/${r.effMax.practice})`]: r.practice ?? "",
          "Contest Pts": Number(r.cContest.toFixed(2)),
          "Quizzes Pts": Number(r.cQuizzes.toFixed(2)),
          "CodeChef Pts": Number(r.cCodechef.toFixed(2)),
          "Tests Pts": Number(r.cPractice.toFixed(2)),
          "Overall Score (/100)": r.overallScore,
        }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(overallSheet), "Overall Leaderboard");

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(inactive.map(toRowObj)), "Zero New Solves");

      const historyRows = scoped.map((r) => {
        const obj = { "Roll No": r.rollNo, Name: r.name, Section: r.section, Handle: r.handle };
        state.data.weeks.slice(0, state.weekIndex + 1).forEach((w, idx) => {
          obj[`W${idx + 1} (${w})`] = r.totals[idx] ?? 0;
        });
        return obj;
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(historyRows), "Weekly History");

      const solvedRows = [];
      scoped.forEach((r) => {
        (r.solvedProblems || []).forEach((p) => {
          solvedRows.push({
            "Roll No": r.rollNo,
            Name: r.name,
            Handle: r.handle,
            "Problem Code": p.code,
            Score: p.score === 100 ? 100 : "AC",
            Language: p.lang || "",
            "Solved At": p.time || "",
            "Problem URL": p.url || "",
          });
        });
      });
      if (solvedRows.length) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(solvedRows), "Solved Problems");
      }

      if (state.quizzesData && Array.isArray(state.quizzesData.students)) {
        const qList = state.quizzesData.quizzes || [];
        const quizRows = state.quizzesData.students.map((s) => {
          const row = {
            Rank: s.rank,
            "Roll No": s.rollNo || "Guest",
            Name: s.name,
            "In Roster": s.isRoster ? "Yes" : "No",
            "Days Attended": `${s.attended}/${state.quizzesData.totalQuizzes}`,
          };
          qList.forEach((qz) => {
            const e = s.byQuiz?.[qz.id];
            row[`${qz.label} (/${qz.totalQuestions})`] = e ? e.correct : "";
          });
          row[`Total Correct (/${state.quizzesData.totalPossible})`] = s.totalCorrect;
          row["Overall %"] = s.overallPct;
          row["Avg Accuracy %"] = s.avgAccuracy;
          row["Total Quiz Score"] = s.totalScore;
          return row;
        });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(quizRows), "Daily Quizzes");
      }

      if (state.activeTab !== "leaderboard" || state.search || state.status !== "all") {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filtered.map(toRowObj)), "Current View");
      }

      XLSX.writeFile(wb, `${fileBase}.xlsx`);
      showToast(`Downloaded ${fileBase}.xlsx (multi-sheet Excel)`);
      return;
    }

    // Fallback CSV if SheetJS CDN is unavailable offline
    const rows = filtered.map(toRowObj);
    const headers = Object.keys(rows[0] || { "Roll No": "", Name: "" });
    const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${fileBase}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(`Downloaded ${fileBase}.csv (Excel library offline)`);
  }

  // ---------- Import CSV / JSON ----------
  function parseCsvText(text) {
    const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
    if (lines.length < 2) throw new Error("CSV file has no data rows.");

    const splitLine = (line) => {
      const out = [];
      let cur = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === "," && !inQuotes) {
          out.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    };

    const headers = splitLine(lines[0]).map((h) => h.toLowerCase());
    const findIdx = (...names) => headers.findIndex((h) => names.includes(h));

    const iRoll = findIdx("rollno", "roll_no", "roll no", "roll");
    const iName = findIdx("name", "student name", "student");
    const iSec = findIdx("section", "sec", "class");
    const iHandle = findIdx("handle", "codechef", "codechef handle", "username");
    const iTotal = findIdx("total", "total solved", "solved", "problems");
    const iPrev = findIdx("prev", "previous", "prev_total", "previous solved");

    if (iRoll === -1) throw new Error("CSV must include a 'rollNo' column.");

    const today = new Date().toISOString().slice(0, 10);
    const weekCols = headers
      .map((h, idx) => ({ h, idx }))
      .filter(({ h }) => /^w\d+/.test(h) || /^\d{4}-\d{2}-\d{2}$/.test(h));

    const students = lines.slice(1).map((line) => {
      const cols = splitLine(line);
      let totals;
      if (weekCols.length) {
        totals = weekCols.map(({ idx }) => Number(cols[idx] || 0));
      } else {
        const t = iTotal >= 0 ? Number(cols[iTotal] || 0) : 0;
        const p = iPrev >= 0 ? Number(cols[iPrev] || 0) : t;
        totals = iPrev >= 0 ? [p, t] : [t];
      }
      return {
        rollNo: cols[iRoll] || "",
        name: (iName >= 0 ? cols[iName] : cols[iRoll]) || "",
        section: (iSec >= 0 ? cols[iSec] : "A") || "A",
        handle: (iHandle >= 0 ? cols[iHandle] : "") || "",
        status: "ok",
        totals,
      };
    }).filter((s) => s.rollNo);

    const weeks = weekCols.length
      ? weekCols.map(({ h }) => h)
      : (iPrev >= 0 ? ["Previous", today] : [today]);

    return {
      cohort: "Imported C Bootcamp Dataset",
      lastSynced: new Date().toISOString(),
      source: "imported",
      weeks,
      students,
    };
  }

  function handleFileImport(file) {
    if (APP_CONFIG.readOnly || !file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || "");
        const parsed = file.name.toLowerCase().endsWith(".csv")
          ? parseCsvText(text)
          : JSON.parse(text);
        const normalized = normalizeDataset(parsed);
        state.data = normalized;
        state.isCustomData = true;
        state.weekIndex = normalized.weeks.length - 1;
        state.section = "ALL";
        state.compare = [];
        state.alertDismissed = false;
        saveJSON(STORAGE_KEYS.customData, normalized);
        refreshAll();
        showToast(`Imported ${normalized.students.length} students from ${file.name}`);
      } catch (err) {
        showToast(`Import failed: ${err.message}`);
      }
    };
    reader.readAsText(file);
  }

  // ---------- Full Refresh ----------
  function refreshAll() {
    computeDerivedRows();
    populateHeaderControls();
    renderKPIs();
    renderPodium();
    renderCharts();
    renderTable();
  }

  // ---------- Event Bindings ----------
  function bindEvents() {
    $("themeToggle").addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
    });

    $("weekSelect").addEventListener("change", (e) => {
      state.weekIndex = Number(e.target.value);
      refreshAll();
    });

    $("targetInput").addEventListener("change", (e) => {
      if (APP_CONFIG.readOnly) {
        e.target.value = state.target;
        return;
      }
      const v = Math.max(1, Math.min(100, Number(e.target.value) || 5));
      state.target = v;
      e.target.value = v;
      saveJSON(STORAGE_KEYS.target, v);
      computeDerivedRows();
      renderKPIs();
      renderTable();
      showToast(`Weekly goal updated to ${v} problems`);
    });

    const setBatchFilter = (val) => {
      state.section = val;
      if ($("sectionFilter")) $("sectionFilter").value = val;
      if ($("overallBatchFilter")) $("overallBatchFilter").value = val;
      computeDerivedRows();
      refreshAll();
    };

    $("sectionFilter").addEventListener("change", (e) => {
      setBatchFilter(e.target.value);
    });

    if ($("overallBatchFilter")) {
      $("overallBatchFilter").addEventListener("change", (e) => {
        setBatchFilter(e.target.value);
      });
    }

    $("searchInput").addEventListener("input", (e) => {
      state.search = e.target.value;
      renderTable();
    });

    $("statusChips").addEventListener("click", (e) => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      state.status = btn.dataset.status;
      document.querySelectorAll("#statusChips .chip").forEach((c) => c.classList.toggle("active", c === btn));
      renderTable();
    });

    $("clearFiltersBtn").addEventListener("click", () => {
      state.status = "all";
      state.search = "";
      $("searchInput").value = "";
      document.querySelectorAll("#statusChips .chip").forEach((c) => c.classList.toggle("active", c.dataset.status === "all"));
      refreshAll();
    });

    // Tabs
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        state.activeTab = tab.dataset.tab;
        document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
        if (state.activeTab === "top10" || state.activeTab === "improved") {
          state.sortKey = "delta";
          state.sortDir = "desc";
        } else if (state.activeTab === "leaderboard") {
          state.sortKey = "rank";
          state.sortDir = "asc";
        }
        renderTable();
      });
    });

    // Sortable headers
    document.querySelectorAll("th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.sortKey = key;
          state.sortDir = key === "name" || key === "section" || key === "rank" ? "asc" : "desc";
        }
        renderTable();
      });
    });

    // KPI shortcuts
    $("kpiInactiveCard").addEventListener("click", () => {
      document.querySelector('.tab[data-tab="inactive"]').click();
      $("studentsSection").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    $("kpiMostImprovedCard").addEventListener("click", () => {
      const roll = $("kpiMostImprovedCard").dataset.roll;
      if (roll) openStudentModal(roll);
    });

    // Sync alert banner actions
    $("viewErrorsBtn").addEventListener("click", () => {
      const targetStatus = $("viewErrorsBtn").dataset.target || "error";
      state.activeTab = "leaderboard";
      state.status = targetStatus;
      document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === "leaderboard"));
      document.querySelectorAll("#statusChips .chip").forEach((c) => c.classList.toggle("active", c.dataset.status === targetStatus));
      renderTable();
      $("studentsSection").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    $("dismissAlertBtn").addEventListener("click", () => {
      state.alertDismissed = true;
      $("syncAlert").classList.add("hidden");
    });

    // Podium toggle & clicks
    $("podiumToggle").addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.podiumMode = btn.dataset.mode;
      document.querySelectorAll("#podiumToggle .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderPodium();
    });

    $("podiumContainer").addEventListener("click", (e) => {
      const item = e.target.closest(".podium-item");
      if (item && item.dataset.roll) openStudentModal(item.dataset.roll);
    });

    // Trend toggle
    $("trendToggle").addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.trendMode = btn.dataset.mode;
      document.querySelectorAll("#trendToggle .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderCharts();
    });

    // Table delegation
    $("tableBody").addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      const pinBtn = e.target.closest(".pin-btn");
      if (pinBtn) {
        togglePin(pinBtn.dataset.roll);
        return;
      }
      const cmp = e.target.closest(".cmp-check");
      if (cmp) {
        toggleCompare(cmp.dataset.roll, cmp.checked);
        return;
      }
      const row = e.target.closest("tr.clickable-row");
      if (row && row.dataset.roll) {
        openStudentModal(row.dataset.roll);
      }
    });

    // Compare actions
    $("backToLeaderboardBtn").addEventListener("click", () => {
      document.querySelector('.tab[data-tab="leaderboard"]').click();
    });

    $("clearCompareBtn").addEventListener("click", () => {
      state.compare = [];
      updateTabCounts();
      renderComparePanel();
    });

    $("compareSelectedPills").addEventListener("click", (e) => {
      const btn = e.target.closest(".cmp-remove");
      if (!btn) return;
      toggleCompare(btn.dataset.roll, false);
    });

    // Copy inactive list / reminder message
    $("copyRollsBtn").addEventListener("click", () => {
      const rows = getFilteredRows();
      if (!rows.length) return showToast("No inactive students in current filter.");
      copyToClipboard(rows.map((r) => r.rollNo).join(", "), `Copied ${rows.length} roll numbers`);
    });

    $("copyMessageBtn").addEventListener("click", () => {
      const rows = getFilteredRows();
      if (!rows.length) return showToast("No inactive students in current filter.");
      const weekLabel = formatDateShort(state.data.weeks[state.weekIndex]);
      const list = rows.slice(0, 40).map((r) => `• ${r.rollNo} - ${r.name} (Sec ${r.section})`).join("\n");
      const extra = rows.length > 40 ? `\n…and ${rows.length - 40} more` : "";
      const msg =
        `Hi everyone,\n\nQuick reminder for the C Bootcamp (${weekLabel} check-in): the following ${rows.length} students have 0 new CodeChef problems solved this week.\n\n${list}${extra}\n\nPlease try to solve at least ${state.target} problems before the next sync. Reach out if you're stuck!`;
      copyToClipboard(msg, `Copied reminder message for ${rows.length} students`);
    });

    // Export / Print / Import
    $("exportBtn").addEventListener("click", exportReport);
    $("printBtn").addEventListener("click", () => window.print());
    $("importBtn").addEventListener("click", () => $("fileInput").click());
    $("fileInput").addEventListener("change", (e) => {
      handleFileImport(e.target.files?.[0]);
      e.target.value = "";
    });

    $("resetDataBtn").addEventListener("click", async () => {
      localStorage.removeItem(STORAGE_KEYS.customData);
      state.isCustomData = false;
      state.compare = [];
      state.section = "ALL";
      state.alertDismissed = false;
      await loadInitialData();
      state.weekIndex = state.data.weeks.length - 1;
      refreshAll();
      showToast("Reverted to default repository dataset");
    });

    // Overall Multi-Leaderboard events
    $("toggleWeightsBtn").addEventListener("click", () => {
      $("weightsEditor").classList.toggle("hidden");
    });
    ["wContest", "wQuizzes", "wCodechef", "wPractice"].forEach((id) => {
      $(id).addEventListener("input", updateWeightTotalStatus);
    });
    $("resetWeightsBtn").addEventListener("click", () => {
      if (APP_CONFIG.readOnly) return;
      state.scoresData.weights = { ...DEFAULT_WEIGHTS };
      state.scoresData.maxScores = { ...DEFAULT_MAX_SCORES };
      saveScoresLocal();
      renderOverallPanel();
      showToast("Reset weights to 35 / 25 / 20 / 20");
    });
    $("applyWeightsBtn").addEventListener("click", () => {
      if (APP_CONFIG.readOnly) return;
      state.scoresData.weights = {
        contest: Math.max(0, Number($("wContest").value) || 0),
        quizzes: Math.max(0, Number($("wQuizzes").value) || 0),
        codechef: Math.max(0, Number($("wCodechef").value) || 0),
        practice: Math.max(0, Number($("wPractice").value) || 0),
      };
      state.scoresData.maxScores = {
        contest: Math.max(0, Number($("mContest").value) || 0),
        quizzes: Math.max(0, Number($("mQuizzes").value) || 0),
        codechef: Math.max(0, Number($("mCodechef").value) || 0),
        practice: Math.max(0, Number($("mPractice").value) || 0),
      };
      saveScoresLocal();
      renderOverallPanel();
      $("weightsEditor").classList.add("hidden");
      showToast("Updated weights & max scores");
    });

    $("subboardSwitcher").addEventListener("click", (e) => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      if (APP_CONFIG.readOnly && btn.dataset.board === "edit") return;
      state.overallBoard = btn.dataset.board;
      document.querySelectorAll("#subboardSwitcher .chip").forEach((c) => c.classList.toggle("active", c === btn));
      renderOverallPanel();
    });

    $("overallSearchInput").addEventListener("input", (e) => {
      state.overallSearch = e.target.value;
      renderOverallPanel();
    });

    $("quizDaySelect").addEventListener("change", (e) => {
      state.quizDay = e.target.value;
      renderOverallPanel();
    });

    $("quizIncludeGuests").addEventListener("change", (e) => {
      state.quizIncludeGuests = e.target.checked;
      renderOverallPanel();
    });

    $("overallTableBody").addEventListener("input", (e) => {
      if (APP_CONFIG.readOnly) return;
      const inp = e.target.closest(".score-input");
      if (!inp) return;
      const roll = inp.dataset.roll;
      const field = inp.dataset.field;
      const raw = inp.value.trim();
      const val = raw === "" ? null : Math.max(0, Number(raw));
      if (!state.scoresData.scores[roll]) {
        state.scoresData.scores[roll] = { contest: null, quizzes: null, practice: null };
      }
      state.scoresData.scores[roll][field] = Number.isFinite(val) ? val : null;
      saveScoresLocal();
      // Live update that student's overall score cell without losing input focus
      const updated = computeOverallRows(derivedRows).find((x) => x.rollNo === roll);
      const cell = $(`ov-cell-${roll}`);
      if (updated && cell) cell.textContent = updated.overallScore.toFixed(1);
    });

    $("overallTableBody").addEventListener("click", (e) => {
      if (e.target.closest("input") || e.target.closest("a")) return;
      const row = e.target.closest("tr.clickable-row");
      if (row && row.dataset.roll) openStudentModal(row.dataset.roll);
    });

    $("dlScoresTplBtn").addEventListener("click", downloadScoresTemplate);
    $("importScoresBtn").addEventListener("click", () => $("scoresFileInput").click());

    // Certificate tab & modal button events
    if ($("certFindBtn")) {
      $("certFindBtn").addEventListener("click", () => lookupCertificate($("certRollInput").value));
    }
    if ($("certRollInput")) {
      $("certRollInput").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          lookupCertificate($("certRollInput").value);
        }
      });
    }
    if ($("certApprovedGrid")) {
      $("certApprovedGrid").addEventListener("click", (e) => {
        const card = e.target.closest(".cert-student-card");
        if (!card || !card.dataset.roll) return;
        $("certRollInput").value = card.dataset.roll;
        lookupCertificate(card.dataset.roll);
      });
    }
    if ($("certDownloadPngBtn")) {
      $("certDownloadPngBtn").addEventListener("click", downloadCertificatePng);
    }
    if ($("certDownloadPdfBtn")) {
      $("certDownloadPdfBtn").addEventListener("click", downloadCertificatePdf);
    }
    if ($("certExitVerifyBtn")) {
      $("certExitVerifyBtn").addEventListener("click", () => {
        document.body.classList.remove("cert-verify-mode");
        $("certExitVerifyBtn").classList.add("hidden");
        const cleanUrl = window.location.pathname + window.location.hash;
        if (window.history && window.history.replaceState) {
          window.history.replaceState({}, "", cleanUrl);
        }
        state.activeTab = "leaderboard";
        document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === "leaderboard"));
        refreshAll();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
    if ($("certCopyVerifyBtn")) {
      $("certCopyVerifyBtn").addEventListener("click", async () => {
        const cert = getApprovedCert(state.selectedCertRoll);
        if (!cert) return;
        const url = getCertVerifyUrl(cert);
        try {
          await navigator.clipboard.writeText(url);
          showToast("Verification link copied!");
        } catch {
          showToast(url);
        }
      });
    }
    if ($("modalCertBtn")) {
      $("modalCertBtn").addEventListener("click", () => {
        const roll = $("modalCertBtn").dataset.roll;
        if (!roll) return;
        closeModal();
        openCertificatesTab(roll);
      });
    }
    $("scoresFileInput").addEventListener("change", (e) => {
      handleScoresImport(e.target.files?.[0]);
      e.target.value = "";
    });
    $("exportScoresJsonBtn").addEventListener("click", exportScoresJson);

    // XP Rules modal
    $("xpRulesBtn").addEventListener("click", () => {
      $("xpTiersList").innerHTML = XP_LEVELS.map((t, idx) => {
        const next = XP_LEVELS[idx + 1];
        const range = next ? `${t.min.toLocaleString()}–${(next.min - 1).toLocaleString()} XP` : `${t.min.toLocaleString()}+ XP`;
        return `<div class="xp-tier"><span><strong>Lv.${t.level}</strong> ${escapeHtml(t.title)}</span><small>${range}</small></div>`;
      }).join("");
      $("xpRulesModal").classList.remove("hidden");
    });
    $("closeXpModalBtn").addEventListener("click", () => $("xpRulesModal").classList.add("hidden"));
    $("xpRulesModal").addEventListener("click", (e) => {
      if (e.target === $("xpRulesModal")) $("xpRulesModal").classList.add("hidden");
    });

    // Modal events
    $("closeModalBtn").addEventListener("click", closeModal);
    $("studentModal").addEventListener("click", (e) => {
      if (e.target === $("studentModal")) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (state.modalRoll) closeModal();
        $("xpRulesModal").classList.add("hidden");
      }
    });

    $("modalPinBtn").addEventListener("click", () => {
      if (state.modalRoll) togglePin(state.modalRoll);
    });

    $("modalChartToggle").addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.modalChartMode = btn.dataset.mode;
      document.querySelectorAll("#modalChartToggle .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderModalChart();
    });

    $("modalProbFilter").addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.modalProbMode = btn.dataset.mode;
      document.querySelectorAll("#modalProbFilter .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderModalProblems();
    });

    $("modalProbSearch").addEventListener("input", (e) => {
      state.modalProbSearch = e.target.value;
      renderModalProblems();
    });

    $("copyProblemsBtn").addEventListener("click", () => {
      const r = derivedRows.find((s) => s.rollNo === state.modalRoll);
      const list = getFilteredModalProblems(r);
      if (!list.length) return showToast("No solved problems to copy.");
      const text = `${r.rollNo} - ${r.name} (${list.length} solved, 100/AC only):\n` +
        list.map((p) => `${p.code} (${p.score === 100 ? "100" : "AC"}${p.lang ? ", " + p.lang : ""})`).join("\n");
      copyToClipboard(text, `Copied ${list.length} solved problem(s)`);
    });

    $("saveNoteBtn").addEventListener("click", () => {
      if (APP_CONFIG.readOnly || !state.modalRoll) return;
      const text = $("modalNote").value.trim();
      if (text) state.notes[state.modalRoll] = text;
      else delete state.notes[state.modalRoll];
      saveJSON(STORAGE_KEYS.notes, state.notes);
      $("noteSavedStatus").textContent = "Saved to browser ✓";
      renderTable();
      showToast(`Saved note for ${state.modalRoll}`);
    });
  }

  // ---------- Read-Only Student Mode & Inspect Deterrent ----------
  function applyReadOnlyMode() {
    const ro = APP_CONFIG.readOnly;
    document.body.classList.toggle("read-only", ro);
    $("readOnlyBadge").classList.toggle("hidden", !ro);
    $("targetInput").disabled = ro;
    $("targetInput").readOnly = ro;
    $("modalBottomGrid").classList.toggle("single-col", ro);
    if (ro) {
      $("footerInfo").textContent = "Read-only student view — data updates automatically via scheduled sync.";
      if (state.activeTab === "pinned") state.activeTab = "leaderboard";
      if (state.overallBoard === "edit") state.overallBoard = "overall";
    }
  }

  function installInspectProtection() {
    if (!APP_CONFIG.blockInspect) return;

    const notify = () => showToast("Inspect & editing are disabled in student view.");

    // Block right-click context menu ("Inspect", "View page source", etc.)
    document.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      notify();
    });

    // Block common DevTools & view-source shortcuts (Windows/Linux & macOS)
    document.addEventListener("keydown", (e) => {
      const key = (e.key || "").toUpperCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const isF12 = e.key === "F12" || e.keyCode === 123;
      const isDevToolsShortcut = ctrlOrMeta && e.shiftKey && (key === "I" || key === "J" || key === "C");
      const isMacDevTools = e.metaKey && e.altKey && (key === "I" || key === "J" || key === "C" || key === "U");
      const isViewSource = ctrlOrMeta && !e.shiftKey && key === "U";
      const isSavePage = ctrlOrMeta && !e.shiftKey && key === "S";

      if (isF12 || isDevToolsShortcut || isMacDevTools || isViewSource || isSavePage) {
        e.preventDefault();
        e.stopPropagation();
        notify();
        return false;
      }
      return true;
    }, true);
  }

  // ---------- Official SRU Certificates (Client-Side PNG & PDF) ----------
  const certImgCache = {};

  function loadCertImage(key, src) {
    if (!src) return Promise.resolve(null);
    if (certImgCache[key]) return Promise.resolve(certImgCache[key]);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        certImgCache[key] = img;
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function loadCertificatesData() {
    if (window.location.protocol !== "file:") {
      try {
        const resp = await fetch("./data/certificates.json", { cache: "no-store" });
        if (resp.ok) {
          state.certsData = await resp.json();
          return;
        }
      } catch {
        // Fall through to window.BOOTCAMP_CERTIFICATES
      }
    }
    state.certsData = window.BOOTCAMP_CERTIFICATES || {
      defaults: {
        issueDate: "December 31, 2026",
        duration: "100+ Hours",
        problemsSolved: "220+ CodeChef",
        idPrefix: "SRUCSAIBM",
      },
      approved: {},
    };
  }

  function getApprovedCert(rollNo) {
    const rKey = String(rollNo || "").trim().toUpperCase();
    if (!rKey || !state.certsData || !state.certsData.approved) return null;
    const raw = state.certsData.approved[rKey];
    if (!raw) return null;
    const def = state.certsData.defaults || {};
    const rosterMatch = (state.data?.students || []).find((s) => s.rollNo.toUpperCase() === rKey);
    const name = (typeof raw === "object" && raw.name) || (rosterMatch ? rosterMatch.name : rKey);
    const award = (typeof raw === "object" && raw.award) ? String(raw.award).trim().toUpperCase() : "";
    const last3 = rKey.slice(-3);
    const certId = (typeof raw === "object" && raw.certId) || `${def.idPrefix || "SRUCSAIBM"}${last3}`;
    return {
      rollNo: rKey,
      name,
      award,
      certId,
      issueDate: (typeof raw === "object" && raw.issueDate) || def.issueDate || "December 31, 2026",
      duration: (typeof raw === "object" && raw.duration) || def.duration || "100+ Hours",
      problemsSolved: (typeof raw === "object" && raw.problemsSolved) || def.problemsSolved || "220+ CodeChef",
    };
  }

  function getCertVerifyUrl(cert) {
    const defBase = (state.certsData?.defaults?.verifyBaseUrl || "https://cbootcamp.vercel.app/").trim();
    const isLocal = window.location.protocol === "file:" || /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
    const base = isLocal ? defBase : `${window.location.origin}${window.location.pathname}`;
    const cleanBase = base.split("?")[0].split("#")[0];
    return `${cleanBase}?cert=${encodeURIComponent(cert.rollNo)}`;
  }

  function openCertificatesTab(rollNo) {
    state.activeTab = "certificates";
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === "certificates"));
    if (rollNo && $("certRollInput")) {
      $("certRollInput").value = rollNo;
      state.selectedCertRoll = rollNo;
    }
    renderTable();
  }

  function lookupCertificate(rawRoll) {
    const roll = String(rawRoll || "").trim().toUpperCase();
    const banner = $("certStatusBanner");
    const preview = $("certPreviewWrap");
    if (!roll) {
      banner.className = "cert-status warn";
      banner.textContent = "Please enter your SRU Roll Number (for example: 2503A52869).";
      banner.classList.remove("hidden");
      preview.classList.add("hidden");
      state.selectedCertRoll = "";
      renderApprovedCertGrid();
      return;
    }
    const cert = getApprovedCert(roll);
    if (!cert) {
      banner.className = "cert-status warn";
      banner.textContent = `No approved certificate found yet for ${roll}. Only approved students can download certificates.`;
      banner.classList.remove("hidden");
      preview.classList.add("hidden");
      state.selectedCertRoll = "";
      renderApprovedCertGrid();
      return;
    }
    state.selectedCertRoll = roll;
    banner.className = "cert-status ok";
    banner.textContent = `✓ Verified Certificate ready for ${cert.name} (${cert.rollNo}) — ID: ${cert.certId}`;
    banner.classList.remove("hidden");
    preview.classList.remove("hidden");
    $("certPreviewName").textContent = cert.name;
    $("certPreviewId").textContent = cert.certId;
    const awardEl = $("certPreviewAward");
    if (cert.award) {
      awardEl.textContent = cert.award;
      awardEl.classList.remove("hidden");
    } else {
      awardEl.classList.add("hidden");
    }
    const verifyUrl = getCertVerifyUrl(cert);
    const vLink = $("certVerifyLink");
    if (vLink) {
      vLink.href = verifyUrl;
      vLink.textContent = verifyUrl;
    }
    renderApprovedCertGrid();
    drawCertificateToCanvas(cert, $("certCanvas"));
  }

  function renderApprovedCertGrid() {
    const approvedMap = state.certsData?.approved || {};
    const rolls = Object.keys(approvedMap);
    $("certApprovedTotal").textContent = rolls.length;
    const grid = $("certApprovedGrid");
    if (!rolls.length) {
      grid.innerHTML = `<p class="panel-sub">No certificates approved yet.</p>`;
      return;
    }
    grid.innerHTML = rolls
      .map((roll) => {
        const c = getApprovedCert(roll);
        if (!c) return "";
        const activeCls = state.selectedCertRoll === c.rollNo ? " active" : "";
        return `
          <button type="button" class="cert-student-card${activeCls}" data-roll="${escapeHtml(c.rollNo)}">
            <strong>${escapeHtml(c.name)}</strong>
            ${c.award ? `<span class="cert-award-pill" style="align-self:flex-start;">${escapeHtml(c.award)}</span>` : ""}
            <div class="cert-card-meta">
              <span>${escapeHtml(c.rollNo)}</span>
              <span>${escapeHtml(c.certId)}</span>
            </div>
          </button>
        `;
      })
      .join("");
  }

  function renderCertificatesPanel() {
    renderApprovedCertGrid();
    if (state.selectedCertRoll) {
      $("certRollInput").value = state.selectedCertRoll;
      lookupCertificate(state.selectedCertRoll);
    } else {
      const firstRoll = Object.keys(state.certsData?.approved || {})[0];
      if (firstRoll) {
        $("certRollInput").value = firstRoll;
        lookupCertificate(firstRoll);
      }
    }
  }

  function drawSpacedText(ctx, text, x, y, spacing) {
    const chars = Array.from(text);
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
    let curX = x - totalW / 2;
    ctx.textAlign = "left";
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, curX, y);
      curX += widths[idx] + spacing;
    });
    ctx.textAlign = "center";
  }

  async function drawCertificateToCanvas(cert, canvas) {
    if (!canvas || !cert) return;
    const W = 2400;
    const H = 1697;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // Load embedded offline-safe images
    const assets = window.CERT_ASSETS || {};
    const [logoImg, sig1Img, sig2Img] = await Promise.all([
      loadCertImage("logo", assets.logo || "assets/cert/sru_logo.png"),
      loadCertImage("sig1", assets.sigSheshikala || "assets/cert/sig_sheshikala.png"),
      loadCertImage("sig2", assets.sigSandeep || "assets/cert/sig_sandeep.jpg"),
    ]);

    // Crisp white paper background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);

    // Double royal-blue border matching SRU template
    ctx.strokeStyle = "#6c7eb8";
    ctx.lineWidth = 4;
    ctx.strokeRect(98, 98, W - 196, H - 196);
    ctx.lineWidth = 2;
    ctx.strokeRect(114, 114, W - 228, H - 228);

    // SRU Logo
    if (logoImg) {
      const targetH = 88;
      const targetW = (logoImg.width / logoImg.height) * targetH;
      ctx.drawImage(logoImg, (W - targetW) / 2, 184, targetW, targetH);
    } else {
      ctx.fillStyle = "#124282";
      ctx.font = 'bold 72px "Inter", Arial, sans-serif';
      ctx.textAlign = "center";
      ctx.fillText("sru  SR UNIVERSITY", W / 2, 248);
    }

    // School subtitle (spaced uppercase gold)
    ctx.textAlign = "center";
    ctx.fillStyle = "#9a5a00";
    ctx.font = '700 26px "Inter", Arial, sans-serif';
    drawSpacedText(ctx, "SCHOOL OF COMPUTER SCIENCE AND ARTIFICIAL INTELLIGENCE", W / 2, 316, 4.2);

    // Certificate of Completion title
    ctx.fillStyle = "#14263b";
    ctx.font = '700 94px Georgia, "Times New Roman", serif';
    ctx.fillText("Certificate of Completion", W / 2, 422);

    // Short royal-blue accent bar under title
    ctx.fillStyle = "#1d3d8c";
    ctx.fillRect(W / 2 - 74, 448, 148, 7);

    // Presented to subtitle
    ctx.fillStyle = "#4b5563";
    ctx.font = 'italic 36px Georgia, "Times New Roman", serif';
    ctx.fillText("This certificate is proudly presented to", W / 2, 594);

    // Student Name (navy serif, auto-scale for very long names)
    let nameSize = 78;
    ctx.font = `400 ${nameSize}px Georgia, "Times New Roman", serif`;
    while (ctx.measureText(cert.name).width > 1280 && nameSize > 48) {
      nameSize -= 2;
      ctx.font = `400 ${nameSize}px Georgia, "Times New Roman", serif`;
    }
    ctx.fillStyle = "#1a3c87";
    ctx.fillText(cert.name, W / 2, 684);

    // Thin underline under name
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 665, 712);
    ctx.lineTo(W / 2 + 665, 712);
    ctx.stroke();

    // Optional Award line (FIRST / SECOND / THIRD PLACE)
    if (cert.award) {
      ctx.fillStyle = "#9a5a00";
      ctx.font = '700 25px "Inter", Arial, sans-serif';
      drawSpacedText(ctx, cert.award, W / 2, 766, 3.8);
    }

    // Body paragraph (mixed regular + bold line 1)
    const bodyY = cert.award ? 824 : 806;
    const pre = "for successfully completing ";
    const mid = "SRU CenturyCode: 100+ Hours of DSA with C";
    const post = ", gaining hands-on";
    ctx.font = '400 32px Georgia, "Times New Roman", serif';
    const wPre = ctx.measureText(pre).width;
    ctx.font = '700 32px Georgia, "Times New Roman", serif';
    const wMid = ctx.measureText(mid).width;
    ctx.font = '400 32px Georgia, "Times New Roman", serif';
    const wPost = ctx.measureText(post).width;
    const line1W = wPre + wMid + wPost;
    let lx = W / 2 - line1W / 2;

    ctx.textAlign = "left";
    ctx.fillStyle = "#334155";
    ctx.font = '400 32px Georgia, "Times New Roman", serif';
    ctx.fillText(pre, lx, bodyY);
    lx += wPre;
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 32px Georgia, "Times New Roman", serif';
    ctx.fillText(mid, lx, bodyY);
    lx += wMid;
    ctx.fillStyle = "#334155";
    ctx.font = '400 32px Georgia, "Times New Roman", serif';
    ctx.fillText(post, lx, bodyY);

    ctx.textAlign = "center";
    ctx.fillText("mastery in C programming, core data structures, algorithm design, and structured problem solving through", W / 2, bodyY + 51);
    ctx.fillText("intensive coding practice.", W / 2, bodyY + 102);

    // Two-column stat box
    const boxLeft = W / 2 - 688;
    const boxRight = W / 2 + 688;
    const boxTop = 964;
    const boxBot = 1106;
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(boxLeft, boxTop);
    ctx.lineTo(boxRight, boxTop);
    ctx.moveTo(boxLeft, boxBot);
    ctx.lineTo(boxRight, boxBot);
    ctx.moveTo(W / 2, boxTop + 10);
    ctx.lineTo(W / 2, boxBot - 10);
    ctx.stroke();

    const colL = (boxLeft + W / 2) / 2;
    const colR = (W / 2 + boxRight) / 2;
    ctx.fillStyle = "#64748b";
    ctx.font = '700 22px "Inter", Arial, sans-serif';
    drawSpacedText(ctx, "BOOTCAMP DURATION", colL, boxTop + 50, 2.2);
    drawSpacedText(ctx, "PROBLEMS SOLVED", colR, boxTop + 50, 2.2);

    ctx.fillStyle = "#1a3c87";
    ctx.font = '700 42px "Inter", Arial, sans-serif';
    ctx.fillText(cert.duration, colL, boxTop + 108);
    ctx.fillText(cert.problemsSolved, colR, boxTop + 108);

    // 4-column footer
    const footY = 1418;
    const xs = [466, 956, 1444, 1934];
    const lineHalf = 196;
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 3.5;
    xs.forEach((cx) => {
      ctx.beginPath();
      ctx.moveTo(cx - lineHalf, footY);
      ctx.lineTo(cx + lineHalf, footY);
      ctx.stroke();
    });

    // Col 1: Date of Issue
    ctx.fillStyle = "#334155";
    ctx.font = '400 29px Georgia, "Times New Roman", serif';
    ctx.fillText(cert.issueDate, xs[0], footY - 22);
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 26px "Inter", Arial, sans-serif';
    ctx.fillText("Date of Issue", xs[0], footY + 40);

    // Col 2: Dr. M. Sheshikala signature
    if (sig1Img) {
      const sh = 146;
      const sw = (sig1Img.width / sig1Img.height) * sh;
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.drawImage(sig1Img, xs[1] - sw / 2, footY - sh + 2, sw, sh);
      ctx.restore();
    }
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 26px "Inter", Arial, sans-serif';
    ctx.fillText("Dr. M. Sheshikala", xs[1], footY + 34);
    ctx.fillStyle = "#64748b";
    ctx.font = '400 23px "Inter", Arial, sans-serif';
    ctx.fillText("Dean, SoCS&AI", xs[1], footY + 68);

    // Col 3: Dr. Ch. Sandeep signature (multiply so white JPG bg disappears cleanly)
    if (sig2Img) {
      const sh = 82;
      const sw = (sig2Img.width / sig2Img.height) * sh;
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(sig2Img, xs[2] - sw / 2, footY - sh - 6, sw, sh);
      ctx.restore();
    }
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 26px "Inter", Arial, sans-serif';
    ctx.fillText("Dr. Ch. Sandeep", xs[2], footY + 34);
    ctx.fillStyle = "#64748b";
    ctx.font = '400 23px "Inter", Arial, sans-serif';
    ctx.fillText("Head, CSE", xs[2], footY + 68);

    // Col 4: Certificate ID
    ctx.fillStyle = "#334155";
    ctx.font = '400 29px Georgia, "Times New Roman", serif';
    ctx.fillText(cert.certId, xs[3], footY - 22);
    ctx.fillStyle = "#0f172a";
    ctx.font = '700 26px "Inter", Arial, sans-serif';
    ctx.fillText("Certificate ID", xs[3], footY + 40);

    // Bottom verification link (also embedded as a real clickable hyperlink in PDF export)
    const verifyUrl = getCertVerifyUrl(cert);
    const verifyPrefix = "Verify online: ";
    const verifyY = 1546;
    ctx.font = '400 20px "Inter", Arial, sans-serif';
    const wPrefix = ctx.measureText(verifyPrefix).width;
    const wUrl = ctx.measureText(verifyUrl).width;
    const totalVW = wPrefix + wUrl;
    const startVX = W / 2 - totalVW / 2;

    ctx.textAlign = "left";
    ctx.fillStyle = "#64748b";
    ctx.fillText(verifyPrefix, startVX, verifyY);
    ctx.fillStyle = "#1d4ed8";
    ctx.fillText(verifyUrl, startVX + wPrefix, verifyY);
    ctx.strokeStyle = "#1d4ed8";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(startVX + wPrefix, verifyY + 5);
    ctx.lineTo(startVX + wPrefix + wUrl, verifyY + 5);
    ctx.stroke();
    ctx.textAlign = "center";

    // Return exact link bounding box (in canvas px) so jsPDF adds a clickable PDF hyperlink
    return {
      verifyUrl,
      linkBox: {
        x: startVX + wPrefix - 6,
        y: verifyY - 22,
        w: wUrl + 12,
        h: 32,
      },
    };
  }

  async function downloadCertificatePng() {
    const cert = getApprovedCert(state.selectedCertRoll);
    if (!cert) return;
    const canvas = $("certCanvas");
    await drawCertificateToCanvas(cert, canvas);
    const safeName = cert.name.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "");
    const link = document.createElement("a");
    link.download = `SRU_Certificate_${cert.certId}_${safeName}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast(`Downloaded PNG certificate for ${cert.name}`);
  }

  async function downloadCertificatePdf() {
    const cert = getApprovedCert(state.selectedCertRoll);
    if (!cert) return;
    const canvas = $("certCanvas");
    const meta = await drawCertificateToCanvas(cert, canvas);
    const safeName = cert.name.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (!window.jspdf || !window.jspdf.jsPDF) {
      showToast("PDF library unavailable offline — downloading PNG instead.");
      downloadCertificatePng();
      return;
    }
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const imgData = canvas.toDataURL("image/jpeg", 0.96);
    pdf.addImage(imgData, "JPEG", 0, 0, 297, 210);
    // Add real clickable PDF hyperlink annotation over the bottom verification URL
    if (meta && meta.verifyUrl && meta.linkBox) {
      const sx = 297 / canvas.width;
      const sy = 210 / canvas.height;
      pdf.link(
        meta.linkBox.x * sx,
        meta.linkBox.y * sy,
        meta.linkBox.w * sx,
        meta.linkBox.h * sy,
        { url: meta.verifyUrl }
      );
    }
    pdf.save(`SRU_Certificate_${cert.certId}_${safeName}.pdf`);
    showToast(`Downloaded PDF certificate with clickable verification link!`);
  }

  // ---------- Bootstrap ----------
  async function init() {
    applyReadOnlyMode();
    installInspectProtection();
    applyTheme(state.theme);
    bindEvents();
    try {
      await loadInitialData();
      await loadScoresData();
      await loadQuizzesData();
      await loadCertificatesData();
      state.weekIndex = Math.max(0, state.data.weeks.length - 1);
      if (state.data.weeks.length <= 1) {
        state.podiumMode = "overall";
        state.trendMode = "total";
        document.querySelectorAll("#podiumToggle .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === "overall"));
        document.querySelectorAll("#trendToggle .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === "total"));
      }
      refreshAll();
      // Support standalone certificate verification links (?cert=2503A52869)
      const certParam = new URLSearchParams(window.location.search).get("cert");
      if (certParam) {
        document.body.classList.add("cert-verify-mode");
        if ($("certExitVerifyBtn")) $("certExitVerifyBtn").classList.remove("hidden");
        openCertificatesTab(certParam.trim().toUpperCase());
        window.scrollTo({ top: 0 });
      }
    } catch (err) {
      $("syncText").textContent = "Failed to load dataset";
      showToast(err.message);
      console.error(err);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
