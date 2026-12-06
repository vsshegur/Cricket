// Team generation engine. Pure functions, no Node APIs (runs in browser / Cloudflare).
export type Mode = 'random' | 'balanced' | 'rotation';
export type OddChoice = 'substitute' | 'extra' | 'common';
export interface PastMatch { teamA: string[]; teamB: string[] }   // confirmed matches, NEWEST first
export interface Result { teamA: string[]; teamB: string[]; substitute?: string; score: number; repeatedPairs: number; newPairs: number }

// Unbiased secure random integer in [0,n) (rejection sampling)
export function randInt(n: number): number {
  const lim = Math.floor(2 ** 32 / n) * n, b = new Uint32Array(1);
  do crypto.getRandomValues(b); while (b[0] >= lim);
  return b[0] % n;
}
export function shuffle<T>(arr: T[]): T[] { // Fisher-Yates
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Recency-weighted teammate counts. window = 5|10|20|Infinity. */
export function buildHistory(matches: PastMatch[], window: number): Map<string, number> {
  const w = new Map<string, number>();
  matches.slice(0, window).forEach((m, i) => {
    const weight = 1 / (1 + i * 0.25); // newer matches count more
    for (const team of [m.teamA, m.teamB])
      for (let x = 0; x < team.length; x++) for (let y = x + 1; y < team.length; y++)
        w.set(key(team[x], team[y]), (w.get(key(team[x], team[y])) ?? 0) + weight);
  });
  return w;
}

export function scoreTeams(a: string[], b: string[], hist: Map<string, number>, mode: Mode = 'balanced') {
  let sum = 0, max = 0, repeated = 0, fresh = 0; const perPlayer = new Map<string, number>();
  for (const t of [a, b]) for (let x = 0; x < t.length; x++) for (let y = x + 1; y < t.length; y++) {
    const v = hist.get(key(t[x], t[y])) ?? 0;
    if (v > 0) { repeated++; sum += mode === 'rotation' ? v * v : v; max = Math.max(max, v);
      for (const p of [t[x], t[y]]) perPlayer.set(p, (perPlayer.get(p) ?? 0) + v); } else fresh++;
  }
  // fairness: penalise one player carrying most repeats (don't sacrifice the same people)
  const spread = Math.max(0, ...perPlayer.values());
  const score = sum + (mode === 'rotation' ? 2 * max + 0.5 * spread : 0.5 * max + 0.1 * spread);
  return { score, repeated, fresh };
}

function candidate(players: string[], fdg: string[], odd: OddChoice): { a: string[]; b: string[]; sub?: string } {
  const f = new Set(fdg), rest = shuffle(players.filter(p => !f.has(p))), first = shuffle(players.filter(p => f.has(p)));
  let sub: string | undefined;
  if (players.length % 2 === 1 && (odd === 'substitute' || odd === 'common')) sub = rest.length ? rest.pop() : first.pop();
  const n = players.length - (sub ? 1 : 0);
  let na = Math.floor(n / 2); if (n % 2 === 1 && randInt(2) === 1) na++;     // 'extra' player goes to a random team
  const nb = n - na;
  let fa = Math.floor(first.length / 2) + (first.length % 2 ? randInt(2) : 0);  // odd FDG: extra goes to random team
  fa = Math.min(fa, na); const fb = Math.min(first.length - fa, nb); fa = first.length - fb;
  const a = first.slice(0, fa), b = first.slice(fa);
  for (const p of rest) { if (a.length < na) a.push(p); else b.push(p); }
  return { a: shuffle(a), b: shuffle(b), sub };
}

export function generateTeams(players: string[], fdg: string[], mode: Mode, hist: Map<string, number>, odd: OddChoice = 'substitute'): Result {
  if (players.length < 4) throw new Error('Need at least 4 players');
  const ids = new Set(players); fdg = fdg.filter(p => ids.has(p));
  const tries = mode === 'random' ? 1 : Math.min(400, 40 + players.length * 15);
  const pool = Array.from({ length: tries }, () => { const c = candidate(players, fdg, odd); return { c, s: scoreTeams(odd==='common'&&c.sub?[...c.a,c.sub]:c.a, odd==='common'&&c.sub?[...c.b,c.sub]:c.b, hist, mode) }; })
    .sort((x, y) => x.s.score - y.s.score);
  const best = pool[0].s.score, tol = mode === 'rotation' ? 0.1 : 0.25;               // near-best set, then random pick => fair but unpredictable
  const near = pool.filter(p => p.s.score <= best * (1 + tol) + 0.01).slice(0, Math.max(3, Math.ceil(pool.length * 0.1)));
  const pick = near[randInt(near.length)];
  return { teamA: pick.c.a, teamB: pick.c.b, substitute: pick.c.sub, score: pick.s.score, repeatedPairs: pick.s.repeated, newPairs: pick.s.fresh };
}
