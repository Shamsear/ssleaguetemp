import {
  calculateAverageCategoryPoints,
  resolveSideGoalBreakdown,
} from '@/lib/tournament/triple-threat-engine';

export interface MatchdayStatItem {
  matchday: number;
  fixture_id: string;
  tournament_id: string;
  tournament_name: string;
  tournament_type: string | null;
  knockout_round: string | null;
  leg: string | null;
  group_name: string | null;
  match_mode: string;
  is_coop: boolean;
  player_side: 'home' | 'away';
  home_team_name: string;
  away_team_name: string;
  home_player_name: string;
  away_player_name: string;
  goals_scored: number;
  goals_conceded: number;
  goal_difference: number;
  team_goals_scored: number;
  team_goals_conceded: number;
  team_goal_difference: number;
  was_substitute: boolean;
  is_null: boolean;
  home_category: string | null;
  away_category: string | null;
  opponent_category: string;
  points_reason?: string;
  points: number;
}

export interface PlayerMatchdayBreakdownResult {
  matchdayStats: MatchdayStatItem[];
  totalPoints: number;
  matchesPlayed: number;
}

/**
 * Formats a fallback tournament label when `tournaments.tournament_name` is missing.
 */
export function formatTournamentLabel(
  tournamentId?: string | null,
  tournamentName?: string | null
): string {
  if (tournamentName && String(tournamentName).trim()) {
    return String(tournamentName).trim();
  }
  const id = String(tournamentId || '').trim();
  if (!id) return 'Unknown Tournament';
  const lower = id.toLowerCase();
  if (lower.includes('triple_threat')) return 'Triple Threat';
  if (/l$/i.test(id)) return 'League';
  if (/c$/i.test(id)) return 'Cup';
  return id;
}

/**
 * Fetches and computes matchday-by-matchday player stats with tournament metadata,
 * deterministic tournament-first ordering, and Co-op team/individual score distinction.
 */
