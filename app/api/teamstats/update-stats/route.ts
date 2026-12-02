import { NextRequest, NextResponse } from 'next/server';
import { getTournamentDb } from '@/lib/neon/tournament-config';
import { resolveFixtureStandingsOutcome } from '@/lib/tournament/triple-threat-engine';

interface MatchupResult {
  position: number;
  home_player_id: string;
  home_player_name: string;
  away_player_id: string;
  away_player_name: string;
  home_goals: number;
  away_goals: number;
  man_of_the_match?: 'home' | 'away' | null;
}

/**
 * Update team stats in Firebase based on fixture results
 * Tracks: matches_played, wins, draws, losses, goals_for, goals_against
 * Handles result edits by tracking processed fixtures to prevent duplicate counting
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { season_id, fixture_id, home_team_id, away_team_id, matchups, home_score, away_score, home_penalty_goals, away_penalty_goals, scoring_type, is_edit } = body;

    if (!season_id || !fixture_id || !home_team_id || !away_team_id) {
      return NextResponse.json(
        { error: 'Invalid request data. Required: season_id, fixture_id, home_team_id, away_team_id' },
        { status: 400 }
      );
    }

    // Fetch tournament_id and settings from fixture
    const sql = getTournamentDb();
    const fixtureData = await sql`
      SELECT
        f.tournament_id,
        t.tournament_type,
        ts.matchday_format,
        ts.scoring_type,
        ts.points_per_win,
        ts.points_per_draw,
        ts.points_per_loss
      FROM fixtures f
      JOIN tournaments t ON f.tournament_id = t.id
      LEFT JOIN tournament_settings ts ON t.id = ts.tournament_id
      WHERE f.id = ${fixture_id}
      LIMIT 1
    `;

    if (fixtureData.length === 0) {
      return NextResponse.json(
        { error: 'Fixture not found' },
        { status: 404 }
      );
    }

    const tournamentScoringType = scoring_type === 'triple_threat'
      ? 'triple_threat'
      : (fixtureData[0]?.scoring_type || scoring_type || 'goals');
    const isTripleThreat = tournamentScoringType === 'triple_threat' || 
                           fixtureData[0]?.tournament_type === 'triple_threat' || 
                           fixtureData[0]?.matchday_format === 'triple_threat';
    const pointsPerWin = Number(fixtureData[0]?.points_per_win ?? 3);
    const pointsPerDraw = Number(fixtureData[0]?.points_per_draw ?? 1);
    const pointsPerLoss = Number(fixtureData[0]?.points_per_loss ?? 0);

    // Calculate goals for team stats (WITHOUT substitution penalties)
    // Substitution penalties affect match result but not player/team goal stats
    let homeTeamGoals = 0;
    let awayTeamGoals = 0;

    // Determine match result based on scoring type
    let homeWon: boolean;
    let awayWon: boolean;
    let draw: boolean;

    if (isTripleThreat) {
      // TRIPLE THREAT: Points earned across 3 modes (including bonus) count as goals_for/goals_against
      homeTeamGoals = Number(home_score) || 0;
      awayTeamGoals = Number(away_score) || 0;
      homeWon = homeTeamGoals > awayTeamGoals;
      awayWon = awayTeamGoals > homeTeamGoals;
      draw = homeTeamGoals === awayTeamGoals;

      console.log(`✓ Triple Threat scoring: Home ${homeTeamGoals} points - ${awayTeamGoals} points Away | Result: ${homeWon ? 'Home Win' : awayWon ? 'Away Win' : 'Draw'}`);
    } else {
      if (matchups && Array.isArray(matchups)) {
        for (const matchup of matchups as (MatchupResult & { home_extra_goals?: number; away_extra_goals?: number })[]) {
          if (matchup.home_goals !== null && matchup.away_goals !== null) {
            homeTeamGoals += matchup.home_goals + (Number(matchup.home_extra_goals) || 0);
            awayTeamGoals += matchup.away_goals + (Number(matchup.away_extra_goals) || 0);
          }
        }
      }

      // Add fine/violation penalty goals to team stats (these DO count as goals)
      homeTeamGoals += (Number(home_penalty_goals) || 0);
      awayTeamGoals += (Number(away_penalty_goals) || 0);

      if (tournamentScoringType === 'wins') {
        // WIN-BASED SCORING: Use the provided scores (which include sub penalties for determining winner)
        // But goals_for/goals_against should NOT include sub penalties
        homeWon = home_score > away_score;
        awayWon = away_score > home_score;
        draw = home_score === away_score;

        console.log(`✓ Win-based scoring: Home ${home_score} points - ${away_score} points Away | Result: ${homeWon ? 'Home Win' : awayWon ? 'Away Win' : 'Draw'}`);
        console.log(`✓ Team goals (without sub penalties): Home ${homeTeamGoals} - ${awayTeamGoals} Away`);
      } else {
        // GOAL-BASED SCORING: Use total goals (current/default behavior)
        homeWon = homeTeamGoals > awayTeamGoals;
        awayWon = awayTeamGoals > homeTeamGoals;
        draw = homeTeamGoals === awayTeamGoals;

        console.log(`✓ Goal-based scoring: Home ${homeTeamGoals} goals - ${awayTeamGoals} goals Away | Result: ${homeWon ? 'Home Win' : awayWon ? 'Away Win' : 'Draw'}`);
      }
    }

    // Update home team stats (goals WITHOUT sub penalties)
    await updateTeamStats({
      team_id: home_team_id,
      season_id,
      tournament_id: fixtureData[0].tournament_id,
      fixture_id,
      goals_for: homeTeamGoals,
      goals_against: awayTeamGoals,
      penalty_goals_for: Number(home_penalty_goals) || 0,
      penalty_goals_against: Number(away_penalty_goals) || 0,
      won: homeWon,
      draw,
      lost: awayWon,
      is_edit: is_edit || false,
      points_per_win: pointsPerWin,
      points_per_draw: pointsPerDraw,
      points_per_loss: pointsPerLoss
    });

    // Update away team stats (goals WITHOUT sub penalties)
    await updateTeamStats({
      team_id: away_team_id,
      season_id,
      tournament_id: fixtureData[0].tournament_id,
      fixture_id,
      goals_for: awayTeamGoals,
      goals_against: homeTeamGoals,
      penalty_goals_for: Number(away_penalty_goals) || 0,
      penalty_goals_against: Number(home_penalty_goals) || 0,
      won: awayWon,
      draw,
      lost: homeWon,
      is_edit: is_edit || false,
      points_per_win: pointsPerWin,
      points_per_draw: pointsPerDraw,
      points_per_loss: pointsPerLoss
    });

    // Get tournament_id from fixture to recalculate positions for this tournament only
    if (fixtureData[0] && fixtureData[0].tournament_id) {
      await recalculatePositions(season_id, fixtureData[0].tournament_id);
    }

    return NextResponse.json({
      success: true,
      message: 'Team stats updated successfully',
      updates: {
        home: {
          team_id: home_team_id,
          goals_for: homeTeamGoals,
          goals_against: awayTeamGoals,
          result: homeWon ? 'W' : draw ? 'D' : 'L'
        },
        away: {
          team_id: away_team_id,
          goals_for: awayTeamGoals,
          goals_against: homeTeamGoals,
          result: awayWon ? 'W' : draw ? 'D' : 'L'
        }
      }
    });
  } catch (error: any) {
    console.error('Error updating team stats:', error);
    return NextResponse.json(
      { error: 'Failed to update team stats' },
      { status: 500 }
    );
  }
}

/**
 * Recalculate and update positions for all teams in a specific tournament within a season
 * Teams are ranked by: points DESC, goal_difference DESC, goals_for DESC
 */
