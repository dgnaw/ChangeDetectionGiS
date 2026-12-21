import React, { useEffect, useRef, useState } from "react";
import type { PreloadProgress } from "../api/client";
import { formatTimelineLabel, getTimelineBracket } from "../utils/timeline";

export type PlaybackSpeed = 0.5 | 1 | 2;

const SPEEDS: PlaybackSpeed[] = [0.5, 1, 2];
/** Tốc độ chuẩn 1x: ~2.2 giây cho mỗi chặng 2 năm (8.8 giây cho toàn bộ 2016 → 2024). */
const YEARS_PER_SECOND_1X = 2 / 2.2;

interface TimeSliderProps {
  years: number[];
  timelineValue: number;
  onChange: (value: number) => void;
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
  disabled?: boolean;
  preloadStatus: PreloadProgress;
  onRequestPreload?: () => void;
}

export const TimeSlider: React.FC<TimeSliderProps> = ({
  years,
  timelineValue,
  onChange,
  playing,
  onPlayingChange,
  disabled = false,
  preloadStatus,
  onRequestPreload
}) => {
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [loop, setLoop] = useState<boolean>(true);
  const [pendingPlay, setPendingPlay] = useState<boolean>(false);

  const minYear = years[0] ?? 2016;
  const maxYear = years[years.length - 1] ?? 2024;
  const valueRef = useRef<number>(timelineValue);
  valueRef.current = timelineValue;

  // Vòng lặp 60 FPS bằng requestAnimationFrame
  useEffect(() => {
    if (!playing || disabled || !preloadStatus.ready || years.length < 2) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;

      let next = valueRef.current + dt * YEARS_PER_SECOND_1X * speed;
      if (next >= maxYear) {
        if (loop) {
          const span = maxYear - minYear;
          next = span > 0 ? minYear + ((next - maxYear) % span) : minYear;
        } else {
          valueRef.current = maxYear;
          onChange(maxYear);
          onPlayingChange(false);
          return;
        }
      }

      valueRef.current = next;
      onChange(next);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, disabled, preloadStatus.ready, speed, loop, minYear, maxYear, years.length, onChange, onPlayingChange]);

  // Tự động phát khi preload xong nếu người dùng vừa bấm Play
  useEffect(() => {
    if (pendingPlay && preloadStatus.ready && !disabled) {
      setPendingPlay(false);
      onPlayingChange(true);
    }
  }, [pendingPlay, preloadStatus.ready, disabled, onPlayingChange]);

  // Tự động tạm dừng khi bị khóa (Compare Mode)
  useEffect(() => {
    if (disabled) {
      setPendingPlay(false);
      if (playing) onPlayingChange(false);
    }
  }, [disabled, playing, onPlayingChange]);

  const handleTogglePlay = () => {
    if (disabled) return;
    if (playing) {
      setPendingPlay(false);
      onPlayingChange(false);
      return;
    }
    if (timelineValue >= maxYear - 0.01) {
      valueRef.current = minYear;
      onChange(minYear);
    }
    if (!preloadStatus.ready) {
      onRequestPreload?.();
      setPendingPlay(true);
    } else {
      onPlayingChange(true);
    }
  };

  const handleJumpYear = (y: number) => {
    if (disabled) return;
    valueRef.current = y;
    onChange(y);
  };

  const bracket = getTimelineBracket(timelineValue, years);
  const progressPct = maxYear > minYear ? ((timelineValue - minYear) / (maxYear - minYear)) * 100 : 0;
  const preloadPct = preloadStatus.total > 0 ? Math.round((preloadStatus.loaded / preloadStatus.total) * 100) : 0;

  return (
    <div className={`atlas-timeline${disabled ? " is-disabled" : ""}`}>
      {/* Nút Play / Pause */}
      <button
        type="button"
        onClick={handleTogglePlay}
        disabled={disabled}
        aria-label={playing ? "Tạm dừng timelapse" : pendingPlay ? "Đang tải dữ liệu 5 năm" : "Phát timelapse"}
        title={playing ? "Tạm dừng timelapse" : pendingPlay ? "Đang tải dữ liệu 5 năm…" : "Phát video timelapse"}
        className={`atlas-play-btn${playing ? " is-playing" : pendingPlay ? " is-pending" : ""}`}
      >
        {playing ? (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
          </svg>
        ) : pendingPlay ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4" />
          </svg>
        ) : (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <polygon points="6 4 20 12 6 20 6 4" />
          </svg>
        )}
      </button>

      {/* Thanh tua liên tục 2016.0 → 2024.0 */}
      <div className="atlas-slider-track">
        <input
          id="year-slider"
          type="range"
          className="atlas-slider-input"
          min={minYear}
          max={maxYear}
          step={0.01}
          value={timelineValue}
          disabled={disabled}
          onChange={(e) => {
            const v = Number(e.target.value);
            valueRef.current = v;
            onChange(v);
          }}
          style={{
            background: `linear-gradient(to right, var(--river) 0%, var(--river) ${progressPct}%, var(--border-strong) ${progressPct}%, var(--border-strong) 100%)`
          }}
        />
        <div className="atlas-slider-years">
          {years.map((y) => {
            const isNearest = y === bracket.nearestYear;
            return (
              <button
                key={y}
                type="button"
                disabled={disabled}
                onClick={() => handleJumpYear(y)}
                title={`Nhảy tới mốc năm ${y}`}
                className={`atlas-year-tick${isNearest ? " is-nearest" : ""}`}
              >
                {y}
              </button>
            );
          })}
        </div>
      </div>

      {/* Nhãn thời gian liên tục */}
      <label htmlFor="year-slider" className="atlas-timeline-label">
        {formatTimelineLabel(timelineValue)}
      </label>

      {/* Tốc độ phát 0.5x / 1x / 2x */}
      <div role="group" aria-label="Tốc độ phát" className="atlas-speed-group">
        {SPEEDS.map((s) => {
          const active = speed === s;
          return (
            <button
              key={s}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => setSpeed(s)}
              title={`Tốc độ ${s}x`}
              className={`atlas-speed-btn${active ? " is-active" : ""}`}
            >
              {s}x
            </button>
          );
        })}
      </div>

      {/* Nút Lặp lại (Loop) */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setLoop((l) => !l)}
        aria-pressed={loop}
        title={loop ? "Đang bật lặp lại (Loop)" : "Đang tắt lặp lại (Loop)"}
        className={`atlas-loop-btn${loop ? " is-active" : ""}`}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17 2l4 4-4 4" />
          <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
          <path d="M7 22l-4-4 4-4" />
          <path d="M21 13v1a4 4 0 0 1-4 4H3" />
        </svg>
        Lặp
      </button>

      {/* Trạng thái preload cache 5 năm */}
      {preloadStatus.error ? (
        <span title={preloadStatus.error} className="atlas-cache-pill is-error">
          Lỗi tải cache
        </span>
      ) : preloadStatus.ready ? (
        <span title="Đã tải trước và cache toàn bộ 5 mốc năm (2016–2024)" className="atlas-cache-pill is-ready">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          Cache 5 năm
        </span>
      ) : (
        <span
          title={`Đang tải trước dữ liệu 5 năm (${preloadStatus.loaded}/${preloadStatus.total})`}
          className="atlas-cache-pill is-loading"
        >
          <span>
            Đệm {preloadStatus.loaded}/{preloadStatus.total}
          </span>
          <span className="atlas-cache-bar">
            <span className="atlas-cache-bar-fill" style={{ width: `${preloadPct}%` }} />
          </span>
        </span>
      )}
    </div>
  );
};
