import { useEffect, useRef, useState } from 'react';
import { VOTE_OPTIONS, cleanSongTitle, singerInitials } from '@karaokebo/shared';
import stageWide from '../assets/stage.webp';
import logo from '../assets/logo.webp';
import wordmarkHero from '../assets/wordmark.webp';
import elianaPose from '../assets/crew/eliana-02.webp';
import elpirataPose from '../assets/crew/elpirata-04.webp';

import { pickDuo } from '../lib/duo';
import { API_URL } from '../lib/config';

const POLL_MS = 4000;
// The title card holds this long before a song so the room reads the name and
// the song before the stage moves.
const CARD_SECONDS = 10;
// How early the board cuts a song before its natural end: YouTube's
// suggested-videos wall and the creator's end screen only exist in that final
// moment, so cutting keeps them off the TV entirely.
const END_GUARD_SECONDS = 1.2;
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
}

interface BoardData {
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
}

// One admin message from the panel's Pantallas tab, as the voting overlay
// cycles it. Videos are handled separately (idle mode), so only TEXT/IMAGE.
interface ScreenSliderItem {
  id: string;
  kind: 'TEXT' | 'IMAGE';
  text: string | null;
  imageUrl: string | null;
  durationSec: number;
  scope: 'PERSISTENT' | 'NIGHT' | 'ONCE';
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
  // Tonight's pair shot of the crew, stepped once per page load.
  const [duoPose] = useState(pickDuo);

  // Splash screen state (CARD_SECONDS on song change)
  const [splashSong, setSplashSong] = useState<BoardEntry | null>(null);
  const [showSplash, setShowSplash] = useState<boolean>(false);

  // The between-songs track, so the room is never silent while the ballot is open.
  const [interlude, setInterlude] = useState<InterludeTrack | null>(null);
  // Bumped when the interlude finishes before the window closes, to replay it
  // instead of leaving YouTube's suggested-videos wall on the TV.
  const [interludeNonce, setInterludeNonce] = useState(0);

  // Admin messages that cycle on the voting screen (the panel's Pantallas tab).
  const [screenItems, setScreenItems] = useState<ScreenSliderItem[]>([]);
  const [messageIndex, setMessageIndex] = useState(0);
  // ONCE items have been shown once this page load; the slider skips them after.
  const shownOnceRef = useRef<Set<string>>(new Set());

  // What the TV plays while La Lista is empty: the bar's own video items or the
  // curated fallback, resolved server-side so no id can go stale.
  const [idleVideos, setIdleVideos] = useState<Array<{ youtubeVideoId: string; title: string }>>([]);
  const [idleIndex, setIdleIndex] = useState(0);

  // The api hands a board-scoped token with the public payload so the screen can
  // advance its own queue; a ?token= in the URL still wins when staff open it.
  const [issuedToken, setIssuedToken] = useState<string | null>(null);

  // Video playback timing & state
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [sidebarHovered, setSidebarHovered] = useState<boolean>(false);

  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  // The player-event listener is mounted once, so the token its callbacks need is
  // read through a ref rather than captured from the render that created them.
  const advanceTokenRef = useRef<string | null>(boardToken);
  advanceTokenRef.current = boardToken || issuedToken;
  const playerRef = useRef<HTMLIFrameElement | null>(null);
  const interludePlayerRef = useRef<HTMLIFrameElement | null>(null);
  const idlePlayerRef = useRef<HTMLIFrameElement | null>(null);
  const nowPlayingRef = useRef<BoardEntry | null>(null);
  const lastPlayedSongIdRef = useRef<string | null>(null);
  const isAdvancingRef = useRef<boolean>(false);
  // The song has ended (or been cut just before its end): gate board-advance so
  // YouTube's ENDED + the early cut can't both fire it for the same song.
  const songEndedRef = useRef<boolean>(false);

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
  const interludeMode = !nowPlaying && upcoming.length > 0;

