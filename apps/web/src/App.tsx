import React, { useCallback, useEffect, useMemo, useState } from "react";
import { MapCanvas } from "./components/MapCanvas";
import { TimeSlider } from "./components/TimeSlider";
import { CompareToggle } from "./components/CompareToggle";
import { LayerControl } from "./components/LayerControl";
import { StatsChart } from "./components/StatsChart";
import {
  VALID_YEARS,
  fetchHealth,
  fetchTimeseries,
  getDataSource,
  preloadAllLayers,
  subscribeDataSource,
  type DataSource,
  type PreloadProgress,
  type TimeseriesPoint,
  type TimeseriesResponse
} from "./api/client";
import { formatTimelineLabel, getTimelineBracket, interpolateTimeseries } from "./utils/timeline";

const YEARS: number[] = [...VALID_YEARS];

const SOURCE_BADGE: Record<DataSource, { text: string; cls: string; title: string }> = {
  unknown: { text: "Đang kết nối…", cls: "is-unknown", title: "Đang kiểm tra Backend" },
  api: { text: "API FastAPI", cls: "is-api", title: "Dữ liệu từ http://localhost:8000" },
  mock: {
    text: "Mock contracts/",
    cls: "is-mock",
    title: "Backend chưa chạy — đang đọc dữ liệu mẫu từ contracts/mock và contracts/aoi.geojson"
  }
};

