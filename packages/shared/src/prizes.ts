/** Venue prizes: "a free beer at 10 songs". Prize points are separate from the ranking. */
export type PrizeGoal = 'SONGS' | 'POINTS';

export const DEFAULT_PRIZE = { name: 'Cerveza gratis', goalType: 'SONGS' as PrizeGoal, goalValue: 10, nightlyLimit: 1 };

export interface PrizeActivity {
  songs: number;
  votes: number;
}

/** How far some activity gets towards a goal, in the goal's own unit. */
export function prizeTotal(goal: PrizeGoal, activity: PrizeActivity, perSong: number, perVote: number): number {
  return goal === 'SONGS' ? activity.songs : activity.songs * perSong + activity.votes * perVote;
}

export interface PrizeProgress {
  ruleId: string;
  name: string;
  goalType: PrizeGoal;
  goalValue: number;
  /** Towards the next one, never above goalValue. */
  current: number;
  nightlyLimit: number;
  /** Already earned as many as tonight allows. */
  doneTonight: boolean;
  /** Staff deleted a claim tonight: the songs are back, no new one until tomorrow. */
  heldTonight?: boolean;
}

export function prizeProgressText(p: Pick<PrizeProgress, 'current' | 'goalValue' | 'goalType'>): string {
  return `${p.current} de ${p.goalValue} ${p.goalType === 'SONGS' ? (p.goalValue === 1 ? 'canción' : 'canciones') : 'puntos'}`;
}
