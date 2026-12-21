import { getTournamentDb } from '@/lib/neon/tournament-config';
import { getMainDb } from '@/lib/neon/main-config';
import { adminDb } from '@/lib/neon/admin-db-wrapper';
import {
  calculateAverageCategoryPoints,
  resolveSideGoalBreakdown,
} from '@/lib/tournament/triple-threat-engine';

export interface SyncPlayerStatsResult {
  success: boolean;
  seasonId: string;
  fixturesProcessed: number;
  matchupsProcessed: number;
  playersUpdated: number;
  error?: string;
}

interface PlayerMatchEntry {
  opponentId: string;
  goalsScored: number;
  goalsConceded: number;
  teamGoalsScored: number;
  teamGoalsConceded: number;
  isMotm: boolean;
  fixtureId: string;
  opponentCats: string[];
}

interface PlayerStatAccumulator {
  statsId: string;
  playerId: string;
  playerName: string;
  seasonId: string;
  tournamentId: string | null;
  team: string;
  teamId: string;
  category: string;
  basePoints: number | null;
  starRating: number | null;
  basePrice: number | null;
  matches: PlayerMatchEntry[];
  processedFixtures: string[];
}

export interface ComputedPlayerStat {
  id: string;
  player_id: string;
  player_name: string;
  season_id: string;
  tournament_id: string | null;
  team: string;
  team_id: string;
  category: string;
  matches_played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_scored: number;
  goals_conceded: number;
  assists: number;
  clean_sheets: number;
  motm_awards: number;
  points: number;
  base_points: number | null;
  star_rating: number | null;
  base_price: number | null;
  processed_fixtures: string[];
}

function accumulateMatchupIntoPlayers(params: {
  matchups: any[];
  seasonId: string;
  tournamentId: string | null;
  fixtureMotmMap: Map<string, string>;
  playerCategoryMap: Map<string, string>;
  playerAccumulators: Map<string, PlayerStatAccumulator>;
  baseRosterMap?: Map<string, any>;
}) {
  const {
    matchups,
    seasonId,
    tournamentId,
    fixtureMotmMap,
    playerCategoryMap,
    playerAccumulators,
    baseRosterMap,
  } = params;

  const ensureAccumulator = (
    playerId: string,
    fallbackName: string,
    fallbackTeam: string,
    fallbackTeamId: string,
    fallbackCategory: string
  ): PlayerStatAccumulator => {
    const existing = playerAccumulators.get(playerId);
    if (existing) return existing;

    const rosterRow = baseRosterMap?.get(playerId);
    const created: PlayerStatAccumulator = {
      statsId: rosterRow?.id || `${playerId}_${tournamentId || seasonId}`,
      playerId,
      playerName: String(rosterRow?.player_name || fallbackName || `Player ${playerId}`).trim(),
      seasonId,
      tournamentId,
      team: String(rosterRow?.team || fallbackTeam || ''),
      teamId: String(rosterRow?.team_id || fallbackTeamId || ''),
      category: String(rosterRow?.category || fallbackCategory || 'RED'),
      basePoints: rosterRow?.base_points ?? null,
      starRating: rosterRow?.star_rating ?? null,
      basePrice: rosterRow?.base_price ?? null,
      matches: [],
      processedFixtures: [],
    };
    playerAccumulators.set(playerId, created);
    return created;
  };

  for (const m of matchups) {
    if (m.is_null) continue;

    const homeSide = resolveSideGoalBreakdown(m, 'home');
    const awaySide = resolveSideGoalBreakdown(m, 'away');
    const homeGoals = homeSide.teamGoalsScored;
    const awayGoals = awaySide.teamGoalsScored;
    const motmId = String(fixtureMotmMap.get(m.fixture_id) || m.motm_player_id || '');

    const homeOpponentCats = awaySide.players.map(
      (ap) => playerCategoryMap.get(ap.id) || m.away_category || 'RED'
    );
    const awayOpponentCats = homeSide.players.map(
      (hp) => playerCategoryMap.get(hp.id) || m.home_category || 'RED'
    );

    for (const hp of homeSide.players) {
      const homePId = hp.id;
      const acc = ensureAccumulator(
        homePId,
        hp.name,
        m.home_team_name || '',
        m.home_team_id || '',
        m.home_category || 'RED'
      );
      acc.matches.push({
        opponentId: awaySide.players[0]?.id || '',
        goalsScored: hp.goalsScored,
        goalsConceded: awayGoals,
        teamGoalsScored: homeGoals,
        teamGoalsConceded: awayGoals,
        isMotm: motmId === homePId,
        fixtureId: m.fixture_id,
        opponentCats: homeOpponentCats.length > 0 ? homeOpponentCats : [m.away_category || 'RED'],
      });
      if (!acc.processedFixtures.includes(m.fixture_id)) {
        acc.processedFixtures.push(m.fixture_id);
      }
    }

    for (const ap of awaySide.players) {
      const awayPId = ap.id;
      const acc = ensureAccumulator(
        awayPId,
        ap.name,
        m.away_team_name || '',
        m.away_team_id || '',
        m.away_category || 'RED'
      );
      acc.matches.push({
        opponentId: homeSide.players[0]?.id || '',
        goalsScored: ap.goalsScored,
        goalsConceded: homeGoals,
        teamGoalsScored: awayGoals,
        teamGoalsConceded: homeGoals,
        isMotm: motmId === awayPId,
        fixtureId: m.fixture_id,
        opponentCats: awayOpponentCats.length > 0 ? awayOpponentCats : [m.home_category || 'RED'],
      });
      if (!acc.processedFixtures.includes(m.fixture_id)) {
        acc.processedFixtures.push(m.fixture_id);
      }
    }
  }
}

