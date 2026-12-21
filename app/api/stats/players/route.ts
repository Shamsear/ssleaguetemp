/**
 * Player Stats API - Tournament Database
 * GET: Fetch player statistics
 * POST: Update player statistics
 */

import { NextRequest, NextResponse } from 'next/server';
import { getTournamentDb } from '@/lib/neon/tournament-config';
import { queryTournamentPlayerStats } from '@/lib/neon/sync-player-stats';

function sortPlayerStats<T extends Record<string, any>>(rows: T[], sortBy: string): T[] {
  const validSortFields = ['points', 'goals_scored', 'assists', 'motm_awards', 'matches_played'] as const;
  const primary = validSortFields.includes(sortBy as any) ? sortBy : 'points';
  return [...rows].sort((a, b) => {
    const diffPrimary = (Number(b[primary]) || 0) - (Number(a[primary]) || 0);
    if (diffPrimary !== 0) return diffPrimary;
    const diffGoals = (Number(b.goals_scored) || 0) - (Number(a.goals_scored) || 0);
    if (diffGoals !== 0) return diffGoals;
    const diffWins = (Number(b.wins) || 0) - (Number(a.wins) || 0);
    if (diffWins !== 0) return diffWins;
    return String(a.player_name || '').localeCompare(String(b.player_name || ''));
  });
}

