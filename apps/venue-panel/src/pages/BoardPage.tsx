import { useEffect, useRef, useState, type RefObject } from 'react';
import { AnimatePresence } from 'motion/react';
import { cleanSongTitle, singerInitials } from '@karaokebo/shared';
import wordmarkHero from '../assets/wordmark.webp';
import elianaPose from '../assets/crew/eliana-02.webp';
import elpirataPose from '../assets/crew/elpirata-04.webp';

import { AutoScrollRows } from '../components/AutoScrollRows';
import { BreakPlayer } from '../components/BreakPlayer';
import { NightCode } from '../components/NightCode';
import { BreakScreen, type ScreenSliderItem } from '../components/BreakScreen';
import { OffAirBanner } from '../components/OffAirBanner';
import { PromoSpot } from '../components/PromoSpot';
import { QueueCard } from '../components/QueueCard';
import { StageBar } from '../components/StageBar';
import { pickDuo, ROOM_BACKDROP } from '../lib/duo';
import { API_URL } from '../lib/config';
import { useNightCode } from '../lib/useNightCode';

const POLL_MS = 4000;
// The title card holds this long before a song so the room reads the name and
// the song before the stage moves.
const CARD_SECONDS = 10;
// How early the board cuts a song before its natural end: YouTube's
// suggested-videos wall and the creator's end screen only exist in that final
// moment, so cutting keeps them off the TV entirely.
const END_GUARD_SECONDS = 1.2;
// The "A punto" card calls the next singer only as the current song runs out.
const NEXT_UP_SECONDS = 20;
const YT_ORIGIN = 'https://www.youtube.com';

interface BoardEntry {
  id: string;
  tableId: string;
  tableLabel?: string;
  singerName?: string;
  singerAvatar?: string | null;
  title: string;
  youtubeVideoId: string;
  status: 'PENDING' | 'PLAYING' | 'COMPLETED' | 'SKIPPED';
  mode: 'SOLO' | 'DUO' | 'BATTLE';
  position: number;
  eta?: string;
}

interface BoardVoting {
  queueEntryId: string;
  title: string;
  tableId: string;
  tableLabel?: string;
  singerName?: string;
  singerAvatar?: string | null;
  closesAt: string | null;
  tally: { value: number; voteCount: number; averageVote: number | null; distribution: number[] };
  /** A battle's two singers: vote 1 is the first, vote 2 the second. */
  sides?: string[];
}

interface BoardData {
  /** Karaoke night, or the concert billboard. */
  mode?: 'karaoke' | 'billboard';
  venueName: string;
  venueSlug?: string;
  logoUrl: string | null;
  entries: BoardEntry[];
  voting: BoardVoting | null;
  qrImageDataUrl?: string;
  joinUrl?: string;
  boardToken?: string;
}

interface InterludeTrack {
  youtubeVideoId: string;
  title: string;
  label: string;
  /** Set when the track comes from the staff's lineup (the Música tab). */
  trackId?: string;
  /** Seconds in: where the previous break left this track. */
  startAt?: number;
}

// The singer's own face. A patron who never added a photo stays a pair of
// initials in the same disc — the bar's hosts are not stand-ins for a person.
function SingerFace({ name, avatar, size = 44 }: { name?: string; avatar?: string | null; size?: number }) {
  // Sizes are given in 16px units and written in rem, so faces grow with the TV.
  const style = { width: `${size / 16}rem`, height: `${size / 16}rem`, fontSize: `${Math.max(16, size * 0.36) / 16}rem` };
  return avatar ? (
    <img src={avatar} alt="" className="board-face" style={style} />
  ) : (
    <span className="board-face board-face--empty" style={style}>
      {singerInitials(name)}
    </span>
  );
}

// IFrame Player API error codes that mean "this video will not play here".
const YT_FATAL_ERRORS: Record<number, string> = {
  2: 'ID de video inválido',
  5: 'El reproductor no pudo cargar el video',
  100: 'El video ya no existe',
  101: 'El dueño no permite reproducirlo fuera de YouTube',
  150: 'El dueño no permite reproducirlo fuera de YouTube',
};

const VIDEO_STALL_MS = 12_000;
// How long the music may stand still beside the spot's video before the video
// gives way. Shorter than the wait before a player is reloaded.
const MUSIC_WAIT_MS = 7_000;
// A turn of the resting loop whose player never says it ended is moved on anyway.
const TURN_CAP_MS = 8 * 60_000;

function ytCommand(win: Window | null | undefined, func: string, args: unknown[] = []) {
  win?.postMessage(JSON.stringify({ event: 'command', func, args }), YT_ORIGIN);
}

function safeParse(raw: string) {
  try {
    return JSON.parse(raw) as { event?: string; info?: any };
  } catch {
    return null;
  }
}

/**
 * A player that never starts (the TV was busy, autoplay was lost) is told to
 * play, then reloaded once, then given up on. `id` is null while there is
 * nothing to watch; `attempt` changes when the player is mounted again.
 */
function useStartWatch(
  id: string | null,
  attempt: number,
  frame: RefObject<HTMLIFrameElement | null>,
  played: WeakSet<object>,
  reload: () => void,
  giveUp: () => void,
) {
  const reloaded = useRef<string | null>(null);
  const actions = useRef({ reload, giveUp });
  actions.current = { reload, giveUp };

  useEffect(() => {
    if (!id) return;
    let seconds = 0;
    const timer = setInterval(() => {
      const win = frame.current?.contentWindow;
      if (win && played.has(win)) return clearInterval(timer);
      seconds += 1;
      if (seconds === 4 || seconds === 8) ytCommand(win, 'playVideo');
      if (seconds < 15) return;
      clearInterval(timer);
      if (reloaded.current === id) return actions.current.giveUp();
      reloaded.current = id;
      actions.current.reload();
    }, 1000);
    return () => clearInterval(timer);
  }, [id, attempt]);
}

/** What the cards call the seat a song came from — never the raw table id. */
function seatOf(e: { tableLabel?: string }): string {
  return e.tableLabel || 'Mesa';
}

