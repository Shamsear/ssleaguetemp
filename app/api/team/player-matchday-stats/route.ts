import { NextRequest, NextResponse } from 'next/server';
import { getTournamentDb } from '@/lib/neon/tournament-config';
import { fetchPlayerMatchdayStats } from '@/lib/neon/player-matchday-stats';

/**
 * GET /api/team/player-matchday-stats
 * Get matchday-by-matchday breakdown for a specific player with round range filtering
 * Matches the pattern from committee/player-matchday-stats
 */
export async function GET(request: NextRequest) {
    try {
        // Verify authentication
        const { verifyAuth } = await import('@/lib/auth-helper');
        const auth = await verifyAuth(['team'], request);

        if (!auth.authenticated) {
            return NextResponse.json(
                { error: auth.error || 'Unauthorized' },
                { status: 401 }
            );
        }

        const { searchParams } = new URL(request.url);
        const playerId = searchParams.get('player_id');
        const seasonId = searchParams.get('season_id');
        const tournamentId = searchParams.get('tournament_id');
        const rawFrom = searchParams.get('from_round');
        const rawTo = searchParams.get('to_round');
        const parsedFrom = rawFrom !== null ? parseInt(rawFrom, 10) : 1;
        const parsedTo = rawTo !== null ? parseInt(rawTo, 10) : 999;
        const fromRound = Number.isNaN(parsedFrom) ? 1 : parsedFrom;
        const toRound = Number.isNaN(parsedTo) ? 999 : parsedTo;

        if (!playerId || !seasonId) {
            return NextResponse.json(
                { error: 'player_id and season_id are required' },
                { status: 400 }
            );
        }

        const sql = getTournamentDb();
        const result = await fetchPlayerMatchdayStats({
            sql,
            playerId,
            seasonId,
            tournamentId,
            fromRound,
            toRound,
        });

        return NextResponse.json(result);
    } catch (error: any) {
        console.error('Error fetching player matchday stats:', error);
        return NextResponse.json(
            { error: error.message || 'Failed to fetch matchday stats' },
            { status: 500 }
        );
    }
}
