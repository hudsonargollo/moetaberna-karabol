/**
 * 3.4 Peer Voting — the crowd scores the performance, not a DSP pipeline.
 *
 * Why voting: a karaoke track carries no lead vocal, so there is no reference
 * melody to score a singer against. Pitch-detecting the backing mix returns the
 * chord root (the bass line), which means a singer hitting the correct melody
 * scores as wrong. Peer voting sidesteps that entirely and needs no track audio.
 */

/** Patrons vote 1-5. Small scale: fast to tap, hard to misread on a phone in a dark bar. */
export const VOTE_MIN = 1;
export const VOTE_MAX = 5;

/**
 * Each number is one emoji, so the ballot reads without translation and a drunk
 * table can tap the crown. Same five everywhere: phone, TV, panel.
 */
export const VOTE_OPTIONS: { value: number; emoji: string; label: string }[] = [
  { value: 1, emoji: '💔', label: 'SIN ONDA' },
  { value: 2, emoji: '🥱', label: 'AHÍ NOMÁS' },
  { value: 3, emoji: '😎', label: 'BIEN' },
  { value: 4, emoji: '🔥', label: 'BRUTAL' },
  { value: 5, emoji: '👑', label: 'LEYENDA' },
];

/**
 * The ballot opens when the song ends and stays open this long. It is also the
 * length of the between-songs interlude, so the room has a real window to decide
 * instead of the next singer being pulled onto the stage mid-tap.
 */
export const VOTING_GRACE_SECONDS = 60;

/**
 * A performance needs this many independent voters before it can earn a reward.
 * Without it, one friend tapping 5 stars mints a GOLD discount. Performances
 * below the floor still get a recorded score — they just don't issue a reward.
 */
export const MIN_VOTERS_FOR_REWARD = 3;

export interface VoteTally {
  /** 0-100, comparable to the venue's existing reward thresholds. */
  value: number;
  voteCount: number;
  /** Raw mean on the 1-5 scale, for display ("4.2 ★"). */
  averageVote: number | null;
  /** How many votes landed on each star value, index 0 = 1 star. */
  distribution: number[];
  rewardEligible: boolean;
}

export const EMPTY_TALLY: VoteTally = {
  value: 0,
  voteCount: 0,
  averageVote: null,
  distribution: [0, 0, 0, 0, 0],
  rewardEligible: false,
};

/**
 * Maps the 1-5 mean onto the 0-100 scale the venue's reward tiers already use,
 * so `resolveRewardTier` and the leaderboard keep working unchanged.
 * With the default thresholds that means roughly: 3.4★ -> BRONZE, 4.0★ -> SILVER,
 * 4.6★ -> GOLD. Gold stays genuinely hard, which is the point of a tier.
 */
export function votesToScore(averageVote: number): number {
  const normalized = (averageVote - VOTE_MIN) / (VOTE_MAX - VOTE_MIN);
  return Math.round(Math.min(1, Math.max(0, normalized)) * 100);
}

export function tallyVotes(values: number[]): VoteTally {
  if (values.length === 0) return EMPTY_TALLY;

  const distribution = [0, 0, 0, 0, 0];
  let sum = 0;
  for (const v of values) {
    const clamped = Math.min(VOTE_MAX, Math.max(VOTE_MIN, Math.round(v)));
    distribution[clamped - VOTE_MIN] += 1;
    sum += clamped;
  }

  const averageVote = sum / values.length;
  return {
    value: votesToScore(averageVote),
    voteCount: values.length,
    averageVote: Math.round(averageVote * 10) / 10,
    distribution,
    rewardEligible: values.length >= MIN_VOTERS_FOR_REWARD,
  };
}

/**
 * Two friends handing out 5★ cannot outrank a full bar at 4★, so a score only
 * counts in full once the room actually showed up for it.
 */
export function turnoutWeight(voteCount: number): number {
  return Math.min(1, voteCount / MIN_VOTERS_FOR_REWARD);
}

/**
 * The ranking is meant to cover a variety of songs: a singer's first distinct
 * track of the night counts in full and every new one after it counts a little
 * less, floored so loyal regulars are never erased rather than merely
 * out-variety'd.
 */
export function varietyFactor(distinctSongsBefore: number): number {
  const ladder = [1, 0.9, 0.8, 0.7];
  return ladder[Math.min(Math.max(0, Math.floor(distinctSongsBefore)), ladder.length - 1)];
}

/** What a finished performance adds to its singer's ranking. */
export function songPoints(score: number, voteCount: number, distinctSongsBefore: number): number {
  return Math.round(score * turnoutWeight(voteCount) * varietyFactor(distinctSongsBefore));
}

/** How long an invite to a duet or battle waits for an answer. */
export const INVITE_SECONDS = 180;

/** A battle ballot picks a singer instead of an emoji: 1 is who asked for the song, 2 the rival. */
export const BATTLE_LEAD = 1;
export const BATTLE_RIVAL = 2;

/** Only a song with a second singer on it is a real battle; a bare label still votes with emojis. */
export const isBattle = (entry: { mode: string; partnerId?: string | null }) => entry.mode === 'BATTLE' && !!entry.partnerId;

/** What the screens call the act: "Ana y Beto", "Ana vs Beto" or just "Ana". */
export function stageName(lead: string, partner: string | null | undefined, mode: string): string {
  if (!partner) return lead;
  return `${lead} ${mode === 'BATTLE' ? 'vs' : 'y'} ${partner}`;
}
