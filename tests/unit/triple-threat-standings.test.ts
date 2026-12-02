import { describe, expect, it } from 'vitest';
import { resolveFixtureStandingsOutcome } from '@/lib/tournament/triple-threat-engine';

describe('triple threat standings outcome scoring', () => {
  it('awards 3/1/0 standings points while keeping tie points for PF/PA/PD in Triple Threat', () => {
    const cleanSweepWin = resolveFixtureStandingsOutcome({
      home_score: 10,
      away_score: 0,
      home_points_earned: 10,
      away_points_earned: 0,
      isTripleThreat: true,
    });

    expect(cleanSweepWin).toEqual({
      homeFor: 10,
      awayFor: 0,
      homePoints: 3,
      awayPoints: 0,
      homeWon: true,
      awayWon: false,
      draw: false,
    });

    const competitiveLoss = resolveFixtureStandingsOutcome({
      home_score: 3,
      away_score: 6,
      home_points_earned: 3,
      away_points_earned: 6,
      isTripleThreat: true,
    });

    expect(competitiveLoss).toEqual({
      homeFor: 3,
      awayFor: 6,
      homePoints: 0,
      awayPoints: 3,
      homeWon: false,
      awayWon: true,
      draw: false,
    });
  });

  it('awards 1 standings point each for a Triple Threat draw regardless of tie points (4-4)', () => {
    const res = resolveFixtureStandingsOutcome({
      home_score: 4,
      away_score: 4,
      home_points_earned: 4,
      away_points_earned: 4,
      isTripleThreat: true,
    });

    expect(res).toEqual({
      homeFor: 4,
      awayFor: 4,
      homePoints: 1,
      awayPoints: 1,
      homeWon: false,
      awayWon: false,
      draw: true,
    });
  });

  it('falls back to home_score/away_score when home_points_earned is missing and ignores it for standard tournaments', () => {
    const ttFallback = resolveFixtureStandingsOutcome({
      home_score: 7,
      away_score: 1,
      home_points_earned: null,
      away_points_earned: null,
      isTripleThreat: true,
    });

    expect(ttFallback.homeFor).toBe(7);
    expect(ttFallback.awayFor).toBe(1);
    expect(ttFallback.homePoints).toBe(3);
    expect(ttFallback.awayPoints).toBe(0);

    const standardMatch = resolveFixtureStandingsOutcome({
      home_score: 2,
      away_score: 1,
      home_points_earned: 9,
      away_points_earned: 1,
      isTripleThreat: false,
    });

    expect(standardMatch).toEqual({
      homeFor: 2,
      awayFor: 1,
      homePoints: 3,
      awayPoints: 0,
      homeWon: true,
      awayWon: false,
      draw: false,
    });
  });

  it('coerces string scores and respects custom tournament point values', () => {
    const res = resolveFixtureStandingsOutcome({
      home_score: '5',
      away_score: '2',
      isTripleThreat: true,
      pointsPerWin: 2,
      pointsPerDraw: 1,
      pointsPerLoss: 0,
    });

    expect(res).toEqual({
      homeFor: 5,
      awayFor: 2,
      homePoints: 2,
      awayPoints: 0,
      homeWon: true,
      awayWon: false,
      draw: false,
    });
  });
});
