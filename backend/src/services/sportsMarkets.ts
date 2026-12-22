// Football market generation (consistent odds from a Poisson score model) and grading from score, half-time score and events.
export type Line = { key: string; name: string; odds: number };
export type Result = "WIN" | "LOSS" | "VOID" | "HALF_WIN" | "HALF_LOSS" | null;
export type Event = { kind: string; team: string | null; player: string | null; minute: number };

const MARGIN = 1.07;
const fact = (n: number) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const poisson = (l: number, k: number) => Math.exp(-l) * l ** k / fact(k);
const price = (p: number) => Math.round(Math.min(500, Math.max(1.01, 1 / (Math.max(p, 0.001) * MARGIN))) * 100) / 100;
const lineName = (n: number) => String(n);

/** Every standard market with odds from random team strengths (or the given goal expectations). */
export function generateMarkets(random: () => number = Math.random, home?: number, away?: number): Line[] {
  const lh = home ?? 0.9 + random() * 1.2, la = away ?? 0.6 + random() * 1.1;
  const H = 6;
  // joint distribution over first-half and second-half goals: p[h1][a1][h2][a2]
  const half = (l: number, share: number) => Array.from({ length: H }, (_, k) => poisson(l * share, k));
  const h1 = half(lh, 0.45), a1 = half(la, 0.45), h2 = half(lh, 0.55), a2 = half(la, 0.55);
  type Cell = { h1: number; a1: number; h2: number; a2: number; p: number };
  const cells: Cell[] = [];
  for (let i = 0; i < H; i++) for (let j = 0; j < H; j++) for (let k = 0; k < H; k++) for (let m = 0; m < H; m++)
    cells.push({ h1: i, a1: j, h2: k, a2: m, p: h1[i]! * a1[j]! * h2[k]! * a2[m]! });
  const sum = (f: (c: Cell & { h: number; a: number }) => boolean) =>
    cells.reduce((s, c) => s + (f({ ...c, h: c.h1 + c.h2, a: c.a1 + c.a2 }) ? c.p : 0), 0);
  const out: Line[] = [];
  const add = (key: string, entries: [string, number][]) => {
    const total = entries.reduce((s, [, p]) => s + p, 0) || 1;
    for (const [name, p] of entries) out.push({ key, name, odds: price(p / total) });
  };
  const res = (x: number, y: number) => x > y ? "1" : x === y ? "X" : "2";
  const p1 = sum(c => c.h > c.a), px = sum(c => c.h === c.a), p2 = 1 - p1 - px;
  add("1X2", [["1", p1], ["X", px], ["2", p2]]);
  add("Double Chance", [["1X", p1 + px], ["12", p1 + p2], ["X2", px + p2]].map(([n, p]) => [n as string, (p as number) / 2]) as [string, number][]);
  add("Draw No Bet", [["1", p1], ["2", p2]]);
  const btts = sum(c => c.h > 0 && c.a > 0);
  add("BTTS", [["Yes", btts], ["No", 1 - btts]]);
  const ou = (key: string, f: (c: Cell & { h: number; a: number }) => number, lines: number[]) => {
    for (const l of lines) { const over = sum(c => f(c) > l); add(key + " " + lineName(l), [["Over", over], ["Under", 1 - over]]); }
  };
  ou("Over/Under", c => c.h + c.a, [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5]);
  ou("Home goals", c => c.h, [0.5, 1.5, 2.5, 3.5]);
  ou("Away goals", c => c.a, [0.5, 1.5, 2.5, 3.5]);
  ou("First half goals", c => c.h1 + c.a1, [0.5, 1.5, 2.5]);
  ou("Second half goals", c => c.h2 + c.a2, [0.5, 1.5, 2.5]);
  const scores: [string, number][] = [];
  for (let h = 0; h <= 4; h++) for (let a = 0; a <= 4; a++) scores.push([h + "-" + a, sum(c => c.h === h && c.a === a)]);
  scores.push(["Other", 1 - scores.reduce((s, [, p]) => s + p, 0)]);
  add("Correct Score", scores.map(([n, p]) => [n, p / 1.6]) as [string, number][]);
  const even = sum(c => (c.h + c.a) % 2 === 0);
  add("Odd/Even", [["Odd", 1 - even], ["Even", even]]);
  const csH = sum(c => c.a === 0), csA = sum(c => c.h === 0);
  for (const [n, p] of [["Home", csH], ["Away", csA]] as [string, number][]) out.push({ key: "Clean sheet", name: n, odds: price(p) });
  add("Half-time result", (["1", "X", "2"] as const).map(r => [r, sum(c => res(c.h1, c.a1) === r)]));
  add("Second half result", (["1", "X", "2"] as const).map(r => [r, sum(c => res(c.h2, c.a2) === r)]));
  const htft: [string, number][] = [];
  for (const x of ["1", "X", "2"]) for (const y of ["1", "X", "2"]) htft.push([x + "/" + y, sum(c => res(c.h1, c.a1) === x && res(c.h, c.a) === y)]);
  add("HT/FT", htft);
  for (const [n, p] of [["1", sum(c => c.h1 > c.a1 && c.h2 > c.a2)], ["2", sum(c => c.a1 > c.h1 && c.a2 > c.h2)]] as [string, number][])
    out.push({ key: "Win both halves", name: n, odds: price(p) });
  const margin = (side: "1" | "2", by: number, plus = false) => sum(c => { const d = side === "1" ? c.h - c.a : c.a - c.h; return plus ? d >= by : d === by; });
  add("Winning margin", [["1 by 1", margin("1", 1)], ["1 by 2", margin("1", 2)], ["1 by 3+", margin("1", 3, true)], ["X", px],
    ["2 by 1", margin("2", 1)], ["2 by 2", margin("2", 2)], ["2 by 3+", margin("2", 3, true)]]);
  for (let l = -2.5; l <= 2.5; l += 0.5) {
    const win = sum(c => c.h - c.a + l > 0), lose = sum(c => c.h - c.a + l < 0);
    const fair = (w: number, x: number) => Math.round(Math.min(500, Math.max(1.01, (1 + x / Math.max(w, 0.001)) / MARGIN ** 0.5)) * 100) / 100;
    out.push({ key: "Asian Handicap " + lineName(l), name: "1", odds: fair(win, lose) }, { key: "Asian Handicap " + lineName(l), name: "2", odds: fair(lose, win) });
  }
  for (const l of [-3, -2, -1, 1, 2, 3])
    add("European Handicap " + l, [["1", sum(c => c.h + l > c.a)], ["X", sum(c => c.h + l === c.a)], ["2", sum(c => c.h + l < c.a)]]);
  const none = Math.exp(-lh - la);
  add("First goal", [["1", (1 - none) * lh / (lh + la)], ["2", (1 - none) * la / (lh + la)], ["None", none]]);
  const corners = 9 + random() * 3, cards = 3.5 + random() * 1.5;
  const tail = (l: number, k: number) => { let p = 0; for (let i = 0; i <= k; i++) p += poisson(l, i); return 1 - p; };
  for (const l of [7.5, 8.5, 9.5, 10.5, 11.5, 12.5]) { const o = tail(corners, Math.floor(l)); add("Corners " + l, [["Over", o], ["Under", 1 - o]]); }
  for (const l of [2.5, 3.5, 4.5, 5.5]) { const o = tail(cards, Math.floor(l)); add("Cards " + l, [["Over", o], ["Under", 1 - o]]); }
  const share = lh / (lh + la);
  add("Most corners", [["1", 0.42 + share * 0.1], ["X", 0.1], ["2", 0.48 - share * 0.1]]);
  add("First corner", [["1", 0.45 + share * 0.08], ["2", 0.53 - share * 0.08], ["None", 0.02]]);
  add("Penalty awarded", [["Yes", 0.24], ["No", 0.76]]);
  add("Red card", [["Yes", 0.15], ["No", 0.85]]);
  return out.filter(l => Number.isFinite(l.odds) && l.odds > 1);
}