export function BoardPage({ venueId: initialVenueId }: { venueId?: string }) {
  const queryParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const boardToken = queryParams.get('token');
  const [selectedVenue, setSelectedVenue] = useState<string>(() => {
    return (
      initialVenueId ||
      queryParams.get('venue') ||
      queryParams.get('slug') ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('moe_board_venue') : null) ||
      'moetaberna'
    );
  });
  const [availableVenues, setAvailableVenues] = useState<{ id: string; name: string; slug: string }[]>([]);
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  // The player announces itself once it is alive. If it never does (no network,
  // YouTube blocked), the stage says so instead of staying blank.
  const [videoAlive, setVideoAlive] = useState(false);
  const [videoStalled, setVideoStalled] = useState(false);
  const [videoAttempt, setVideoAttempt] = useState(0);
  // The player is there but the song never began, even after a reload.
  const [notStarted, setNotStarted] = useState(false);
  // Tonight's pair shot of the crew, stepped once per page load.
  const [duoPose] = useState(pickDuo);

  // Splash screen state (CARD_SECONDS on song change)
  const [splashSong, setSplashSong] = useState<BoardEntry | null>(null);
  const [showSplash, setShowSplash] = useState<boolean>(false);

  // The between-songs track, so the room is never silent while the ballot is open.
  // undefined = not asked yet this break; null = the bar has nothing queued.
  const [interlude, setInterlude] = useState<InterludeTrack | null | undefined>(undefined);
  // Bumped when the interlude finishes before the window closes, to replay it
  // instead of leaving YouTube's suggested-videos wall on the TV.
  const [interludeNonce, setInterludeNonce] = useState(0);

  // Admin messages that cycle on the voting screen (the panel's Pantallas tab).
  const [screenItems, setScreenItems] = useState<ScreenSliderItem[]>([]);
  const messageCursorRef = useRef(0);
  // Where the break's music video is, for the mini-player's progress bar.
  const [breakTime, setBreakTime] = useState({ current: 0, duration: 0 });
  // The tracks whose music stood still beside the spot's video. Forgotten on
  // reload.
  const [yielded, setYielded] = useState<string[]>([]);
  // ONCE items have been shown once this page load; the slider skips them after.
  const shownOnceRef = useRef<Set<string>>(new Set());

  // What the TV plays while La Lista is empty: the bar's own video items or the
  // curated fallback, resolved server-side so no id can go stale.
  const [idleVideos, setIdleVideos] = useState<Array<{ youtubeVideoId?: string; fileUrl?: string; title: string }>>([]);
  const [idleIndex, setIdleIndex] = useState(0);
  // With nobody singing, the TV takes turns: a music video on the big screen,
  // then a song in the mini-player while the invitation spot has the screen.
  const [turn, setTurn] = useState<'clip' | 'invite'>('clip');
  // The player listener is mounted once, so it reads the current turn from here.
  const restingRef = useRef(false);
  const invitingRef = useRef(false);

  // The api hands a board-scoped token with the public payload so the screen can
  // advance its own queue; a ?token= in the URL still wins when staff open it.
  const [issuedToken, setIssuedToken] = useState<string | null>(null);

  // Video playback timing & state
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);

  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  // The player-event listener is mounted once, so the token its callbacks need is
  // read through a ref rather than captured from the render that created them.
  const advanceTokenRef = useRef<string | null>(boardToken);
  advanceTokenRef.current = boardToken || issuedToken;
  const playerRef = useRef<HTMLIFrameElement | null>(null);
  const interludePlayerRef = useRef<HTMLIFrameElement | null>(null);
  const idlePlayerRef = useRef<HTMLIFrameElement | null>(null);
  const interludeRef = useRef<InterludeTrack | null | undefined>(undefined);
  interludeRef.current = interlude;
  // The last lineup position sent to the bar, and the track already reported as
  // over. The sequence drops poll answers that predate a track change.
  const reportedRef = useRef<{ trackId: string; at: number }>({ trackId: '', at: 0 });
  const endedTrackRef = useRef('');
  const interludeSeqRef = useRef(0);
  const nowPlayingRef = useRef<BoardEntry | null>(null);
  const lastPlayedSongIdRef = useRef<string | null>(null);
  const isAdvancingRef = useRef<boolean>(false);
  // The song has ended (or been cut just before its end): gate board-advance so
  // YouTube's ENDED + the early cut can't both fire it for the same song.
  const songEndedRef = useRef<boolean>(false);
  // Players that have reached "playing" at least once.
  const [played] = useState(() => new WeakSet<object>());

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/venues/public`)
      .then((res) => (res.ok ? res.json() : []))
      .then((venues) => {
        if (cancelled) return;
        if (Array.isArray(venues) && venues.length > 0) {
          setAvailableVenues(venues);
          const currentValid = venues.some((v) => v.id === selectedVenue || v.slug === selectedVenue);
          if (!selectedVenue || !currentValid) {
            const defaultV = venues.find((v) => v.slug === 'moetaberna') || venues[0];
            setSelectedVenue(defaultV.slug || defaultV.id);
          }
        } else {
          // No venues returned — fall back to 'moetaberna' so the board always loads
          setSelectedVenue('moetaberna');
        }
      })
      .catch(() => {
        // CORS or network error — fall back to 'moetaberna' so the board always loads
        if (!cancelled) setSelectedVenue('moetaberna');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedVenue]);

  useEffect(() => {
    const venueToPoll = selectedVenue || 'moetaberna';
    try {
      localStorage.setItem('moe_board_venue', venueToPoll);
    } catch {}
    let cancelled = false;

    async function poll() {
      try {
        const res = await fetch(`${API_URL}/queue/${encodeURIComponent(venueToPoll)}/board`);
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as BoardData;
        if (!cancelled) {
          setData(json);
          setIssuedToken(json.boardToken ?? null);
          setError(null);
        }
      } catch {
        if (!cancelled) setError('No se pudo conectar con el bar.');
      }
    }

    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selectedVenue]);

  const nowPlaying = data?.entries.find((e) => e.status === 'PLAYING') ?? null;
  nowPlayingRef.current = nowPlaying;
  const upcoming = data?.entries.filter((e) => e.status === 'PENDING') ?? [];
  // The song the next singer will take the stage with. The side TV reads it out
  // while the current one is still playing, so a table can decide before their
  // song is already up.
  const nextUp = upcoming[0] ?? null;

  // The stage is dark between songs while a ballot is open, so this is the window
  // the interlude fills. Derived from the queue alone, never a local timer: a clock
  // here could advance the next singer while the server still holds the stage.
  // Not a karaoke night: concert posters and the playlist, unless staff put a
  // song on stage themselves.
  const billboard = data?.mode === 'billboard';
  const interludeMode = !billboard && !nowPlaying && upcoming.length > 0;

  // Between singers (a ballot is open, or songs are waiting), or billboard night.
  const breakMode = !nowPlaying && (billboard || interludeMode || Boolean(data?.voting));

  // Nobody on stage, nobody waiting, no ballot.
  const resting = Boolean(data) && !nowPlaying && !data?.voting && upcoming.length === 0;
  // With no video for the big screen the invitation keeps it.
  const inviting = resting && (turn === 'invite' || idleVideos.length === 0);
  restingRef.current = resting;
  invitingRef.current = inviting;
  const needsSong = inviting || (breakMode && !resting);

  // Asked again on every board poll, so a change from the Música tab reaches the
  // TV mid-break. The same track keeps the same object: the player is not reloaded.
  useEffect(() => {
    if (!needsSong || !selectedVenue) {
      setInterlude(undefined);
      endedTrackRef.current = '';
      return;
    }
    let cancelled = false;
    async function ask() {
      const seq = interludeSeqRef.current;
      try {
        const token = advanceTokenRef.current;
        const res = await fetch(`${API_URL}/queue/${encodeURIComponent(selectedVenue)}/interlude`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) {
          setInterlude((prev) => prev ?? null);
          return;
        }
        const track = res.status === 204 ? null : ((await res.json()) as InterludeTrack);
        if (cancelled || seq !== interludeSeqRef.current) return;
        setInterlude((prev) => {
          if (!prev || !track) return track;
          // A curated track (no trackId) is never swapped for another mid-break.
          return prev.trackId === track.trackId ? prev : track;
        });
      } catch {
        /* no interlude is worse than no music, and the ballot still reads */
      }
    }
    void ask();
    const timer = setInterval(ask, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [needsSong, selectedVenue]);

  /** Tells the bar how far into the lineup track the TV is. */
  const reportPosition = (seconds: number) => {
    const trackId = interludeRef.current?.trackId;
    if (!trackId || seconds < 1) return;
    const last = reportedRef.current;
    if (last.trackId === trackId && Math.abs(seconds - last.at) < 5) return;
    reportedRef.current = { trackId, at: seconds };
    postMusic('position', { trackId, seconds }).catch(() => {});
  };

  const postMusic = (action: 'position' | 'ended', body: object) => {
    const token = advanceTokenRef.current;
    return fetch(`${API_URL}/music/${encodeURIComponent(selectedVenue)}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  };

  /** The break track finished, or YouTube refused to play it. */
  const nextBreakTrack = async (failed: boolean) => {
    const track = interludeRef.current;
    if (!track) {
      // Borrowed from MOE TV: on to its next video.
      setIdleIndex((i) => i + 1);
      setInterludeNonce((n) => n + 1);
      return;
    }
    if (!track.trackId) {
      // Curated track: replay rather than leave YouTube's suggestions on the TV.
      if (!failed) setInterludeNonce((n) => n + 1);
      return;
    }
    if (endedTrackRef.current === track.trackId) return;
    endedTrackRef.current = track.trackId;
    interludeSeqRef.current += 1;
    try {
      const res = await postMusic('ended', { trackId: track.trackId });
      if (!res.ok) throw new Error(String(res.status));
      const next = res.status === 204 ? null : ((await res.json()) as InterludeTrack);
      interludeSeqRef.current += 1;
      // A one-track list that will not play is left alone instead of reloading
      // in a loop.
      if (failed && next?.trackId === track.trackId) return;
      endedTrackRef.current = '';
      setInterlude(next);
      setInterludeNonce((n) => n + 1);
    } catch {
      endedTrackRef.current = '';
    }
  };

  /** The big screen's video is over: the song and the invitation take their turn. */
  const endClip = () => {
    // A player can report its end twice; only the first one counts.
    if (invitingRef.current) return;
    invitingRef.current = true;
    setIdleIndex((i) => i + 1);
    setTurn('invite');
  };

  /** The mini-player's song is over, or would not play. */
  const endSong = (failed: boolean) => {
    if (restingRef.current) {
      if (!invitingRef.current) return;
      invitingRef.current = false;
      setTurn('clip');
    }
    void nextBreakTrack(failed);
  };

  // The bar's screens content: slider messages every 15s (staff may edit them
  // mid-window) and the idle rotation every minute (resolved + cached server-side).
  // The token refreshes on every 4s board poll, so it must not be an effect
  // dependency: each new JWT would re-arm both fetches and — because the
  // fallback order used to re-roll per call — restart the idle video mid-play.
  const hasToken = Boolean(boardToken || issuedToken);
  useEffect(() => {
    if (!selectedVenue || !hasToken) return;
    let cancelled = false;

    const authHeaders = (): Record<string, string> => {
      const token = advanceTokenRef.current;
      return token ? { Authorization: `Bearer ${token}` } : {};
    };
    const loadActive = () =>
      fetch(`${API_URL}/screen-items/${encodeURIComponent(selectedVenue)}/active`, { headers: authHeaders() })
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => {
          if (cancelled || !json || !Array.isArray(json.items)) return;
          setScreenItems(json.items.filter((i: ScreenSliderItem) => i.kind === 'TEXT' || i.kind === 'IMAGE' || i.kind === 'CONCERT'));
        })
        .catch(() => {});
    const loadIdle = () =>
      fetch(`${API_URL}/screen-items/${encodeURIComponent(selectedVenue)}/idle`, { headers: authHeaders() })
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => {
          if (cancelled || !json || !Array.isArray(json.videos)) return;
          setIdleVideos(json.videos);
        })
        .catch(() => {});

    loadActive();
    loadIdle();
    const activeTimer = setInterval(loadActive, 15000);
    const idleTimer = setInterval(loadIdle, 60000);
    return () => {
      cancelled = true;
      clearInterval(activeTimer);
      clearInterval(idleTimer);
    };
    // hasToken flips exactly once, when the first board poll lands.
  }, [selectedVenue, hasToken]);

  // The ballot card counts down on its own clock; a poll every 4s would leave the
  // last seconds frozen, which is exactly when the room is still tapping.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!data?.voting?.closesAt) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [data?.voting?.closesAt]);

  // Hold the title card on screen for CARD_SECONDS while the track stays paused, so
  // the singer hears their song from the first note rather than seconds into it.
  useEffect(() => {
    if (nowPlaying && nowPlaying.id !== lastPlayedSongIdRef.current) {
      lastPlayedSongIdRef.current = nowPlaying.id;
      songEndedRef.current = false;
      setSplashSong(nowPlaying);
      setShowSplash(true);
      setCurrentTime(0);
      setDuration(0);
      setPlaybackError(null);

      const splashTimer = setTimeout(() => {
        setShowSplash(false);
        ytCommand(playerRef.current?.contentWindow, 'playVideo');
      }, CARD_SECONDS * 1000);

      return () => clearTimeout(splashTimer);
    }
  }, [nowPlaying?.id]);

  // Ask the player where it is once a second while a song plays.
  useEffect(() => {
    if (!nowPlaying || showSplash) return;
    const interval = setInterval(() => {
      const win = playerRef.current?.contentWindow;
      ytCommand(win, 'getCurrentTime');
      ytCommand(win, 'getDuration');
    }, 1000);
    return () => clearInterval(interval);
  }, [nowPlaying?.id, showSplash]);

  // Seamless fallback & error handler: swaps to alternative version of the same song before advancing
  const handlePlaybackIssue = async (errorCode = 150) => {
    if (!nowPlayingRef.current || !selectedVenue || isAdvancingRef.current) return;

    setPlaybackError('Optimizando pista... Cargando versión alternativa...');

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const token = advanceTokenRef.current;
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${API_URL}/queue/${selectedVenue}/report-playback-error`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          queueEntryId: nowPlayingRef.current.id,
          youtubeVideoId: nowPlayingRef.current.youtubeVideoId,
          errorCode,
        }),
      });

      if (res.ok) {
        const result = (await res.json()) as { fallbackFound?: boolean; newYoutubeVideoId?: string };
        if (result.fallbackFound && result.newYoutubeVideoId) {
          const newVid = result.newYoutubeVideoId;
          setData((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              entries: prev.entries.map((e) =>
                e.id === nowPlayingRef.current?.id ? { ...e, youtubeVideoId: newVid } : e
              ),
            };
          });
          setCurrentTime(0);
          setDuration(0);
          setPlaybackError(null);
          return;
        }
      }
    } catch (err) {
      console.warn('Error requesting fallback song:', err);
    }

    // If no fallback was found, proceed to auto-advance to next song
    setPlaybackError('Pista no disponible. Pasando al siguiente turno...');
    setTimeout(() => {
      triggerAutoAdvance();
    }, 2000);
  };

  // Auto-advance helper to seamlessly transition when song ends
  const triggerAutoAdvance = async () => {
    if (isAdvancingRef.current || !selectedVenue) return;
    isAdvancingRef.current = true;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      // Without this the queue only ever moved on through the 10-minute stale
      // cleanup, and the TV sat on YouTube's own end screen.
      const token = advanceTokenRef.current;
      if (token) headers.Authorization = `Bearer ${token}`;

      await fetch(`${API_URL}/queue/${selectedVenue}/board-advance`, {
        method: 'POST',
        headers,
      });
      // Trigger an immediate poll
      const res = await fetch(`${API_URL}/queue/${selectedVenue}/board`);
      if (res.ok) {
        const json = (await res.json()) as BoardData;
        setData(json);
        setIssuedToken(json.boardToken ?? null);
      }
    } catch (err) {
      console.error('Error auto-advancing:', err);
    } finally {
      setTimeout(() => {
        isAdvancingRef.current = false;
      }, 3500);
    }
  };

  /**
   * The video ended (or was cut just before its end). Ask the bar to move on at
   * once: the server holds the queue while the ballot is open, so the room votes
   * on what it just heard before the next singer is ever presented. With nobody
   * queued the screen falls back to the idle QR splash.
   */
  const handleSongEnded = () => {
    if (songEndedRef.current || isAdvancingRef.current) return;
    songEndedRef.current = true;
    ytCommand(playerRef.current?.contentWindow, 'pauseVideo');
    triggerAutoAdvance();
  };

  // YouTube player event handling (auto-skip unplayable, time sync, auto-advance on ended)
  useEffect(() => {
    function onMessage(ev: MessageEvent) {
      if (ev.origin !== YT_ORIGIN || typeof ev.data !== 'string') return;
      const heard = safeParse(ev.data);
      if (ev.source && (heard?.info?.playerState === 1 || (heard?.event === 'onStateChange' && heard.info === 1))) {
        played.add(ev.source);
        if (ev.source === playerRef.current?.contentWindow) setNotStarted(false);
      }
      // Both players speak through the same window listener. A between-song track
      // ending is not a performance ending — left unfiltered it would advance the
      // queue and cut the voting window short. The idle rotation just steps to
      // the next video.
      if (ev.source === interludePlayerRef.current?.contentWindow) {
        const msg = safeParse(ev.data);
        const ended = msg?.info?.playerState === 0 || msg?.info === 0;
        if (msg?.event === 'onError') endSong(true);
        else if (ended) endSong(false);
        const { currentTime: at, duration: total } = msg?.info ?? {};
        if (typeof at === 'number' && !ended) reportPosition(at);
        if (typeof at === 'number' || (typeof total === 'number' && total > 0)) {
          setBreakTime((prev) => ({
            current: typeof at === 'number' ? at : prev.current,
            duration: typeof total === 'number' && total > 0 ? total : prev.duration,
          }));
        }
        return;
      }
      if (ev.source === idlePlayerRef.current?.contentWindow) {
        const msg = safeParse(ev.data);
        const ended = msg?.info?.playerState === 0 || msg?.info === 0;
        if (ended || msg?.event === 'onError') endClip();
        return;
      }
      if (ev.source === playerRef.current?.contentWindow) setVideoAlive(true);
      try {
        const msg = JSON.parse(ev.data) as { event?: string; info?: any };

        if (msg.event === 'infoDelivery' && msg.info) {
          if (typeof msg.info.currentTime === 'number') {
            setCurrentTime(msg.info.currentTime);
          }
          if (typeof msg.info.duration === 'number' && msg.info.duration > 0) {
            setDuration(msg.info.duration);
          }
          if (msg.info.playerState === 0) {
            // Player state 0 = ENDED
            handleSongEnded();
          } else if (
            // Cut the song a breath before its natural end: the suggested-videos
            // wall and the creator's end screen only exist in that final moment.
            typeof msg.info.currentTime === 'number' &&
            typeof msg.info.duration === 'number' &&
            msg.info.duration > 0 &&
            msg.info.duration - msg.info.currentTime < END_GUARD_SECONDS
          ) {
            handleSongEnded();
          }
        } else if (msg.event === 'onStateChange') {
          if (msg.info === 0) {
            // State 0 = ENDED
            handleSongEnded();
          }
        } else if (msg.event === 'onError' && typeof msg.info === 'number') {
          handlePlaybackIssue(msg.info);
        }
      } catch {
        /* not a player message */
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [selectedVenue, boardToken]);

  useEffect(() => {
    setVideoAlive(false);
    setVideoStalled(false);
    setNotStarted(false);
  }, [nowPlaying?.id, nowPlaying?.youtubeVideoId, videoAttempt]);

  useEffect(() => {
    if (!nowPlaying || videoAlive) return;
    const timer = setTimeout(() => setVideoStalled(true), VIDEO_STALL_MS);
    return () => clearTimeout(timer);
  }, [nowPlaying?.id, nowPlaying?.youtubeVideoId, videoAlive, videoAttempt]);

  function enableSound() {
    setSoundOn(true);
    for (const win of [
      playerRef.current?.contentWindow,
      interludePlayerRef.current?.contentWindow,
      idlePlayerRef.current?.contentWindow,
    ]) {
      ytCommand(win, 'unMute');
      ytCommand(win, 'setVolume', [100]);
    }
  }

  // A browser only lets a page make noise after someone touches it, so until then
  // an invisible layer covers the TV and takes the first click, tap or key.
  useEffect(() => {
    if (soundOn) return;
    function onKey() {
      // Esc and the like don't count as a touch: keep waiting for one that does.
      const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
      if (activation && !activation.hasBeenActive) return;
      enableSound();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [soundOn]);

  function onInterludeLoad() {
    const win = interludePlayerRef.current?.contentWindow;
    win?.postMessage(JSON.stringify({ event: 'listening', id: 'interlude' }), YT_ORIGIN);
    if (!soundOnRef.current) ytCommand(win, 'mute');
    else {
      ytCommand(win, 'unMute');
      ytCommand(win, 'setVolume', [100]);
    }
  }

  function onIdleLoad() {
    const win = idlePlayerRef.current?.contentWindow;
    win?.postMessage(JSON.stringify({ event: 'listening', id: 'idle' }), YT_ORIGIN);
    if (!soundOnRef.current) ytCommand(win, 'mute');
    else {
      ytCommand(win, 'unMute');
      ytCommand(win, 'setVolume', [100]);
    }
  }

  function onPlayerLoad() {
    setPlaybackError(null);
    const win = playerRef.current?.contentWindow;
    win?.postMessage(JSON.stringify({ event: 'listening', id: 'board' }), YT_ORIGIN);
    // The title card is still up: hold the track until it clears, then it plays
    // from the first note instead of from note seven.
    if (showSplash) ytCommand(win, 'pauseVideo');
    if (soundOnRef.current) {
      ytCommand(win, 'unMute');
      ytCommand(win, 'setVolume', [100]);
    }
  }

  const nightCode = useNightCode(selectedVenue || 'moetaberna');

  // No karaoke going: the video takes the whole stage, and the column holds the
  // bar's banner and its hosts instead of the list.
  const offAir = billboard && !nowPlaying && !data?.voting;

  const endingSoon = !showSplash && duration > 0 && duration - currentTime <= NEXT_UP_SECONDS;

  const voting = data?.voting ?? null;
  // The title card has cleared and the song is really running: the column leaves
  // and the video takes the whole screen until the song is over.
  const singing = Boolean(
    nowPlaying &&
      splashSong?.id === nowPlaying.id &&
      !showSplash &&
      currentTime > 0.5 &&
      !voting &&
      !playbackError &&
      !notStarted,
  );
  const queueCard = (entry: BoardEntry, i: number, faceSize: number) => (
    <QueueCard
      key={entry.id}
      turn={i + 1}
      face={<SingerFace name={entry.singerName} avatar={entry.singerAvatar} size={faceSize} />}
      singer={entry.singerName || 'Cantante'}
      table={seatOf(entry)}
      title={entry.title}
      mode={entry.mode}
      eta={entry.eta}
    />
  );
  const tally = voting?.tally ?? null;
  const secondsLeft = voting?.closesAt
    ? Math.max(0, Math.round((new Date(voting.closesAt).getTime() - clock) / 1000))
    : 0;

  // With nobody on stage and nobody queued the TV becomes MOE TV: the bar's own
  // video items (or the curated fallback) play instead of the static QR splash.
  const idleVideo = idleVideos.length > 0 ? idleVideos[idleIndex % idleVideos.length] : null;
  const idleMode = !nowPlaying && !interludeMode && !voting && Boolean(idleVideo);
  // The one QR on the TV closes La Lista's column. The idle splash has its own,
  // and a billboard night takes no requests, only votes.
  // None beside the invitation spot, which carries its own.
  const columnQr =
    !inviting &&
    Boolean(nowPlaying || voting || interludeMode || (idleMode && !billboard));
  // What the mini-player plays: the lineup, else the curated track. With nothing
  // from either (last ballot of a run, or the resting loop), it borrows the next
  // MOE TV video.
  const borrowing = interlude === null && !interludeMode;
  const breakVideo: InterludeTrack | null = !needsSong
    ? null
    : (interlude ??
      (borrowing && idleVideo?.youtubeVideoId
        ? { ...idleVideo, youtubeVideoId: idleVideo.youtubeVideoId, label: cleanSongTitle(idleVideo.title ?? '') }
        : null));
  // The borrowed song may be a video uploaded in Pantallas.
  const songFile = needsSong && borrowing && idleVideo?.fileUrl ? idleVideo : null;
  const [breakArtist, ...breakName] = breakVideo ? breakVideo.label.split(' — ') : [''];

  useEffect(() => {
    setBreakTime({ current: 0, duration: 0 });
  }, [breakVideo?.youtubeVideoId, breakVideo?.trackId, interludeNonce]);

  useStartWatch(
    nowPlaying && !showSplash && !playbackError ? `${nowPlaying.id}_${nowPlaying.youtubeVideoId}` : null,
    videoAttempt,
    playerRef,
    played,
    () => setVideoAttempt((n) => n + 1),
    () => setNotStarted(true),
  );
  useStartWatch(
    breakVideo ? (breakVideo.trackId ?? breakVideo.youtubeVideoId) : null,
    interludeNonce,
    interludePlayerRef,
    played,
    () => setInterludeNonce((n) => n + 1),
    () => endSong(true),
  );
  // MOE TV's own video on the big screen: if it won't start, take the next one.
  const nextClip = () => (restingRef.current ? endClip() : setIdleIndex((i) => i + 1));
  const clipShowing = !nowPlaying && !inviting && !(breakMode && !resting) && idleMode;
  useStartWatch(
    clipShowing && idleVideo?.youtubeVideoId ? `${idleIndex}_${idleVideo.youtubeVideoId}` : null,
    0,
    idlePlayerRef,
    played,
    nextClip,
    nextClip,
  );

  // Never wait for ever on a player that says nothing.
  useEffect(() => {
    if (!resting || idleVideos.length === 0) return;
    const timer = setTimeout(() => (invitingRef.current ? endSong(true) : endClip()), TURN_CAP_MS);
    return () => clearTimeout(timer);
  }, [resting, turn, idleVideos.length === 0]);

  const fallbackJoinUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/app?slug=${encodeURIComponent(selectedVenue || 'moetaberna')}`
    : `https://moe.clubemkt.digital/app?slug=${encodeURIComponent(selectedVenue || 'moetaberna')}`;
  const joinUrl = data?.joinUrl || fallbackJoinUrl;
  const activeQr = data?.qrImageDataUrl || `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=2&data=${encodeURIComponent(joinUrl)}`;

  // The break's music: in the column's mini player, or the whole stage off air.
  const breakPlayer = breakVideo && (
    <iframe
      key={`${breakVideo.trackId ?? breakVideo.youtubeVideoId}_${interludeNonce}`}
      ref={interludePlayerRef}
      className={offAir && !resting ? 'board-video' : undefined}
      src={`https://www.youtube.com/embed/${breakVideo.youtubeVideoId}?autoplay=1&mute=1&controls=0&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}${breakVideo.startAt ? `&start=${breakVideo.startAt}` : ''}`}
      title={breakVideo.title}
      allow="autoplay; encrypted-media"
      onLoad={onInterludeLoad}
    />
  );
  // A video uploaded in Pantallas: the big screen's turn, or the mini-player's.
  // Off air it also plays when the lineup has nothing.
  const uploaded = (
    file: { fileUrl?: string },
    className: string,
    onEnd: () => void,
    onTime?: (current: number, duration: number) => void,
  ) => (
    <video
      key={`file_${idleIndex}_${file.fileUrl}`}
      ref={(el) => {
        // React does not keep the muted attribute in step; autoplay needs it.
        if (el) el.muted = !soundOn;
      }}
      className={className}
      src={`${API_URL}${file.fileUrl}`}
      autoPlay
      playsInline
      onEnded={onEnd}
      onTimeUpdate={onTime && ((ev) => onTime(ev.currentTarget.currentTime, ev.currentTarget.duration || 0))}
      onError={() => setTimeout(onEnd, 5000)}
    />
  );
  const idleFile = idleVideo?.fileUrl
    ? uploaded(idleVideo, 'board-video board-idle-video', resting ? endClip : () => setIdleIndex((i) => i + 1))
    : null;
  // Never two copies of one player: off air between singers it has the big screen.
  const docked = !offAir || resting;
  const song =
    breakPlayer ||
    (songFile
      ? uploaded(songFile, 'board-dock-file', () => endSong(false), (current, total) =>
          setBreakTime({ current, duration: total }),
        )
      : null);
  // The music comes first. If it stands still while the spot's video is on, the
  // video gives its decoder back for that track. One slow load can do that too,
  // so the next track tries again; a second time means this TV can't run both.
  const musicId = song ? (breakVideo?.trackId ?? breakVideo?.youtubeVideoId ?? songFile?.fileUrl ?? '') : null;
  const stills = musicId !== null && (yielded.length >= 2 || yielded.includes(musicId));
  const yieldToMusic = () => {
    if (musicId !== null) setYielded((prev) => (prev.includes(musicId) ? prev : [...prev, musicId]));
  };
  useEffect(() => {
    if (musicId === null || stills) return;
    const timer = setTimeout(() => {
      if (document.querySelector('.promo video')) yieldToMusic();
    }, MUSIC_WAIT_MS);
    return () => clearTimeout(timer);
  }, [musicId, interludeNonce, breakTime.current, stills]);
  const spot = <PromoSpot qr={activeQr} karaoke={!billboard} still={stills} onStuck={yieldToMusic} />;

  return (
    <div className={`board${singing ? ' board--singing' : ''}`}>
      {!soundOn && <div className="board-sound-layer" onClick={enableSound} aria-label="Activar el sonido" role="button" />}
      <div className="board-stage">
        {/* Title card: CARD_SECONDS on the song that is about to start */}
        {showSplash && splashSong && (
          <div className="board-splash">
            <div className="board-splash-bg-glow" />
            <img src={data?.logoUrl || wordmarkHero} alt="MOE TABERNA" className="board-splash-logo" />
            <img src={duoPose} alt="" className="board-splash-mascot" />
            <div className="board-splash-tag">⚡ ¡AHORA EN EL ESCENARIO!</div>
            <div className="board-splash-title scroll-text-wrap">
              <span className="scroll-text">{splashSong.title}</span>
            </div>
            <div className="board-splash-performer board-face-line">
              <SingerFace name={splashSong.singerName} avatar={splashSong.singerAvatar} size={52} />
              <span>🎤 {splashSong.singerName || 'Cantante'} · {seatOf(splashSong)}</span>
            </div>
            <div className="board-splash-progress" />
          </div>
        )}

        <div className="board-video-wrap">
          {/* A TV of its own on the side of the stage: the room reads the song the
              next singer will take here while the current one plays, instead of
              guessing what is coming from the list rail. */}
          {nowPlaying && !voting && nextUp && endingSoon && (
            <div className="board-next-tv">
              <div className="board-next-tv-screen">
                <div className="board-next-tv-tag">📺 A PUNTO</div>
                <div className="board-next-tv-singer board-face-line">
                  <SingerFace name={nextUp.singerName} avatar={nextUp.singerAvatar} size={34} />
                  <span>🎤 {nextUp.singerName || 'Cantante'}</span>
                </div>
                <div className="board-next-tv-title">{cleanSongTitle(nextUp.title)}</div>
                <div className="board-next-tv-meta">
                  <span className="table-chip">{seatOf(nextUp)}</span>
                  {nextUp.mode !== 'SOLO' && (
                    <span className={`board-next-tv-mode ${nextUp.mode === 'BATTLE' ? 'battle' : 'duo'}`}>
                      {nextUp.mode === 'BATTLE' ? '⚔️ BATTLE' : '👥 DÚO'}
                    </span>
                  )}
                </div>
              </div>
              <div className="board-next-tv-chin">MOE TV · open mic en vivo</div>
            </div>
          )}

          {nowPlaying ? (
            <>
              <img src={ROOM_BACKDROP} alt="" className="board-stage-img" aria-hidden="true" />
              <iframe
                key={nowPlaying.id + '_' + nowPlaying.youtubeVideoId + '_' + videoAttempt}
                ref={playerRef}
                className="board-video"
                src={`https://www.youtube.com/embed/${nowPlaying.youtubeVideoId}?autoplay=1&mute=1&controls=0&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
                title={nowPlaying.title}
                allow="autoplay; encrypted-media"
                allowFullScreen
                onLoad={onPlayerLoad}
              />
            </>
          ) : inviting ? (
            spot
          ) : breakMode && !resting ? (
            <>
              <img src={ROOM_BACKDROP} alt="" className="board-stage-img" aria-hidden="true" />
              {offAir && (breakPlayer || (interlude === null && idleFile))}
            </>
          ) : idleMode && idleVideo ? (
            <>
              <img src={ROOM_BACKDROP} alt="" className="board-stage-img" aria-hidden="true" />
              {idleFile || (idleVideo.youtubeVideoId && (
                <iframe
                  key={`idle_${idleIndex}_${idleVideo.youtubeVideoId}`}
                  ref={idlePlayerRef}
                  className="board-video board-idle-video"
                  src={`https://www.youtube.com/embed/${idleVideo.youtubeVideoId}?autoplay=1&mute=1&controls=0&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
                  title={idleVideo.title}
                  allow="autoplay; encrypted-media"
                  onLoad={onIdleLoad}
                />
              ))}
            </>
          ) : (
            <div className="board-idle-splash">
              <div className="board-idle-bg-glow" />
              <div className="board-idle-header">
                <img src={data?.logoUrl || wordmarkHero} alt="MOE TABERNA" className="board-idle-logo" />
                <h2>¡Es tu turno de brillar!</h2>
              </div>

              <div className="board-idle-stage-row">
                {/* Main Male Character: El Pirata, el anfitrión */}
                <div className="board-idle-mascot mascot-male">
                  <img src={elpirataPose} alt="El Pirata" className="board-mascot-img" />
                  <span className="board-mascot-badge male">🎤 ¡A romperla!</span>
                </div>

                {/* Central QR Code Card */}
                <div className="board-idle-qr-container">
                  <div className="board-idle-qr-card">
                    {activeQr ? (
                      <img src={activeQr} alt="QR para cantar" className="board-idle-qr-img" />
                    ) : (
                      <div className="board-idle-qr-placeholder">Cargando código QR...</div>
                    )}
                    <div className="board-idle-qr-footer">
                      <span className="board-idle-qr-url">moe.clubemkt.digital</span>
                    </div>
                  </div>

                  <div className="board-idle-steps">
                    <div className="board-idle-step">
                      <div className="board-idle-step-num">1</div>
                      <div className="board-idle-step-text">
                        <strong>Escanea el QR</strong>
                        <span>Con la cámara de tu celular</span>
                      </div>
                    </div>
                    <div className="board-idle-step">
                      <div className="board-idle-step-num">2</div>
                      <div className="board-idle-step-text">
                        <strong>Elige tu mesa y tu canción</strong>
                        <span>Busca cualquier tema en YouTube</span>
                      </div>
                    </div>
                    <div className="board-idle-step">
                      <div className="board-idle-step-num">3</div>
                      <div className="board-idle-step-text">
                        <strong>¡Sube y Canta!</strong>
                        <span>Mira la pantalla cuando sea tu turno</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Main Female Character: Eliana, la anfitriona */}
                <div className="board-idle-mascot mascot-female">
                  <img src={elianaPose} alt="Eliana" className="board-mascot-img" />
                  <span className="board-mascot-badge female">👑 ¡Canta con estilo!</span>
                </div>
              </div>
            </div>
          )}

          {/* The bar over the top of the video, hiding the player's title. The
              waiting songs roll along it while the column is away. */}
          <StageBar
            key={nowPlaying?.id ?? 'tv'}
            logo={data?.logoUrl || wordmarkHero}
            lead={
              nowPlaying ? (
                <>
                  <SingerFace name={nowPlaying.singerName} avatar={nowPlaying.singerAvatar} size={52} />
                  <div>
                    <strong>{nowPlaying.singerName || 'Cantante'} · {seatOf(nowPlaying)}</strong>
                    <span>{cleanSongTitle(nowPlaying.title)}</span>
                  </div>
                </>
              ) : (
                <div>
                  <strong>Sonando</strong>
                  <span>{cleanSongTitle((offAir && !resting ? breakVideo?.title : idleVideo?.title) ?? '')}</span>
                </div>
              )
            }
            roll={
              singing &&
              (upcoming.length > 0 ? (
                upcoming.map((entry, i) => queueCard(entry, i, 44))
              ) : (
                <span className="stage-free">¿Quieres cantar? Pide tu canción en moe.clubemkt.digital</span>
              ))
            }
          />

          {breakMode && !offAir && (
            <BreakScreen
              invite={spot}
              logo={data?.logoUrl || wordmarkHero}
              items={screenItems}
              cursorRef={messageCursorRef}
              shownOnceRef={shownOnceRef}
              vote={
                voting
                  ? {
                      who: (
                        <>
                          <SingerFace name={voting.singerName} avatar={voting.singerAvatar} size={64} />
                          <span>{voting.singerName || 'Cantante'} · {seatOf(voting)}</span>
                        </>
                      ),
                      title: voting.title,
                      secondsLeft,
                      distribution: tally?.distribution ?? [],
                      voteCount: tally?.voteCount ?? 0,
                      averageVote: tally?.averageVote ?? null,
                      sides: voting.sides,
                    }
                  : null
              }
              next={
                nextUp
                  ? {
                      who: (
                        <>
                          <SingerFace name={nextUp.singerName} avatar={nextUp.singerAvatar} size={64} />
                          <span>{nextUp.singerName || 'Cantante'} · {seatOf(nextUp)}</span>
                        </>
                      ),
                      title: nextUp.title,
                    }
                  : null
              }
            />
          )}

          {/* The column is away while someone sings: tonight's code and the QR
              stay in the bottom right corner of the video. */}
          {singing && (
            <div className="board-song-qr">
              <NightCode code={nightCode} compact />
              <img src={activeQr} alt="QR para cantar" />
              <strong>Pide tu canción</strong>
            </div>
          )}

          {nowPlaying && ((videoStalled && !videoAlive) || notStarted) && !playbackError && (
            <div className="board-playback-error" role="alert">
              <strong>El video no carga</strong>
              <span>
                {nowPlaying.title} · {seatOf(nowPlaying)}
              </span>
              <span>Revisa la conexión de la TV.</span>
              <div className="board-fallback-actions">
                <button type="button" onClick={() => setVideoAttempt((n) => n + 1)}>
                  Reintentar
                </button>
                <button type="button" onClick={() => triggerAutoAdvance()}>
                  Saltar canción
                </button>
              </div>
            </div>
          )}

          {nowPlaying && playbackError && (
            <div className="board-playback-error">
              <strong>Video no reproducible</strong>
              <span>{playbackError}</span>
              <div className="board-fallback-actions">
                <button type="button" onClick={() => triggerAutoAdvance()}>
                  Saltar canción
                </button>
              </div>
            </div>
          )}
        </div>

      </div>

      {/* The column beside the stage: La Lista, the break player, the QR.
          Off air, the bar's banner and its hosts. */}
      <aside className="board-queue-sidebar">
        {offAir ? (
          <>
            <OffAirBanner
              logo={data?.logoUrl || wordmarkHero}
              items={screenItems}
              cursorRef={messageCursorRef}
              shownOnceRef={shownOnceRef}
            />
            {!(inviting && song) && (
              <div className="board-crew">
                <img src={duoPose} alt="" className="board-crew-duo" />
              </div>
            )}
          </>
        ) : (
          <>
            <div className="board-queue-header">
              <div className="board-queue-title-wrap">
                <h1>La lista</h1>
                {upcoming.length > 0 && (
                  <span className="board-queue-count-pill">{upcoming.length} {upcoming.length === 1 ? 'turno' : 'turnos'}</span>
                )}
              </div>
              {availableVenues.length > 1 ? (
                <select
                  value={selectedVenue}
                  onChange={(e) => setSelectedVenue(e.target.value)}
                  className="board-venue-select"
                >
                  {availableVenues.map((v) => (
                    <option key={v.id} value={v.slug || v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            {error && <div className="msg-error" style={{ fontSize: '0.8rem', padding: '6px 8px' }}>{error}</div>}

            <NightCode code={nightCode} />

            <AutoScrollRows>
              {upcoming.length === 0 ? (
                <div className="board-empty-lista">
                  <img src={duoPose} alt="Moe's Motte" className="board-empty-duo" />
                  <strong>La Lista está libre</strong>
                  <p>Sé el primero en pedir canción y abrir el escenario</p>
                </div>
              ) : (
                upcoming.map((entry, i) => queueCard(entry, i, 52))
              )}
            </AutoScrollRows>
          </>
        )}

        <AnimatePresence>
          {song && docked && (
            <BreakPlayer
              key="dock"
              title={songFile ? 'MOE TV' : breakName.length ? breakName.join(' — ') : breakArtist}
              artist={breakName.length ? breakArtist : 'MOE TV'}
              {...breakTime}
            >
              {song}
            </BreakPlayer>
          )}
        </AnimatePresence>

        {columnQr && (
          <div className="board-qr">
            <img src={activeQr} alt={voting ? 'QR para votar' : 'QR para cantar'} />
            <div>
              <strong>{voting ? 'Escanea y vota' : '¿Quieres cantar?'}</strong>
              <span>{voting ? 'Desde tu celular' : 'Escanea y pide tu canción'}</span>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
