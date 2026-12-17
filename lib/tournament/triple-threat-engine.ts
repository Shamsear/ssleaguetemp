/**
 * SS TRIPLE THREAT - Calculation & Rules Engine
 * 
 * Rules:
 * 1. Three Modes per matchday (4 matches total):
 *    - Co-op Match (2v2) — 1 match
 *    - Duo Mode (2 x 1v1 Goal based) — 2 individual 1v1 matches combined on aggregate goals
 *    - Single Match (1v1) — 1 match
 * 2. Exactly 5 unique players fielded per team per matchday:
 *    - Co-op: 2 players
 *    - Duo: 2 players (Duo P1 vs Away P1, Duo P2 vs Away P2)
 *    - Single: 1 player
 *    - All 5 players must be unique (no overlap across modes)
 * 3. Mode Points:
 *    - Win: 3 Points
 *    - Draw: 1 Point
 *    - Loss: 0 Points
 * 4. Clean Sweep Bonus:
 *    - If a team wins ALL THREE modes, they get +1 bonus point.
 *    - Max achievable points per fixture: 10 Points.
 * 5. Points-based GD (Goal Difference):
 *    - GD is calculated as Points Difference (Points For vs Points Against)
 *    - Example: Sweep = 10 pts vs 0 pts -> Final GD: +10 / -10
 */

import { extractISTDateString } from '@/lib/utils/timezone';

export type TripleThreatMode = 'coop' | 'duo' | 'single';

export interface TripleThreatMatchInput {
  position?: number;
  mode: TripleThreatMode;
  home_goals: number | null | undefined;
  away_goals: number | null | undefined;
  home_extra_goals?: number | null;
  away_extra_goals?: number | null;
  home_sub_penalty?: number | null;
  away_sub_penalty?: number | null;
  home_player_ids?: string[];
  home_player_names?: string[];
  away_player_ids?: string[];
  away_player_names?: string[];
}

export interface EffectiveMatchScores {
  playedHome: number;
  playedAway: number;
  homeExtra: number;
  awayExtra: number;
  homeFromAwaySub: number;
  awayFromHomeSub: number;
  effectiveHome: number;
  effectiveAway: number;
  hasAdjustment: boolean;
}

/**
 * Computes effective match goals for W/D/L and points without mutating played player goals.
 * - `home_extra_goals` / `away_extra_goals` add directly to Home / Away respectively.
 * - `home_sub_penalty` awards penalty goals to Away (when Home substitutes).
 * - `away_sub_penalty` awards penalty goals to Home (when Away substitutes).
 */
export function getEffectiveMatchScores(match: {
  home_goals?: number | null;
  away_goals?: number | null;
  home_extra_goals?: number | null;
  away_extra_goals?: number | null;
  home_sub_penalty?: number | null;
  away_sub_penalty?: number | null;
}): EffectiveMatchScores {
  const playedHome = Math.max(0, Number(match?.home_goals ?? 0) || 0);
  const playedAway = Math.max(0, Number(match?.away_goals ?? 0) || 0);
  const homeExtra = Math.max(0, Number(match?.home_extra_goals ?? 0) || 0);
  const awayExtra = Math.max(0, Number(match?.away_extra_goals ?? 0) || 0);
  const awayFromHomeSub = Math.max(0, Number(match?.home_sub_penalty ?? 0) || 0);
  const homeFromAwaySub = Math.max(0, Number(match?.away_sub_penalty ?? 0) || 0);
  const effectiveHome = playedHome + homeExtra + homeFromAwaySub;
  const effectiveAway = playedAway + awayExtra + awayFromHomeSub;

  return {
    playedHome,
    playedAway,
    homeExtra,
    awayExtra,
    homeFromAwaySub,
    awayFromHomeSub,
    effectiveHome,
    effectiveAway,
    hasAdjustment: homeExtra > 0 || awayExtra > 0 || homeFromAwaySub > 0 || awayFromHomeSub > 0,
  };
}

export interface TripleThreatMatchResult {
  position?: number;
  mode: TripleThreatMode;
  home_goals: number;
  away_goals: number;
  played_home_goals?: number;
  played_away_goals?: number;
  home_extra_goals?: number;
  away_extra_goals?: number;
  home_sub_penalty?: number;
  away_sub_penalty?: number;
  home_points: number; // 3, 1, or 0 (awarded once per mode — 0 on secondary Duo leg)
  away_points: number; // 3, 1, or 0 (awarded once per mode — 0 on secondary Duo leg)
  home_bonus?: number; // 1 if clean sweep, else 0
  away_bonus?: number; // 1 if clean sweep, else 0
  outcome: 'home_win' | 'away_win' | 'draw';
}

export interface TripleThreatModeSummary {
  mode: TripleThreatMode;
  played: boolean;
  home_goals: number;
  away_goals: number;
  played_home_goals?: number;
  played_away_goals?: number;
  home_extra_goals?: number;
  away_extra_goals?: number;
  home_sub_penalty?: number;
  away_sub_penalty?: number;
  home_points: number;
  away_points: number;
  outcome: 'home_win' | 'away_win' | 'draw' | 'pending';
}

export interface TripleThreatFixtureResult {
  matches: TripleThreatMatchResult[];
  matchResults: TripleThreatMatchResult[]; // Alias for backward compatibility
  modeResults: Record<TripleThreatMode, TripleThreatModeSummary>;
  home_matches_won: number;
  away_matches_won: number;
  draws: number;
  home_base_points: number;
  away_base_points: number;
  home_clean_sweep_bonus: number; // 1 if won all 3 modes, else 0
  away_clean_sweep_bonus: number; // 1 if won all 3 modes, else 0
  home_total_points: number; // base + bonus (0 - 10)
  away_total_points: number; // base + bonus (0 - 10)
  home_points_difference: number; // home_total_points - away_total_points
  away_points_difference: number; // away_total_points - home_total_points
  fixture_winner: 'home' | 'away' | 'draw';
  is_clean_sweep: boolean;
  clean_sweep_team: 'home' | 'away' | null;
  clean_sweep_winner: 'home' | 'away' | null;
}

export interface TripleThreatLineupSubmission {
  coop: (string | { player_id?: string; id?: string; player_name?: string; name?: string })[];
  duo: (string | { player_id?: string; id?: string; player_name?: string; name?: string })[];
  single: (string | { player_id?: string; id?: string; player_name?: string; name?: string })[];
}

function extractPlayerId(item: any): string {
  if (!item) return '';
  if (typeof item === 'string') return item.trim();
  return String(item.player_id || item.id || '').trim();
}

/**
 * Validates a team's lineup for SS Triple Threat
 * Enforces 2 Co-op, 2 Duo, 1 Single, and strict player uniqueness.
 */
export function validateTripleThreatLineup(
  lineup: TripleThreatLineupSubmission,
  playerNamesMap?: Record<string, string>
): { valid: boolean; error?: string } {
  if (!lineup) {
    return { valid: false, error: 'Lineup data is required' };
  }

  const coopIds = (lineup.coop || []).map(extractPlayerId).filter(Boolean);
  const duoIds = (lineup.duo || []).map(extractPlayerId).filter(Boolean);
  const singleIds = (lineup.single || []).map(extractPlayerId).filter(Boolean);

  if (coopIds.length !== 2) {
    return { valid: false, error: `Co-op mode requires exactly 2 players (selected ${coopIds.length})` };
  }

  if (duoIds.length !== 2) {
    return { valid: false, error: `Duo mode requires exactly 2 players (selected ${duoIds.length})` };
  }

  if (singleIds.length !== 1) {
    return { valid: false, error: `Single (1v1) mode requires exactly 1 player (selected ${singleIds.length})` };
  }

  const allPlayers = [...coopIds, ...duoIds, ...singleIds];
  const uniquePlayers = new Set(allPlayers);

  if (uniquePlayers.size !== 5) {
    // Find duplicate players
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const pid of allPlayers) {
      if (seen.has(pid)) {
        const name = playerNamesMap?.[pid] || pid;
        duplicates.push(name);
      } else {
        seen.add(pid);
      }
    }
    const duplicateNames = [...new Set(duplicates)].join(', ');
    return {
      valid: false,
      error: `Each player can only participate in one mode per matchday. Duplicate player(s) found: ${duplicateNames}`
    };
  }

  return { valid: true };
}

/**
 * Returns true only when match_mode explicitly identifies one of the Triple Threat modes
 * ('coop', 'duo', 'single'), ignoring standard tournament values like 'individual'.
 */
export function isTripleThreatMatchMode(mode?: string | null): mode is TripleThreatMode {
  const explicit = String(mode || '').toLowerCase().trim();
  return explicit === 'coop' || explicit === 'duo' || explicit === 'single';
}

/**
 * Returns true when a fixture (or its explicit matchup rows) belongs to a Triple Threat tournament/format.
 */
