import { NextRequest, NextResponse } from 'next/server';
import { getTournamentDb } from '@/lib/neon/tournament-config';
import {
  calculateTripleThreatFixture,
  normalizeResultGoals,
  resolveTripleThreatMode,
} from '@/lib/tournament/triple-threat-engine';

/**
 * PUT /api/fixtures/[fixtureId]/draft-results
 * Save fixture results as draft (no calculations, no status changes)
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ fixtureId: string }> }
) {
  try {
    const sql = getTournamentDb();
    const { fixtureId } = await params;
    const body = await request.json();
    const { results, entered_by, motm_player_id, motm_player_name, home_penalty_goals, away_penalty_goals } = body;

    // Validate
    if (!results || !Array.isArray(results) || results.length === 0) {
      return NextResponse.json(
        { error: 'Invalid results data' },
        { status: 400 }
      );
    }

    console.log(`💾 Saving draft results for fixture ${fixtureId}`);

    // Normalize & update match results in matchups (summing per-player Co-op goals when provided)
    const normalizedResults = results.map((result: any) => ({
      ...result,
      ...normalizeResultGoals(result),
    }));

    for (const result of normalizedResults) {
      await sql`
        UPDATE matchups
        SET 
          home_goals = ${result.home_goals},
          away_goals = ${result.away_goals},
          home_player_goals = ${result.home_player_goals},
          away_player_goals = ${result.away_player_goals},
          home_extra_goals = COALESCE(${result.home_extra_goals ?? null}, home_extra_goals, 0),
          away_extra_goals = COALESCE(${result.away_extra_goals ?? null}, away_extra_goals, 0),
          home_sub_penalty = COALESCE(${result.home_sub_penalty !== undefined ? Math.max(0, Number(result.home_sub_penalty) || 0) : null}, home_sub_penalty, 0),
          away_sub_penalty = COALESCE(${result.away_sub_penalty !== undefined ? Math.max(0, Number(result.away_sub_penalty) || 0) : null}, away_sub_penalty, 0),
          result_entered_by = ${entered_by},
          result_entered_at = NOW(),
          updated_at = NOW()
        WHERE fixture_id = ${fixtureId}
        AND position = ${result.position}
      `;
    }

    // Calculate total scores for display purposes (but don't update fixture status)
    const fixtureMeta = await sql`
      SELECT f.tournament_id, t.tournament_type, ts.matchday_format
      FROM fixtures f
      LEFT JOIN tournaments t ON f.tournament_id = t.id
      LEFT JOIN tournament_settings ts ON t.id = ts.tournament_id
      WHERE f.id = ${fixtureId}
      LIMIT 1
    `;
    const isTripleThreat =
      fixtureMeta.length > 0 &&
      (fixtureMeta[0].tournament_type === 'triple_threat' ||
        fixtureMeta[0].matchday_format === 'triple_threat' ||
        String(fixtureMeta[0].tournament_id || '').toLowerCase().includes('triple_threat'));

    let totalHomeScore = 0;
    let totalAwayScore = 0;

    const dbMatchups = await sql`
      SELECT
        position,
        match_mode,
        COALESCE(home_extra_goals, 0) as home_extra_goals,
        COALESCE(away_extra_goals, 0) as away_extra_goals,
        COALESCE(home_sub_penalty, 0) as home_sub_penalty,
        COALESCE(away_sub_penalty, 0) as away_sub_penalty
      FROM matchups
      WHERE fixture_id = ${fixtureId}
    `;
    const metaByPos = new Map<number, any>();
    dbMatchups.forEach((m: any) => {
      metaByPos.set(m.position, m);
    });

    if (isTripleThreat) {
      const ttResult = calculateTripleThreatFixture(
        normalizedResults.map((r: any) => {
          const dbRow = metaByPos.get(r.position);
          return {
            position: r.position,
            mode: resolveTripleThreatMode({
              mode: r.match_mode || dbRow?.match_mode,
              position: r.position,
            }),
            home_goals: r.home_goals ?? 0,
            away_goals: r.away_goals ?? 0,
            home_extra_goals: r.home_extra_goals ?? Number(dbRow?.home_extra_goals || 0),
            away_extra_goals: r.away_extra_goals ?? Number(dbRow?.away_extra_goals || 0),
            home_sub_penalty: r.home_sub_penalty ?? Number(dbRow?.home_sub_penalty || 0),
            away_sub_penalty: r.away_sub_penalty ?? Number(dbRow?.away_sub_penalty || 0),
          };
        })
      );
      totalHomeScore = ttResult.home_total_points;
      totalAwayScore = ttResult.away_total_points;
    } else {
      for (const result of normalizedResults) {
        const dbRow = metaByPos.get(result.position);
        const hExtra = result.home_extra_goals ?? Number(dbRow?.home_extra_goals || 0);
        const aExtra = result.away_extra_goals ?? Number(dbRow?.away_extra_goals || 0);
        const hSub = Number(dbRow?.home_sub_penalty || 0);
        const aSub = Number(dbRow?.away_sub_penalty || 0);
        totalHomeScore += result.home_goals + hExtra + aSub;
        totalAwayScore += result.away_goals + aExtra + hSub;
      }
    }

    // Update fixture with draft results and MOTM (but keep status as is, don't mark as completed)
    await sql`
      UPDATE fixtures
      SET 
        home_score = ${totalHomeScore},
        away_score = ${totalAwayScore},
        motm_player_id = ${motm_player_id || null},
        motm_player_name = ${motm_player_name || null},
        home_penalty_goals = ${home_penalty_goals || 0},
        away_penalty_goals = ${away_penalty_goals || 0},
        updated_at = NOW()
      WHERE id = ${fixtureId}
    `;

    console.log(`✅ Draft saved: ${totalHomeScore}-${totalAwayScore}`);

    return NextResponse.json({ 
      success: true, 
      message: 'Draft saved successfully',
      home_score: totalHomeScore,
      away_score: totalAwayScore,
      is_draft: true
    });
  } catch (error: any) {
    console.error('Error saving draft results:', error);
    return NextResponse.json(
      { error: 'Failed to save draft results' },
      { status: 500 }
    );
  }
}
