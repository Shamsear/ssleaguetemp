export interface MatchdayStatEntry {
  matchday: number;
  fixture_id: string;
  tournament_id?: string;
  tournament_name?: string;
  tournament_type?: string | null;
  knockout_round?: string | null;
  leg?: string | null;
  group_name?: string | null;
  match_mode?: string;
  is_coop?: boolean;
  player_side: 'home' | 'away';
  home_team_name: string;
  away_team_name: string;
  home_player_name: string;
  away_player_name: string;
  goals_scored: number;
  goals_conceded: number;
  goal_difference: number;
  team_goals_scored?: number;
  team_goals_conceded?: number;
  team_goal_difference?: number;
  points: number;
  was_substitute: boolean;
  is_null?: boolean;
  home_category?: string | null;
  away_category?: string | null;
  opponent_category?: string;
  points_reason?: string;
}

export interface TournamentMatchdayGroup {
  tournamentId: string;
  tournamentName: string;
  matches: MatchdayStatEntry[];
  totalPoints: number;
  validMatchesCount: number;
}

export interface MatchdayDisplayValues {
  homeGoals: number;
  awayGoals: number;
  goalDifference: number;
  isCoop: boolean;
  isNull: boolean;
}

export function sumMatchdayPoints(matches: MatchdayStatEntry[]): number {
  return matches.reduce(
    (sum, match) => sum + (match.is_null ? 0 : Number(match.points) || 0),
    0
  );
}

export function formatSignedNumber(value: number): string {
  if (value > 0) return `+${value}`;
  return `${value}`;
}

/**
 * Resolves consistent scoreline (Home - Away) and team-level GD across Desktop and Mobile views.
 * For Co-op 2v2 matches, uses `team_goals_scored` and `team_goals_conceded` so the scoreline
 * matches the fixture result and points calculation while still surfacing individual goals separately.
 */
export function getMatchdayDisplayValues(match: MatchdayStatEntry): MatchdayDisplayValues {
  const isCoop = Boolean(match.is_coop || match.match_mode === 'coop');
  const isNull = Boolean(match.is_null);
  const teamScored = match.team_goals_scored ?? match.goals_scored;
  const teamConceded = match.team_goals_conceded ?? match.goals_conceded;
  const homeGoals = match.player_side === 'home' ? teamScored : teamConceded;
  const awayGoals = match.player_side === 'home' ? teamConceded : teamScored;
  const goalDifference =
    match.team_goal_difference ?? (isCoop ? teamScored - teamConceded : match.goal_difference);

  return {
    homeGoals,
    awayGoals,
    goalDifference,
    isCoop,
    isNull,
  };
}

/**
 * Groups matchday logs by tournament while preserving matchday ordering inside each group.
 * Prevents League, Cup, and Triple Threat rounds from mixing visually in Overall Season view.
 */
export function groupMatchdayStatsByTournament(
  matches: MatchdayStatEntry[],
  fallbackTournamentName?: string | null
): TournamentMatchdayGroup[] {
  const groups = new Map<string, TournamentMatchdayGroup>();

  for (const match of matches) {
    const tId = String(match.tournament_id || '').trim() || 'default';
    const tName =
      String(match.tournament_name || '').trim() ||
      String(fallbackTournamentName || '').trim() ||
      (tId !== 'default' ? tId : 'Matches');

    let group = groups.get(tId);
    if (!group) {
      group = {
        tournamentId: tId,
        tournamentName: tName,
        matches: [],
        totalPoints: 0,
        validMatchesCount: 0,
      };
      groups.set(tId, group);
    }

    group.matches.push(match);
    if (!match.is_null) {
      group.totalPoints += Number(match.points) || 0;
      group.validMatchesCount += 1;
    }
  }

  return Array.from(groups.values());
}
