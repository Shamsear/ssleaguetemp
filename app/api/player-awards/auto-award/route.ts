import { NextRequest, NextResponse } from 'next/server';
import { getTournamentDb } from '@/lib/neon/tournament-config';
import { sendNotificationToSeason } from '@/lib/notifications/send-notification';
import { computeTournamentAwardCandidates } from '@/lib/tournament/award-candidates';

// POST - Auto-award or batch award player awards based on tournament statistics
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { season_id, tournament_id, award_types, awards: customAwards } = body;

    if (!season_id) {
      return NextResponse.json(
        { success: false, error: 'season_id is required' },
        { status: 400 }
      );
    }

    // If custom edited awards are passed directly from preview
    if (customAwards && Array.isArray(customAwards) && customAwards.length > 0) {
      return await saveCustomAwards(season_id, tournament_id, customAwards);
    }

    // If tournament_id and award_types provided, use tournament-specific logic
    if (tournament_id && award_types && Array.isArray(award_types)) {
      return await awardTournamentSpecificAwards(season_id, tournament_id, award_types);
    }

    // Otherwise, fall back to season-wide logic
    const { autoAwardPlayerAwards } = await import('@/lib/award-player-awards');
    const result = await autoAwardPlayerAwards(season_id);

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      awardsGiven: result.awardsGiven,
      awards: result.awards,
      message: `Successfully awarded ${result.awardsGiven} player awards`
    });
  } catch (error: any) {
    console.error('Error auto-awarding player awards:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to auto-award player awards' },
      { status: 500 }
    );
  }
}

// Save custom / edited awards directly
async function saveCustomAwards(
  seasonId: string,
  tournamentId: string | undefined,
  customAwards: any[]
) {
  try {
    const sql = getTournamentDb();
    const awards: any[] = [];
    let awardsGiven = 0;

    console.log(`🏆 Saving ${customAwards.length} custom / previewed awards for season ${seasonId}...`);

    for (const item of customAwards) {
      if (!item.player_id || !item.player_name || !item.award_type) continue;

      const awardCategory = item.award_category || (item.player_category ? 'category' : 'individual');
      const awardPosition = item.award_position || 'Winner';
      const playerCategory = item.player_category || null;
      const notes = item.notes || `Awarded by committee for ${item.award_type}`;
      const statsJson = JSON.stringify(item.stats || item.performance_stats || {});

      const result = await sql`
        INSERT INTO player_awards (
          player_id, player_name, season_id, tournament_id,
          award_category, award_type, award_position,
          player_category, awarded_by, notes,
          performance_stats
        )
        VALUES (
          ${item.player_id}, ${item.player_name}, ${seasonId}, ${tournamentId || null},
          ${awardCategory}, ${item.award_type}, ${awardPosition},
          ${playerCategory}, 'committee', ${notes},
          ${statsJson}
        )
        ON CONFLICT (player_id, season_id, tournament_id, award_category, award_type, award_position)
        DO UPDATE SET
          player_name = EXCLUDED.player_name,
          player_category = EXCLUDED.player_category,
          notes = EXCLUDED.notes,
          performance_stats = EXCLUDED.performance_stats,
          updated_at = NOW()
        RETURNING *
      `;

      if (result.length > 0) {
        awardsGiven++;
        awards.push({ award_type: item.award_type, player_name: item.player_name });

        // Update awards count in player_season
        try {
          await sql`
            UPDATE player_season
            SET awards_count = COALESCE(awards_count, 0) + 1, updated_at = NOW()
            WHERE player_id = ${item.player_id} AND season_id = ${seasonId}
          `;
        } catch (e) {
          // ignore if table doesn't have row
        }
      }
    }

    // Send notification
    if (awardsGiven > 0) {
      try {
        await sendNotificationToSeason(
          {
            title: '🎖️ Season Awards Announced!',
            body: `${awardsGiven} player awards have been finalized and awarded!`,
            url: `/awards`,
            icon: '/logo.png',
            data: {
              type: 'tournament_awards_auto',
              season_id: seasonId,
              tournament_id: tournamentId || '',
              awards_count: awardsGiven.toString(),
            }
          },
          seasonId
        );
      } catch (notifError) {
        console.error('Failed to send awards notification:', notifError);
      }
    }

    return NextResponse.json({
      success: true,
      awardsGiven,
      awards,
      message: `Successfully awarded ${awardsGiven} player awards`
    });
  } catch (error: any) {
    console.error('❌ Error saving custom player awards:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to save awards' },
      { status: 500 }
    );
  }
}

// Tournament-specific automated award logic
async function awardTournamentSpecificAwards(
  seasonId: string,
  tournamentId: string,
  awardTypes: string[]
) {
  try {
    const sql = getTournamentDb();
    const awards: any[] = [];
    let awardsGiven = 0;

    console.log(`🏆 Awarding player awards for tournament ${tournamentId}...`);

    const candidates = await computeTournamentAwardCandidates({
      sql,
      seasonId,
      tournamentId,
      awardTypes,
    });

    for (const candidate of candidates) {
      const result = await sql`
        INSERT INTO player_awards (
          player_id, player_name, season_id, tournament_id,
          award_category, award_type, award_position,
          player_category, awarded_by, notes,
          performance_stats
        )
        VALUES (
          ${candidate.player_id}, ${candidate.player_name}, ${seasonId}, ${tournamentId},
          ${candidate.award_category}, ${candidate.award_type}, ${candidate.award_position},
          ${candidate.player_category}, 'system', ${candidate.notes},
          ${JSON.stringify(candidate.stats)}
        )
        ON CONFLICT (player_id, season_id, tournament_id, award_category, award_type, award_position)
        DO UPDATE SET
          player_name = EXCLUDED.player_name,
          player_category = EXCLUDED.player_category,
          performance_stats = EXCLUDED.performance_stats,
          updated_at = NOW()
        RETURNING *
      `;

      if (result.length > 0) {
        awardsGiven++;
        awards.push({ award_type: candidate.award_type, player_name: candidate.player_name });
        console.log(`    ✅ Winner: ${candidate.player_name} (${candidate.award_type})`);
      }
    }

    console.log(`\n🏆 Tournament awards complete: ${awardsGiven} awards given`);

    // Send notification
    if (awardsGiven > 0) {
      try {
        await sendNotificationToSeason(
          {
            title: '🎖️ Tournament Awards Announced!',
            body: `${awardsGiven} player awards have been awarded for the tournament!`,
            url: `/awards`,
            icon: '/logo.png',
            data: {
              type: 'tournament_awards_auto',
              season_id: seasonId,
              tournament_id: tournamentId,
              awards_count: awardsGiven.toString(),
            }
          },
          seasonId
        );
      } catch (notifError) {
        console.error('Failed to send auto-awards notification:', notifError);
      }
    }

    return NextResponse.json({
      success: true,
      awardsGiven,
      awards,
      message: `Successfully awarded ${awardsGiven} player awards`
    });
  } catch (error: any) {
    console.error('❌ Error awarding tournament player awards:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to award player awards' },
      { status: 500 }
    );
  }
}
