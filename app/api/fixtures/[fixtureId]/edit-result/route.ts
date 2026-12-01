import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getTournamentDb } from '@/lib/neon/tournament-config';
import { triggerNews } from '@/lib/news/trigger';
import { triggerPlayerOfMatchPoll } from '@/lib/polls/auto-trigger';
import { sendNotificationToSeason } from '@/lib/notifications/send-notification';
import { syncPlayerStatsForSeason } from '@/lib/neon/sync-player-stats';
import {
  calculateTripleThreatFixture,
  normalizeResultGoals,
  resolveTripleThreatMode,
} from '@/lib/tournament/triple-threat-engine';

/**
 * Revert match rewards that were previously distributed
 */
async function revertMatchRewards(params: {
  fixtureId: string;
  oldResult: 'home_win' | 'away_win' | 'draw';
  seasonId: string;
}) {
  const sql = getTournamentDb();
  const { fixtureId, oldResult, seasonId } = params;

  // Get fixture details
  const [fixture] = await sql`
    SELECT home_team_id, away_team_id, tournament_id, round_number, leg
    FROM fixtures
    WHERE id = ${fixtureId}
    LIMIT 1
  `;

  if (!fixture) {
    console.log('Fixture not found for reward reversion');
    return;
  }

  const { home_team_id, away_team_id, tournament_id, round_number, leg } = fixture;

  // Get tournament rewards configuration
  const [tournament] = await sql`
    SELECT rewards
    FROM tournaments
    WHERE id = ${tournament_id}
    LIMIT 1
  `;

  if (!tournament || !tournament.rewards || !tournament.rewards.match_results) {
    console.log(`No match rewards configured for tournament ${tournament_id}`);
    return;
  }

  const matchRewards = tournament.rewards.match_results;

  // Determine what rewards were given based on old result
  let homeECoin = 0, homeSSCoin = 0, awayECoin = 0, awaySSCoin = 0;

  if (oldResult === 'home_win') {
    homeECoin = matchRewards.win_ecoin || 0;
    homeSSCoin = matchRewards.win_sscoin || 0;
    awayECoin = matchRewards.loss_ecoin || 0;
    awaySSCoin = matchRewards.loss_sscoin || 0;
  } else if (oldResult === 'away_win') {
    homeECoin = matchRewards.loss_ecoin || 0;
    homeSSCoin = matchRewards.loss_sscoin || 0;
    awayECoin = matchRewards.win_ecoin || 0;
    awaySSCoin = matchRewards.win_sscoin || 0;
  } else {
    homeECoin = matchRewards.draw_ecoin || 0;
    homeSSCoin = matchRewards.draw_sscoin || 0;
    awayECoin = matchRewards.draw_ecoin || 0;
    awaySSCoin = matchRewards.draw_sscoin || 0;
  }

  // Revert rewards from home team
  if (homeECoin > 0 || homeSSCoin > 0) {
    await sql`
      UPDATE teams
      SET 
        football_budget = COALESCE(football_budget, 0) - ${homeECoin},
        real_budget = COALESCE(real_budget, 0) - ${homeSSCoin},
        updated_at = NOW()
      WHERE id = ${home_team_id}
    `;

    // Record reversal transaction
    await sql`
      INSERT INTO transactions (
        team_id,
        season_id,
        transaction_type,
        amount_football,
        amount_real,
        description,
        created_at
      ) VALUES (
        ${home_team_id},
        ${seasonId},
        'match_reward',
        ${-homeECoin},
        ${-homeSSCoin},
        ${'Match Reward Reversal (Result Edited) - Round ' + round_number + (leg > 1 ? ' Leg ' + leg : '')},
        NOW()
      )
    `;

    console.log(`✅ Reverted match rewards from home team ${home_team_id}: eCoin -${homeECoin}, SSCoin -${homeSSCoin}`);
  }

  // Revert rewards from away team
  if (awayECoin > 0 || awaySSCoin > 0) {
    await sql`
      UPDATE teams
      SET 
        football_budget = COALESCE(football_budget, 0) - ${awayECoin},
        real_budget = COALESCE(real_budget, 0) - ${awaySSCoin},
        updated_at = NOW()
      WHERE id = ${away_team_id}
    `;

    // Record reversal transaction
    await sql`
      INSERT INTO transactions (
        team_id,
        season_id,
        transaction_type,
        amount_football,
        amount_real,
        description,
        created_at
      ) VALUES (
        ${away_team_id},
        ${seasonId},
        'match_reward',
        ${-awayECoin},
        ${-awaySSCoin},
        ${'Match Reward Reversal (Result Edited) - Round ' + round_number + (leg > 1 ? ' Leg ' + leg : '')},
        NOW()
      )
    `;

    console.log(`✅ Reverted match rewards from away team ${away_team_id}: eCoin -${awayECoin}, SSCoin -${awaySSCoin}`);
  }
}