export function isTripleThreatFixtureContext(
  fixture?: {
    id?: string | null;
    tournament_id?: string | null;
    tournament_type?: string | null;
    matchday_format?: string | null;
    scoring_system?: string | null;
    knockout_format?: string | null;
  } | null,
  matchups?: Array<{ match_mode?: string | null; mode?: string | null }> | null
): boolean {
  return Boolean(
    (fixture &&
      (fixture.tournament_type === 'triple_threat' ||
        fixture.matchday_format === 'triple_threat' ||
        fixture.scoring_system === 'triple_threat' ||
        fixture.knockout_format === 'triple_threat' ||
        String(fixture.tournament_id || '').toLowerCase().includes('triple_threat') ||
        String(fixture.id || '').toLowerCase().includes('triple_threat'))) ||
      (Array.isArray(matchups) &&
        matchups.some((m) => isTripleThreatMatchMode(m?.match_mode || m?.mode)))
  );
}

/**
 * Returns true only when a matchup row represents a multi-player Co-op match.
 * Avoids position-based Triple Threat fallbacks unless the fixture or matchup mode is Triple Threat.
 */
export function isCoopMatchupRecord(
  m: {
    match_mode?: string | null;
    mode?: string | null;
    position?: number;
    home_player_ids?: any[] | null;
    away_player_ids?: any[] | null;
  },
  isTripleThreatFixture = false
): boolean {
  if ((m.home_player_ids?.length || 0) > 1 || (m.away_player_ids?.length || 0) > 1) {
    return true;
  }
  const isTTMatch = isTripleThreatFixture || isTripleThreatMatchMode(m.match_mode || m.mode);
  return isTTMatch && resolveTripleThreatMode(m) === 'coop';
}

/**
 * Resolves the TripleThreatMode of a matchup record cleanly whether legacy 3-match (coop, duo 2v2, single)
 * or current 4-match format (coop 2v2, duo 1v1 #1, duo 1v1 #2, single 1v1).
 */
export function resolveTripleThreatMode(match: {
  match_mode?: string | null;
  mode?: string | null;
  position?: number;
  home_player_ids?: any[] | null;
}): TripleThreatMode {
  const explicit = (match.match_mode || match.mode || '').toLowerCase().trim();
  if (isTripleThreatMatchMode(explicit)) {
    return explicit;
  }
  if (match.position === 1) return 'coop';
  if (match.position === 2) return 'duo';
  if (match.position === 4) return 'single';
  return 'single';
}

/**
 * Extracts normalized positional player IDs and names for one side of a Triple Threat matchup
 * (2 slots for Co-op 2v2, 1 slot for Duo/Single 1v1).
 */
export function getTripleThreatSidePlayers(
  m: {
    match_mode?: string | null;
    mode?: string | null;
    position?: number;
    home_player_id?: string | null;
    home_player_name?: string | null;
    home_player_ids?: string[];
    home_player_names?: string[];
    away_player_id?: string | null;
    away_player_name?: string | null;
    away_player_ids?: string[];
    away_player_names?: string[];
  },
  side: 'home' | 'away',
  isTripleThreatFixture = true
): { ids: string[]; names: string[] } {
  const isHome = side === 'home';
  const rawIds = isHome ? m.home_player_ids : m.away_player_ids;
  const rawNames = isHome ? m.home_player_names : m.away_player_names;
  const fallbackId = String((isHome ? m.home_player_id : m.away_player_id) || '').trim();
  const fallbackName = String((isHome ? m.home_player_name : m.away_player_name) || '').trim();
  const isCoop = isCoopMatchupRecord(m, isTripleThreatFixture);

  const ids =
    Array.isArray(rawIds) && rawIds.length > 0
      ? rawIds.map((v) => String(v || '').trim())
      : fallbackId
        ? [fallbackId]
        : [];
  const names =
    Array.isArray(rawNames) && rawNames.length > 0
      ? rawNames.map((v) => String(v || '').trim())
      : fallbackName
        ? isCoop
          ? fallbackName.split(/\s*&\s*/).map((v) => v.trim())
          : [fallbackName]
        : [];

  const targetLen = isCoop ? 2 : 1;
  while (ids.length < targetLen) ids.push('');
  while (names.length < targetLen) names.push('');
  return { ids: ids.slice(0, targetLen), names: names.slice(0, targetLen) };
}

export interface TripleThreatModeDisplay {
  mode: TripleThreatMode;
  title: string;
  longTitle: string;
  icon: string;
  badgeClass: string;
  isSubMatch: boolean;
}

/**
 * Shared badge/label metadata for any Triple Threat matchup row (supports both 2-leg 1v1 Duo and legacy 2v2 Duo).
 */
export function getTripleThreatModeDisplay(
  allMatchups: Array<{ match_mode?: string | null; mode?: string | null; position?: number; home_player_ids?: any[] }>,
  targetMatchup: { match_mode?: string | null; mode?: string | null; position?: number; home_player_ids?: any[] }
): TripleThreatModeDisplay {
  const mode = resolveTripleThreatMode(targetMatchup);
  if (mode === 'coop') {
    return {
      mode,
      title: 'CO-OP (2v2)',
      longTitle: 'CO-OP MATCH (2v2)',
      icon: '🎮',
      badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
      isSubMatch: false,
    };
  }
  if (mode === 'duo') {
    const duoMatchups = (allMatchups || []).filter((m) => resolveTripleThreatMode(m) === 'duo');
    const isTwoLeg = duoMatchups.length > 1;
    const legIndex = duoMatchups.findIndex((m) => m === targetMatchup || (targetMatchup.position !== undefined && m.position === targetMatchup.position));
    const legNum = legIndex >= 0 ? legIndex + 1 : 1;
    return {
      mode,
      title: isTwoLeg ? `DUO 1v1 #${legNum}` : 'DUO (2v2)',
      longTitle: isTwoLeg ? `DUO 1v1 #${legNum} (GOAL AGG)` : 'DUO MATCH (2v2)',
      icon: '🤝',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      isSubMatch: isTwoLeg,
    };
  }
  return {
    mode: 'single',
    title: 'SINGLE (1v1)',
    longTitle: 'SINGLE MATCH (1v1)',
    icon: '⚔️',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    isSubMatch: false,
  };
}

export interface BuiltTripleThreatMatchup {
  position: number;
  match_mode: TripleThreatMode;
  home_player_id: string;
  home_player_name: string;
  away_player_id: string;
  away_player_name: string;
  home_player_ids: string[];
  home_player_names: string[];
  away_player_ids: string[];
  away_player_names: string[];
  match_duration: number;
}

/**
 * Builds Triple Threat matchup rows from both submitted lineups.
 * By default, only deterministic modes are auto-created on lineup submission:
 * - Pos 1: Co-op (2v2, 8 min)
 * - Pos 4: Single (1v1, 6 min)
 * Duo (Pos 2 & Pos 3, 2 × 1v1) is paired manually unless `options.includeDuo` is true.
 */
export function buildTripleThreatMatchups(
  homeTT: TripleThreatLineupSubmission,
  awayTT: TripleThreatLineupSubmission,
  getNames: (ids: string[]) => string[],
  options?: { includeDuo?: boolean }
): BuiltTripleThreatMatchup[] {
  const homeCoopIds = (homeTT.coop || []).map(extractPlayerId).filter(Boolean);
  const homeDuoIds = (homeTT.duo || []).map(extractPlayerId).filter(Boolean);
  const homeSingleIds = (homeTT.single || []).map(extractPlayerId).filter(Boolean);

  const awayCoopIds = (awayTT.coop || []).map(extractPlayerId).filter(Boolean);
  const awayDuoIds = (awayTT.duo || []).map(extractPlayerId).filter(Boolean);
  const awaySingleIds = (awayTT.single || []).map(extractPlayerId).filter(Boolean);

  const homeCoopNames = getNames(homeCoopIds);
  const homeDuoNames = getNames(homeDuoIds);
  const homeSingleNames = getNames(homeSingleIds);

  const awayCoopNames = getNames(awayCoopIds);
  const awayDuoNames = getNames(awayDuoIds);
  const awaySingleNames = getNames(awaySingleIds);

  const matchups: BuiltTripleThreatMatchup[] = [
    {
      position: 1,
      match_mode: 'coop',
      home_player_id: homeCoopIds[0] || '',
      home_player_name: homeCoopNames.join(' & ') || '',
      away_player_id: awayCoopIds[0] || '',
      away_player_name: awayCoopNames.join(' & ') || '',
      home_player_ids: homeCoopIds,
      home_player_names: homeCoopNames,
      away_player_ids: awayCoopIds,
      away_player_names: awayCoopNames,
      match_duration: 8,
    },
  ];

  if (options?.includeDuo) {
    matchups.push(
      {
        position: 2,
        match_mode: 'duo',
        home_player_id: homeDuoIds[0] || '',
        home_player_name: homeDuoNames[0] || '',
        away_player_id: awayDuoIds[0] || '',
        away_player_name: awayDuoNames[0] || '',
        home_player_ids: homeDuoIds[0] ? [homeDuoIds[0]] : [],
        home_player_names: homeDuoNames[0] ? [homeDuoNames[0]] : [],
        away_player_ids: awayDuoIds[0] ? [awayDuoIds[0]] : [],
        away_player_names: awayDuoNames[0] ? [awayDuoNames[0]] : [],
        match_duration: 6,
      },
      {
        position: 3,
        match_mode: 'duo',
        home_player_id: homeDuoIds[1] || '',
        home_player_name: homeDuoNames[1] || '',
        away_player_id: awayDuoIds[1] || '',
        away_player_name: awayDuoNames[1] || '',
        home_player_ids: homeDuoIds[1] ? [homeDuoIds[1]] : [],
        home_player_names: homeDuoNames[1] ? [homeDuoNames[1]] : [],
        away_player_ids: awayDuoIds[1] ? [awayDuoIds[1]] : [],
        away_player_names: awayDuoNames[1] ? [awayDuoNames[1]] : [],
        match_duration: 6,
      }
    );
  }

  matchups.push({
    position: 4,
    match_mode: 'single',
    home_player_id: homeSingleIds[0] || '',
    home_player_name: homeSingleNames[0] || '',
    away_player_id: awaySingleIds[0] || '',
    away_player_name: awaySingleNames[0] || '',
    home_player_ids: homeSingleIds,
    home_player_names: homeSingleNames,
    away_player_ids: awaySingleIds,
    away_player_names: awaySingleNames,
    match_duration: 6,
  });

  return matchups;
}