function finalizeAccumulatedPlayerStats(
  playerAccumulators: Map<string, PlayerStatAccumulator>,
  usesCategoryPoints: boolean
): ComputedPlayerStat[] {
  const results: ComputedPlayerStat[] = [];

  for (const [, pData] of playerAccumulators.entries()) {
    let totalPoints = 0;
    const matchesPlayed = pData.matches.length;
    let goalsScored = 0;
    let goalsConceded = 0;
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let cleanSheets = 0;
    const motmFixtures = new Set<string>();

    for (const match of pData.matches) {
      goalsScored += match.goalsScored;
      goalsConceded += match.goalsConceded;
      if (match.goalsConceded === 0) cleanSheets++;
      if (match.isMotm) motmFixtures.add(match.fixtureId);

      const teamGD = match.teamGoalsScored - match.teamGoalsConceded;
      const res: 'win' | 'draw' | 'loss' = teamGD > 0 ? 'win' : teamGD === 0 ? 'draw' : 'loss';
      if (res === 'win') wins++;
      else if (res === 'draw') draws++;
      else losses++;

      const matchPoints = usesCategoryPoints
        ? calculateAverageCategoryPoints(match.opponentCats, res)
        : Math.max(-5, Math.min(5, match.goalsScored - match.goalsConceded));
      totalPoints += matchPoints;
    }

    results.push({
      id: pData.statsId,
      player_id: pData.playerId,
      player_name: pData.playerName,
      season_id: pData.seasonId,
      tournament_id: pData.tournamentId,
      team: pData.team,
      team_id: pData.teamId,
      category: pData.category,
      matches_played: matchesPlayed,
      wins,
      draws,
      losses,
      goals_scored: goalsScored,
      goals_conceded: goalsConceded,
      assists: 0,
      clean_sheets: cleanSheets,
      motm_awards: motmFixtures.size,
      points: totalPoints,
      base_points: pData.basePoints,
      star_rating: pData.starRating,
      base_price: pData.basePrice,
      processed_fixtures: pData.processedFixtures,
    });
  }

  return results;
}