type Leg = { market_key: string; selection: string; result: Result | string | null; status: string; source: string;
  home_score: number | null; away_score: number | null; ht_home: number | null; ht_away: number | null };

/** Grade one selection. null means it cannot be graded automatically (an admin grades it). */
export function grade(m: Leg, events: Event[] = []): Result {
  if (m.status === "CANCELLED" || m.status === "POSTPONED") return "VOID";
  if (m.status !== "FINISHED") return null;
  if (m.result) return m.result as Result;
  const h = m.home_score, a = m.away_score;
  if (h === null || a === null) return null;
  const key = m.market_key, raw = m.selection.trim(), pick = raw.toUpperCase().replace(/^HOME$/, "1").replace(/^AWAY$/, "2").replace(/^DRAW$/, "X");
  const r = (won: boolean): Result => won ? "WIN" : "LOSS";
  const res = (x: number, y: number) => x > y ? "1" : x === y ? "X" : "2";
  const winner = res(h, a);
  const line = (prefix: string) => { const x = new RegExp("^" + prefix.replace("/", "\\/") + " ([+-]?\\d+(?:\\.\\d+)?)$").exec(key); return x ? Number(x[1]) : null; };
  const overUnder = (total: number, l: number): Result => ["OVER", "UNDER"].includes(pick) ? total === l ? "VOID" : r((total > l) === (pick === "OVER")) : null;
  const hasHt = m.ht_home !== null && m.ht_away !== null;
  const hh = m.ht_home ?? 0, ha = m.ht_away ?? 0;
  if (key === "1X2" && ["1", "X", "2"].includes(pick)) return r(pick === winner);
  if (key === "Double Chance" && ["1X", "X2", "12"].includes(pick)) return r(pick.includes(winner));
  if (key === "Draw No Bet" && ["1", "2"].includes(pick)) return h === a ? "VOID" : r(pick === winner);
  if (key === "To qualify" && ["1", "2"].includes(pick)) return h === a ? "VOID" : r(pick === winner);
  if (key === "BTTS" && ["YES", "NO"].includes(pick)) return r((h > 0 && a > 0) === (pick === "YES"));
  if (key === "Correct Score") {
    if (pick === "OTHER") return r(h > 4 || a > 4);
    if (/^\d+[-:]\d+$/.test(pick)) return r(pick.replace(":", "-") === h + "-" + a);
  }
  if (key === "Odd/Even" && ["ODD", "EVEN"].includes(pick)) return r(((h + a) % 2 === 0) === (pick === "EVEN"));
  if (key === "Clean sheet" && ["1", "2"].includes(pick)) return r(pick === "1" ? a === 0 : h === 0);
  const teamMarket=/^(Home|Away) (clean sheet|win to nil|goals odd\/even)$/.exec(key);
  if(teamMarket){
    const [own,against]=teamMarket[1]==="Home"?[h,a]:[a,h];
    if(teamMarket[2]==="goals odd/even")return ["ODD","EVEN"].includes(pick)?r((own%2===0)===(pick==="EVEN")):null;
    const yes=against===0&&(teamMarket[2]==="clean sheet"||own>0);
    return ["YES","NO"].includes(pick)?r(yes===(pick==="YES")):null;
  }
  if (key === "Winning margin") {
    const by=/^(HOME|AWAY) ([123])(\+?)$/.exec(pick);
    if(by){
      const difference=by[1]==="HOME"?h-a:a-h;
      return r(by[3]?difference>=Number(by[2]):difference===Number(by[2]));
    }
    if (pick === "X") return r(h === a);
    const x = /^([12]) BY (\d)(\+?)$/.exec(pick);
    if (x) { const d = x[1] === "1" ? h - a : a - h, by = Number(x[2]); return r(x[3] ? d >= by : d === by); }
  }
  let l = line("Over/Under") ?? line("Total goals");
  if (l !== null) return overUnder(h + a, l);
  if ((l = line("Home goals")) !== null) return overUnder(h, l);
  if ((l = line("Away goals")) !== null) return overUnder(a, l);
  if ((l = line("Asian Handicap")) !== null && ["1", "2"].includes(pick)) {
    const part = (q: number) => { const d = (pick === "1" ? h - a + q : a - h - q); return d > 0 ? 1 : d < 0 ? -1 : 0; };
    const frac = Math.abs(l % 0.5);
    const parts = frac === 0.25 ? [l - 0.25, l + 0.25].map(part) : [part(l)];
    const score = parts.reduce((s: number, x) => s + x, 0) / parts.length;
    return score === 1 ? "WIN" : score === -1 ? "LOSS" : score === 0.5 ? "HALF_WIN" : score === -0.5 ? "HALF_LOSS" : "VOID";
  }
  if ((l = line("European Handicap")) !== null && ["1", "X", "2"].includes(pick)) return r(res(h + l, a) === pick);
  if (hasHt) {
    if (key === "Half-time result" && ["1", "X", "2"].includes(pick)) return r(res(hh, ha) === pick);
    if (key === "Second half result" && ["1", "X", "2"].includes(pick)) return r(res(h - hh, a - ha) === pick);
    if (key === "HT/FT" && /^[12X]\/[12X]$/.test(pick)) return r(pick === res(hh, ha) + "/" + winner);
    if (key === "Win both halves" && ["1", "2"].includes(pick))
      return r(pick === "1" ? hh > ha && h - hh > a - ha : ha > hh && a - ha > h - hh);
    if ((l = line("First half goals")) !== null) return overUnder(hh + ha, l);
    if ((l = line("Second half goals")) !== null) return overUnder(h + a - hh - ha, l);
  }
  // The rest needs the admin's event log, which only custom matches have.
  if (m.source !== "custom") return null;
  const goals = events.filter(e => e.kind === "GOAL");
  const count = (kinds: string[], team?: string) => events.filter(e => kinds.includes(e.kind) && (!team || e.team === team)).length;
  const side = (t: string | null | undefined) => t === "home" ? "1" : t === "away" ? "2" : "NONE";
  if (goals.length === h + a) {
    if (key === "First goal" && ["1", "2", "NONE"].includes(pick)) return r(side(goals[0]?.team) === pick);
    const scorer = (e?: Event) => (e?.player ?? "").trim().toUpperCase();
    if (["First goalscorer", "Last goalscorer", "Anytime goalscorer"].includes(key)) {
      if (pick === "NO GOALSCORER" || pick === "NONE") return r(!goals.length);
      if (key === "Anytime goalscorer") return r(goals.some(e => scorer(e) === pick));
      return r(scorer(key === "First goalscorer" ? goals[0] : goals[goals.length - 1]) === pick);
    }
  }
  if ((l = line("Corners")) !== null) return overUnder(count(["CORNER"]), l);
  if ((l = line("Cards")) !== null) return overUnder(count(["YELLOW_CARD"]) + count(["RED_CARD"]), l);
  if (key === "Most corners" && ["1", "X", "2"].includes(pick)) return r(res(count(["CORNER"], "home"), count(["CORNER"], "away")) === pick);
  if (key === "First corner" && ["1", "2", "NONE"].includes(pick)) return r(side(events.find(e => e.kind === "CORNER")?.team) === pick);
  if (key === "Penalty awarded" && ["YES", "NO"].includes(pick)) return r((count(["PENALTY", "PENALTY_MISSED"]) > 0) === (pick === "YES"));
  if (key === "Red card" && ["YES", "NO"].includes(pick)) return r((count(["RED_CARD"]) > 0) === (pick === "YES"));
  return null;
}
