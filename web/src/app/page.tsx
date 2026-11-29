"use client";

import { useEffect, useRef, useState } from "react";
import type { Music } from "@/types/music";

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

  async function loadMusic() {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/music", {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("Unable to load music");
      }

      const data: Music[] = await response.json();

      setMusicList(data);
    } catch {
      setError("Unable to load music library");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function fetchInitialMusic() {
      try {
        const response = await fetch("/api/music", {
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("Unable to load music");
        }

        const data: Music[] = await response.json();

        if (!controller.signal.aborted) {
          setMusicList(data);
        }
      } catch {
        if (!controller.signal.aborted) {
          setError("Unable to load music library");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void fetchInitialMusic();

    return () => {
      controller.abort();
    };
  }, []);

  async function playTrack(track: Music) {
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
  }

  function togglePlayback() {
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
  }

  function changeTrack(direction: number) {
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
  }

  function seek(value: number) {
    const audio = audioRef.current;

    if (!audio || !Number.isFinite(audio.duration)) return;

    audio.currentTime = value;

    setCurrentTime(value);
  }

  function changeVolume(value: number) {
    setVolume(value);

    if (audioRef.current) {
      audioRef.current.volume = value;
    }
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-white">
      <div className="mx-auto max-w-3xl px-5 pb-64 pt-10">
        <header className="mb-10 flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">MusicFlow</h1>

            <p className="mt-2 text-sm text-zinc-400">
              Telegram-powered music library
            </p>
          </div>

          <button
            onClick={() => void loadMusic()}
            className="rounded-lg bg-zinc-800 px-4 py-2 text-sm hover:bg-zinc-700"
          >
            Refresh
          </button>
        </header>

        {error && (
          <div className="mb-5 rounded-lg bg-red-950 p-4 text-red-300">
            {error}
          </div>
        )}

        <h2 className="mb-4 text-lg font-semibold">
          Your Library · {musicList.length} tracks
        </h2>

        {loading && <p className="text-zinc-400">Loading...</p>}

        {!loading && musicList.length === 0 && (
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
              className="text-xl disabled:opacity-40"
            >
              ⏮
            </button>

            <button
              aria-label={isPlaying ? "Pause" : "Play"}
              onClick={togglePlayback}
              disabled={!musicList.length}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-xl text-black disabled:opacity-40"
            >
              {isPlaying ? "Ⅱ" : "▶"}
            </button>

            <button
              aria-label="Next track"
              onClick={() => changeTrack(1)}
              disabled={!musicList.length}
              className="text-xl disabled:opacity-40"
            >
              ⏭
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