/**
 * Calculates matchday points, bonuses, and points-based GD for a Triple Threat fixture.
 * Aggregates goals per mode so Duo (2 × 1v1) awards 3/1/0 points to whichever team scores more total Duo goals.
 */
export function calculateTripleThreatFixture(
  matches: TripleThreatMatchInput[]
): TripleThreatFixtureResult {
  const modeBuckets: Record<TripleThreatMode, TripleThreatMatchInput[]> = {
    coop: [],
    duo: [],
    single: [],
  };

  matches.forEach((m, idx) => {
    const resolvedMode = resolveTripleThreatMode({
      mode: m.mode,
      position: m.position ?? idx + 1,
      home_player_ids: m.home_player_ids,
    });
    modeBuckets[resolvedMode].push({ ...m, mode: resolvedMode, position: m.position ?? idx + 1 });
  });

  let homeMatchesWon = 0;
  let awayMatchesWon = 0;
  let draws = 0;
  let homeBasePoints = 0;
  let awayBasePoints = 0;

  const isScored = (m: TripleThreatMatchInput) =>
    m.home_goals !== null &&
    m.home_goals !== undefined &&
    m.away_goals !== null &&
    m.away_goals !== undefined &&
    String(m.home_goals) !== '' &&
    String(m.away_goals) !== '';

  const modeResults = {} as Record<TripleThreatMode, TripleThreatModeSummary>;
  const modes: TripleThreatMode[] = ['coop', 'duo', 'single'];

  for (const mode of modes) {
    const bucket = modeBuckets[mode];
    const allPlayed = bucket.length > 0 && bucket.every(isScored);
    let playedHomeGoals = 0;
    let playedAwayGoals = 0;
    let homeGoals = 0;
    let awayGoals = 0;
    let extraHomeGoals = 0;
    let extraAwayGoals = 0;
    let homeSubPenalty = 0;
    let awaySubPenalty = 0;

    for (const m of bucket) {
      if (!isScored(m)) continue;
      const eff = getEffectiveMatchScores(m);
      playedHomeGoals += eff.playedHome;
      playedAwayGoals += eff.playedAway;
      homeGoals += eff.effectiveHome;
      awayGoals += eff.effectiveAway;
      extraHomeGoals += eff.homeExtra;
      extraAwayGoals += eff.awayExtra;
      homeSubPenalty += eff.awayFromHomeSub;
      awaySubPenalty += eff.homeFromAwaySub;
    }

    let hp = 0;
    let ap = 0;
    let outcome: 'home_win' | 'away_win' | 'draw' | 'pending' = 'pending';

    if (allPlayed) {
      if (homeGoals > awayGoals) {
        hp = 3;
        ap = 0;
        outcome = 'home_win';
        homeMatchesWon++;
      } else if (awayGoals > homeGoals) {
        hp = 0;
        ap = 3;
        outcome = 'away_win';
        awayMatchesWon++;
      } else {
        hp = 1;
        ap = 1;
        outcome = 'draw';
        draws++;
      }
      homeBasePoints += hp;
      awayBasePoints += ap;
    }

    modeResults[mode] = {
      mode,
      played: allPlayed,
      home_goals: homeGoals,
      away_goals: awayGoals,
      played_home_goals: playedHomeGoals,
      played_away_goals: playedAwayGoals,
      home_extra_goals: extraHomeGoals,
      away_extra_goals: extraAwayGoals,
      home_sub_penalty: homeSubPenalty,
      away_sub_penalty: awaySubPenalty,
      home_points: hp,
      away_points: ap,
      outcome,
    };
  }

  // Check Clean Sweep Bonus (+1 point if won all 3 modes)
  const isHomeCleanSweep = homeMatchesWon === 3;
  const isAwayCleanSweep = awayMatchesWon === 3;

  const homeBonus = isHomeCleanSweep ? 1 : 0;
  const awayBonus = isAwayCleanSweep ? 1 : 0;

  // Map per-matchup results cleanly (Duo mode awards its 3/1/0 points once on its primary row to prevent SUM double-counting)
  const modeAwardedOnce = new Set<TripleThreatMode>();
  const processedMatches: TripleThreatMatchResult[] = matches.map((match, idx) => {
    const mode = resolveTripleThreatMode({
      mode: match.mode,
      position: match.position ?? idx + 1,
      home_player_ids: match.home_player_ids,
    });
    const eff = getEffectiveMatchScores(match);
    const hg = eff.effectiveHome;
    const ag = eff.effectiveAway;
    const outcome: 'home_win' | 'away_win' | 'draw' =
      hg > ag ? 'home_win' : ag > hg ? 'away_win' : 'draw';

    const isPrimaryForMode = !modeAwardedOnce.has(mode);
    modeAwardedOnce.add(mode);

    const summary = modeResults[mode];
    return {
      position: match.position || idx + 1,
      mode,
      home_goals: hg,
      away_goals: ag,
      played_home_goals: eff.playedHome,
      played_away_goals: eff.playedAway,
      home_extra_goals: eff.homeExtra,
      away_extra_goals: eff.awayExtra,
      home_sub_penalty: eff.awayFromHomeSub,
      away_sub_penalty: eff.homeFromAwaySub,
      home_points: isPrimaryForMode ? summary.home_points : 0,
      away_points: isPrimaryForMode ? summary.away_points : 0,
      home_bonus: homeBonus,
      away_bonus: awayBonus,
      outcome,
    };
  });

  const homeTotalPoints = homeBasePoints + homeBonus;
  const awayTotalPoints = awayBasePoints + awayBonus;

  // Points-based Goal Difference (GD = Points For - Points Against)
  const homePointsDiff = homeTotalPoints - awayTotalPoints;
  const awayPointsDiff = awayTotalPoints - homeTotalPoints;

  let fixtureWinner: 'home' | 'away' | 'draw' = 'draw';
  if (homeTotalPoints > awayTotalPoints) {
    fixtureWinner = 'home';
  } else if (awayTotalPoints > homeTotalPoints) {
    fixtureWinner = 'away';
  }

  const cleanSweepTeam = isHomeCleanSweep ? 'home' : isAwayCleanSweep ? 'away' : null;

  return {
    matches: processedMatches,
    matchResults: processedMatches,
    modeResults,
    home_matches_won: homeMatchesWon,
    away_matches_won: awayMatchesWon,
    draws,
    home_base_points: homeBasePoints,
    away_base_points: awayBasePoints,
    home_clean_sweep_bonus: homeBonus,
    away_clean_sweep_bonus: awayBonus,
    home_total_points: homeTotalPoints,
    away_total_points: awayTotalPoints,
    home_points_difference: homePointsDiff,
    away_points_difference: awayPointsDiff,
    fixture_winner: fixtureWinner,
    is_clean_sweep: isHomeCleanSweep || isAwayCleanSweep,
    clean_sweep_team: cleanSweepTeam,
    clean_sweep_winner: cleanSweepTeam,
  };
}

export interface SidePlayerGoalStat {
  id: string;
  name: string;
  goalsScored: number;
}

/**
 * Extracts each player participating on `side` ('home' | 'away') along with their individual goals scored.
 * In Co-op (2v2), uses `home_player_goals` / `away_player_goals` when present; otherwise uses team `home_goals` / `away_goals`.
 */