export async function GET(request: NextRequest) {
  try {
    const sql = getTournamentDb();
    const { searchParams } = new URL(request.url);

    const seasonId = searchParams.get('seasonId');
    const explicitTournamentId = searchParams.get('tournamentId');
    const playerId = searchParams.get('playerId');
    const teamId = searchParams.get('teamId');
    const category = searchParams.get('category');
    const sortBy = searchParams.get('sortBy') || 'points';
    const rawLimit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : 100;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 100;
    const startRoundParam = searchParams.get('startRound');
    const endRoundParam = searchParams.get('endRound');
    const startRound = startRoundParam ? parseInt(startRoundParam, 10) : null;
    const endRound = endRoundParam ? parseInt(endRoundParam, 10) : null;
    const hasRoundFilter =
      (startRound !== null && Number.isFinite(startRound)) ||
      (endRound !== null && Number.isFinite(endRound)) ||
      searchParams.get('useMatchups') === 'true';

    let tournamentId = explicitTournamentId;
    if (seasonId && !tournamentId && hasRoundFilter) {
      const primaryTournament = await sql`
        SELECT id FROM tournaments
        WHERE season_id = ${seasonId} AND is_primary = true
        LIMIT 1
      `;
      tournamentId =
        primaryTournament.length > 0 ? String(primaryTournament[0].id) : `${seasonId}-LEAGUE`;
    }

    let stats;

    // Determine if this is a modern season (16-17) or historical (1-15, 18+)
    const isModernSeason = (season: string) => {
      const seasonNum = parseInt(season.replace(/\D/g, ''), 10) || 0;
      return seasonNum === 16 || seasonNum === 17;
    };

    // Tournament-scoped leaderboard/stats (runs whenever an explicit tournamentId is requested, even alongside seasonId)
    if (tournamentId && !playerId) {
      const computed = await queryTournamentPlayerStats({
        tournamentId,
        seasonId,
        startRound: startRound !== null && Number.isFinite(startRound) ? startRound : null,
        endRound: endRound !== null && Number.isFinite(endRound) ? endRound : null,
        customDb: sql,
      });

      if (computed !== null) {
        let filtered = computed;
        if (category) {
          const catUpper = category.trim().toUpperCase();
          filtered = filtered.filter(
            (p) => String(p.category || '').trim().toUpperCase() === catUpper
          );
        }
        if (teamId) {
          filtered = filtered.filter((p) => String(p.team_id || '') === teamId);
        }
        stats = sortPlayerStats(filtered, sortBy).slice(0, limit);
      } else {
        // Pre-S16 / 'historical' tournament records live in realplayerstats
        const seasonIdClean = seasonId || (tournamentId.includes('-')
          ? tournamentId.split('-')[0]
          : tournamentId.replace(/[A-Z]+$/, ''));

        let historicalRows: any[] = [];
        try {
          if (tournamentId === 'historical' && seasonId) {
            historicalRows = await sql`
              SELECT
                id, player_id, player_name, season_id, tournament_id,
                team, team_id, category,
                matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
                clean_sheets, motm_awards, points, base_price
              FROM realplayerstats
              WHERE season_id = ${seasonId} AND tournament_id = 'historical'
            `;
          } else {
            historicalRows = await sql`
              SELECT
                id, player_id, player_name, season_id, tournament_id,
                team, team_id, category,
                matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
                clean_sheets, motm_awards, points, base_price
              FROM realplayerstats
              WHERE tournament_id = ${tournamentId} OR season_id = ${seasonIdClean}
            `;
          }
        } catch (e) {
          console.warn('[Player Stats API] Neon historical realplayerstats query error:', e);
          historicalRows = [];
        }

        if (category) {
          const catUpper = category.trim().toUpperCase();
          historicalRows = historicalRows.filter(
            (p) => String(p.category || '').trim().toUpperCase() === catUpper
          );
        }
        if (teamId) {
          historicalRows = historicalRows.filter((p) => String(p.team_id || '') === teamId);
        }
        stats = sortPlayerStats(historicalRows, sortBy).slice(0, limit);
      }

      return NextResponse.json({
        success: true,
        data: stats,
        count: stats.length,
      });
    }

    // Get all season stats for a specific player (player details page) - OPTIMIZED
    // Get all season stats for a specific player (player details page) - OPTIMIZED
    if (playerId && !seasonId) {
      // Query BOTH tables and combine results
      const [modernSeasons, historicalSeasons] = await Promise.all([
        // Modern seasons (16+) from player_seasons
        sql`
          SELECT 
            id, player_id, player_name, season_id,
            team, team_id, category,
            matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
            clean_sheets, motm_awards, 
            CASE 
              WHEN season_id LIKE 'SSPSLS16%' OR season_id LIKE 'SSPSLS17%' 
              THEN points - COALESCE(base_points, 0)
              ELSE points
            END as points,
            base_points,
            star_rating,
            contract_id, contract_start_season, contract_end_season,
            is_auto_registered, registration_date,
            'modern' as data_source
          FROM player_seasons 
          WHERE player_id = ${playerId}
          ORDER BY season_id DESC
        `,
        // Historical and active seasons from realplayerstats
        sql`
          SELECT 
            id, player_id, player_name, season_id, tournament_id,
            team, team_id, category,
            matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
            clean_sheets, motm_awards, points,
            NULL as base_points,
            NULL as star_rating,
            NULL as contract_id, NULL as contract_start_season, NULL as contract_end_season,
            NULL as is_auto_registered, NULL as registration_date,
            'historical' as data_source
          FROM realplayerstats 
          WHERE player_id = ${playerId}
          ORDER BY season_id DESC
        `
      ]);

      // Combine and deduplicate by season_id (preferring modern/player_seasons if both exist)
      const seenSeasons = new Set<string>();
      const combinedSeasons: any[] = [];

      for (const s of [...modernSeasons, ...historicalSeasons]) {
        if (s.season_id && !seenSeasons.has(s.season_id)) {
          seenSeasons.add(s.season_id);
          combinedSeasons.push(s);
        }
      }

      combinedSeasons.sort((a: any, b: any) => {
        const aNum = parseInt(a.season_id.replace(/\D/g, '')) || 0;
        const bNum = parseInt(b.season_id.replace(/\D/g, '')) || 0;
        return bNum - aNum; // Descending order
      });
      
      stats = combinedSeasons;
    }
    // Get specific player stats for a season (and optional tournament)
    else if (playerId && seasonId) {
      if (explicitTournamentId) {
        const computed = await queryTournamentPlayerStats({
          tournamentId: explicitTournamentId,
          seasonId,
          customDb: sql,
        });
        if (computed !== null) {
          stats = computed.find((p) => p.player_id === playerId) || null;
          return NextResponse.json({
            success: true,
            data: stats,
            count: stats ? 1 : 0,
          });
        }
      }

      let result = [];

      // Seasons 16 & 17 are in player_seasons
      if (isModernSeason(seasonId)) {
        result = await sql`
          SELECT 
            id, player_id, player_name, season_id,
            team, team_id, category,
            matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
            clean_sheets, motm_awards, 
            CASE 
              WHEN season_id LIKE 'SSPSLS16%' OR season_id LIKE 'SSPSLS17%' 
              THEN points - COALESCE(base_points, 0)
              ELSE points
            END as points,
            base_points,
            star_rating,
            contract_id, contract_start_season, contract_end_season,
            is_auto_registered, registration_date
          FROM player_seasons 
          WHERE player_id = ${playerId} AND season_id = ${seasonId}
        `;
      }

      // Seasons 1-15 & 18+ are in realplayerstats (also fallback for 16-17 if missing in player_seasons)
      if (!result || result.length === 0) {
        result = await sql`
          SELECT 
            id, player_id, player_name, season_id, tournament_id,
            team, team_id, category,
            matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
            clean_sheets, motm_awards, points,
            NULL as base_points,
            NULL as star_rating
          FROM realplayerstats 
          WHERE player_id = ${playerId} 
            AND (season_id = ${seasonId} OR tournament_id = ${tournamentId})
          ORDER BY season_id DESC
          LIMIT 1
        `;
      }
      
      stats = result[0] || null;
    }
    // Get team player stats
    else if (teamId && seasonId) {
      if (isModernSeason(seasonId)) {
        stats = await sql`
          SELECT 
            id, player_id, player_name, season_id,
            team, team_id, category,
            matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
            clean_sheets, motm_awards, 
            CASE 
              WHEN season_id LIKE 'SSPSLS16%' OR season_id LIKE 'SSPSLS17%' 
              THEN points - COALESCE(base_points, 0)
              ELSE points
            END as points,
            base_points,
            star_rating,
            contract_id, contract_start_season, contract_end_season,
            is_auto_registered, registration_date, registration_type,
            auction_value, salary_per_match,
            prevent_auto_promotion,
            created_at, updated_at
          FROM player_seasons 
          WHERE team_id = ${teamId} AND season_id = ${seasonId}
          ORDER BY (points - COALESCE(base_points, 0)) DESC
        `;
      } else {
        stats = await sql`
          SELECT 
            id, player_id, player_name, season_id, tournament_id,
            team, team_id, category,
            matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
            clean_sheets, motm_awards, points,
            NULL as base_points
          FROM realplayerstats 
          WHERE team_id = ${teamId} 
            AND (season_id = ${seasonId} OR tournament_id = ${tournamentId})
          ORDER BY points DESC
        `;
      }
    }
    // Get all players for a season (Overall Stats mode & contracts/registration pages)
    else if (seasonId && !playerId) {
      if (isModernSeason(seasonId)) {
        // Modern season (16-17): Query player_seasons table
        stats = await sql`
          SELECT 
            id, player_id, player_name, season_id,
            team, team_id, category,
            matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
            clean_sheets, motm_awards, 
            CASE 
              WHEN season_id LIKE 'SSPSLS16%' OR season_id LIKE 'SSPSLS17%' 
              THEN points - COALESCE(base_points, 0)
              ELSE points
            END as points,
            base_points,
            star_rating,
            contract_id, contract_start_season, contract_end_season,
            is_auto_registered, registration_type,
            auction_value, salary_per_match,
            prevent_auto_promotion,
            created_at, updated_at
          FROM player_seasons 
          WHERE season_id = ${seasonId}
          ORDER BY points DESC
        `;
      } else {
        // Season 18+ or Historical season: Query realplayerstats table
        stats = await sql`
          SELECT 
            id, player_id, player_name, season_id, tournament_id,
            team, team_id, category,
            matches_played, goals_scored, goals_conceded, assists, wins, draws, losses,
            clean_sheets, motm_awards, points,
            used_smart_assist,
            NULL as base_points,
            NULL as contract_id, NULL as contract_start_season, NULL as contract_end_season,
            NULL as is_auto_registered, NULL as registration_type,
            NULL as auction_value, NULL as salary_per_match,
            NULL as prevent_auto_promotion,
            created_at, updated_at
          FROM realplayerstats 
          WHERE season_id = ${seasonId}
          ORDER BY points DESC
        `;
      }

      if (category) {
        const catUpper = category.trim().toUpperCase();
        stats = (stats || []).filter(
          (p: any) => String(p.category || '').trim().toUpperCase() === catUpper
        );
      }
      stats = sortPlayerStats(stats || [], sortBy).slice(0, limit);
    }
    else {
      return NextResponse.json(
        { success: false, error: 'Either playerId or tournamentId is required' },
        { status: 400 }
      );
    }
    
    return NextResponse.json({
      success: true,
      data: stats,
      count: stats.length
    });
    
  } catch (error: any) {
    console.error('Error fetching player stats:', error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const sql = getTournamentDb();
    const body = await request.json();
    
    const {
      player_id,
      season_id,
      tournament_id,
      player_name,
      team,
      team_id,
      category,
      matches_played = 0,
      goals_scored = 0,
      assists = 0,
      wins = 0,
      draws = 0,
      losses = 0,
      clean_sheets = 0,
      motm_awards = 0,
      points = 0,
      
    } = body;
    
    if (!player_id || !tournament_id || !player_name) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields: player_id, tournament_id, player_name' },
        { status: 400 }
      );
    }
    
    const statsId = `${player_id}_${tournament_id}`;
    
    const result = await sql`
      INSERT INTO realplayerstats (
        id, player_id, season_id, tournament_id, player_name, team, team_id, category,
        matches_played, goals_scored, assists, wins, draws, losses,
        clean_sheets, motm_awards, points
      )
      VALUES (
        ${statsId}, ${player_id}, ${season_id}, ${tournament_id}, ${player_name}, ${team}, ${team_id}, ${category},
        ${matches_played}, ${goals_scored}, ${assists}, ${wins}, ${draws}, ${losses},
        ${clean_sheets}, ${motm_awards}, ${points}, ${star_rating}
      )
      ON CONFLICT (player_id, tournament_id) DO UPDATE
      SET matches_played = EXCLUDED.matches_played,
          goals_scored = EXCLUDED.goals_scored,
          assists = EXCLUDED.assists,
          wins = EXCLUDED.wins,
          draws = EXCLUDED.draws,
          losses = EXCLUDED.losses,
          clean_sheets = EXCLUDED.clean_sheets,
          motm_awards = EXCLUDED.motm_awards,
          points = EXCLUDED.points,
          
          team = EXCLUDED.team,
          team_id = EXCLUDED.team_id,
          category = EXCLUDED.category,
          updated_at = NOW()
      RETURNING *
    `;
    
    return NextResponse.json({
      success: true,
      data: result[0]
    });
    
  } catch (error: any) {
    console.error('Error updating player stats:', error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