  useEffect(() => {
    if (!interludeMode || !selectedVenue) {
      setInterlude(null);
      return;
    }
    let cancelled = false;
    const headers: Record<string, string> = {};
    const token = advanceTokenRef.current;
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch(`${API_URL}/queue/${encodeURIComponent(selectedVenue)}/interlude`, { headers })
      .then(async (res) => {
        if (res.status === 204) return null;
        if (!res.ok) return null;
        return (await res.json()) as InterludeTrack;
      })
      .then((track) => !cancelled && setInterlude(track))
      .catch(() => {
        /* no interlude is worse than no music, and the ballot still reads */
      });
    return () => {
      cancelled = true;
    };
  }, [interludeMode, selectedVenue]);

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
          setScreenItems(json.items.filter((i: ScreenSliderItem) => i.kind === 'TEXT' || i.kind === 'IMAGE'));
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

  // Step the message slider on each item's own clock; ONCE items drop out of
  // the rotation after their single showing. Keyed on the item content rather
  // than the array identity, so the 15s re-poll never restarts the current
  // item's clock.
  const sliderKey = screenItems.map((i) => `${i.id}:${i.durationSec}:${i.scope}`).join('|');
  useEffect(() => {
    if (screenItems.length === 0) return;
    const current = screenItems[messageIndex % screenItems.length];
    if (!current) return;
    const timer = setTimeout(() => {
      if (current.scope === 'ONCE') shownOnceRef.current.add(current.id);
      setMessageIndex((prev) => {
        for (let step = 1; step <= screenItems.length; step++) {
          const candidate = (prev + step) % screenItems.length;
          if (!shownOnceRef.current.has(screenItems[candidate].id)) return candidate;
        }
        return prev;
      });
    }, Math.max(3, current.durationSec) * 1000);
    return () => clearTimeout(timer);
  }, [messageIndex, sliderKey]);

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
      setElapsedSeconds(0);
      setPlaybackError(null);

      const splashTimer = setTimeout(() => {
        setShowSplash(false);
        ytCommand(playerRef.current?.contentWindow, 'playVideo');
      }, CARD_SECONDS * 1000);

