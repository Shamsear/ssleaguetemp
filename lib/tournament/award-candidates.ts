import { queryTournamentPlayerStats, type ComputedPlayerStat } from '@/lib/neon/sync-player-stats';
import { aggregateMatchupAwardStats } from '@/lib/tournament/triple-threat-engine';

export interface TournamentAwardCandidate {
  award_type: string;
  award_category: 'individual' | 'category';
  award_position: string;
  player_id: string;
  player_name: string;
  player_category: string | null;
  notes: string;
  stats: Record<string, any>;
}

function sortByAwardRanking<T extends { points: number; goals_scored: number; goals_conceded: number }>(
  players: T[]
): T[] {
  return [...players].sort((a, b) => {
    const diffPts = (Number(b.points) || 0) - (Number(a.points) || 0);
    if (diffPts !== 0) return diffPts;
    const gdA = (Number(a.goals_scored) || 0) - (Number(a.goals_conceded) || 0);
    const gdB = (Number(b.goals_scored) || 0) - (Number(a.goals_conceded) || 0);
    if (gdB !== gdA) return gdB - gdA;
    return (Number(b.goals_scored) || 0) - (Number(a.goals_scored) || 0);
  });
}

/**
 * Resolves tournament-scoped award contenders/winners for Golden Boot, Golden Glove,
 * Golden Ball, Manager of Season, and Best <Category> awards.
 */