async function recalculatePositions(season_id: string, tournament_id: string) {
  const sql = getTournamentDb();

  // Get all teams in this tournament and season, ordered by ranking criteria
  const teams = await sql`
    SELECT id, points, goal_difference, goals_for
    FROM teamstats
    WHERE season_id = ${season_id}
      AND tournament_id = ${tournament_id}
    ORDER BY 
      points DESC,
      goal_difference DESC,
      goals_for DESC
  `;

  // Update each team's position
  for (let i = 0; i < teams.length; i++) {
    const position = i + 1;
    await sql`
      UPDATE teamstats
      SET position = ${position}
      WHERE id = ${teams[i].id}
    `;
  }

  console.log(`✓ Recalculated positions for ${teams.length} teams in tournament ${tournament_id}, season ${season_id}`);
}

/**
 * Update team stats in Neon database (only if stats already exist)
 * Tracks processed fixtures to prevent duplicate counting when results are edited
 */
async function updateTeamStats(data: {
  team_id: string;
  season_id: string;
  tournament_id: string;
  fixture_id: string;
  goals_for: number;
  goals_against: number;
  penalty_goals_for?: number;
  penalty_goals_against?: number;
  won: boolean;
  draw: boolean;
  lost: boolean;
  is_edit?: boolean;
  points_per_win?: number;
  points_per_draw?: number;
  points_per_loss?: number;
}) {
  const sql = getTournamentDb();
  const {
    team_id,
    season_id,
    tournament_id,
    fixture_id,
    goals_for,
    goals_against,
    penalty_goals_for,
    penalty_goals_against,
    won,
    draw,
    lost,
    is_edit,
    points_per_win = 3,
    points_per_draw = 1,
    points_per_loss = 0,
  } = data;

  // Construct composite ID: teamid_seasonid_tournamentid (NEW FORMAT)
  const statsId = `${team_id}_${season_id}_${tournament_id}`;

  // Check if stats exist in Neon
  const existing = await sql`
    SELECT * FROM teamstats WHERE id = ${statsId} LIMIT 1
  `;

  if (existing.length > 0) {
    const current = existing[0];
    let processedFixtures = current.processed_fixtures || [];

    // Check if this fixture was already processed
    const existingFixtureIndex = processedFixtures.findIndex((f: any) => f.fixture_id === fixture_id);

    if (existingFixtureIndex >= 0 && !is_edit) {
      console.log(`✓ Fixture ${fixture_id} already processed for team ${team_id}, skipping`);
      return; // Already processed, skip to prevent duplicates
    }

    // If editing, remove the old fixture data first
    let replacedIndex = -1;
    if (existingFixtureIndex >= 0 && is_edit) {
      const oldFixture = processedFixtures[existingFixtureIndex];
      console.log(`🔄 Editing fixture ${fixture_id} for team ${team_id}, removing old data first`);

      // Remove old stats
      const oldMatches = current.matches_played - 1;
      const oldGoalsFor = current.goals_for - oldFixture.goals_for;
      const oldGoalsAgainst = current.goals_against - oldFixture.goals_against;
      const oldWins = current.wins - (oldFixture.won ? 1 : 0);
      const oldDraws = current.draws - (oldFixture.draw ? 1 : 0);
      const oldLosses = current.losses - (oldFixture.lost ? 1 : 0);

      // Update current to reflect removal
      current.matches_played = oldMatches;
      current.goals_for = oldGoalsFor;
      current.goals_against = oldGoalsAgainst;
      current.wins = oldWins;
      current.draws = oldDraws;
      current.losses = oldLosses;
      current.points = (oldWins * points_per_win) + (oldDraws * points_per_draw) + (oldLosses * points_per_loss);

      replacedIndex = existingFixtureIndex;
    }

    const fixturePointsOutcome = resolveFixtureStandingsOutcome({
      home_score: won ? 1 : 0,
      away_score: lost ? 1 : 0,
      pointsPerWin: points_per_win,
      pointsPerDraw: points_per_draw,
      pointsPerLoss: points_per_loss,
    });

    const newFixtureEntry = {
      fixture_id,
      goals_for,
      goals_against,
      points_earned: fixturePointsOutcome.homePoints,
      won,
      draw,
      lost
    };

    // New or edited fixture - update stats (preserve original slot order when editing)
    // Note: goals_for and goals_against already include penalty goals from the fixture
    const updatedProcessedFixtures = [...processedFixtures];
    if (replacedIndex >= 0) {
      updatedProcessedFixtures[replacedIndex] = newFixtureEntry;
    } else {
      updatedProcessedFixtures.push(newFixtureEntry);
    }

    const newMatches = (current.matches_played || 0) + 1;
    const newGoalsFor = (current.goals_for || 0) + goals_for;
    const newGoalsAgainst = (current.goals_against || 0) + goals_against;
    const newWins = (current.wins || 0) + (won ? 1 : 0);
    const newDraws = (current.draws || 0) + (draw ? 1 : 0);
    const newLosses = (current.losses || 0) + (lost ? 1 : 0);
    const newGoalDifference = newGoalsFor - newGoalsAgainst;
    const newPoints = (newWins * points_per_win) + (newDraws * points_per_draw) + (newLosses * points_per_loss);

    let newForm: string;
    let newWinStreak = 0;
    let newUnbeatenStreak = 0;

    if (is_edit && updatedProcessedFixtures.length === newMatches) {
      newForm = updatedProcessedFixtures.slice(-5).map((f: any) => f.won ? 'W' : f.draw ? 'D' : 'L').join('');
      for (let i = updatedProcessedFixtures.length - 1; i >= 0; i--) {
        if (updatedProcessedFixtures[i].won) newWinStreak++;
        else break;
      }
      for (let i = updatedProcessedFixtures.length - 1; i >= 0; i--) {
        if (updatedProcessedFixtures[i].won || updatedProcessedFixtures[i].draw) newUnbeatenStreak++;
        else break;
      }
    } else {
      // Calculate current form (last 5 results, most recent last)
      const currentFormStr = current.current_form || '';
      const resultChar = won ? 'W' : draw ? 'D' : 'L';
      newForm = (currentFormStr + resultChar).slice(-5); // Keep last 5

      // Calculate win streak (consecutive wins)
      newWinStreak = won ? (current.win_streak || 0) + 1 : 0;

      // Calculate unbeaten streak (consecutive wins/draws)
      newUnbeatenStreak = (won || draw) ? (current.unbeaten_streak || 0) + 1 : 0;
    }

    await sql`
      UPDATE teamstats
      SET
        matches_played = ${newMatches},
        wins = ${newWins},
        draws = ${newDraws},
        losses = ${newLosses},
        goals_for = ${newGoalsFor},
        goals_against = ${newGoalsAgainst},
        goal_difference = ${newGoalDifference},
        points = ${newPoints},
        current_form = ${newForm},
        win_streak = ${newWinStreak},
        unbeaten_streak = ${newUnbeatenStreak},
        processed_fixtures = ${JSON.stringify(updatedProcessedFixtures)}::jsonb,
        updated_at = NOW()
      WHERE id = ${statsId}
    `;

    const penaltyInfo = (penalty_goals_for || 0) > 0 ? ` (includes ${penalty_goals_for} penalty goals)` : '';
    console.log(`✓ Updated team stats for ${team_id}: +${goals_for} GF${penaltyInfo}, +${goals_against} GA, ${won ? 'W' : draw ? 'D' : 'L'}, Form: ${newForm}`);
  } else {
    // Stats don't exist - skip creation (stats should already exist before fixtures)
    console.warn(`⚠ Team stats not found for ${statsId}, skipping update. Stats must be created before processing fixtures.`);
  }
}
