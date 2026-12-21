import React from "react";

interface LayerControlProps {
  showWater: boolean;
  showPopulation: boolean;
  onlyBuffer: boolean;
  waterOpacity: number;
  popOpacity: number;
  onToggleWater: (v: boolean) => void;
  onTogglePopulation: (v: boolean) => void;
  onToggleOnlyBuffer: (v: boolean) => void;
  onChangeWaterOpacity: (v: number) => void;
  onChangePopOpacity: (v: number) => void;
}

interface OpacitySliderProps {
  label: string;
  value: number;
  disabled: boolean;
  onChange: (v: number) => void;
}

const OpacitySlider: React.FC<OpacitySliderProps> = ({ label, value, disabled, onChange }) => {
  const pct = Math.round(value * 100);
  return (
    <label className={`atlas-opacity-row${disabled ? " is-disabled" : ""}`}>
      <span className="atlas-opacity-label">Độ mờ: {pct}%</span>
      <input
        type="range"
        className="atlas-range"
        aria-label={label}
        min={0}
        max={100}
        step={5}
        value={pct}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
      />
    </label>
  );
};

export const LayerControl: React.FC<LayerControlProps> = ({
  showWater,
  showPopulation,
  onlyBuffer,
  waterOpacity,
  popOpacity,
  onToggleWater,
  onTogglePopulation,
  onToggleOnlyBuffer,
  onChangeWaterOpacity,
  onChangePopOpacity
}) => {
  return (
    <div className="atlas-card atlas-control-stack">
      <div className="atlas-card-kicker">Lớp dữ liệu không gian</div>
      <label className="atlas-check-row">
        <input type="checkbox" checked={showWater} onChange={(e) => onToggleWater(e.target.checked)} />
        <span className="atlas-swatch" style={{ background: "#1B4F72" }} />
        Lớp Mặt nước (MNDWI – Otsu)
      </label>
      <OpacitySlider label="Độ mờ lớp Mặt nước" value={waterOpacity} disabled={!showWater} onChange={onChangeWaterOpacity} />
      <label className="atlas-check-row">
        <input type="checkbox" checked={showPopulation} onChange={(e) => onTogglePopulation(e.target.checked)} />
        <span className="atlas-swatch" style={{ background: "linear-gradient(90deg, #f6d5a8, #a6361c)" }} />
        Lớp Dân cư (GHSL 250m)
      </label>
      <OpacitySlider label="Độ mờ lớp Dân cư" value={popOpacity} disabled={!showPopulation} onChange={onChangePopOpacity} />
      <label
        className={`atlas-check-row is-indented${showPopulation ? "" : " is-disabled"}`}
        title="Gọi API với only_buffer=true — chỉ các ô có in_water_buffer_500m = true"
      >
        <input
          type="checkbox"
          disabled={!showPopulation}
          checked={onlyBuffer}
          onChange={(e) => onToggleOnlyBuffer(e.target.checked)}
        />
        Chỉ hiện dân cư trong vùng đệm 500m
      </label>
    </div>
  );
};