/**
 * Distribute match rewards based on new result
 */
async function distributeMatchRewards(params: {
  fixtureId: string;
  matchResult: 'home_win' | 'away_win' | 'draw';
  seasonId: string;
}) {
  const sql = getTournamentDb();
  const { fixtureId, matchResult, seasonId } = params;

  // Get fixture details
  const [fixture] = await sql`
    SELECT home_team_id, away_team_id, tournament_id, round_number, leg
    FROM fixtures
    WHERE id = ${fixtureId}
    LIMIT 1
  `;

  if (!fixture) {
    console.log('Fixture not found for rewards distribution');
    return;
  }

  const { home_team_id, away_team_id, tournament_id, round_number, leg } = fixture;

  // Get tournament rewards configuration
  const [tournament] = await sql`
    SELECT rewards
    FROM tournaments
    WHERE id = ${tournament_id}
    LIMIT 1
  `;

  if (!tournament || !tournament.rewards || !tournament.rewards.match_results) {
    console.log(`No match rewards configured for tournament ${tournament_id}`);
    return;
  }

  const matchRewards = tournament.rewards.match_results;

  // Determine rewards for each team
  let homeECoin = 0, homeSSCoin = 0, awayECoin = 0, awaySSCoin = 0;
  let homeResult = '', awayResult = '';

  if (matchResult === 'home_win') {
    homeECoin = matchRewards.win_ecoin || 0;
    homeSSCoin = matchRewards.win_sscoin || 0;
    awayECoin = matchRewards.loss_ecoin || 0;
    awaySSCoin = matchRewards.loss_sscoin || 0;
    homeResult = 'Win';
    awayResult = 'Loss';
  } else if (matchResult === 'away_win') {
    homeECoin = matchRewards.loss_ecoin || 0;
    homeSSCoin = matchRewards.loss_sscoin || 0;
    awayECoin = matchRewards.win_ecoin || 0;
    awaySSCoin = matchRewards.win_sscoin || 0;
    homeResult = 'Loss';
    awayResult = 'Win';
  } else {
    homeECoin = matchRewards.draw_ecoin || 0;
    homeSSCoin = matchRewards.draw_sscoin || 0;
    awayECoin = matchRewards.draw_ecoin || 0;
    awaySSCoin = matchRewards.draw_sscoin || 0;
    homeResult = 'Draw';
    awayResult = 'Draw';
  }

  // Distribute rewards to home team
  if (homeECoin > 0 || homeSSCoin > 0) {
    await sql`
      UPDATE teams
      SET 
        football_budget = COALESCE(football_budget, 0) + ${homeECoin},
        real_budget = COALESCE(real_budget, 0) + ${homeSSCoin},
        updated_at = NOW()
      WHERE id = ${home_team_id}
    `;

    // Record transaction
    await sql`
      INSERT INTO transactions (
        team_id,
        season_id,
        transaction_type,
        amount_football,
        amount_real,
        description,
        created_at
      ) VALUES (
        ${home_team_id},
        ${seasonId},
        'match_reward',
        ${homeECoin},
        ${homeSSCoin},
        ${'Match Reward (' + homeResult + ') - Round ' + round_number + (leg > 1 ? ' Leg ' + leg : '') + ' [Corrected]'},
        NOW()
      )
    `;

    console.log(`✅ Distributed corrected match rewards to home team ${home_team_id}: eCoin ${homeECoin}, SSCoin ${homeSSCoin}`);
  }

  // Distribute rewards to away team
  if (awayECoin > 0 || awaySSCoin > 0) {
    await sql`
      UPDATE teams
      SET 
        football_budget = COALESCE(football_budget, 0) + ${awayECoin},
        real_budget = COALESCE(real_budget, 0) + ${awaySSCoin},
        updated_at = NOW()
      WHERE id = ${away_team_id}
    `;

    // Record transaction
    await sql`
      INSERT INTO transactions (
        team_id,
        season_id,
        transaction_type,
        amount_football,
        amount_real,
        description,
        created_at
      ) VALUES (
        ${away_team_id},
        ${seasonId},
        'match_reward',
        ${awayECoin},
        ${awaySSCoin},
        ${'Match Reward (' + awayResult + ') - Round ' + round_number + (leg > 1 ? ' Leg ' + leg : '') + ' [Corrected]'},
        NOW()
      )
    `;

    console.log(`✅ Distributed corrected match rewards to away team ${away_team_id}: eCoin ${awayECoin}, SSCoin ${awaySSCoin}`);
  }
}