export async function fetchPlayerMatchdayStats(params: {
  sql: any;
  playerId: string;
  seasonId: string;
  tournamentId?: string | null;
  fromRound?: number;
  toRound?: number;
}): Promise<PlayerMatchdayBreakdownResult> {
  const { sql, playerId, seasonId, tournamentId, fromRound, toRound } = params;

  const seasonNum = parseInt(seasonId.replace(/\D/g, ''), 10) || 0;
  const isModernPlayerSeasons = seasonNum === 16 || seasonNum === 17;
  const usesCategoryPoints = seasonNum >= 18;

  // Support both row id and direct player_id lookups
  const playerInfo = isModernPlayerSeasons
    ? await sql`
        SELECT player_id, player_name
        FROM player_seasons
        WHERE id = ${playerId} OR (player_id = ${playerId} AND season_id = ${seasonId})
        LIMIT 1
      `
    : await sql`
        SELECT player_id, player_name
        FROM realplayerstats
        WHERE id = ${playerId} OR (player_id = ${playerId} AND season_id = ${seasonId})
        LIMIT 1
      `;

  const actualPlayerId =
    playerInfo.length > 0 ? String(playerInfo[0].player_id) : String(playerId);

  const queryValues: unknown[] = [seasonId, actualPlayerId];
  const conditions: string[] = [
    'm.season_id = $1',
    `(
      m.home_player_id = $2
      OR m.away_player_id = $2
      OR $2 = ANY(COALESCE(m.home_player_ids, ARRAY[]::text[]))
      OR $2 = ANY(COALESCE(m.away_player_ids, ARRAY[]::text[]))
    )`,
    "(f.status = 'completed' OR f.status = 'cancelled' OR f.result = 'null')",
    'm.home_goals IS NOT NULL',
    'm.away_goals IS NOT NULL',
  ];

  if (tournamentId && tournamentId !== 'overall') {
    queryValues.push(tournamentId);
    conditions.push(`f.tournament_id = $${queryValues.length}`);
  }

  if (fromRound !== undefined) {
    queryValues.push(fromRound);
    conditions.push(`m.round_number >= $${queryValues.length}`);
  }

  if (toRound !== undefined) {
    queryValues.push(toRound);
    conditions.push(`m.round_number <= $${queryValues.length}`);
  }

  const query = `
    SELECT
      m.*,
      f.home_team_name,
      f.away_team_name,
      f.status,
      f.tournament_id,
      f.knockout_round,
      f.leg,
      f.group_name,
      t.tournament_name,
      t.tournament_type,
      t.display_order as tournament_display_order,
      rps_home.category as home_category,
      rps_away.category as away_category
    FROM matchups m
    JOIN fixtures f ON m.fixture_id = f.id
    LEFT JOIN tournaments t ON f.tournament_id = t.id
    LEFT JOIN realplayerstats rps_home ON m.home_player_id = rps_home.player_id AND rps_home.season_id = $1
    LEFT JOIN realplayerstats rps_away ON m.away_player_id = rps_away.player_id AND rps_away.season_id = $1
    WHERE ${conditions.join(' AND ')}
    ORDER BY
      COALESCE(t.display_order, 9999) ASC,
      COALESCE(t.tournament_name, f.tournament_id) ASC,
      m.round_number ASC,
      m.id ASC
  `;

  const rawMatchups: any[] = sql.query
    ? await sql.query(query, queryValues)
    : [];

  // Deterministic tournament-first sort in JS as well (guards custom/mocked DB handlers)
  const sortedMatchups = [...rawMatchups].sort((a, b) => {
    const orderDiff =
      (Number(a.tournament_display_order ?? 9999) || 9999) -
      (Number(b.tournament_display_order ?? 9999) || 9999);
    if (orderDiff !== 0) return orderDiff;

    const tNameA = formatTournamentLabel(a.tournament_id, a.tournament_name);
    const tNameB = formatTournamentLabel(b.tournament_id, b.tournament_name);
    const tCmp = tNameA.localeCompare(tNameB);
    if (tCmp !== 0) return tCmp;

    const tIdCmp = String(a.tournament_id || '').localeCompare(String(b.tournament_id || ''));
    if (tIdCmp !== 0) return tIdCmp;

    const roundDiff = (Number(a.round_number) || 0) - (Number(b.round_number) || 0);
    if (roundDiff !== 0) return roundDiff;

    return String(a.fixture_id || '').localeCompare(String(b.fixture_id || ''));
  });

  // Map all player categories for exact Co-op opponent category lookup
  const playerCategoryMap = new Map<string, string>();
  if (usesCategoryPoints) {
    const catRows = await sql`
      SELECT player_id, category FROM realplayerstats WHERE season_id = ${seasonId}
    `;
    catRows.forEach((r: any) => {
      if (r.player_id && r.category) {
        playerCategoryMap.set(String(r.player_id), String(r.category));
      }
    });
  }

  const matchdayStats: MatchdayStatItem[] = sortedMatchups.map((m: any) => {
    const homeSide = resolveSideGoalBreakdown(m, 'home');
    const awaySide = resolveSideGoalBreakdown(m, 'away');
    const homeEntry = homeSide.players.find((p) => p.id === actualPlayerId);
    const isHome = !!homeEntry;
    const ownEntry = isHome
      ? homeEntry!
      : awaySide.players.find((p) => p.id === actualPlayerId);

    const teamGoalsScored = isHome
      ? homeSide.teamGoalsScored
      : awaySide.teamGoalsScored;
    const goalsScored = ownEntry ? ownEntry.goalsScored : teamGoalsScored;
    const goalsConceded = isHome
      ? homeSide.teamGoalsConceded
      : awaySide.teamGoalsConceded;
    const goalDifference = goalsScored - goalsConceded;
    const teamGD = teamGoalsScored - goalsConceded;
    const isNull = Boolean(m.is_null);
    const isCoop = Boolean(
      m.match_mode === 'coop' ||
        homeSide.players.length > 1 ||
        awaySide.players.length > 1
    );

    const oppEntries = isHome ? awaySide.players : homeSide.players;
    const oppCats = oppEntries.map(
      (op) =>
        playerCategoryMap.get(op.id) ||
        (isHome ? m.away_category : m.home_category) ||
        'Red'
    );
    const formattedOppCat = oppCats
      .map((c) => String(c).replace(/^cat_/i, '').trim().toUpperCase())
      .join(' & ');

    let points = 0;
    let pointsReason = '';

    if (isNull) {
      points = 0;
      pointsReason = 'NULL MATCHUP (EXCLUDED - 0 Pts)';
    } else if (usesCategoryPoints) {
      const res: 'win' | 'draw' | 'loss' =
        teamGD > 0 ? 'win' : teamGD === 0 ? 'draw' : 'loss';
      points = calculateAverageCategoryPoints(oppCats, res);
      const sign = points >= 0 ? `+${points}` : `${points}`;
      pointsReason = `${res.toUpperCase()} VS ${formattedOppCat} (${sign} Pts)`;
    } else {
      const gd = goalsScored - goalsConceded;
      points = gd > 5 ? 5 : gd < -5 ? -5 : gd;
    }

    const resolvedTournamentId = String(m.tournament_id || '');

    return {
      matchday: Number(m.round_number) || 0,
      fixture_id: String(m.fixture_id || ''),
      tournament_id: resolvedTournamentId,
      tournament_name: formatTournamentLabel(resolvedTournamentId, m.tournament_name),
      tournament_type: m.tournament_type ? String(m.tournament_type) : null,
      knockout_round: m.knockout_round ? String(m.knockout_round) : null,
      leg: m.leg ? String(m.leg) : null,
      group_name: m.group_name ? String(m.group_name) : null,
      match_mode: m.match_mode ? String(m.match_mode) : isCoop ? 'coop' : '1v1',
      is_coop: isCoop,
      player_side: isHome ? 'home' : 'away',
      home_team_name: String(m.home_team_name || ''),
      away_team_name: String(m.away_team_name || ''),
      home_player_name: String(m.home_player_name || ''),
      away_player_name: String(m.away_player_name || ''),
      goals_scored: goalsScored,
      goals_conceded: goalsConceded,
      goal_difference: goalDifference,
      team_goals_scored: teamGoalsScored,
      team_goals_conceded: goalsConceded,
      team_goal_difference: teamGD,
      was_substitute: isHome
        ? Boolean(m.home_substituted)
        : Boolean(m.away_substituted),
      is_null: isNull,
      home_category: m.home_category ?? null,
      away_category: m.away_category ?? null,
      opponent_category: formattedOppCat,
      ...(pointsReason ? { points_reason: pointsReason } : {}),
      points,
    };
  });

  const totalPoints = matchdayStats.reduce(
    (sum, match) => sum + (match.is_null ? 0 : match.points || 0),
    0
  );
  const matchesPlayed = matchdayStats.filter((m) => !m.is_null).length;

  return {
    matchdayStats,
    totalPoints,
    matchesPlayed,
  };
}