      return () => clearTimeout(splashTimer);
    }
  }, [nowPlaying?.id]);

  // Track elapsed seconds while playing to drive La Lista show/hide even before YT duration reports
  useEffect(() => {
    if (!nowPlaying || showSplash) return;
    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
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
        body: JSON.stringify({ queueEntryId: nowPlayingRef.current.id, errorCode }),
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
          setElapsedSeconds(0);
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
      // Both players speak through the same window listener. A between-song track
      // ending is not a performance ending — left unfiltered it would advance the
      // queue and cut the voting window short. The idle rotation just steps to
      // the next video.
      if (ev.source === interludePlayerRef.current?.contentWindow) {
        const msg = safeParse(ev.data);
        const ended = msg?.info?.playerState === 0 || msg?.info === 0;
        if (ended) setInterludeNonce((n) => n + 1);
        return;
      }
      if (ev.source === idlePlayerRef.current?.contentWindow) {
        const msg = safeParse(ev.data);
        const ended = msg?.info?.playerState === 0 || msg?.info === 0;
        if (ended) setIdleIndex((i) => i + 1);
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

  // La Lista visibility rule:
  // - Always visible if idle (!nowPlaying)
  // - Always visible when upcoming songs are in queue
  // - Or when cursor hovers near sidebar or during error/fallback
  const showList = !nowPlaying || upcoming.length > 0 || sidebarHovered || Boolean(playbackError);

  const voting = data?.voting ?? null;
  const tally = voting?.tally ?? null;
  const biggestBin = tally ? Math.max(1, ...tally.distribution) : 1;
  const secondsLeft = voting?.closesAt
    ? Math.max(0, Math.round((new Date(voting.closesAt).getTime() - clock) / 1000))
    : 0;

  // With nobody on stage and nobody queued the TV becomes MOE TV: the bar's own
  // video items (or the curated fallback) play instead of the static QR splash.
  const idleVideo = idleVideos.length > 0 ? idleVideos[idleIndex % idleVideos.length] : null;
  const idleMode = !nowPlaying && !interludeMode && !voting && Boolean(idleVideo);
  // The message the voting overlay is currently cycling, if the bar added any.
  const sliderMessage = screenItems.length > 0 ? screenItems[messageIndex % screenItems.length] : null;

  const fallbackJoinUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/app?slug=${encodeURIComponent(selectedVenue || 'moetaberna')}`
    : `https://moe.clubemkt.digital/app?slug=${encodeURIComponent(selectedVenue || 'moetaberna')}`;
  const joinUrl = data?.joinUrl || fallbackJoinUrl;
  const activeQr = data?.qrImageDataUrl || `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=2&data=${encodeURIComponent(joinUrl)}`;

  return (
    <div
      className="board"
      onMouseMove={(e) => {
        if (e.clientX > window.innerWidth - 300) setSidebarHovered(true);
        else setSidebarHovered(false);
      }}
      onMouseLeave={() => setSidebarHovered(false)}
    >
      <div className="board-stage">
        {/* Title card: CARD_SECONDS on the song that is about to start */}
        {showSplash && splashSong && (
          <div className="board-splash">
            <div className="board-splash-bg-glow" />
            <img src={data?.logoUrl || duoPose} alt="" className="board-splash-mascot" />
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

        <div className={`board-video-wrap${voting && !nowPlaying ? ' board-video-wrap--voting' : ''}`}>
          {/* A TV of its own on the side of the stage: the room reads the song the
              next singer will take here while the current one plays, instead of
              guessing what is coming from the list rail. */}
          {nowPlaying && !voting && nextUp && (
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
              <img src={stageWide} alt="" className="board-stage-img" aria-hidden="true" />
              <iframe
                key={nowPlaying.id + '_' + nowPlaying.youtubeVideoId + '_' + videoAttempt}
                ref={playerRef}
                className="board-video"
                src={`https://www.youtube.com/embed/${nowPlaying.youtubeVideoId}?autoplay=1&mute=1&controls=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
                title={nowPlaying.title}
                allow="autoplay; encrypted-media"
                allowFullScreen
                onLoad={onPlayerLoad}
              />

              {!soundOn && (
                <button
                  type="button"
                  onClick={enableSound}
                  style={{
                    position: 'absolute',
                    // Bottom-left, above the info strip: the top-left corner belongs
                    // to the A PUNTO side TV, and a pill over it hides the song the
                    // next singer is taking.
                    bottom: 68,
                    left: 24,
                    zIndex: 40,
                    background: 'var(--lime, #C6FF3D)',
                    color: '#000',
                    border: 'none',
                    borderRadius: 999,
                    padding: '12px 24px',
                    fontFamily: 'var(--font-display)',
                    fontWeight: 900,
                    fontSize: '1rem',
                    cursor: 'pointer',
                    boxShadow: '0 6px 20px rgba(0, 0, 0, 0.7), 0 0 15px rgba(198, 255, 61, 0.5)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    transition: 'transform 0.2s ease',
                  }}
                >
                  🔊 ACTIVAR AUDIO DEL ESCENARIO
                </button>
              )}

              {/* On-screen Live QR code badge while video plays */}
              {activeQr && (
                <div className="board-live-qr-badge">
                  <img src={activeQr} alt="QR para cantar" className="board-live-qr-img" />
                  <div className="board-live-qr-info">
                    <span className="board-live-qr-tag">📱 ¿QUIERES CANTAR?</span>
                    <span className="board-live-qr-sub">Escanea para pedir canción</span>
                  </div>
                </div>
              )}
            </>
          ) : interludeMode ? (
            <img src={stageWide} alt="" className="board-stage-img" aria-hidden="true" />
          ) : idleMode && idleVideo ? (
            <>
              <img src={stageWide} alt="" className="board-stage-img" aria-hidden="true" />
              <iframe
                key={`idle_${idleIndex}_${idleVideo.youtubeVideoId}`}
                ref={idlePlayerRef}
                className="board-video board-idle-video"
                src={`https://www.youtube.com/embed/${idleVideo.youtubeVideoId}?autoplay=1&mute=1&controls=0&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
                title={idleVideo.title}
                allow="autoplay; encrypted-media"
                onLoad={onIdleLoad}
              />
              <div className="board-interlude-tag">📺 MOE TV · LA LISTA ESTÁ LIBRE</div>
              {activeQr && (
                <div className="board-live-qr-badge">
                  <img src={activeQr} alt="QR para cantar" className="board-live-qr-img" />
                  <div className="board-live-qr-info">
                    <span className="board-live-qr-tag">📱 ¿QUIERES CANTAR?</span>
                    <span className="board-live-qr-sub">Escanea para pedir canción</span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="board-idle-splash">
              <div className="board-idle-bg-glow" />
              <div className="board-idle-header">
                <img src={data?.logoUrl || wordmarkHero} alt="MOE TABERNA" className="board-idle-logo" />
                <div className="board-idle-venue-pill">📍 {data?.venueName ?? 'ESCENARIO EN VIVO'}</div>
                <h2>¡Es tu turno de brillar!</h2>
                <p>Apunta la cámara de tu celular al código QR para entrar a <strong>La Lista</strong> y cantar en vivo</p>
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
                    <div className="board-idle-qr-badge">📱 ESCANEA PARA CANTAR</div>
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

          {interludeMode && (
            <>
              {interlude && (
                <iframe
                  key={`${interlude.youtubeVideoId}_${interludeNonce}`}
                  ref={interludePlayerRef}
                  className="board-video board-interlude-video"
                  src={`https://www.youtube.com/embed/${interlude.youtubeVideoId}?autoplay=1&mute=1&controls=0&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`}
                  title={interlude.title}
                  allow="autoplay; encrypted-media"
                  onLoad={onInterludeLoad}
                />
              )}
              <div className="board-interlude-tag">🎸 ENTRE CANCIÓN Y CANCIÓN</div>
            </>
          )}

          {/* The ballot, on the TV for the whole room: the phone is where you tap,
              this is where you watch the bar decide. */}
          {voting && !nowPlaying && (
            <>
              <div className={`board-ballot${sliderMessage ? ' board-ballot--with-slider' : ''}`}>
                <div className="board-ballot-head">
                  <span className="board-ballot-tag">🗳️ VOTA LO QUE ACABAS DE OÍR</span>
                  <span className={`board-ballot-clock${secondsLeft <= 10 ? ' urgent' : ''}`}>{secondsLeft}s</span>
                </div>
                <div className="board-ballot-who board-face-line">
                  <SingerFace name={voting.singerName} avatar={voting.singerAvatar} size={56} />
                  <span>🎤 {voting.singerName || 'Cantante'} · {seatOf(voting)}</span>
                </div>
                <div className="board-ballot-title scroll-text-wrap">
                  <span className="scroll-text">{cleanSongTitle(voting.title)}</span>
                </div>

                <div className="board-ballot-options">
                  {[...VOTE_OPTIONS].reverse().map((option) => {
                    const count = tally?.distribution[option.value - 1] ?? 0;
                    return (
                      <div className="board-ballot-opt" key={option.value}>
                        <span className="board-ballot-value">{option.value}</span>
                        <span className="board-ballot-emoji">{option.emoji}</span>
                        <span className="board-ballot-label">{option.label}</span>
                        <span className="board-ballot-bar">
                          <i style={{ width: `${Math.round((count / biggestBin) * 100)}%` }} />
                        </span>
                        <span className="board-ballot-count">{count}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="board-ballot-foot">
                  <div className="board-ballot-score">
                    <strong>{tally?.averageVote != null ? `★ ${tally.averageVote.toFixed(1)}` : '★ —'}</strong>
                    <span>
                      {tally?.voteCount ?? 0} {tally?.voteCount === 1 ? 'voto del público' : 'votos del público'}
                    </span>
                  </div>
                  <img src={activeQr} alt="QR para votar" className="board-ballot-qr" />
                  <div className="board-ballot-join">
                    <strong>Escanea y vota</strong>
                    <span>moe.clubemkt.digital</span>
                  </div>
                </div>
              </div>

              {/* The bar's own messages cycle here while the room votes; the
                  interlude music keeps playing behind the blur. */}
              {sliderMessage && (
                <div key={sliderMessage.id} className="board-message-slider">
                  {sliderMessage.kind === 'TEXT' ? (
                    <div className="board-message-text">{sliderMessage.text}</div>
                  ) : (
                    <img src={sliderMessage.imageUrl ?? ''} alt="" className="board-message-image" />
                  )}
                </div>
              )}
            </>
          )}

          {(nowPlaying || interludeMode || idleMode) && !soundOn && !playbackError && (
            <button className="board-sound-btn" onClick={enableSound}>
              🔊 Toca para activar el sonido
            </button>
          )}

          {nowPlaying && videoStalled && !videoAlive && !playbackError && (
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
              <button
                onClick={() => triggerAutoAdvance()}
                style={{
                  marginTop: 14,
                  padding: '10px 24px',
                  background: 'var(--magenta, #F43F5E)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 8,
                  fontSize: '1rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 4px 14px rgba(244, 63, 94, 0.4)',
                }}
              >
                ⏭ Saltar a la siguiente canción
              </button>
            </div>
          )}
        </div>

        {/* Minimal Bottom Info Strip */}
        {nowPlaying && (
          <div className="board-bottom-bar">
            <div className="board-bottom-left">
              <img src={data?.logoUrl || logo} alt="MOE TABERNA" className="board-bottom-logo" />
              <span className="board-bottom-tag">{seatOf(nowPlaying)}</span>
              <span className="board-bottom-title scroll-text-wrap">
                <span className="scroll-text">
                  {nowPlaying.singerName ? `${nowPlaying.singerName} — ` : ''}{cleanSongTitle(nowPlaying.title)}
                </span>
              </span>
            </div>

            <div className="board-bottom-right">
              <div className="board-bottom-eq">
                <span /><span /><span /><span />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Dynamic Sidebar: "La Lista" (First 15s & Last 15s) */}
      <aside className={`board-queue-sidebar ${showList ? 'visible' : 'hidden'}`}>
        <div className="board-queue-header">
          <div className="board-queue-title-wrap">
            <h1>⚡ LA LISTA</h1>
            <span className="board-queue-count-pill">{upcoming.length} {upcoming.length === 1 ? 'turno' : 'turnos'}</span>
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
          ) : (
            <span className="board-venue-badge">{data?.venueName ?? '…'}</span>
          )}
        </div>

        {error && <div className="msg-error" style={{ fontSize: '0.8rem', padding: '6px 8px' }}>{error}</div>}

        <div className="board-rows">
          {upcoming.length === 0 ? (
            <div className="board-empty-lista">
              <img src={duoPose} alt="Moe's Motte" className="board-empty-duo" />
              <strong>La Lista está libre</strong>
              <p>Sé el primero en pedir canción y abrir el escenario</p>
            </div>
          ) : (
            upcoming.map((entry, i) => (
              <div className={`board-row rank-${i + 1}`} key={entry.id}>
                <div className={`board-row-rank-badge pos-${i + 1}`}>
                  <span className="rank-num">{i + 1}</span>
                  {i === 0 && <span className="rank-next-label">SIGUIENTE</span>}
                </div>
                <div className="board-row-text">
                  <div className="board-row-name">
                    <SingerFace name={entry.singerName} avatar={entry.singerAvatar} size={28} />
                    <span className="singer-label">🎤 {entry.singerName || 'Cantante'}</span>
                    <span className="table-chip">{seatOf(entry)}</span>
                    {entry.mode !== 'SOLO' && (
                      <span className={`board-row-mode ${entry.mode === 'BATTLE' ? 'battle' : 'duo'}`}>
                        {entry.mode === 'BATTLE' ? '⚔️ BATTLE' : '👥 DÚO'}
                      </span>
                    )}
                  </div>
                  <div className="board-row-song">🎵 {cleanSongTitle(entry.title)}</div>
                </div>
                {entry.eta && i !== 0 && (
                  <span className="board-row-eta">{entry.eta}</span>
                )}
              </div>
            ))
          )}
        </div>

        <div className="board-cta">
          {activeQr && <img src={activeQr} alt="QR" className="board-cta-qr-thumb" />}
          <div className="board-cta-text">
            <div>Escanea para entrar a <strong>La Lista</strong></div>
            <span className="board-cta-brand">moe.clubemkt.digital</span>
          </div>
        </div>
      </aside>
    </div>
  );
}
