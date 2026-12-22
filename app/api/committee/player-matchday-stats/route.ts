import { NextRequest, NextResponse } from 'next/server';
import { getTournamentDb } from '@/lib/neon/tournament-config';
import { fetchPlayerMatchdayStats } from '@/lib/neon/player-matchday-stats';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const player_id = searchParams.get('player_id');
    const season_id = searchParams.get('season_id') || 'SSPSLS16';
    const tournament_id = searchParams.get('tournament_id');

    if (!player_id) {
      return NextResponse.json(
        { error: 'player_id is required' },
        { status: 400 }
      );
    }

    const sql = getTournamentDb();
    const result = await fetchPlayerMatchdayStats({
      sql,
      playerId: player_id,
      seasonId: season_id,
      tournamentId: tournament_id,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Error fetching player matchday stats:', error);
    return NextResponse.json(
      { error: 'Failed to fetch player matchday stats' },
      { status: 500 }
    );
  }
}