export function resolveSideGoalBreakdown(
  matchup: any,
  side: 'home' | 'away'
): { players: SidePlayerGoalStat[]; teamGoalsScored: number; teamGoalsConceded: number } {
  const isHome = side === 'home';
  const rawIds = isHome ? matchup.home_player_ids : matchup.away_player_ids;
  const rawNames = isHome ? matchup.home_player_names : matchup.away_player_names;
  const scalarId = isHome ? matchup.home_player_id : matchup.away_player_id;
  const scalarName = isHome ? matchup.home_player_name : matchup.away_player_name;
  const rawPlayerGoals = isHome ? matchup.home_player_goals : matchup.away_player_goals;
  const teamGoalsScored = Number(isHome ? matchup.home_goals : matchup.away_goals) || 0;
  const teamGoalsConceded = Number(isHome ? matchup.away_goals : matchup.home_goals) || 0;

  const entries: Array<{ id: string; name: string }> = [];
  if (Array.isArray(rawIds) && rawIds.length > 0) {
    rawIds.forEach((id: any, idx: number) => {
      if (id) {
        entries.push({
          id: String(id),
          name: (Array.isArray(rawNames) && rawNames[idx]) || scalarName || `Player ${id}`,
        });
      }
    });
  } else if (scalarId) {
    entries.push({
      id: String(scalarId),
      name: scalarName || `Player ${scalarId}`,
    });
  }

  const hasPerPlayerGoals =
    Array.isArray(rawPlayerGoals) &&
    rawPlayerGoals.length > 0 &&
    rawPlayerGoals.some((g: any) => g !== null && g !== undefined);

  const players: SidePlayerGoalStat[] = entries.map((entry, idx) => ({
    id: entry.id,
    name: entry.name,
    goalsScored: hasPerPlayerGoals && rawPlayerGoals[idx] !== null && rawPlayerGoals[idx] !== undefined
      ? Math.max(0, Number(rawPlayerGoals[idx]) || 0)
      : teamGoalsScored,
  }));

  return { players, teamGoalsScored, teamGoalsConceded };
}

/**
 * Normalizes a result payload row so Co-op per-player goal arrays cleanly sum into `home_goals` / `away_goals`
 * while non-Co-op rows keep scalar goals with `null` player goal arrays.
 */
export function normalizeResultGoals(result: any): {
  home_goals: number;
  away_goals: number;
  home_player_goals: number[] | null;
  away_player_goals: number[] | null;
  home_extra_goals?: number;
  away_extra_goals?: number;
} {
  const hasHomeArray = Array.isArray(result?.home_player_goals) && result.home_player_goals.length > 0;
  const hasAwayArray = Array.isArray(result?.away_player_goals) && result.away_player_goals.length > 0;

  const home_player_goals = hasHomeArray
    ? result.home_player_goals.map((v: any) => Math.max(0, Number(v) || 0))
    : null;
  const away_player_goals = hasAwayArray
    ? result.away_player_goals.map((v: any) => Math.max(0, Number(v) || 0))
    : null;

  const home_goals = home_player_goals
    ? home_player_goals.reduce((sum: number, g: number) => sum + g, 0)
    : Math.max(0, Number(result?.home_goals ?? 0) || 0);
  const away_goals = away_player_goals
    ? away_player_goals.reduce((sum: number, g: number) => sum + g, 0)
    : Math.max(0, Number(result?.away_goals ?? 0) || 0);

  return {
    home_goals,
    away_goals,
    home_player_goals,
    away_player_goals,
    ...(result?.home_extra_goals !== undefined
      ? { home_extra_goals: Math.max(0, Number(result.home_extra_goals) || 0) }
      : {}),
    ...(result?.away_extra_goals !== undefined
      ? { away_extra_goals: Math.max(0, Number(result.away_extra_goals) || 0) }
      : {}),
  };
}

/**
 * Season 18+ opponent-category points lookup.
 */
export function getPointsForOpponentCategory(
  oppCategory: string,
  outcome: 'win' | 'draw' | 'loss'
): number {
  const cat = (oppCategory || '').toLowerCase();
  if (cat.includes('red') || cat === 'r') {
    if (outcome === 'win') return 8;
    if (outcome === 'draw') return 4;
    return -3;
  }
  if (cat.includes('black')) {
    if (outcome === 'win') return 7;
    if (outcome === 'draw') return 3;
    return -4;
  }
  if (cat.includes('blue') || cat === 'b') {
    if (outcome === 'win') return 6;
    if (outcome === 'draw') return 2;
    return -5;
  }
  if (cat.includes('white') || cat === 'w') {
    if (outcome === 'win') return 5;
    if (outcome === 'draw') return 1;
    return -6;
  }
  if (outcome === 'win') return 8;
  if (outcome === 'draw') return 4;
  return -3;
}

/**
 * Exact average category points across one (1v1) or multiple (Co-op 2v2) opponents.
 */
export function calculateAverageCategoryPoints(
  opponentCategories: string[],
  outcome: 'win' | 'draw' | 'loss'
): number {
  const valid = (opponentCategories || []).filter(Boolean);
  if (valid.length === 0) {
    return getPointsForOpponentCategory('RED', outcome);
  }
  const total = valid.reduce((sum, cat) => sum + getPointsForOpponentCategory(cat, outcome), 0);
  return total / valid.length;
}

/**
 * Aggregates Golden Boot & Golden Glove stats across matchups (handling Co-op arrays and per-player goals).
 */
export function aggregateMatchupAwardStats(matchups: any[]): Array<{
  player_id: string;
  player_name: string;
  total_goals: number;
  matches_played: number;
  goals_conceded: number;
  clean_sheets: number;
  goals_per_match: number;
}> {
  const byPlayer = new Map<
    string,
    {
      player_id: string;
      player_name: string;
      total_goals: number;
      matches_played: number;
      goals_conceded: number;
      clean_sheets: number;
    }
  >();

  for (const m of matchups) {
    if (m.is_null || m.home_goals === null || m.away_goals === null) continue;
    const homeSide = resolveSideGoalBreakdown(m, 'home');
    const awaySide = resolveSideGoalBreakdown(m, 'away');

    for (const hp of homeSide.players) {
      const prev = byPlayer.get(hp.id) || {
        player_id: hp.id,
        player_name: hp.name,
        total_goals: 0,
        matches_played: 0,
        goals_conceded: 0,
        clean_sheets: 0,
      };
      prev.total_goals += hp.goalsScored;
      prev.matches_played += 1;
      prev.goals_conceded += homeSide.teamGoalsConceded;
      if (homeSide.teamGoalsConceded === 0) prev.clean_sheets += 1;
      byPlayer.set(hp.id, prev);
    }

    for (const ap of awaySide.players) {
      const prev = byPlayer.get(ap.id) || {
        player_id: ap.id,
        player_name: ap.name,
        total_goals: 0,
        matches_played: 0,
        goals_conceded: 0,
        clean_sheets: 0,
      };
      prev.total_goals += ap.goalsScored;
      prev.matches_played += 1;
      prev.goals_conceded += awaySide.teamGoalsConceded;
      if (awaySide.teamGoalsConceded === 0) prev.clean_sheets += 1;
      byPlayer.set(ap.id, prev);
    }
  }

  return Array.from(byPlayer.values()).map((p) => ({
    ...p,
    goals_per_match: p.matches_played > 0 ? p.goals_conceded / p.matches_played : 0,
  }));
}

export interface TripleThreatCopyFixtureInput {
  id?: string;
  season_id?: string | null;
  round_number?: number | null;
  group_name?: string | null;
  home_team_name?: string | null;
  away_team_name?: string | null;
  status?: string | null;
  knockout_round?: string | null;
}

export interface TripleThreatCopyMatchupInput {
  position?: number;
  match_mode?: string | null;
  mode?: string | null;
  match_duration?: number | null;
  home_player_name?: string | null;
  away_player_name?: string | null;
  home_player_ids?: string[];
  home_player_names?: string[];
  away_player_ids?: string[];
  away_player_names?: string[];
  home_goals?: number | null;
  away_goals?: number | null;
  home_extra_goals?: number | null;
  away_extra_goals?: number | null;
  home_sub_penalty?: number | null;
  away_sub_penalty?: number | null;
  home_player_goals?: number[] | null;
  away_player_goals?: number[] | null;
}

function isScoredMatchup(m?: TripleThreatCopyMatchupInput | null): boolean {
  return Boolean(
    m &&
      m.home_goals !== null &&
      m.home_goals !== undefined &&
      m.away_goals !== null &&
      m.away_goals !== undefined &&
      String(m.home_goals) !== '' &&
      String(m.away_goals) !== ''
  );
}

function formatTripleThreatSideDisplay(
  names: string[] | undefined,
  fallbackName: string | null | undefined,
  playerGoals: number[] | null | undefined,
  scored: boolean
): string {
  const cleanNames =
    Array.isArray(names) && names.length > 0
      ? names.map((n) => String(n || '').trim().toUpperCase()).filter(Boolean)
      : fallbackName
        ? [String(fallbackName).trim().toUpperCase()]
        : [];

  if (cleanNames.length === 0) return 'TBD';

  if (
    scored &&
    cleanNames.length > 1 &&
    Array.isArray(playerGoals) &&
    playerGoals.length === cleanNames.length
  ) {
    return cleanNames.map((n, i) => `${n} (${Number(playerGoals[i] ?? 0)}G)`).join(' & ');
  }

  return cleanNames.join(' & ');
}