function getBaseUrl(request: NextRequest): string {
  const host = request.headers.get('host');
  const protocol = request.headers.get('x-forwarded-proto') || (host?.includes('localhost') ? 'http' : 'https');
  if (host) return `${protocol}://${host}`;
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  if (process.env.NEXT_PUBLIC_BASE_URL) return process.env.NEXT_PUBLIC_BASE_URL;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3000';
}

/**
 * PATCH - Edit fixture results (with stat reversion)
 * Reverts old stats and applies new stats
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ fixtureId: string }> }
) {
  try {
    const baseUrl = getBaseUrl(request);
    const sql = getTournamentDb();
    const { fixtureId } = await params;
    const body = await request.json();
    const { 
      matchups, 
      edited_by, 
      edited_by_name, 
      edit_reason,
      home_penalty_goals,
      away_penalty_goals,
      motm_player_id,
      motm_player_name
    } = body;

    if (!matchups || !Array.isArray(matchups)) {
      return NextResponse.json(
        { error: 'Invalid matchups data' },
        { status: 400 }
      );
    }

    // Fetch fixture and old matchups
    const fixtures = await sql`
      SELECT f.*, t.tournament_type, ts.matchday_format
      FROM fixtures f
      LEFT JOIN tournaments t ON f.tournament_id = t.id
      LEFT JOIN tournament_settings ts ON t.id = ts.tournament_id
      WHERE f.id = ${fixtureId}
      LIMIT 1
    `;

    if (fixtures.length === 0) {
      return NextResponse.json(
        { error: 'Fixture not found' },
        { status: 404 }
      );
    }

    const fixture = fixtures[0];
    const seasonId = fixture.season_id;

    // Fetch old matchups
    const oldMatchups = await sql`
      SELECT * FROM matchups WHERE fixture_id = ${fixtureId}
    `;


    // Step 3: Normalize per-player Co-op goals & update matchups with new scores, extra goals, and sub penalties
    console.log('Updating matchups...');
    const normalizedMatchups = matchups.map((m: any) => ({
      ...m,
      ...normalizeResultGoals(m),
    }));

    for (const matchup of normalizedMatchups) {
      const hasHomeSubPenalty = matchup.home_sub_penalty !== undefined;
      const hasAwaySubPenalty = matchup.away_sub_penalty !== undefined;
      const hasHomeExtraGoals = matchup.home_extra_goals !== undefined;
      const hasAwayExtraGoals = matchup.away_extra_goals !== undefined;
      const hasHomePlayerId = typeof matchup.home_player_id === 'string' && matchup.home_player_id.trim().length > 0;
      const hasHomePlayerName = typeof matchup.home_player_name === 'string' && matchup.home_player_name.trim().length > 0;
      const hasHomePlayerIds = Array.isArray(matchup.home_player_ids) && matchup.home_player_ids.length > 0;
      const hasHomePlayerNames = Array.isArray(matchup.home_player_names) && matchup.home_player_names.length > 0;
      const hasAwayPlayerId = typeof matchup.away_player_id === 'string' && matchup.away_player_id.trim().length > 0;
      const hasAwayPlayerName = typeof matchup.away_player_name === 'string' && matchup.away_player_name.trim().length > 0;
      const hasAwayPlayerIds = Array.isArray(matchup.away_player_ids) && matchup.away_player_ids.length > 0;
      const hasAwayPlayerNames = Array.isArray(matchup.away_player_names) && matchup.away_player_names.length > 0;
      const hasHomeOrigId = matchup.home_original_player_id !== undefined;
      const hasHomeOrigName = matchup.home_original_player_name !== undefined;
      const hasHomeSubstituted = typeof matchup.home_substituted === 'boolean';
      const hasAwayOrigId = matchup.away_original_player_id !== undefined;
      const hasAwayOrigName = matchup.away_original_player_name !== undefined;
      const hasAwaySubstituted = typeof matchup.away_substituted === 'boolean';

      await sql`
        UPDATE matchups
        SET 
          home_player_id = ${hasHomePlayerId ? matchup.home_player_id : sql`home_player_id`},
          home_player_name = ${hasHomePlayerName ? matchup.home_player_name : sql`home_player_name`},
          home_player_ids = ${hasHomePlayerIds ? matchup.home_player_ids : sql`home_player_ids`},
          home_player_names = ${hasHomePlayerNames ? matchup.home_player_names : sql`home_player_names`},
          away_player_id = ${hasAwayPlayerId ? matchup.away_player_id : sql`away_player_id`},
          away_player_name = ${hasAwayPlayerName ? matchup.away_player_name : sql`away_player_name`},
          away_player_ids = ${hasAwayPlayerIds ? matchup.away_player_ids : sql`away_player_ids`},
          away_player_names = ${hasAwayPlayerNames ? matchup.away_player_names : sql`away_player_names`},
          home_original_player_id = ${hasHomeOrigId ? (matchup.home_original_player_id || null) : sql`home_original_player_id`},
          home_original_player_name = ${hasHomeOrigName ? (matchup.home_original_player_name || null) : sql`home_original_player_name`},
          home_substituted = ${hasHomeSubstituted ? matchup.home_substituted : sql`home_substituted`},
          away_original_player_id = ${hasAwayOrigId ? (matchup.away_original_player_id || null) : sql`away_original_player_id`},
          away_original_player_name = ${hasAwayOrigName ? (matchup.away_original_player_name || null) : sql`away_original_player_name`},
          away_substituted = ${hasAwaySubstituted ? matchup.away_substituted : sql`away_substituted`},
          home_goals = ${matchup.home_goals},
          away_goals = ${matchup.away_goals},
          home_player_goals = ${matchup.home_player_goals},
          away_player_goals = ${matchup.away_player_goals},
          home_sub_penalty = ${hasHomeSubPenalty ? Math.max(0, Number(matchup.home_sub_penalty) || 0) : sql`home_sub_penalty`},
          away_sub_penalty = ${hasAwaySubPenalty ? Math.max(0, Number(matchup.away_sub_penalty) || 0) : sql`away_sub_penalty`},
          home_extra_goals = ${hasHomeExtraGoals ? matchup.home_extra_goals : sql`home_extra_goals`},
          away_extra_goals = ${hasAwayExtraGoals ? matchup.away_extra_goals : sql`away_extra_goals`},
          updated_at = NOW()
        WHERE fixture_id = ${fixtureId}
          AND position = ${matchup.position}
      `;
    }

    // Fetch updated matchups to get fresh sub penalties, extra goals, match_mode, and Co-op player IDs
    const updatedMatchupsRes = await sql`
      SELECT
        position, match_mode, home_player_id, away_player_id, home_player_ids, away_player_ids,
        COALESCE(home_sub_penalty, 0) as home_sub_penalty,
        COALESCE(away_sub_penalty, 0) as away_sub_penalty,
        COALESCE(home_extra_goals, 0) as home_extra_goals,
        COALESCE(away_extra_goals, 0) as away_extra_goals
      FROM matchups WHERE fixture_id = ${fixtureId}
    `;
    const dbMetaByPos = new Map<number, any>();
    updatedMatchupsRes.forEach((um: any) => {
      dbMetaByPos.set(um.position, um);
    });

    // Step 4: Calculate new fixture totals
    const isTripleThreat = fixture.tournament_type === 'triple_threat' || fixture.matchday_format === 'triple_threat';
    let totalHomeScore = 0;
    let totalAwayScore = 0;
    let homePointsDiff = 0;
    let awayPointsDiff = 0;
    let cleanSweepWinner: string | null = null;
    let homePenaltyGoalsVal = 0;
    let awayPenaltyGoalsVal = 0;

    if (isTripleThreat) {
      const ttResult = calculateTripleThreatFixture(
        normalizedMatchups.map((m: any) => {
          const um = dbMetaByPos.get(m.position);
          return {
            position: m.position,
            mode: resolveTripleThreatMode({
              mode: m.match_mode || um?.match_mode,
              position: m.position,
            }),
            home_goals: m.home_goals ?? 0,
            away_goals: m.away_goals ?? 0,
            home_extra_goals: m.home_extra_goals ?? Number(um?.home_extra_goals || 0),
            away_extra_goals: m.away_extra_goals ?? Number(um?.away_extra_goals || 0),
            home_sub_penalty: m.home_sub_penalty !== undefined ? Number(m.home_sub_penalty) || 0 : Number(um?.home_sub_penalty || 0),
            away_sub_penalty: m.away_sub_penalty !== undefined ? Number(m.away_sub_penalty) || 0 : Number(um?.away_sub_penalty || 0),
          };
        })
      );

      totalHomeScore = ttResult.home_total_points;
      totalAwayScore = ttResult.away_total_points;
      homePointsDiff = ttResult.home_points_difference;
      awayPointsDiff = ttResult.away_points_difference;
      cleanSweepWinner = ttResult.clean_sweep_team === 'home' 
        ? fixture.home_team_name 
        : ttResult.clean_sweep_team === 'away' 
          ? fixture.away_team_name 
          : null;

      // Update points and bonus on individual matchups
      for (const mRes of (ttResult.matchResults || ttResult.matches)) {
        await sql`
          UPDATE matchups
          SET
            points_awarded_home = ${mRes.home_points},
            points_awarded_away = ${mRes.away_points},
            bonus_awarded_home = ${mRes.home_bonus},
            bonus_awarded_away = ${mRes.away_bonus}
          WHERE fixture_id = ${fixtureId} AND position = ${mRes.position}
        `;
      }
    } else {
      const matchupHomeGoals = normalizedMatchups.reduce((sum: number, m: any) => sum + (m.home_goals || 0), 0);
      const matchupAwayGoals = normalizedMatchups.reduce((sum: number, m: any) => sum + (m.away_goals || 0), 0);

      // Get sub penalties and extra goals from updated matchups
      const totalHomeSubPenalty = updatedMatchupsRes.reduce((sum: number, m: any) => sum + (Number(m.home_sub_penalty) || 0), 0);
      const totalAwaySubPenalty = updatedMatchupsRes.reduce((sum: number, m: any) => sum + (Number(m.away_sub_penalty) || 0), 0);
      const totalHomeExtraGoals = updatedMatchupsRes.reduce((sum: number, m: any) => sum + (Number(m.home_extra_goals) || 0), 0);
      const totalAwayExtraGoals = updatedMatchupsRes.reduce((sum: number, m: any) => sum + (Number(m.away_extra_goals) || 0), 0);

      // Get fine penalty goals
      homePenaltyGoalsVal = home_penalty_goals !== undefined ? Number(home_penalty_goals) || 0 : Number(fixture.home_penalty_goals) || 0;
      awayPenaltyGoalsVal = away_penalty_goals !== undefined ? Number(away_penalty_goals) || 0 : Number(fixture.away_penalty_goals) || 0;

      // Calculate final scores including penalties and per-match extra goals
      totalHomeScore = matchupHomeGoals + totalHomeExtraGoals + totalAwaySubPenalty + homePenaltyGoalsVal;
      totalAwayScore = matchupAwayGoals + totalAwayExtraGoals + totalHomeSubPenalty + awayPenaltyGoalsVal;
    }

    // Determine result
    const newResult = totalHomeScore > totalAwayScore ? 'home_win' : 
                      totalAwayScore > totalHomeScore ? 'away_win' : 'draw';

    // Step 4.2: Delete old transactions for this fixture to prevent duplicates
    console.log('🗑️  Deleting old transactions for this fixture...');
    try {
      await sql`
        DELETE FROM transactions
        WHERE description LIKE ${'%Fixture: ' + fixtureId + '%'}
          AND transaction_type = 'match_reward'
      `;
      console.log('✅ Old transactions deleted');
    } catch (txError) {
      console.error('⚠️  Failed to delete old transactions:', txError);
    }

    // Step 4.3: Revert old match rewards if result changed (S16-17 only)
    const oldResult = fixture.result;
    const seasonNum = parseInt(seasonId.replace(/\D/g, '')) || 0;
    if (seasonNum < 18 && oldResult && oldResult !== newResult) {
      console.log(`🔄 Result changed from ${oldResult} to ${newResult} - adjusting match rewards...`);
      try {
        await revertMatchRewards({
          fixtureId,
          oldResult: oldResult as 'home_win' | 'away_win' | 'draw',
          seasonId,
        });
        console.log('✅ Old match rewards reverted');
      } catch (rewardError) {
        console.error('⚠️ Failed to revert old match rewards:', rewardError);
        // Continue anyway - we'll still distribute new rewards
      }
    }

    // Step 4.5: Resolve final MOTM values
    // Use incoming motm_player_id if provided; fall back to existing DB value.
    // Clear MOTM if the chosen player is no longer in the match.
    let finalMotmPlayerId: string | null = motm_player_id !== undefined ? (motm_player_id || null) : (fixture.motm_player_id || null);
    let finalMotmPlayerName: string | null = motm_player_name !== undefined ? (motm_player_name || null) : (fixture.motm_player_name || null);

    if (finalMotmPlayerId) {
      const checkSources = updatedMatchupsRes.length > 0 ? updatedMatchupsRes : normalizedMatchups;
      const motmStillInMatch = checkSources.some((m: any) => {
        const hIds: string[] = Array.isArray(m.home_player_ids) ? m.home_player_ids.map(String) : [];
        const aIds: string[] = Array.isArray(m.away_player_ids) ? m.away_player_ids.map(String) : [];
        return (
          String(m.home_player_id) === String(finalMotmPlayerId) ||
          String(m.away_player_id) === String(finalMotmPlayerId) ||
          hIds.includes(String(finalMotmPlayerId)) ||
          aIds.includes(String(finalMotmPlayerId))
        );
      });
      if (!motmStillInMatch) {
        console.log(`⚠️  MOTM player ${finalMotmPlayerName} is not in match - clearing MOTM`);
        finalMotmPlayerId = null;
        finalMotmPlayerName = null;
      }
    }

    console.log(`🏅 Saving MOTM: id=${finalMotmPlayerId}, name=${finalMotmPlayerName}`);

    // Step 5: Update fixture (including MOTM)
    await sql`
      UPDATE fixtures
      SET 
        home_score = ${totalHomeScore},
        away_score = ${totalAwayScore},
        home_points_earned = ${totalHomeScore},
        away_points_earned = ${totalAwayScore},
        home_points_difference = ${homePointsDiff},
        away_points_difference = ${awayPointsDiff},
        clean_sweep_winner = ${cleanSweepWinner},
        result = ${newResult},
        status = 'completed',
        home_penalty_goals = ${homePenaltyGoalsVal},
        away_penalty_goals = ${awayPenaltyGoalsVal},
        motm_player_id = ${finalMotmPlayerId},
        motm_player_name = ${finalMotmPlayerName},
        updated_at = NOW()
      WHERE id = ${fixtureId}
    `;

    // Step 5.5: Distribute new match rewards if result changed (S16-17 only)
    if (seasonNum < 18) {
      if (oldResult && oldResult !== newResult) {
        console.log('💰 Distributing corrected match rewards...');
        try {
          await distributeMatchRewards({
            fixtureId,
            matchResult: newResult as 'home_win' | 'away_win' | 'draw',
            seasonId,
          });
          console.log('✅ New match rewards distributed');
        } catch (rewardError) {
          console.error('⚠️ Failed to distribute new match rewards:', rewardError);
          // Don't fail the whole request
        }
      } else if (!oldResult) {
        // If there was no previous result (shouldn't happen, but handle it)
        console.log('💰 Distributing match rewards for first-time result...');
        try {
          await distributeMatchRewards({
            fixtureId,
            matchResult: newResult as 'home_win' | 'away_win' | 'draw',
            seasonId,
          });
          console.log('✅ Match rewards distributed');
        } catch (rewardError) {
          console.error('⚠️ Failed to distribute match rewards:', rewardError);
        }
      } else {
        console.log('ℹ️ Result unchanged - no reward adjustment needed');
      }
    } else {
      console.log(`ℹ️ Skipping match rewards distribution/reversion for Season ${seasonNum}`);
    }

    // Step 6: Recalculate real player stats and points directly from source of truth in database
    console.log('⚽ Syncing real player stats for season:', seasonId);
    try {
      await syncPlayerStatsForSeason(seasonId);
      console.log('✅ Real player stats synced successfully');
    } catch (rpsError) {
      console.error('Failed to sync realplayerstats on edit:', rpsError);
    }

    // Step 7.1: Adjust salaries for player swaps
    console.log('Adjusting salaries for player swaps...');
    try {
      const salaryAdjustRes = await fetch(`${baseUrl}/api/realplayers/adjust-salaries-for-edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fixture_id: fixtureId,
          season_id: seasonId,
          old_matchups: oldMatchups,
          new_matchups: normalizedMatchups,
        })
      });

      if (salaryAdjustRes.ok) {
        const salaryData = await salaryAdjustRes.json();
        console.log(`✅ Salary adjustments: ${salaryData.refunds?.length || 0} refunds, ${salaryData.deductions?.length || 0} deductions`);
      } else {
        console.error('⚠️ Salary adjustment failed (non-critical)');
      }
    } catch (salaryError) {
      console.error('Salary adjustment error (non-critical):', salaryError);
      // Don't fail the whole request if salary adjustment fails
    }

    // Step 7.5: Update team stats with new results
    console.log('Updating team stats...');
    try {
      const teamStatsRes = await fetch(`${baseUrl}/api/teamstats/update-stats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          season_id: seasonId,
          fixture_id: fixtureId,
          home_team_id: fixture.home_team_id,
          away_team_id: fixture.away_team_id,
          home_score: totalHomeScore,
          away_score: totalAwayScore,
          home_penalty_goals: homePenaltyGoalsVal,
          away_penalty_goals: awayPenaltyGoalsVal,
          scoring_type: isTripleThreat ? 'triple_threat' : 'goals',
          matchups: normalizedMatchups,
          is_edit: true  // Flag to indicate this is an edit
        })
      });

      if (teamStatsRes.ok) {
        const teamStatsData = await teamStatsRes.json();
        console.log(`✅ Team stats updated: ${teamStatsData.message}`);
      } else {
        const errorData = await teamStatsRes.json();
        console.error('❌ Team stats update failed:', errorData);
        throw new Error(`Team stats update failed: ${errorData.error}`);
      }
    } catch (teamStatsError) {
      console.error('Team stats update error:', teamStatsError);
      throw new Error('Failed to update team stats');
    }

    // Step 7.5.5: Delete old fantasy team bonus points to prevent duplicates
    console.log('🗑️  Deleting old fantasy team bonus points...');
    try {
      const { getFantasyDb } = await import('@/lib/neon/fantasy-config');
      const fantasySql = getFantasyDb();
      
      await fantasySql`
        DELETE FROM fantasy_team_bonus_points
        WHERE fixture_id = ${fixtureId}
      `;
      console.log('✅ Old fantasy team bonus points deleted');
    } catch (bonusError) {
      console.error('⚠️  Failed to delete old fantasy bonus points:', bonusError);
    }

    // Step 7.6: Revert old fantasy points (if any exist)
    console.log('Reverting old fantasy points if present...');
    try {
      await fetch(`${baseUrl}/api/fantasy/revert-fixture-points`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fixture_id: fixtureId,
          season_id: seasonId,
        })
      });
    } catch (revertErr) {
      console.log('Revert fantasy points step finished');
    }

    // Step 7.7: Recalculate fantasy points with new results
    console.log('Calculating fantasy points with updated results...');
    try {
      const recalcFantasyRes = await fetch(`${baseUrl}/api/fantasy/calculate-points`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fixture_id: fixtureId,
          season_id: seasonId,
          round_number: fixture.round_number,
        })
      });

      if (recalcFantasyRes.ok) {
        const fantasyData = await recalcFantasyRes.json();
        console.log(`✅ Fantasy points calculated: ${fantasyData.message}`);
      } else {
        console.log('ℹ️ Fantasy points calculation completed with non-OK status');
      }
    } catch (fantasyError) {
      console.error('Fantasy points update error (non-critical):', fantasyError);
    }

    // Step 8: Log in audit trail
    await sql`
      INSERT INTO fixture_audit_log (
        fixture_id,
        change_type,
        changed_by,
        changes,
        tournament_id
      ) VALUES (
        ${fixtureId},
        'result_edited',
        ${edited_by_name || 'Committee Admin'},
        ${JSON.stringify({
          old: {
            home_score: fixture.home_score,
            away_score: fixture.away_score,
            result: fixture.result,
            matchups: oldMatchups
          },
          new: {
            home_score: totalHomeScore,
            away_score: totalAwayScore,
            result: newResult,
            matchups: normalizedMatchups
          },
          edit_reason: edit_reason || 'Result edited by committee admin',
          season_id: fixture.season_id,
          round_number: fixture.round_number,
          match_number: fixture.match_number,
          edited_by: edited_by || 'system'
        })},
        ${fixture.tournament_id || null}
      )
    `;

    // Delete old news for this fixture (if exists)
    console.log('Deleting old match result news...');
    try {
      await sql`
        DELETE FROM news
        WHERE event_type = 'match_result'
          AND metadata->>'fixture_id' = ${fixtureId}
      `;
      console.log('✓ Old news deleted');
    } catch (newsDeleteError) {
      console.error('Failed to delete old news:', newsDeleteError);
    }

    // Generate new news for updated match result
    console.log('Generating new match result news...');
    try {
      await triggerNews('match_result', {
        season_id: seasonId,
        fixture_id: fixtureId,
        home_team_name: fixture.home_team_name,
        away_team_name: fixture.away_team_name,
        home_score: totalHomeScore,
        away_score: totalAwayScore,
        result: newResult,
        motm_player_name: fixture.motm_player_name || null,
      });
      console.log('✅ New match result news generated');
    } catch (newsError) {
      console.error('Failed to generate match result news:', newsError);
    }

    // Trigger player of the match poll (async, non-blocking)
    triggerPlayerOfMatchPoll(fixtureId).catch(pollError => {
      console.error('Failed to create player of match poll:', pollError);
    });

    // Revalidate cache for relevant pages
    try {
      console.log('🔄 Revalidating cache...');
      revalidatePath(`/fixtures/${fixtureId}`);
      revalidatePath(`/dashboard/team/fixtures/${fixtureId}`);
      revalidatePath(`/dashboard/committee/team-management/fixture/${fixtureId}`);
      revalidatePath(`/tournaments/${fixture.tournament_id}/standings`);
      revalidatePath(`/fantasy/leaderboard`);
      revalidatePath('/'); // Homepage might show recent results
      console.log('✅ Cache revalidated');
    } catch (cacheError) {
      console.error('Cache revalidation error (non-critical):', cacheError);
    }

    // Send FCM notification
    try {
      await sendNotificationToSeason(
        {
          title: '✏️ Match Result Edited',
          body: `${fixture.home_team_name} vs ${fixture.away_team_name} result updated: ${totalHomeScore}-${totalAwayScore}`,
          url: `/fixtures/${fixtureId}`,
          icon: '/logo.png',
          data: {
            type: 'result_edited',
            fixture_id: fixtureId,
            home_team: fixture.home_team_name,
            away_team: fixture.away_team_name,
            home_score: totalHomeScore.toString(),
            away_score: totalAwayScore.toString(),
            result: newResult,
          }
        },
        seasonId
      );
    } catch (notifError) {
      console.error('Failed to send result edit notification:', notifError);
      // Don't fail the request
    }

    return NextResponse.json({
      success: true,
      message: 'Results edited successfully',
      fixture: {
        id: fixtureId,
        home_score: totalHomeScore,
        away_score: totalAwayScore,
        result: newResult
      }
    });
  } catch (error: any) {
    console.error('Error editing result:', error);
    return NextResponse.json(
      { error: `Failed to edit result: ${error instanceof Error ? error.message : 'Unknown error'}` },
      { status: 500 }
    );
  }
}