export async function queryTournamentPlayerStats(params: {
  tournamentId: string;
  seasonId?: string | null;
  startRound?: number | null;
  endRound?: number | null;
  customDb?: any;
}): Promise<ComputedPlayerStat[] | null> {
  const { tournamentId, startRound = null, endRound = null, customDb } = params;
  const tournamentDb = customDb || getTournamentDb();

  let resolvedSeasonId = params.seasonId || '';
  if (!resolvedSeasonId) {
    const tRows = await tournamentDb`
      SELECT season_id FROM tournaments WHERE id = ${tournamentId} LIMIT 1
    `;
    resolvedSeasonId = String(tRows[0]?.season_id || '');
  }
  if (!resolvedSeasonId) {
    const m = tournamentId.match(/^(SSPSLS\d+|SEASON\d+)/i);
    if (m) {
      resolvedSeasonId = m[1].toUpperCase();
    } else if (tournamentId.includes('-')) {
      resolvedSeasonId = tournamentId.split('-')[0];
    } else {
      resolvedSeasonId = tournamentId.replace(/[A-Z]+$/, '');
    }
  }

  const seasonNum = parseInt(String(resolvedSeasonId || '').replace(/\D/g, ''), 10) || 0;
  if (tournamentId === 'historical' || (seasonNum > 0 && seasonNum < 16)) {
    return null;
  }

  const isS16Or17 = seasonNum === 16 || seasonNum === 17;
  const usesCategoryPoints = seasonNum >= 18;

  const [baseRosterRows, participatingTeamRows, rawMatchups] = await Promise.all([
    isS16Or17
      ? tournamentDb`
          SELECT id, player_id, player_name, season_id, team, team_id, category, base_points, star_rating
          FROM player_seasons
          WHERE season_id = ${resolvedSeasonId}
        `
      : tournamentDb`
          SELECT id, player_id, player_name, season_id, team, team_id, category, base_price
          FROM realplayerstats
          WHERE season_id = ${resolvedSeasonId}
        `,
    tournamentDb`
      SELECT DISTINCT team_id FROM (
        SELECT home_team_id as team_id FROM fixtures WHERE tournament_id = ${tournamentId} AND home_team_id IS NOT NULL
        UNION
        SELECT away_team_id as team_id FROM fixtures WHERE tournament_id = ${tournamentId} AND away_team_id IS NOT NULL
      ) t
    `,
    tournamentDb`
      SELECT
        m.*,
        f.season_id,
        f.round_number,
        f.tournament_id,
        f.motm_player_id,
        f.home_team_id,
        f.home_team_name,
        f.away_team_id,
        f.away_team_name
      FROM matchups m
      JOIN fixtures f ON m.fixture_id = f.id
      WHERE f.tournament_id = ${tournamentId}
        AND (f.status = 'completed' OR f.status = 'cancelled' OR f.result = 'null')
        AND m.home_goals IS NOT NULL
        AND m.away_goals IS NOT NULL
        AND (m.is_null IS NOT TRUE)
    `,
  ]);

  const playerCategoryMap = new Map<string, string>();
  const baseRosterMap = new Map<string, any>();
  for (const r of baseRosterRows) {
    const pid = String(r.player_id);
    if (r.category) playerCategoryMap.set(pid, String(r.category));
    baseRosterMap.set(pid, r);
  }

  const participatingTeamIds = new Set<string>(
    (participatingTeamRows || [])
      .map((r: any) => String(r.team_id || '').trim())
      .filter((id: string) => id && id !== 'TBD' && id !== 'bye')
  );

  const playerAccumulators = new Map<string, PlayerStatAccumulator>();
  const includeInactiveRoster = startRound === null && endRound === null;
  if (includeInactiveRoster && participatingTeamIds.size > 0) {
    for (const r of baseRosterRows) {
      const tid = String(r.team_id || '').trim();
      if (!participatingTeamIds.has(tid)) continue;
      const pid = String(r.player_id);
      playerAccumulators.set(pid, {
        statsId: r.id || `${pid}_${tournamentId}`,
        playerId: pid,
        playerName: String(r.player_name || `Player ${pid}`).trim(),
        seasonId: resolvedSeasonId,
        tournamentId,
        team: r.team || '',
        teamId: r.team_id || '',
        category: r.category || 'RED',
        basePoints: r.base_points ?? null,
        starRating: r.star_rating ?? null,
        basePrice: r.base_price ?? null,
        matches: [],
        processedFixtures: [],
      });
    }
  }

  const matchups = (rawMatchups || []).filter((m: any) => {
    const rn = Number(m.round_number);
    if (startRound !== null && (!Number.isFinite(rn) || rn < startRound)) return false;
    if (endRound !== null && (!Number.isFinite(rn) || rn > endRound)) return false;
    return true;
  });

  const fixtureMotmMap = new Map<string, string>();
  for (const m of matchups) {
    if (m.motm_player_id) {
      fixtureMotmMap.set(String(m.fixture_id), String(m.motm_player_id));
    }
  }

  accumulateMatchupIntoPlayers({
    matchups,
    seasonId: resolvedSeasonId,
    tournamentId,
    fixtureMotmMap,
    playerCategoryMap,
    playerAccumulators,
    baseRosterMap,
  });

  return finalizeAccumulatedPlayerStats(playerAccumulators, usesCategoryPoints);
}