function resolveValidDuration(
  duration: number | null | undefined,
  fallbackDuration: number
): number {
  const mins = Number(duration);
  return Number.isFinite(mins) && mins > 0 ? mins : fallbackDuration;
}

function formatGoalParen(goals: number | null | undefined, scored: boolean): string {
  return scored ? `(${Number(goals ?? 0)})` : '()';
}

function formatMatchAdjustmentNote(
  match: TripleThreatCopyMatchupInput | null | undefined,
  homeTeam: string,
  awayTeam: string,
  scored: boolean
): string | null {
  if (!scored || !match) return null;
  const eff = getEffectiveMatchScores(match);
  if (!eff.hasAdjustment) return null;

  const parts: string[] = [];
  if (eff.homeExtra > 0) parts.push(`+${eff.homeExtra} Extra (${homeTeam})`);
  if (eff.awayExtra > 0) parts.push(`+${eff.awayExtra} Extra (${awayTeam})`);
  if (eff.awayFromHomeSub > 0) parts.push(`+${eff.awayFromHomeSub} Sub -> ${awayTeam}`);
  if (eff.homeFromAwaySub > 0) parts.push(`+${eff.homeFromAwaySub} Sub -> ${homeTeam}`);
  return `   ⚡ ${parts.join(' • ')} (Match: ${eff.effectiveHome}–${eff.effectiveAway})`;
}

/**
 * Formats a Triple Threat fixture + matchups into the compact WhatsApp copy / share template.
 */
export function formatTripleThreatFixtureCopy(params: {
  fixture: TripleThreatCopyFixtureInput;
  matchups: TripleThreatCopyMatchupInput[];
}): string {
  const { fixture, matchups } = params;
  const divider = '━━━━━━━━━━━━━━━━━━';

  const seasonMatch = String(fixture.season_id || '').match(/\d+$/);
  const seasonNumber = seasonMatch ? seasonMatch[0] : '19';

  const roundStr = String(fixture.round_number || 1).padStart(2, '0');
  const knockoutLabelMap: Record<string, string> = {
    quarter_finals: 'Quarter Finals',
    semi_finals: 'Semi Finals',
    finals: 'Finals',
    third_place: 'Third Place Playoff',
  };
  const knockoutLabel = fixture.knockout_round
    ? knockoutLabelMap[fixture.knockout_round] ||
      String(fixture.knockout_round).replace(/_/g, ' ')
    : '';
  const roundPart = knockoutLabel ? knockoutLabel : `Matchday ${roundStr}`;

  const rawGroup =
    fixture.group_name ||
    String(fixture.id || '').match(/_grp([A-Za-z0-9]+)_/)?.[1] ||
    '';
  const cleanGroup = rawGroup.replace(/^group\s*[-–:]?\s*/i, '').trim().toUpperCase();
  const metaLine = cleanGroup ? `📋 ${roundPart} • Group ${cleanGroup}` : `📋 ${roundPart}`;

  const homeTeam = (fixture.home_team_name || 'HOME TEAM').trim().toUpperCase();
  const awayTeam = (fixture.away_team_name || 'AWAY TEAM').trim().toUpperCase();

  const sortedMatchups = [...(matchups || [])].sort(
    (a, b) => (a.position ?? 0) - (b.position ?? 0)
  );
  const coopMatch = sortedMatchups.find((m) => resolveTripleThreatMode(m) === 'coop');
  const duoMatches = sortedMatchups.filter((m) => resolveTripleThreatMode(m) === 'duo');
  const soloMatch = sortedMatchups.find((m) => resolveTripleThreatMode(m) === 'single');

  const ttRes = calculateTripleThreatFixture(
    sortedMatchups.map((m, idx) => ({
      position: m.position ?? idx + 1,
      mode: resolveTripleThreatMode(m),
      home_goals: m.home_goals,
      away_goals: m.away_goals,
      home_extra_goals: m.home_extra_goals,
      away_extra_goals: m.away_extra_goals,
      home_sub_penalty: m.home_sub_penalty,
      away_sub_penalty: m.away_sub_penalty,
    }))
  );

  // CO-OP (2v2)
  const coopScored = isScoredMatchup(coopMatch);
  const coopHome = coopMatch
    ? formatTripleThreatSideDisplay(
        coopMatch.home_player_names,
        coopMatch.home_player_name,
        coopMatch.home_player_goals,
        coopScored
      )
    : 'TBD';
  const coopAway = coopMatch
    ? formatTripleThreatSideDisplay(
        coopMatch.away_player_names,
        coopMatch.away_player_name,
        coopMatch.away_player_goals,
        coopScored
      )
    : 'TBD';
  const coopMinutes = resolveValidDuration(coopMatch?.match_duration, 8);
  const coopAdjNote = formatMatchAdjustmentNote(coopMatch, homeTeam, awayTeam, coopScored);
  const coopSection = [
    `⚔️ *CO-OP (2v2)* • ${coopMinutes}m`,
    '',
    `${coopHome} ${formatGoalParen(coopMatch?.home_goals, coopScored)}`,
    'vs',
    `${coopAway} ${formatGoalParen(coopMatch?.away_goals, coopScored)}`,
    ...(coopAdjNote ? [coopAdjNote] : []),
  ].join('\n');

  // DUO (2 × 1v1 or legacy 2v2 fallback)
  let duoSection: string;
  const isLegacy2v2Duo =
    duoMatches.length === 1 &&
    ((duoMatches[0].home_player_names?.length ?? 0) > 1 ||
      (duoMatches[0].away_player_names?.length ?? 0) > 1 ||
      String(duoMatches[0].home_player_name || '').includes('&'));

  const duoDurations = duoMatches
    .map((m) => Number(m.match_duration))
    .filter((d) => Number.isFinite(d) && d > 0);
  const soloMinutes =
    Number.isFinite(Number(soloMatch?.match_duration)) && Number(soloMatch?.match_duration) > 0
      ? Number(soloMatch?.match_duration)
      : null;

  if (isLegacy2v2Duo) {
    const soloDuo = duoMatches[0];
    const dScored = isScoredMatchup(soloDuo);
    const dHome = formatTripleThreatSideDisplay(
      soloDuo.home_player_names,
      soloDuo.home_player_name,
      soloDuo.home_player_goals,
      dScored
    );
    const dAway = formatTripleThreatSideDisplay(
      soloDuo.away_player_names,
      soloDuo.away_player_name,
      soloDuo.away_player_goals,
      dScored
    );
    const duoMins = resolveValidDuration(soloDuo?.match_duration, 6);
    const duoAdjNote = formatMatchAdjustmentNote(soloDuo, homeTeam, awayTeam, dScored);
    duoSection = [
      `⚔️ *DUO (2v2)* • ${duoMins}m`,
      '',
      `${dHome} ${formatGoalParen(soloDuo?.home_goals, dScored)}`,
      'vs',
      `${dAway} ${formatGoalParen(soloDuo?.away_goals, dScored)}`,
      ...(duoAdjNote ? [duoAdjNote] : []),
    ].join('\n');
  } else {
    const duoSlots = [0, 1].map((idx) => duoMatches[idx]);
    const duoDursEqual =
      duoDurations.length >= 2 && duoDurations.every((d) => d === duoDurations[0]);
    const duoHeaderTag = duoDursEqual ? ` • ${duoDurations[0]}m` : '';

    const duoLines = duoSlots.flatMap((dm, idx) => {
      const dScored = isScoredMatchup(dm);
      const dHome = dm
        ? formatTripleThreatSideDisplay(
            dm.home_player_names,
            dm.home_player_name,
            dm.home_player_goals,
            dScored
          )
        : 'TBD';
      const dAway = dm
        ? formatTripleThreatSideDisplay(
            dm.away_player_names,
            dm.away_player_name,
            dm.away_player_goals,
            dScored
          )
        : 'TBD';
      const perLineDur =
        !duoDursEqual && dm && Number.isFinite(Number(dm.match_duration)) && Number(dm.match_duration) > 0
          ? ` · ${Number(dm.match_duration)}m`
          : '';
      const legLine = `${idx + 1}. ${dHome} ${formatGoalParen(dm?.home_goals, dScored)} vs ${dAway} ${formatGoalParen(dm?.away_goals, dScored)}${perLineDur}`;
      const legAdjNote = formatMatchAdjustmentNote(dm, homeTeam, awayTeam, dScored);
      return legAdjNote ? [legLine, legAdjNote] : [legLine];
    });

    const duoTotalStr = ttRes.modeResults.duo.played
      ? `(${ttRes.modeResults.duo.home_goals}) – (${ttRes.modeResults.duo.away_goals})`
      : '() – ()';

    duoSection = [
      `⚔️ *DUO (2×1v1)*${duoHeaderTag}`,
      '',
      ...duoLines,
      '',
      `Total: ${duoTotalStr}`,
    ].join('\n');
  }

  // SOLO (1v1)
  const soloScored = isScoredMatchup(soloMatch);
  const soloHome = soloMatch
    ? formatTripleThreatSideDisplay(
        soloMatch.home_player_names,
        soloMatch.home_player_name,
        soloMatch.home_player_goals,
        soloScored
      )
    : 'TBD';
  const soloAway = soloMatch
    ? formatTripleThreatSideDisplay(
        soloMatch.away_player_names,
        soloMatch.away_player_name,
        soloMatch.away_player_goals,
        soloScored
      )
    : 'TBD';
  const soloDisplayMin = resolveValidDuration(soloMatch?.match_duration, 6);
  const soloAdjNote = formatMatchAdjustmentNote(soloMatch, homeTeam, awayTeam, soloScored);
  const soloSection = [
    `⚔️ *SOLO (1v1)* • ${soloDisplayMin}m`,
    '',
    `${soloHome} ${formatGoalParen(soloMatch?.home_goals, soloScored)} vs ${soloAway} ${formatGoalParen(soloMatch?.away_goals, soloScored)}`,
    ...(soloAdjNote ? [soloAdjNote] : []),
  ].join('\n');

  // Final Points, Bonus & Winner
  const hasAnyResults = sortedMatchups.some(isScoredMatchup);
  const allModesPlayed =
    ttRes.modeResults.coop.played &&
    ttRes.modeResults.duo.played &&
    ttRes.modeResults.single.played;
  const isComplete =
    allModesPlayed ||
    (hasAnyResults && String(fixture.status || '').toLowerCase() === 'completed');

  const finalHomeLine = isComplete
    ? `🏠 ${homeTeam}: (${ttRes.home_total_points})`
    : hasAnyResults
      ? `🏠 ${homeTeam}: (${ttRes.home_total_points}) Live`
      : `🏠 ${homeTeam}: ()`;
  const finalAwayLine = isComplete
    ? `✈️ ${awayTeam}: (${ttRes.away_total_points})`
    : hasAnyResults
      ? `✈️ ${awayTeam}: (${ttRes.away_total_points}) Live`
      : `✈️ ${awayTeam}: ()`;

  let bonusLine = '🎯 Bonus: ';
  let winnerLine = '🏆 Winner:';
  if (isComplete) {
    const bonusText =
      ttRes.clean_sweep_team === 'home'
        ? `+1 (${homeTeam})`
        : ttRes.clean_sweep_team === 'away'
          ? `+1 (${awayTeam})`
          : 'None';
    const winnerText =
      ttRes.fixture_winner === 'home'
        ? homeTeam
        : ttRes.fixture_winner === 'away'
          ? awayTeam
          : 'DRAW';
    bonusLine = `🎯 Bonus: ${bonusText}`;
    winnerLine = `🏆 Winner: ${winnerText}`;
  }

  let duoSoloFooterPart = 'Duo/Solo Home Choice';
  if (duoDurations.length >= 2 && soloMinutes !== null) {
    const allChoiceDurs = [...duoDurations, soloMinutes];
    const allSame = allChoiceDurs.every((d) => d === allChoiceDurs[0]);
    if (allSame) {
      duoSoloFooterPart = `Duo/Solo ${allChoiceDurs[0]}m`;
    } else {
      const duoPart = duoDurations.every((d) => d === duoDurations[0])
        ? `${duoDurations[0]}m`
        : duoDurations.map((d) => `${d}m`).join('/');
      duoSoloFooterPart = `Duo ${duoPart} • Solo ${soloMinutes}m`;
    }
  } else if (soloMinutes !== null) {
    duoSoloFooterPart = `Duo Pending • Solo ${soloMinutes}m`;
  }

  return [
    `🏆 *SS SUPER LEAGUE S${seasonNumber} – TRIPLE THREAT*`,
    metaLine,
    '',
    `🏠 *${homeTeam}* vs *${awayTeam}* ✈️`,
    divider,
    '',
    coopSection,
    '',
    duoSection,
    '',
    soloSection,
    '',
    divider,
    '📊 *FINAL POINTS*',
    '',
    finalHomeLine,
    finalAwayLine,
    '',
    bonusLine,
    winnerLine,
    divider,
    '',
    `⏱️ Co-op ${coopMinutes}m • ${duoSoloFooterPart}`,
    '🟢 Condition: Excellent',
  ].join('\n');
}