export async function computeTournamentAwardCandidates(params: {
  sql: any;
  seasonId: string;
  tournamentId: string;
  awardTypes: string[];
}): Promise<TournamentAwardCandidate[]> {
  const { sql, seasonId, tournamentId, awardTypes } = params;
  const candidates: TournamentAwardCandidate[] = [];

  const needsBootOrGlove =
    awardTypes.includes('Golden Boot') || awardTypes.includes('Golden Glove');
  const needsPlayerPoints = awardTypes.some(
    (t) => t === 'Golden Ball' || t.startsWith('Best ') || t.toLowerCase().includes('category')
  );

  let matchupAwardStats: ReturnType<typeof aggregateMatchupAwardStats> | null = null;
  if (needsBootOrGlove) {
    const tournamentMatchups = await sql`
      SELECT m.*
      FROM matchups m
      JOIN fixtures f ON m.fixture_id = f.id
      WHERE f.tournament_id = ${tournamentId}
        AND f.season_id = ${seasonId}
        AND (f.status = 'completed' OR f.status = 'cancelled' OR f.result = 'null')
        AND m.home_goals IS NOT NULL
        AND m.away_goals IS NOT NULL
        AND (m.is_null IS NOT TRUE)
    `;
    matchupAwardStats = aggregateMatchupAwardStats(tournamentMatchups);
  }

  let computedTournamentPlayers: ComputedPlayerStat[] | null | undefined;
  let fallbackHistoricalRows: any[] | null = null;

  const getRankedPlayers = async () => {
    if (computedTournamentPlayers === undefined) {
      computedTournamentPlayers = await queryTournamentPlayerStats({
        tournamentId,
        seasonId,
        customDb: sql,
      });
    }

    if (computedTournamentPlayers !== null) {
      const active = computedTournamentPlayers.filter((p) => p.matches_played > 0);
      return sortByAwardRanking(active.length > 0 ? active : computedTournamentPlayers);
    }

    if (fallbackHistoricalRows === null) {
      const rows = await sql`
        SELECT
          ps.player_id,
          ps.player_name,
          ps.category,
          ps.points,
          ps.goals_scored,
          ps.goals_conceded,
          (ps.goals_scored - ps.goals_conceded) as goal_difference,
          ps.matches_played,
          ps.clean_sheets
        FROM realplayerstats ps
        WHERE ps.season_id = ${seasonId}
          AND (ps.tournament_id = ${tournamentId} OR ps.tournament_id = 'historical' OR ps.tournament_id IS NULL)
      `;
      fallbackHistoricalRows = sortByAwardRanking(rows || []);
    }

    return fallbackHistoricalRows;
  };

  if (needsPlayerPoints) {
    await getRankedPlayers();
  }

  for (const awardType of awardTypes) {
    if (awardType === 'Golden Boot') {
      const topScorer = [...(matchupAwardStats || [])].sort(
        (a, b) => b.total_goals - a.total_goals
      )[0];

      if (topScorer) {
        candidates.push({
          award_type: 'Golden Boot',
          award_category: 'individual',
          award_position: 'Winner',
          player_id: topScorer.player_id,
          player_name: topScorer.player_name,
          player_category: null,
          notes: 'Auto-awarded based on goals scored',
          stats: { goals: topScorer.total_goals },
        });
      }
    } else if (awardType === 'Golden Glove') {
      const topKeeper = [...(matchupAwardStats || [])]
        .filter((p) => p.matches_played >= 5)
        .sort((a, b) => a.goals_per_match - b.goals_per_match || b.clean_sheets - a.clean_sheets)[0];

      if (topKeeper) {
        candidates.push({
          award_type: 'Golden Glove',
          award_category: 'individual',
          award_position: 'Winner',
          player_id: topKeeper.player_id,
          player_name: topKeeper.player_name,
          player_category: null,
          notes: 'Auto-awarded based on goals conceded per match',
          stats: {
            goals_conceded: topKeeper.goals_conceded,
            matches: topKeeper.matches_played,
            goals_per_match: topKeeper.goals_per_match.toFixed(2),
            clean_sheets: topKeeper.clean_sheets,
          },
        });
      }
    } else if (awardType === 'Golden Ball') {
      const ranked = await getRankedPlayers();
      const bestPlayer = ranked[0];

      if (bestPlayer) {
        candidates.push({
          award_type: 'Golden Ball',
          award_category: 'individual',
          award_position: 'Winner',
          player_id: bestPlayer.player_id,
          player_name: bestPlayer.player_name,
          player_category: bestPlayer.category || null,
          notes: 'Auto-awarded based on most points',
          stats: {
            points: bestPlayer.points,
            goals: bestPlayer.goals_scored,
            goal_difference: (Number(bestPlayer.goals_scored) || 0) - (Number(bestPlayer.goals_conceded) || 0),
            matches: bestPlayer.matches_played,
            clean_sheets: bestPlayer.clean_sheets,
          },
        });
      }
    } else if (awardType === 'Manager of Season') {
      const bestManager = await sql`
        SELECT 
          ts.team_id,
          ts.team_name,
          COALESCE(m.name, ts.team_name) as manager_name,
          ts.points
        FROM teamstats ts
        LEFT JOIN managers m ON (m.team_id = ts.team_id AND m.season_id = ts.season_id AND m.is_active = true)
        WHERE ts.season_id = ${seasonId}
          AND ts.tournament_id = ${tournamentId}
        ORDER BY ts.points DESC, ts.goal_difference DESC
        LIMIT 1
      `;

      if (bestManager.length > 0 && bestManager[0].manager_name) {
        candidates.push({
          award_type: 'Manager of Season',
          award_category: 'individual',
          award_position: 'Winner',
          player_id: bestManager[0].team_id,
          player_name: bestManager[0].manager_name,
          player_category: null,
          notes: 'Auto-awarded based on team performance',
          stats: { team: bestManager[0].team_name, points: bestManager[0].points },
        });
      }
    } else if (awardType.startsWith('Best ') || awardType.toLowerCase().includes('category')) {
      const catName = awardType
        .replace(/^Best\s+/i, '')
        .replace(/\s+Player$/i, '')
        .replace(/\s+Category$/i, '')
        .trim()
        .toUpperCase();

      const ranked = await getRankedPlayers();
      const topInCat = ranked.find(
        (p) => String(p.category || '').trim().toUpperCase() === catName
      );

      if (topInCat) {
        const upperCat = String(topInCat.category || catName).trim().toUpperCase();
        candidates.push({
          award_type: `Best ${upperCat}`,
          award_category: 'category',
          award_position: 'Winner',
          player_id: topInCat.player_id,
          player_name: topInCat.player_name,
          player_category: upperCat,
          notes: 'Auto-awarded for best player in category',
          stats: {
            points: topInCat.points,
            goals: topInCat.goals_scored,
            goal_difference: (Number(topInCat.goals_scored) || 0) - (Number(topInCat.goals_conceded) || 0),
            matches: topInCat.matches_played,
            clean_sheets: topInCat.clean_sheets,
          },
        });
      }
    }
  }

  return candidates;
}