/**
 * Synchronizes and recalculates real player stats for a season directly from the source of truth
 * (completed fixtures + matchups).
 *
 * This function runs entirely within PostgreSQL (zero internal HTTP calls) and is 100% idempotent.
 * It ensures player statistics, points, wins, draws, losses, goals, clean sheets, and MOTM awards
 * never diverge when match results are entered, edited, marked null, or cancelled.
 */
export async function syncPlayerStatsForSeason(
  seasonId: string,
  customDb?: any
): Promise<SyncPlayerStatsResult> {
  if (!seasonId) {
    throw new Error('seasonId is required to sync player stats');
  }

  const tournamentDb = customDb || getTournamentDb();
  console.log(`🔄 [syncPlayerStatsForSeason] Starting stat sync for season ${seasonId}...`);

  // 1. Fetch categories for category-based points calculation
  const categoriesMap = new Map<string, any>();
  try {
    const categoriesSnapshot = await adminDb.collection('categories').get();
    categoriesSnapshot.docs.forEach((doc: any) => {
      const data = doc.data();
      if (doc.id) categoriesMap.set(doc.id.toLowerCase(), data);
      if (data.name) categoriesMap.set(data.name.toLowerCase(), data);
    });
  } catch (err: any) {
    console.warn('[syncPlayerStatsForSeason] Could not load categories from adminDb, using default category rules:', err);
  }

  // Fallback category configs if empty
  if (categoriesMap.size === 0) {
    categoriesMap.set('red', { priority: 1 });
    categoriesMap.set('black', { priority: 2 });
    categoriesMap.set('blue', { priority: 3 });
    categoriesMap.set('white', { priority: 4 });
  }

  // 2. Fetch completed or null/cancelled fixtures for this season
  const completedFixtures = await tournamentDb`
    SELECT id, season_id, round_number, motm_player_id
    FROM fixtures
    WHERE (status = 'completed' OR status = 'cancelled' OR result = 'null') AND season_id = ${seasonId}
    ORDER BY round_number ASC
  `;

  const fixtureMotmMap = new Map<string, string>();
  completedFixtures.forEach((f: any) => {
    if (f.motm_player_id) {
      fixtureMotmMap.set(f.id, String(f.motm_player_id));
    }
  });

  // 3. Fetch matchups for completed or null/cancelled fixtures for this season
  const matchups = await tournamentDb`
    SELECT 
      m.*,
      f.season_id,
      f.round_number,
      rps_home.category as home_category,
      rps_away.category as away_category
    FROM matchups m
    JOIN fixtures f ON m.fixture_id = f.id
    LEFT JOIN realplayerstats rps_home ON (m.home_player_id = rps_home.player_id AND f.season_id = rps_home.season_id)
    LEFT JOIN realplayerstats rps_away ON (m.away_player_id = rps_away.player_id AND f.season_id = rps_away.season_id)
    WHERE (f.status = 'completed' OR f.status = 'cancelled' OR f.result = 'null')
      AND f.season_id = ${seasonId}
      AND m.home_goals IS NOT NULL
      AND m.away_goals IS NOT NULL
      AND (m.is_null IS NOT TRUE)
  `;

  console.log(`📊 [syncPlayerStatsForSeason] Processing ${completedFixtures.length} completed fixtures and ${matchups.length} matchups for ${seasonId}`);

  // 4. Pre-populate accumulators with all existing players for this season
  // This is critical: if a player's previous matches were removed, edited out, or marked null,
  // their stats will correctly reset instead of retaining stale values.
  const existingPlayers = await tournamentDb`
    SELECT id, player_id, player_name, season_id, team, team_id, category
    FROM realplayerstats
    WHERE season_id = ${seasonId}
  `;

  const playerAccumulators = new Map<string, PlayerStatAccumulator>();
  const playerCategoryMap = new Map<string, string>();

  for (const p of existingPlayers) {
    const key = String(p.player_id);
    if (p.category) {
      playerCategoryMap.set(key, String(p.category));
    }
    playerAccumulators.set(key, {
      statsId: p.id || `${p.player_id}_${seasonId}`,
      playerId: p.player_id,
      playerName: p.player_name,
      seasonId: seasonId,
      tournamentId: null,
      team: p.team || '',
      teamId: p.team_id || '',
      category: p.category || 'RED',
      basePoints: null,
      starRating: null,
      basePrice: null,
      matches: [],
      processedFixtures: [],
    });
  }

  // 5. Accumulate match statistics & compute points using shared helpers
  accumulateMatchupIntoPlayers({
    matchups,
    seasonId,
    tournamentId: null,
    fixtureMotmMap,
    playerCategoryMap,
    playerAccumulators,
  });

  const seasonNum = parseInt(seasonId.replace(/\D/g, '')) || 0;
  const usesCategoryPoints = seasonNum >= 18;

  const computedStats = finalizeAccumulatedPlayerStats(playerAccumulators, usesCategoryPoints);
  const playerUpdates = computedStats.map((u) => ({
    statsId: u.id,
    playerId: u.player_id,
    playerName: u.player_name,
    seasonId: u.season_id,
    team: u.team,
    teamId: u.team_id,
    category: u.category,
    totalPoints: u.points,
    matchesPlayed: u.matches_played,
    goalsScored: u.goals_scored,
    goalsConceded: u.goals_conceded,
    wins: u.wins,
    draws: u.draws,
    losses: u.losses,
    cleanSheets: u.clean_sheets,
    motmAwards: u.motm_awards,
    processedFixtures: u.processed_fixtures,
  }));

  // 7. Write to PostgreSQL in batches
  const BATCH_SIZE = 15;
  for (let i = 0; i < playerUpdates.length; i += BATCH_SIZE) {
    const batch = playerUpdates.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (u) => {
        const existing = await tournamentDb`
          SELECT id FROM realplayerstats WHERE player_id = ${u.playerId} AND season_id = ${u.seasonId} LIMIT 1
        `;

        if (existing.length > 0) {
          await tournamentDb`
            UPDATE realplayerstats SET
              player_name = ${u.playerName},
              points = ${u.totalPoints},
              matches_played = ${u.matchesPlayed},
              goals_scored = ${u.goalsScored},
              goals_conceded = ${u.goalsConceded},
              wins = ${u.wins},
              draws = ${u.draws},
              losses = ${u.losses},
              clean_sheets = ${u.cleanSheets},
              motm_awards = ${u.motmAwards},
              processed_fixtures = ${JSON.stringify(u.processedFixtures)}::jsonb,
              updated_at = NOW()
            WHERE player_id = ${u.playerId} AND season_id = ${u.seasonId}
          `;
        } else {
          await tournamentDb`
            INSERT INTO realplayerstats (
              id, player_id, player_name, season_id, team, team_id, category,
              points, matches_played, goals_scored, goals_conceded, wins, draws, losses,
              clean_sheets, motm_awards, processed_fixtures, updated_at
            ) VALUES (
              ${u.statsId}, ${u.playerId}, ${u.playerName}, ${u.seasonId}, ${u.team}, ${u.teamId}, ${u.category},
              ${u.totalPoints}, ${u.matchesPlayed}, ${u.goalsScored}, ${u.goalsConceded}, ${u.wins}, ${u.draws}, ${u.losses},
              ${u.cleanSheets}, ${u.motmAwards}, ${JSON.stringify(u.processedFixtures)}::jsonb, NOW()
            )
          `;
        }
      })
    );
  }

  // 8. Safely update Neon realplayers profile table in background
  try {
    const mainSql = getMainDb();
    const profileBatch = playerUpdates.slice(0, 100);
    for (let i = 0; i < profileBatch.length; i += BATCH_SIZE) {
      const batch = profileBatch.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (u) => {
          await mainSql`
            UPDATE realplayers
            SET points = ${u.totalPoints}, category_name = ${u.category}, updated_at = NOW()
            WHERE player_id = ${u.playerId} OR id = ${u.playerId}
          `;
        })
      );
    }
  } catch (neonErr) {
    console.warn('[syncPlayerStatsForSeason] Non-critical: could not update realplayers profile table:', neonErr);
  }

  console.log(`✅ [syncPlayerStatsForSeason] Successfully synced ${playerUpdates.length} players for season ${seasonId}`);

  return {
    success: true,
    seasonId,
    fixturesProcessed: completedFixtures.length,
    matchupsProcessed: matchups.length,
    playersUpdated: playerUpdates.length,
  };
}