function resolveLineupSlotNames(
  slot: any,
  playerNamesById?: Map<string, any> | Record<string, any>
): string {
  if (!slot) return 'TBD';
  const items = Array.isArray(slot) ? slot : [slot];
  const resolved = items
    .filter(Boolean)
    .map((item: any) => {
      const pid = typeof item === 'object' ? String(item.player_id || item.id || '').trim() : String(item).trim();
      let name = typeof item === 'object' ? String(item.player_name || item.name || '').trim() : '';
      if (!name && pid && playerNamesById) {
        const entry =
          playerNamesById instanceof Map
            ? playerNamesById.get(pid)
            : playerNamesById[pid];
        if (typeof entry === 'string') {
          name = entry.trim();
        } else if (entry && typeof entry === 'object') {
          name = String(entry.player_name || entry.name || '').trim();
        }
      }
      return (name || pid || 'TBD').toUpperCase();
    })
    .filter(Boolean);

  return resolved.length > 0 ? resolved.join(' & ') : 'TBD';
}

/**
 * Extracts a Triple Threat lineup structure ({ coop, duo, single }) for a team
 * directly from generated matchups when separate lineup records aren't loaded.
 */
export function extractTripleThreatLineupFromMatchups(
  matchups: any[],
  side: 'home' | 'away'
): { coop: any[]; duo: any[]; single: any[] } | null {
  if (!Array.isArray(matchups) || matchups.length === 0) return null;

  const isHome = side === 'home';
  const getSideNames = (m: any): string[] => {
    const arr = isHome ? m?.home_player_names : m?.away_player_names;
    if (Array.isArray(arr) && arr.length > 0) {
      return arr.map((n: any) => String(n || '').trim()).filter(Boolean);
    }
    const singleName = isHome ? m?.home_player_name : m?.away_player_name;
    return singleName ? [String(singleName).trim()] : [];
  };

  const hasExplicitModes = matchups.some((m) => isTripleThreatMatchMode(m?.match_mode));
  const coopMatch = hasExplicitModes
    ? matchups.find((m) => m?.match_mode === 'coop')
    : matchups[0];
  const duoMatches = matchups.filter((m) => m?.match_mode === 'duo');
  const resolvedDuos =
    duoMatches.length > 0 || hasExplicitModes
      ? duoMatches
      : matchups.slice(1, matchups.length > 2 ? 3 : 2);
  const singleMatch = hasExplicitModes
    ? matchups.find((m) => m?.match_mode === 'single')
    : matchups[matchups.length - 1];

  const coop = coopMatch ? getSideNames(coopMatch) : [];
  const duo = resolvedDuos.flatMap((dm) => getSideNames(dm).slice(0, 1));
  const single = singleMatch ? getSideNames(singleMatch).slice(0, 1) : [];

  if (coop.length === 0 && duo.length === 0 && single.length === 0) {
    return null;
  }

  return { coop, duo, single };
}

/**
 * Formats a single team's Triple Threat lineup (Home or Away) for quick copy/share.
 */
export function formatTripleThreatLineupCopy(params: {
  teamName: string;
  side: 'home' | 'away';
  lineup: {
    coop?: any[];
    duo?: any[];
    single?: any[] | any;
  };
  fixture?: TripleThreatCopyFixtureInput | null;
  playerNamesById?: Map<string, any> | Record<string, any>;
}): string {
  const { teamName, side, lineup, fixture, playerNamesById } = params;
  const divider = '━━━━━━━━━━━━━━━━━━';

  const seasonMatch = String(fixture?.season_id || '').match(/\d+$/);
  const seasonNumber = seasonMatch ? seasonMatch[0] : '19';

  const roundStr = String(fixture?.round_number || 1).padStart(2, '0');
  const knockoutLabelMap: Record<string, string> = {
    quarter_finals: 'QUARTER FINALS',
    semi_finals: 'SEMI FINALS',
    finals: 'FINALS',
    third_place: 'THIRD PLACE PLAYOFF',
  };
  const knockoutLabel = fixture?.knockout_round
    ? knockoutLabelMap[fixture.knockout_round] ||
      String(fixture.knockout_round).replace(/_/g, ' ').toUpperCase()
    : '';
  const matchdayLine = knockoutLabel ? `📋 ${knockoutLabel}` : `📋 MATCHDAY – ${roundStr}`;

  const rawGroup =
    fixture?.group_name ||
    String(fixture?.id || '').match(/_grp([A-Za-z0-9]+)_/)?.[1] ||
    '';
  const cleanGroup = rawGroup.replace(/^group\s*[-–:]?\s*/i, '').trim().toUpperCase();

  const sideLabel = side === 'home' ? '🏠 HOME TEAM' : '✈️ AWAY TEAM';
  const cleanTeam = String(teamName || (side === 'home' ? 'HOME TEAM' : 'AWAY TEAM'))
    .trim()
    .toUpperCase();

  const coopText = resolveLineupSlotNames(lineup?.coop, playerNamesById);
  const duo1Text = resolveLineupSlotNames(lineup?.duo?.[0], playerNamesById);
  const duo2Text = resolveLineupSlotNames(lineup?.duo?.[1], playerNamesById);
  const singleRaw = Array.isArray(lineup?.single) ? lineup.single[0] : lineup?.single;
  const singleText = resolveLineupSlotNames(singleRaw, playerNamesById);

  const lines: string[] = [
    `🏆 SS SUPER LEAGUE – SEASON ${seasonNumber}`,
    '⚔️ THE TRIPLE THREAT LINEUP',
    '',
    divider,
    matchdayLine,
    divider,
    '',
  ];

  if (cleanGroup) {
    lines.push(`🏴 GROUP – ${cleanGroup}`, '');
  }

  lines.push(
    `${sideLabel}: ${cleanTeam}`,
    '',
    `🎮 CO-OP (2V2): ${coopText}`,
    `🤝 DUO #1 (1V1): ${duo1Text}`,
    `🤝 DUO #2 (1V1): ${duo2Text}`,
    `⚔️ SOLO (1V1): ${singleText}`,
  );

  return lines.join('\n');
}