type ThemeMode = "light" | "dark";

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem("cdgis_web_theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });
  const [timelineValue, setTimelineValue] = useState<number>(2016);
  const [playing, setPlaying] = useState<boolean>(false);
  const [preloadStatus, setPreloadStatus] = useState<PreloadProgress>({
    loaded: 0,
    total: YEARS.length * 2,
    ready: false,
    error: null
  });

  const [showWater, setShowWater] = useState<boolean>(true);
  const [showPopulation, setShowPopulation] = useState<boolean>(true);
  const [onlyBuffer, setOnlyBuffer] = useState<boolean>(false);
  const [waterOpacity, setWaterOpacity] = useState<number>(0.7);
  const [popOpacity, setPopOpacity] = useState<number>(0.65);
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [compareYears, setCompareYears] = useState<[number, number]>([2016, 2024]);
  const [timeseries, setTimeseries] = useState<TimeseriesResponse | null>(null);
  const [source, setSource] = useState<DataSource>(getDataSource());

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("cdgis_web_theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => subscribeDataSource(setSource), []);

  const triggerPreload = useCallback(() => {
    preloadAllLayers(setPreloadStatus).catch((err) =>
      console.error("Không tải trước được toàn bộ 5 năm dữ liệu", err)
    );
  }, []);

  useEffect(() => {
    fetchHealth().catch(() => undefined);
    fetchTimeseries()
      .then(setTimeseries)
      .catch((err) => console.error("Không tải được chuỗi thời gian", err));
    triggerPreload();
  }, [triggerPreload]);

  const handleToggleCompare = useCallback((enabled: boolean) => {
    if (enabled) setPlaying(false);
    setCompareMode(enabled);
  }, []);

  const series: TimeseriesPoint[] = timeseries?.series ?? [];
  const current = useMemo(() => interpolateTimeseries(series, timelineValue), [series, timelineValue]);
  const bracket = useMemo(() => getTimelineBracket(timelineValue, YEARS), [timelineValue]);
  const badge = SOURCE_BADGE[source];

  return (
    <div className="atlas-shell">
      <header className="atlas-header">
        <div className="atlas-brand-group">
          <div className="atlas-compass" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
            </svg>
          </div>
          <div>
            <div className="atlas-title">ChangeDetectionGIS</div>
            <div className="atlas-subtitle">Sông Hồng · Hồ Tây · Đông Anh (2016–2024)</div>
          </div>
          <span title={badge.title} className={`atlas-source-badge ${badge.cls}`}>
            <span className="atlas-source-dot" aria-hidden="true" />
            {badge.text}
          </span>
        </div>

        <div className="atlas-header-right">
          <TimeSlider
            years={YEARS}
            timelineValue={timelineValue}
            onChange={setTimelineValue}
            playing={playing}
            onPlayingChange={setPlaying}
            disabled={compareMode}
            preloadStatus={preloadStatus}
            onRequestPreload={triggerPreload}
          />
          <button
            type="button"
            className="atlas-theme-btn"
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            aria-label="Chuyển chế độ Sáng / Tối"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
            </svg>
            {theme === "dark" ? "Giấy sáng" : "Bản đồ đêm"}
          </button>
        </div>
      </header>

      <div className="atlas-body">
        <aside className="atlas-sidebar">
          <LayerControl
            showWater={showWater}
            showPopulation={showPopulation}
            onlyBuffer={onlyBuffer}
            waterOpacity={waterOpacity}
            popOpacity={popOpacity}
            onToggleWater={setShowWater}
            onTogglePopulation={setShowPopulation}
            onToggleOnlyBuffer={setOnlyBuffer}
            onChangeWaterOpacity={setWaterOpacity}
            onChangePopOpacity={setPopOpacity}
          />
          <CompareToggle
            enabled={compareMode}
            onToggle={handleToggleCompare}
            years={YEARS}
            compareYears={compareYears}
            onChangeYears={setCompareYears}
          />

          {current && !compareMode && (
            <div className="atlas-card">
              <div className="atlas-kpi-head">
                <span className="atlas-kpi-time">{formatTimelineLabel(timelineValue)}</span>
                {!bracket.isExactMilestone && <span className="atlas-interp-pill">nội suy</span>}
              </div>
              <div className="atlas-kpi-grid">
                <Kpi
                  label="Mặt nước"
                  value={`${current.water_area_km2.toFixed(2)} km²`}
                  sub={`${current.water_ratio_pct.toFixed(2)}% AOI`}
                />
                <Kpi
                  label="Dân số vùng đệm"
                  value={Math.round(current.pop_in_buffer_500m).toLocaleString("vi-VN")}
                  sub={`${current.pop_buffer_ratio_pct.toFixed(2)}% tổng dân`}
                  accent="accent-amber"
                />
                <Kpi
                  label="Nước tăng / mất"
                  value={`+${current.water_gain_km2.toFixed(2)} / −${current.water_loss_km2.toFixed(2)}`}
                  sub="km²"
                  accent="accent-moss"
                />
                <Kpi
                  label="Otsu · IoU JRC"
                  value={current.otsu_threshold.toFixed(3)}
                  sub={current.jrc_iou_score !== null ? `IoU ${current.jrc_iou_score.toFixed(2)}` : "IoU: n/a"}
                  accent="accent-teal"
                />
              </div>
            </div>
          )}

          <StatsChart
            series={series}
            timelineValue={timelineValue}
            highlightYears={compareMode ? compareYears : []}
            theme={theme}
          />
          <small className="atlas-sidebar-foot">
            CRS hiển thị: EPSG:4326 · Tính toán: EPSG:32648 · Click vào bản đồ để xem thuộc tính.
          </small>
        </aside>

        <MapCanvas
          timelineValue={timelineValue}
          playing={playing}
          preloadReady={preloadStatus.ready}
          showWater={showWater}
          showPopulation={showPopulation}
          onlyBuffer={onlyBuffer}
          waterOpacity={waterOpacity}
          popOpacity={popOpacity}
          compareMode={compareMode}
          compareYears={compareYears}
        />
      </div>
    </div>
  );
}

const Kpi: React.FC<{ label: string; value: string; sub: string; accent?: string }> = ({
  label,
  value,
  sub,
  accent = ""
}) => (
  <div className={`atlas-kpi ${accent}`}>
    <div className="atlas-kpi-label">{label}</div>
    <div className="atlas-kpi-val">{value}</div>
    <div className="atlas-kpi-sub">{sub}</div>
  </div>
);
