"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Music } from "@/types/music";
import { authenticateTelegram } from "@/lib/telegram-auth";

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";

  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);

  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

export default function Home() {
  const audioRef = useRef<HTMLAudioElement>(null);

  const [musicList, setMusicList] = useState<Music[]>([]);
  const [currentTrack, setCurrentTrack] = useState<Music | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [userName, setUserName] = useState<string | null>(null);
  const [isMiniApp, setIsMiniApp] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok && response.status !== 401)
        throw new Error("Logout failed");
      audioRef.current?.pause();
      window.location.replace("/");
    } catch {
      setError("Unable to log out. Please retry.");
      setLoggingOut(false);
    }
  }

  async function loadMusic() {
    if (!authenticated) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/music", {
        cache: "no-store",
        credentials: "same-origin",
      });

      if (response.status === 401) {
        const audio = audioRef.current;

        if (audio) {
          audio.pause();
          audio.removeAttribute("src");
          audio.load();
        }

        setAuthenticated(false);
        setMusicList([]);
        setCurrentTrack(null);
        setUserName(null);
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);

        throw new Error("Session expired. Please sign in again.");
      }

      if (!response.ok) {
        throw new Error("Unable to load music library");
      }

      const data: Music[] = await response.json();

      setMusicList(data);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Unable to load music library",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function initialize() {
      try {
        setIsMiniApp(Boolean(window.Telegram?.WebApp?.initData));
        const user = await authenticateTelegram();

        if (controller.signal.aborted) return;
        if (!user) {
          if (new URLSearchParams(window.location.search).has("auth_error")) {
            setError("Telegram login failed. Please try again.");
            window.history.replaceState(null, "", "/");
          }
          return;
        }

        const response = await fetch("/api/music", {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });

        if (response.status === 401) {
          throw new Error("Session unavailable. Close and reopen MusicFlow.");
        }

        if (!response.ok) {
          throw new Error("Unable to load music library");
        }

        const data: Music[] = await response.json();

        if (controller.signal.aborted) return;

        setUserName(user.firstName);
        setAuthenticated(true);
        setMusicList(data);
      } catch (error) {
        if (controller.signal.aborted) return;

        setAuthenticated(false);
        setMusicList([]);

        setError(
          error instanceof Error
            ? error.message
            : "Unable to initialize MusicFlow",
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void initialize();

    return () => {
      controller.abort();
    };
  }, []);

  const playTrack = useCallback(
    async (track: Music) => {
      if (!authenticated) return;
      const audio = audioRef.current;

      if (!audio) return;

      setError(null);

      if (currentTrack?.telegramFileUniqueId !== track.telegramFileUniqueId) {
        setCurrentTrack(track);
        setCurrentTime(0);
        setDuration(track.duration);

        audio.src = `/api/music/${encodeURIComponent(
          track.telegramFileUniqueId,
        )}/stream`;
      }

      try {
        await audio.play();
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          return;
        }

        setError("Unable to play this track");
      }
    },
    [authenticated, currentTrack],
  );

  const togglePlayback = useCallback(() => {
    const audio = audioRef.current;

    if (!audio) return;

    if (!currentTrack) {
      const firstTrack = musicList[0];

      if (firstTrack) void playTrack(firstTrack);

      return;
    }

    if (audio.paused) {
      void playTrack(currentTrack);
    } else {
      audio.pause();
    }
  }, [currentTrack, musicList, playTrack]);

  const changeTrack = useCallback(
    (direction: number) => {
      if (musicList.length === 0) return;

      const currentIndex = musicList.findIndex(
        (music) =>
          music.telegramFileUniqueId === currentTrack?.telegramFileUniqueId,
      );

      const nextIndex =
        currentIndex === -1
          ? 0
          : (currentIndex + direction + musicList.length) % musicList.length;

      const nextTrack = musicList[nextIndex];

      if (nextTrack) {
        void playTrack(nextTrack);
      }
    },
    [currentTrack, musicList, playTrack],
  );

  const seek = useCallback((value: number) => {
    const audio = audioRef.current;

    if (!audio || !Number.isFinite(audio.duration) || !Number.isFinite(value))
      return;

    const position = Math.max(0, Math.min(value, audio.duration));
    audio.currentTime = position;
    setCurrentTime(position);
  }, []);

  function changeVolume(value: number) {
    setVolume(value);

    if (audioRef.current) {
      audioRef.current.volume = value;
    }
  }

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata =
      authenticated && currentTrack && typeof MediaMetadata !== "undefined"
        ? new MediaMetadata({
            title: currentTrack.title,
            artist: currentTrack.artist,
            album: "MusicFlow",
          })
        : null;
    return () => {
      session.metadata = null;
    };
  }, [authenticated, currentTrack]);

  useEffect(() => {
    if (!("mediaSession" in navigator) || !authenticated || !musicList.length)
      return;
    const session = navigator.mediaSession;
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      [
        "play",
        () => {
          const track = currentTrack ?? musicList[0];
          if (track) void playTrack(track);
        },
      ],
      ["pause", () => audioRef.current?.pause()],
      ["previoustrack", () => changeTrack(-1)],
      ["nexttrack", () => changeTrack(1)],
      [
        "seekbackward",
        (details) => {
          const audio = audioRef.current;
          if (audio) seek(audio.currentTime - (details.seekOffset ?? 10));
        },
      ],
      [
        "seekforward",
        (details) => {
          const audio = audioRef.current;
          if (audio) seek(audio.currentTime + (details.seekOffset ?? 10));
        },
      ],
      [
        "seekto",
        (details) => {
          if (typeof details.seekTime === "number") seek(details.seekTime);
        },
      ],
    ];
    const registered: MediaSessionAction[] = [];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
        registered.push(action);
      } catch {
        /* Unsupported action on this platform. */
      }
    }
    return () => {
      for (const action of registered) {
        try {
          session.setActionHandler(action, null);
        } catch {
          /* Unsupported action. */
        }
      }
    };
  }, [authenticated, currentTrack, musicList, playTrack, changeTrack, seek]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState =
      !authenticated || !currentTrack
        ? "none"
        : isPlaying
          ? "playing"
          : "paused";
  }, [authenticated, currentTrack, isPlaying]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    return () => {
      session.playbackState = "none";
      try {
        session.setPositionState();
      } catch {
        /* Unsupported API. */
      }
    };
  }, []);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const audio = audioRef.current;
    const session = navigator.mediaSession;
    try {
      if (
        !authenticated ||
        !currentTrack ||
        !audio ||
        !Number.isFinite(audio.duration) ||
        audio.duration <= 0
      ) {
        session.setPositionState();
        return;
      }
      session.setPositionState({
        duration: audio.duration,
        position: Math.max(0, Math.min(audio.currentTime, audio.duration)),
        playbackRate: audio.playbackRate,
      });
    } catch {
      /* Position state is not supported on every platform. */
    }
  }, [authenticated, currentTrack, currentTime, duration, isPlaying]);

  return (
    <main className="min-h-screen bg-zinc-950 text-white">
      <div className="mx-auto max-w-3xl px-5 pb-64 pt-10">
        <header className="mb-10 flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">MusicFlow</h1>

            <p className="mt-2 text-sm text-zinc-400">
              {userName
                ? `Welcome, ${userName}`
                : "Telegram-powered music library"}
            </p>
          </div>

          <div className="flex gap-2">
            {authenticated && !isMiniApp && (
              <button
                onClick={() => void logout()}
                disabled={loading || loggingOut}
                className="rounded-lg bg-zinc-800 px-4 py-2 text-sm disabled:opacity-40"
              >
                Logout
              </button>
            )}
            <button
              onClick={() => void loadMusic()}
              disabled={!authenticated || loading}
              className="rounded-lg bg-zinc-800 px-4 py-2 text-sm hover:bg-zinc-700 disabled:opacity-40"
            >
              Refresh
            </button>
          </div>
        </header>

        {error && (
          <div className="mb-5 rounded-lg bg-red-950 p-4 text-red-300">
            {error}
          </div>
        )}

        {!loading && !authenticated && !isMiniApp && (
          <a
            href="/api/auth/browser/login"
            className="mb-6 inline-block rounded-lg bg-sky-600 px-5 py-3 font-semibold text-white"
          >
            Login with Telegram
          </a>
        )}

        <h2 className="mb-4 text-lg font-semibold">
          Your Library · {musicList.length} tracks
        </h2>

        {loading && (
          <p className="text-zinc-400">
            {authenticated
              ? "Loading your library..."
              : "Authenticating with Telegram..."}
          </p>
        )}

        {authenticated && !loading && musicList.length === 0 && (
          <div className="rounded-xl border border-zinc-800 p-8 text-center text-zinc-400">
            Send an audio file to your Telegram bot, then refresh this page.
          </div>
        )}

        <div className="space-y-2">
          {musicList.map((music) => {
            const isActive =
              currentTrack?.telegramFileUniqueId === music.telegramFileUniqueId;

            return (
              <button
                key={music.telegramFileUniqueId}
                onClick={() => {
                  if (isActive) {
                    togglePlayback();
                  } else {
                    void playTrack(music);
                  }
                }}
                className={`flex w-full items-center gap-4 rounded-xl p-4 text-left ${
                  isActive ? "bg-zinc-800" : "bg-zinc-900 hover:bg-zinc-800"
                }`}
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-zinc-700 text-xl">
                  {isActive && isPlaying ? "Ⅱ" : "♪"}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{music.title}</p>

                  <p className="truncate text-sm text-zinc-400">
                    {music.artist}
                  </p>
                </div>

                <span className="text-sm text-zinc-400">
                  {formatTime(music.duration)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <audio
        ref={audioRef}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          changeTrack(1);
        }}
        onTimeUpdate={(event) =>
          setCurrentTime(event.currentTarget.currentTime)
        }
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration;

          if (Number.isFinite(value)) {
            setDuration(value);
          }
        }}
        onError={() => {
          setIsPlaying(false);
          setError("Audio playback failed");
        }}
      />

      <footer className="fixed inset-x-0 bottom-0 border-t border-zinc-800 bg-zinc-900">
        <div className="mx-auto max-w-3xl space-y-4 p-5">
          <div className="text-center">
            <p className="truncate font-semibold">
              {currentTrack?.title ?? "No track selected"}
            </p>

            <p className="text-sm text-zinc-400">
              {currentTrack?.artist ?? "Select a track"}
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs text-zinc-400">
            <span>{formatTime(currentTime)}</span>

            <input
              type="range"
              aria-label="Playback position"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(currentTime, duration || 0)}
              disabled={!currentTrack}
              onChange={(event) => seek(Number(event.target.value))}
              className="w-full accent-emerald-500"
            />

            <span>{formatTime(duration)}</span>
          </div>

          <div className="flex items-center justify-center gap-8">
            <button
              aria-label="Previous track"
              onClick={() => changeTrack(-1)}
              disabled={!musicList.length}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-black disabled:opacity-40"
            >
              <svg
                aria-hidden="true"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M6 5h3v14H6zM19 5 9 12l10 7z" />
              </svg>
            </button>

            <button
              aria-label={isPlaying ? "Pause" : "Play"}
              onClick={togglePlayback}
              disabled={!musicList.length}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-xl text-black disabled:opacity-40"
            >
              {isPlaying ? (
                <svg
                  aria-hidden="true"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
                </svg>
              ) : (
                <svg
                  aria-hidden="true"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M8 5v14l12-7z" />
                </svg>
              )}
            </button>

            <button
              aria-label="Next track"
              onClick={() => changeTrack(1)}
              disabled={!musicList.length}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-black disabled:opacity-40"
            >
              <svg
                aria-hidden="true"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M15 5h3v14h-3zM5 5l10 7-10 7z" />
              </svg>
            </button>
          </div>

          <div className="flex items-center justify-center gap-3">
            <span className="text-xs text-zinc-400">Volume</span>

            <input
              type="range"
              aria-label="Volume"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(event) => changeVolume(Number(event.target.value))}
              className="w-28 accent-emerald-500"
            />
          </div>
        </div>
      </footer>
    </main>
  );
}