/**
 * Computes the Away Team's lineup submission deadline in IST from `round_deadlines.round_start_time`
 * (with `home_fixture_deadline_time` and `lineup_deadline` fallbacks).
 */
export function computeAwayLineupDeadline(params: {
  scheduled_date?: string | Date | null;
  scheduled_date_str?: string | null;
  round_start_time?: string | null;
  home_fixture_deadline_time?: string | null;
  lineup_deadline?: string | Date | null;
  isTripleThreat?: boolean;
}): Date | null {
  const {
    scheduled_date,
    scheduled_date_str,
    round_start_time,
    home_fixture_deadline_time,
    lineup_deadline,
    isTripleThreat,
  } = params;

  const dateStr = extractISTDateString(scheduled_date_str || scheduled_date);

  if (dateStr) {
    const startTime =
      round_start_time && /^\d{2}:\d{2}$/.test(round_start_time)
        ? round_start_time
        : home_fixture_deadline_time || (isTripleThreat ? '09:00' : '17:00');
    const dt = new Date(`${dateStr}T${startTime}:00+05:30`);
    if (!Number.isNaN(dt.getTime())) return dt;
  }

  if (lineup_deadline) {
    const dt = new Date(lineup_deadline);
    if (!Number.isNaN(dt.getTime())) return dt;
  }

  return null;
}

/**
 * Determines whether a round has started based on round_deadlines status and round_start_time (IST).
 * Shared safely across both client components and server API routes.
 */
export function isRoundStartedFromDeadline(params: {
  round_status?: string | null;
  fixture_status?: string | null;
  scheduled_date?: string | Date | null;
  scheduled_date_str?: string | null;
  round_start_time?: string | null;
  now?: Date;
}): boolean {
  const {
    round_status,
    fixture_status,
    scheduled_date,
    scheduled_date_str,
    round_start_time,
    now = new Date(),
  } = params;

  const fStatus = String(fixture_status || '').toLowerCase();
  const rStatus = String(round_status || '').toLowerCase();

  if (['completed', 'finalized', 'closed'].includes(fStatus)) {
    return true;
  }

  if (
    ['active', 'in_progress', 'started', 'completed', 'finalized', 'closed', 'home_fixture', 'fixture_entry', 'result_entry'].includes(
      rStatus
    )
  ) {
    return true;
  }

  if (['paused', 'cancelled'].includes(rStatus)) {
    return false;
  }

  const dateStr = extractISTDateString(scheduled_date_str || scheduled_date);
  if (!dateStr) return false;

  const startTime =
    round_start_time && /^\d{2}:\d{2}$/.test(round_start_time)
      ? round_start_time
      : '09:00';
  const startAt = new Date(`${dateStr}T${startTime}:00+05:30`);
  if (Number.isNaN(startAt.getTime())) return false;

  return now >= startAt;
}

export interface FixtureStandingsOutcome {
  homeFor: number;
  awayFor: number;
  homePoints: number;
  awayPoints: number;
  homeWon: boolean;
  awayWon: boolean;
  draw: boolean;
}

/**
 * Resolves table stats (PF/PA or GF/GA and 3/1/0 standings points) for a single fixture.
 * For Triple Threat, fixture tie points feed PF/PA -> PD (GD), while standings points
 * follow standard tie outcomes (3 win / 1 draw / 0 loss).
 */
export function resolveFixtureStandingsOutcome(fixture: {
  home_score?: number | string | null;
  away_score?: number | string | null;
  home_points_earned?: number | string | null;
  away_points_earned?: number | string | null;
  isTripleThreat?: boolean;
  pointsPerWin?: number | null;
  pointsPerDraw?: number | null;
  pointsPerLoss?: number | null;
}): FixtureStandingsOutcome {
  const winPts = fixture.pointsPerWin ?? 3;
  const drawPts = fixture.pointsPerDraw ?? 1;
  const lossPts = fixture.pointsPerLoss ?? 0;

  const homeScore = Number(fixture.home_score ?? 0) || 0;
  const awayScore = Number(fixture.away_score ?? 0) || 0;

  const homeFor = fixture.isTripleThreat
    ? Number(fixture.home_points_earned ?? homeScore) || 0
    : homeScore;
  const awayFor = fixture.isTripleThreat
    ? Number(fixture.away_points_earned ?? awayScore) || 0
    : awayScore;

  const homeWon = homeFor > awayFor;
  const awayWon = awayFor > homeFor;
  const draw = !homeWon && !awayWon;

  return {
    homeFor,
    awayFor,
    homePoints: homeWon ? winPts : draw ? drawPts : lossPts,
    awayPoints: awayWon ? winPts : draw ? drawPts : lossPts,
    homeWon,
    awayWon,
    draw,
  };
}

export interface TripleThreatKnockoutModeScore {
  key: string;
  label: string;
  h: number | null;
  a: number | null;
  hp: number | null;
  ap: number | null;
}

export interface TripleThreatKnockoutFixtureInput {
  id: string;
  roundNumber: number;
  matchNumber: number;
  leg?: string | null;
  knockoutRound: string;
  home: string;
  away: string;
  hp: number | null;
  ap: number | null;
  hb: number;
  ab: number;
  homePenaltyGoals?: number;
  awayPenaltyGoals?: number;
  status: 'FT' | 'LIVE' | 'UPCOMING';
  done: number;
  modes: TripleThreatKnockoutModeScore[];
}

export interface TripleThreatKnockoutMatch {
  id: string;
  stage: 'QUARTER-FINAL' | 'SEMI-FINAL' | 'FINAL';
  home: string;
  away: string;
  homeLabel: string;
  awayLabel: string;
  homeSeed: string;
  awaySeed: string;
  homeProjected: boolean;
  awayProjected: boolean;
  hp: number | null;
  ap: number | null;
  hb?: number;
  ab?: number;
  winner: string | null;
  status: 'FT' | 'LIVE' | 'UPCOMING';
  done: number;
  modes: TripleThreatKnockoutModeScore[];
  legCount?: number;
  legSummary?: string;
}

function normalizeKnockoutStage(knockoutRound: string): 'QF' | 'SF' | 'FINAL' | null {
  const norm = String(knockoutRound || '').trim().toLowerCase().replace(/[-\s]+/g, '_');
  if (norm === 'quarter_finals' || norm === 'quarter_final' || norm === 'qf') return 'QF';
  if (norm === 'semi_finals' || norm === 'semi_final' || norm === 'sf') return 'SF';
  if (norm === 'finals' || norm === 'final') return 'FINAL';
  return null;
}

function legSortRank(leg?: string | null): number {
  const norm = String(leg || '').trim().toLowerCase();
  if (norm === 'first' || norm === '1') return 1;
  if (norm === 'second' || norm === '2') return 2;
  return 3;
}

/**
 * Builds Triple Threat knockout bracket & leg-level poster entries from actual knockout fixtures,
 * falling back to group-stage projections (A1 v D2, B1 v C2, C1 v B2, D1 v A2).
 */
