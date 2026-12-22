import { NextRequest, NextResponse } from 'next/server';
import { getTournamentDb } from '@/lib/neon/tournament-config';
import { computeTournamentAwardCandidates } from '@/lib/tournament/award-candidates';

// POST - Preview player awards based on tournament statistics
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { season_id, tournament_id, award_types } = body;

    if (!season_id || !tournament_id || !award_types || !Array.isArray(award_types)) {
      return NextResponse.json(
        { success: false, error: 'season_id, tournament_id, and award_types array are required' },
        { status: 400 }
      );
    }

    const sql = getTournamentDb();
    console.log(`🔍 Previewing player awards for tournament ${tournament_id}...`);

    const preview = await computeTournamentAwardCandidates({
      sql,
      seasonId: season_id,
      tournamentId: tournament_id,
      awardTypes: award_types,
    });

    console.log(`\n🔍 Preview complete: ${preview.length} awards`);

    return NextResponse.json({
      success: true,
      preview
    });
  } catch (error: any) {
    console.error('❌ Error previewing player awards:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to preview player awards' },
      { status: 500 }
    );
  }
}