export function buildTripleThreatKnockoutBracket(params: {
  groups: Array<{ name: string; standings: Array<{ pos: number; team: string }> }>;
  knockoutFixtures: TripleThreatKnockoutFixtureInput[];
}) {
  const { groups, knockoutFixtures } = params;

  const getSeedTeam = (groupLetter: string, pos: number) => {
    const g = groups.find((x) => x.name === groupLetter);
    return g?.standings?.[pos - 1]?.team || '';
  };

  const teamSeedMap = new Map<string, string>();
  groups.forEach((g) => {
    g.standings.forEach((row) => {
      if (row.team && row.pos <= 2) {
        teamSeedMap.set(row.team.trim().toUpperCase(), `${g.name}${row.pos}`);
      }
    });
  });

  const stageFixtures: Record<'QF' | 'SF' | 'FINAL', TripleThreatKnockoutFixtureInput[]> = {
    QF: [],
    SF: [],
    FINAL: [],
  };

  knockoutFixtures.forEach((f) => {
    const st = normalizeKnockoutStage(f.knockoutRound);
    if (st) stageFixtures[st].push(f);
  });

  const buildStageFromFixtures = (
    stageKey: 'QF' | 'SF' | 'FINAL',
    stageLabel: 'QUARTER-FINAL' | 'SEMI-FINAL' | 'FINAL'
  ): TripleThreatKnockoutMatch[] => {
    const rows = stageFixtures[stageKey];
    if (rows.length === 0) return [];

    const byMatch = new Map<number, TripleThreatKnockoutFixtureInput[]>();
    rows.forEach((f) => {
      const mNum = Number(f.matchNumber || 1);
      const list = byMatch.get(mNum) || [];
      list.push(f);
      byMatch.set(mNum, list);
    });

    const sortedMatchNumbers = Array.from(byMatch.keys()).sort((a, b) => a - b);
    return sortedMatchNumbers.map((mNum, idx) => {
      const legs = [...(byMatch.get(mNum) || [])].sort(
        (a, b) => legSortRank(a.leg) - legSortRank(b.leg) || a.roundNumber - b.roundNumber || a.id.localeCompare(b.id)
      );
      const anchor = legs[0];
      const tieHome = anchor.home;
      const tieAway = anchor.away;

      let aggHome = 0;
      let aggAway = 0;
      let penHome = 0;
      let penAway = 0;
      let anyPlayed = false;
      let anyLive = false;
      const allCompleted = legs.length > 0 && legs.every((l) => l.status === 'FT');
      const legScores: string[] = [];

      legs.forEach((l, legIdx) => {
        const played = l.done > 0 || l.status !== 'UPCOMING' || l.hp !== null || l.ap !== null;
        const swapped = l.home !== tieHome && l.away === tieHome;
        const hVal = Number(swapped ? l.ap ?? 0 : l.hp ?? 0);
        const aVal = Number(swapped ? l.hp ?? 0 : l.ap ?? 0);
        const phVal = Number(swapped ? l.awayPenaltyGoals ?? 0 : l.homePenaltyGoals ?? 0);
        const paVal = Number(swapped ? l.homePenaltyGoals ?? 0 : l.awayPenaltyGoals ?? 0);

        if (played) {
          anyPlayed = true;
          aggHome += hVal;
          aggAway += aVal;
          penHome += phVal;
          penAway += paVal;
          legScores.push(`Leg ${legIdx + 1}: ${hVal}-${aVal}`);
        }
        if (l.status === 'LIVE') anyLive = true;
      });

      const status: 'FT' | 'LIVE' | 'UPCOMING' = allCompleted
        ? 'FT'
        : anyLive || anyPlayed
        ? 'LIVE'
        : 'UPCOMING';
      const done = anyPlayed || allCompleted ? 1 : 0;

      let winner: string | null = null;
      if (allCompleted) {
        if (aggHome > aggAway) winner = tieHome;
        else if (aggAway > aggHome) winner = tieAway;
        else if (penHome > penAway) winner = tieHome;
        else if (penAway > penHome) winner = tieAway;
      }

      const id = stageKey === 'FINAL' ? 'FINAL' : `${stageKey}${idx + 1}`;
      const homeSeed = teamSeedMap.get(tieHome.trim().toUpperCase()) || '';
      const awaySeed = teamSeedMap.get(tieAway.trim().toUpperCase()) || '';

      return {
        id,
        stage: stageLabel,
        home: tieHome,
        away: tieAway,
        homeLabel: tieHome,
        awayLabel: tieAway,
        homeSeed,
        awaySeed,
        homeProjected: false,
        awayProjected: false,
        hp: done ? aggHome : null,
        ap: done ? aggAway : null,
        hb: legs.length === 1 ? anchor.hb : 0,
        ab: legs.length === 1 ? anchor.ab : 0,
        winner,
        status,
        done,
        modes: legs.length === 1 ? anchor.modes : [],
        legCount: legs.length,
        legSummary: legScores.length > 0 ? legScores.join('  ·  ') : undefined,
      };
    });
  };

  const actualQFs = buildStageFromFixtures('QF', 'QUARTER-FINAL');
  const defaultQFSpecs: Array<[string, number, string, number]> = [
    ['A', 1, 'D', 2],
    ['B', 1, 'C', 2],
    ['C', 1, 'B', 2],
    ['D', 1, 'A', 2],
  ];
  const qfMatches: TripleThreatKnockoutMatch[] =
    actualQFs.length > 0
      ? actualQFs
      : defaultQFSpecs.map(([g1, p1, g2, p2], idx) => ({
          id: `QF${idx + 1}`,
          stage: 'QUARTER-FINAL',
          home: getSeedTeam(g1, p1),
          away: getSeedTeam(g2, p2),
          homeLabel: `Group ${g1} #${p1}`,
          awayLabel: `Group ${g2} #${p2}`,
          homeSeed: `${g1}${p1}`,
          awaySeed: `${g2}${p2}`,
          homeProjected: true,
          awayProjected: true,
          hp: null,
          ap: null,
          winner: null,
          status: 'UPCOMING',
          done: 0,
          modes: [],
        }));

  const qfById = new Map(qfMatches.map((m) => [m.id, m]));
  const actualSFs = buildStageFromFixtures('SF', 'SEMI-FINAL');
  const sfMatches: TripleThreatKnockoutMatch[] =
    actualSFs.length > 0
      ? actualSFs
      : [
          ['QF1', 'QF3', 'SF1'],
          ['QF2', 'QF4', 'SF2'],
        ].map(([leftId, rightId, sfId]) => {
          const leftWinner = qfById.get(leftId)?.winner || '';
          const rightWinner = qfById.get(rightId)?.winner || '';
          return {
            id: sfId,
            stage: 'SEMI-FINAL',
            home: leftWinner,
            away: rightWinner,
            homeLabel: `Winner ${leftId}`,
            awayLabel: `Winner ${rightId}`,
            homeSeed: `W(${leftId})`,
            awaySeed: `W(${rightId})`,
            homeProjected: false,
            awayProjected: false,
            hp: null,
            ap: null,
            winner: null,
            status: 'UPCOMING',
            done: 0,
            modes: [],
          };
        });

  const sfById = new Map(sfMatches.map((m) => [m.id, m]));
  const actualFinal = buildStageFromFixtures('FINAL', 'FINAL');
  const finalMatch: TripleThreatKnockoutMatch =
    actualFinal[0] || {
      id: 'FINAL',
      stage: 'FINAL',
      home: sfById.get('SF1')?.winner || '',
      away: sfById.get('SF2')?.winner || '',
      homeLabel: 'Winner SF1',
      awayLabel: 'Winner SF2',
      homeSeed: 'W(SF1)',
      awaySeed: 'W(SF2)',
      homeProjected: false,
      awayProjected: false,
      hp: null,
      ap: null,
      winner: null,
      status: 'UPCOMING',
      done: 0,
      modes: [],
    };

  const legMatches: Record<string, TripleThreatKnockoutFixtureInput[]> = {};
  const addStageLegs = (stageKey: 'QF' | 'SF') => {
    const rows = stageFixtures[stageKey];
    const hasLeg1 = rows.some((r) => legSortRank(r.leg) === 1);
    const hasLeg2 = rows.some((r) => legSortRank(r.leg) === 2);
    if (hasLeg1 && hasLeg2) {
      legMatches[`${stageKey}_L1`] = rows
        .filter((r) => legSortRank(r.leg) === 1)
        .sort((a, b) => a.matchNumber - b.matchNumber);
      legMatches[`${stageKey}_L2`] = rows
        .filter((r) => legSortRank(r.leg) === 2)
        .sort((a, b) => a.matchNumber - b.matchNumber);
    }
  };
  addStageLegs('QF');
  addStageLegs('SF');

  const qfSeeds = qfMatches.map((m) =>
    m.homeSeed && m.awaySeed ? `${m.homeSeed} v ${m.awaySeed}` : `${m.home} v ${m.away}`
  );
  const summaryNote =
    qfSeeds.length > 0
      ? `Quarter-finals: ${qfSeeds.join(' · ')}`
      : 'Quarter-finals: A1 v D2 · B1 v C2 · C1 v B2 · D1 v A2';

  return {
    hasActualFixtures: knockoutFixtures.length > 0,
    champion: finalMatch.status === 'FT' && finalMatch.winner ? finalMatch.winner : '',
    summaryNote,
    matches: [...qfMatches, ...sfMatches, finalMatch],
    legMatches,
  };
}
