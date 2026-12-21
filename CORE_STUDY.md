# Tài Liệu Nghiên Cứu Lõi — ChangeDetectionGIS (Hanoi Urban Surface Water & Riparian Population)

> Tài liệu ôn tập bảo vệ đồ án/khóa luận, tập trung vào luồng dữ liệu không gian, thuật toán lõi, các hằng số nhạy cảm và kiến thức nền tảng.

---

## 1. Sơ đồ luồng dữ liệu đầu-cuối (Data Flow)

```text
[NGUỒN DỮ LIỆU ĐẦU VÀO]
  ├── Sentinel-2 L2A (Planetary Computer STAC, COG)        ├── GHSL GHS-POP R2023A (EC JRC, 100m GeoTIFF)
  │   B03 (10m), B11 (20m), SCL (20m) | EPSG:32648         │   Epochs: 2015, 2020, 2025 | ESRI:54009 (Mollweide)
  │   + contracts/aoi.geojson (EPSG:4326 -> EPSG:32648)    │
  ▼                                                        ▼
[1. THU THẬP & TIỀN XỬ LÝ RASTER — services/gis-pipeline/src/water/]
  fetch_stac.py: Cắt cửa sổ COG theo AOI (mùa khô 01-01..04-30, mây <= 40%, phủ sạch >= 98%)
    -> data/raw/sentinel2/{yr}/{scene}/{B03,B11,SCL}.tif (uint16/uint8, EPSG:32648)
  preprocess.py: Resample B11 (bilinear) & SCL (nearest) về 10m; trừ PB04.00 offset (-1000);
                 mask SCL mây/bóng -> NaN; tính MNDWI từng cảnh & lấy nanmedian theo năm
    -> composite/mndwi_{yr}.tif (float32, 10m, EPSG:32648, NoData=NaN)
  mndwi_otsu.py: Otsu trên cửa sổ [-0.30, 0.60], kẹp [0.00, 0.15]
    -> composite/water_mask_{yr}.tif (uint8: 1=nước, 0=đất, 255=NoData, 10m, EPSG:32648)
  ▼
[2. VECTOR HÓA, BIẾN ĐỘNG & ĐỐI CHỨNG JRC]
  vectorize.py: Opening+Closing 3x3 + lọc >= 50 px (0.005 km²); so sánh baseline 2016 (stable/gain/loss);
                polygonize 4-connected -> tính area_km2, perimeter_km, mean_mndwi trên EPSG:32648
                -> tái chiếu 1 lần sang EPSG:4326 -> simplify(0.0001°).make_valid() -> làm tròn 6 chữ số
    -> data/processed/water_{yr}.geojson (EPSG:4326) + water_change_metrics.json
  validate_jrc.py: Tải JRC GSW (30m, EPSG:4326) -> resample nearest về lưới 10m EPSG:32648
    -> data/processed/jrc_validation_summary.json (IoU chính thức cho yr <= 2020, null cho 2022/2024)
  ▼                                                        ▼
[3. DÂN SỐ GHSL, NỘI SUY & CHỒNG LỚP BUFFER 500m — services/gis-pipeline/src/population/]
  clip_population.py: Cắt pad 300m -> tái chiếu bilinear sang lưới 100m EPSG:32648 (snap 500m)
                      + chuẩn hóa bảo toàn tổng dân số -> nội suy tuyến tính ra 2016..2024
    -> data/raw/ghsl/pop_100m_{yr}.tif (float32, 100m, EPSG:32648, NoData=-1.0)
  spatial_overlay.py: Hợp nhất mặt nước hoạt động (stable + gain) -> buffer 500m (EPSG:32648)
                      -> cắt AOI -> rasterio.mask trên pop_100m_{yr}.tif
    -> data/processed/pop_overlay_metrics.json + data/raw/ghsl/water_buffer_500m_{yr}.geojson (EPSG:4326)
  grid_to_geojson.py: Gộp bảo toàn 100m -> 50m -> 250m; lọc >= 5 người/ô; tính khoảng cách tâm ô tới nước
                      (EPSG:32648) -> tái chiếu EPSG:4326 -> data/processed/pop_{yr}.geojson
  build_timeseries.py -> data/processed/timeseries_summary.json (EPSG:4326 / metric EPSG:32648)
  ▼
[4. KIỂM THỬ QA & NẠP POSTGIS — validate_outputs.py -> services/api/scripts/seed.py]
  validate_outputs.py: Kiểm tra 4 lớp (JSON Schema Draft 2020-12, unique ID, valid Polygon/MultiPolygon
                       trong bbox Hà Nội EPSG:4326, giới hạn dung lượng & sai số <= 0.02 km²)
    -> data/handover_for_B_processed.zip
  seed.py: Validate in-memory -> 1 transaction duy nhất: xóa bản ghi thừa + UPSERT (chunk 500)
           -> ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(...), 4326))
           -> sửa hình học lỗi bằng ST_Multi(ST_CollectionExtract(ST_MakeValid(geom), 3)) -> ANALYZE
    -> PostGIS: water_polygons, population_grids (GEOMETRY(4326) + GiST & B-tree), timeseries_metrics
  ▼
[5. TRUY VẤN API & HIỂN THỊ WEBGIS — services/api/app/ -> apps/web/src/]
  FastAPI (layers.py / _common.py): Xuất GeoJSON trực tiếp trong PostgreSQL
    (ST_AsGeoJSON(geom, 6) + json_build_object + json_agg) -> GZip (>= 1024 B) -> HTTP JSON (EPSG:4326)
  MapLibre GL JS (client.ts / MapCanvas.tsx): Preload 5 năm x 2 lớp vào JS Map; setData() 1 lần/năm;
    lọc only_buffer trên GPU bằng map.setFilter(); chuyển năm 60 FPS bằng cross-fade opacity.
```

---

## 2. Giải phẫu 4 hàm/module cốt lõi nhất

### (a) Tính MNDWI + phân ngưỡng Otsu
- **Tên file & tên hàm**: `services/gis-pipeline/src/water/preprocess.py` (`apply_pb0400_offset`, `mask_clouds_scl`, `load_and_preprocess_scene`, `compute_median_composite`) và `services/gis-pipeline/src/water/mndwi_otsu.py` (`compute_mndwi`, `threshold_otsu_water`, `run_mndwi_otsu_for_year`).
- **Input -> Output**: Per-scene `B03.tif` (10m), `B11.tif` (20m), `SCL.tif` (20m) (`uint16`/`uint8`, `EPSG:32648`) -> trung gian `composite/mndwi_{yr}.tif` (`float32`, 10m, `EPSG:32648`, `NoData=NaN`) -> đầu ra `composite/water_mask_{yr}.tif` (`uint8`: `1`=nước, `0`=đất, `255`=NoData, 10m, `EPSG:32648`) + `mndwi_stats_{yr}.json`.
- **Công thức / thư viện lõi**: Công thức Xu (2006) $\text{MNDWI} = \frac{B03 - B11}{B03 + B11}$ (`numpy`) và phân ngưỡng động `skimage.filters.threshold_otsu`:
  ```python
  mndwi = np.where((denom > 0) & np.isfinite(denom), (g - s) / denom, np.nan)
  raw_otsu = float(threshold_otsu(window_pixels))
  clamped_otsu = float(np.clip(raw_otsu, clamp_min, clamp_max))
  ```
- **Lý do kỹ thuật**: Trừ offset PB 04.00 (`-1000` từ `2022-01-25`) đồng bộ phản xạ chuỗi 2016–2024; lấy trung vị (`np.nanmedian`) triệt đường ghép mây sót; giới hạn cửa sổ Otsu `[-0.30, 0.60]` và kẹp `[0.00, 0.15]` ngăn bóng nhà cao tầng (MNDWI âm) hoặc nước đục làm lệch ngưỡng khỏi ranh giới vật lý đất–nước.

### (b) Vector hóa đa giác mặt nước + đối chứng độ chính xác với JRC
- **Tên file & tên hàm**: `services/gis-pipeline/src/water/vectorize.py` (`clean_binary_water_mask`, `classify_water_change_masks`, `_compute_zonal_mean_mndwi`, `vectorize_water_mask`) và `services/gis-pipeline/src/water/validate_jrc.py` (`compute_iou`, `compute_validation_metrics`, `fetch_and_align_jrc_rasters`, `run_jrc_validation`).
- **Input -> Output**: `water_mask_{yr}.tif` + baseline `water_mask_2016.tif` + `mndwi_{yr}.tif` (10m, `EPSG:32648`) -> `data/processed/water_{yr}.geojson` (`EPSG:4326`, `Polygon`/`MultiPolygon`) + `water_change_metrics.json`; đối chứng với `jrc-gsw` `seasonality`/`occurrence` (30m `EPSG:4326` -> tái chiếu 10m `EPSG:32648`) -> `data/processed/jrc_validation_summary.json`.
- **Công thức / thư viện lõi**: `scipy.ndimage` (`binary_opening`, `binary_closing`), `rasterio.features.shapes` (4-connected), `geopandas`/`shapely`, `rasterio.warp.reproject` (`Resampling.nearest`) và chỉ số $\text{IoU} = \frac{TP}{TP + FP + FN}$:
  ```python
  opened = ndimage.binary_opening(binary_mask.astype(bool), structure=MORPH_KERNEL_3X3)
  closed = ndimage.binary_closing(opened, structure=MORPH_KERNEL_3X3)
  simplified = gdf_4326.geometry.simplify(simplify_tol_deg, preserve_topology=True).make_valid()
  official_iou: float | None = float(seas_metrics["iou"]) if yr <= 2020 else None
  ```
- **Lý do kỹ thuật**: Lọc hình thái 3×3 + ngưỡng diện tích `50 px` (`0.005 km²`) xóa nhiễu muối tiêu và rung viền 1–2 pixel khi tính `gain`/`loss`; đo diện tích/chu vi trên `EPSG:32648` trước khi tái chiếu 1 lần sang `EPSG:4326` và đơn giản hóa `0.0001°` giữ sai số diện tích nhỏ mà vẫn đạt giới hạn `< 500 KB`; gán `null` cho `jrc_iou_score` năm 2022–2024 vì dữ liệu JRC GSW v1.3 chỉ phủ tới năm 2020.

### (c) Xử lý dân số GHSL + nội suy + chồng lớp Buffer 500m
- **Tên file & tên hàm**: `services/gis-pipeline/src/population/clip_population.py` (`download_and_clip_ghsl_epoch`, `interpolate_population_grid`), `services/gis-pipeline/src/population/spatial_overlay.py` (`load_active_water_32648`, `compute_pop_in_water_buffer`), và `services/gis-pipeline/src/population/grid_to_geojson.py` (`aggregate_100m_to_250m`, `export_population_grid_geojson`).
- **Input -> Output**: Tile `GHS-POP R2023A` 100m (`ESRI:54009`, mốc 2015/2020/2025) + `water_{yr}.geojson` (`EPSG:4326`) -> `pop_100m_{yr}.tif` (`float32`, 100m, `EPSG:32648`, `NoData=-1.0`) -> `data/processed/pop_overlay_metrics.json` + `data/processed/pop_{yr}.geojson` (ô lưới 250m, `EPSG:4326`).
- **Công thức / thư viện lõi**: Tái chiếu bảo toàn khối lượng (`rasterio.warp.reproject`), nội suy tuyến tính theo mốc 5 năm, chồng lớp buffer (`shapely` + `rasterio.mask`), và gộp ô bảo toàn 100m → 50m → 250m (`numpy`):
  ```python
  reproj[inside_aoi] *= float(total_native / total_reproj)
  return ((1.0 - weight) * grid_start + weight * grid_end).astype(np.float32)
  buffer_geom = active_water.geometry.union_all().buffer(buffer_m)
  agg_250m = np.repeat(np.repeat(clean * 0.25, 2, axis=0), 2, axis=1).reshape(h_250, 5, w_250, 5).sum(axis=(1, 3)).astype(np.float32)
  ```
- **Lý do kỹ thuật**: Tái chiếu song tuyến dữ liệu đếm dân số từ `ESRI:54009` sang `EPSG:32648` làm sai lệch tổng pixel nên bắt buộc nhân hệ số `total_native / total_reproj` để bảo toàn 100% dân số gốc; chỉ tạo buffer 500m quanh mặt nước hoạt động (`stable` + `gain`, loại `loss`) và chia ô phụ 50m để gộp sang lưới 250m (bội chung của snap 500m) giúp không thất thoát dân số trong khi giữ file `< 1536 KB`.

### (d) Kiểm thử chuẩn schema & nạp PostGIS (QA pipeline + `seed.py` + API PostGIS)
- **Tên file & tên hàm**: `services/gis-pipeline/src/validate_outputs.py` (`audit_processed_outputs`, `package_handover_bundles`), `services/api/scripts/seed.py` (`load_features`, `upsert_layer`, `seed`), `services/api/app/models.py` (`WaterPolygon`, `PopulationGrid`, `TimeseriesMetric`), và `services/api/app/routers/_common.py` (`feature_collection_query`) / `layers.py` (`get_water_layer`, `get_population_layer`).
- **Input -> Output**: 11 file contract `data/processed/{water_*,pop_*,timeseries_summary}` (`EPSG:4326`) -> bảng PostGIS `water_polygons`, `population_grids` (`GEOMETRY(GEOMETRY, 4326)` + GiST & B-tree) và `timeseries_metrics` -> HTTP GET trả về chuỗi JSON GeoJSON `FeatureCollection` (`EPSG:4326`, 6 chữ số thập phân, nén GZip).
- **Công thức / thư viện lõi**: `jsonschema.validate` (pipeline), SQLAlchemy + GeoAlchemy2 + PostGIS (`ST_GeomFromGeoJSON`, `ST_MakeValid`, `ST_CollectionExtract`, `ST_AsGeoJSON`, `json_agg`):
  ```python
  func.ST_Force2D(func.ST_SetSRID(func.ST_GeomFromGeoJSON(geojson), 4326))
  values(geom=func.ST_Multi(func.ST_CollectionExtract(func.ST_MakeValid(table.c.geom), 3)))
  cast(func.ST_AsGeoJSON(model.geom, GEOJSON_MAX_DECIMALS), JSON)
  ```
- **Lý do kỹ thuật**: Dùng kiểu cột tổng quát `GEOMETRY(4326)` kết hợp `ST_MakeValid` + `ST_CollectionExtract(..., 3)` xử lý trơn tru cả `Polygon`/`MultiPolygon` (đảo giữa Hồ Tây, bãi bồi Sông Hồng) và loại bỏ điểm/đoạn suy biến sau sửa lỗi; ghép GeoJSON trực tiếp trong PostgreSQL (`ST_AsGeoJSON` + `json_agg`) tránh giải mã WKB và vòng lặp Python nên độ trễ API `< 50 ms`.

---

## 3. Bảng tham số & ngưỡng "nhạy cảm" (Magic Numbers)

| Tham số / Hằng số | File | Giá trị | Tác động nếu tăng | Tác động nếu giảm |
|---|---|---|---|---|
| `CRS_STORAGE` / `srid` | `gis-pipeline/src/config.py`, `api/app/models.py` | `EPSG:4326` (`4326`) | Không áp dụng (bắt buộc theo chuẩn RFC 7946 GeoJSON & MapLibre) | Sai chuẩn WGS84 gây lệch tọa độ trên MapLibre và lỗi schema |
| `CRS_METRIC` | `gis-pipeline/src/config.py`, `api/app/schemas.py` | `EPSG:32648` | Sai múi chiếu UTM gây méo diện tích (km²) và bán kính buffer 500m | Tính trực tiếp trên 4326 (độ) gây sai số biến dạng diện tích nghiêm trọng |
| `YEARS` / `VALID_YEARS` | `gis-pipeline/src/config.py`, `api/app/config.py` | `[2016, 2018, 2020, 2022, 2024]` | Tăng mật độ chuỗi thời gian nhưng tăng chi phí tải/xử lý | Mất độ phân giải xu hướng biến động theo chu kỳ 2 năm |
| `DRY_SEASON_WINDOW` / `SECONDARY_DRY_WINDOW` | `gis-pipeline/src/config.py`, `fetch_stac.py` | `01-01..04-30` / `10-01..12-31` | Mở rộng sang mùa mưa gây phồng diện tích mặt nước giả (ngập lụt) | Khó tìm đủ ảnh ít mây cho khu vực Hà Nội |
| `MAX_CLOUD_COVER_PCT` | `gis-pipeline/src/config.py` | `10.0%` (fallback `25%`, `35%`) | Nhiều cảnh ứng viên hơn nhưng tăng nguy cơ lọt mây/mù | Nhanh rơi vào nhánh fallback hoặc thiếu cảnh sạch |
| `MIN_AOI_COVERAGE_RATIO` | `gis-pipeline/src/water/fetch_stac.py` | `0.95` | Loại cả cảnh tốt chỉ hụt góc nhỏ ở biên AOI | Nhận cảnh khuyết mảng lớn tạo lỗ NoData trong composite |
| `MAX_SCENE_AOI_CLOUD_PCT` / `TARGET_COMBINED_CLEAR_PCT` | `gis-pipeline/src/water/fetch_stac.py` | `40.0%` / `98.0%` | Tải cảnh nhiều mây hơn hoặc ép tải thêm cảnh (trần 4 cảnh) | Lọc bỏ cảnh sạch cục bộ cần để vá lỗ, hoặc để sót lỗ NaN |
| `S2_PB0400_CUTOFF_DATE` / `S2_BOA_ADD_OFFSET` | `gis-pipeline/src/config.py` | `2022-01-25` / `-1000` (PB ≥ 4.0) | Trừ quá mức làm cắt cụt phản xạ vùng tối (nước) về `0` | Không trừ đủ làm phồng giá trị B03/B11, lệch MNDWI giai đoạn 2022–2024 |
| `INVALID_SCL_CLASSES` | `gis-pipeline/src/config.py` | `(0, 1, 3, 8, 9, 10)` | Che thêm lớp (vd. 2/7) dễ xóa nhầm mặt nước tối/đô thị | Che ít hơn làm lọt mây và bóng mây thành mặt nước giả |
| `OTSU_WINDOW_MIN` / `OTSU_WINDOW_MAX` | `gis-pipeline/src/config.py` | `-0.30` / `0.60` (tối thiểu `100` px) | Kéo dài đuôi histogram đất/thực vật làm lệch đỉnh hai mốt | Cửa sổ quá hẹp có thể bỏ sót thung lũng phân tách thật |
| `OTSU_CLAMP_MIN` / `OTSU_CLAMP_MAX` | `gis-pipeline/src/config.py` | `0.00` / `0.15` | Ngưỡng nước khắt khe hơn, dễ bỏ sót nước đục/nông | Ngưỡng thấp/âm bắt nhầm bóng tòa nhà và mặt đường nhựa |
| `MORPH_KERNEL_3X3` | `gis-pipeline/src/water/vectorize.py` | Ma trận `3×3` toàn `1` | Xói mòn và làm đứt gãy các kênh mương, sông hẹp | Sót nhiễu muối tiêu và răng cưa 1 pixel dọc bờ nước |
| `MIN_WATER_AREA_KM2` | `gis-pipeline/src/config.py` | `0.005 km²` (`50` px @ 10m) | Xóa mất ao hồ đô thị nhỏ, giảm số đa giác | Giữ lại cụm nhiễu nhỏ, phình GeoJSON và tạo `gain`/`loss` giả |
| `connectivity` / `baseline_year` | `gis-pipeline/src/water/vectorize.py` | `4` (4-connected) / `2016` | 8-connected gộp nhầm các hồ chỉ chạm góc chéo; đổi mốc làm lệch toàn bộ `gain`/`loss` | Không áp dụng (`4` là chuẩn bảo thủ khi polygonize) |
| `SIMPLIFY_TOLERANCE_DEG` | `gis-pipeline/src/config.py` | `0.0001°` (~11 m) | File nhỏ hơn nhưng bờ sông/hồ bị gãy khúc, lệch diện tích | Đường bờ sắc hơn nhưng dễ vượt trần `500 KB` WebGIS |
| Coordinate `precision` / `GEOJSON_MAX_DECIMALS` | `vectorize.py`, `grid_to_geojson.py`, `api/app/routers/_common.py` | `6` chữ số (~0.11 m ở 21°N) | Phình payload JSON >30% với độ chính xác dưới mm vô nghĩa (ảnh 10m) | Giảm còn 3–4 chữ số gây giật tọa độ 11–110 m, bẹp kênh hẹp |
| JRC `seasonality` / `occurrence` | `gis-pipeline/src/water/validate_jrc.py` | `1..12` tháng / `25..100%` | Chỉ giữ mặt nước vĩnh viễn -> giảm Recall so với ảnh mùa khô S2 | Gộp cả pixel ngập tạm thời -> giảm IoU đối chứng của S2 |
| `GHSL_EPOCHS` / `GHSL_NODATA` | `gis-pipeline/src/population/clip_population.py` | `(2015, 2020, 2025)` / `-1.0` (gốc `-200.0`) | Cố định theo chuẩn chu kỳ 5 năm của EC JRC R2023A | Không thể tách nhỏ hơn nếu không nội suy tuyến tính |
| Reproject `pad` / Grid `snap` | `gis-pipeline/src/population/clip_population.py` | `300.0 m` / `500.0 m` | Pad lớn an toàn biên hơn; snap lớn hơn tăng phần đệm rìa | Pad nhỏ gây NaN ở rìa khi bilinear; snap không chia hết 250m làm lệch lưới |
| `BUFFER_RADIUS_METERS` | `gis-pipeline/src/config.py` | `500.0 m` | Mở rộng hành lang ven nước -> tăng `pop_in_buffer_500m` | Thu hẹp hành lang -> giảm dân số chịu ảnh hưởng ven nước |
| `POP_GRID_AGG_METERS` | `gis-pipeline/src/config.py` | `250 m` (`0.0625 km²`) | Ít ô hơn, file nhẹ hơn nhưng mất chi tiết phân bố dân cư | Mịn hơn nhưng số ô tăng bậc 2, dễ vượt trần `1536 KB` |
| `MIN_POP_PER_CELL` | `gis-pipeline/src/config.py` | `5.0` người/ô | File nhẹ hơn nhưng bỏ sót vùng ven đô mật độ thấp | Giữ nhiều ô gần rỗng, phình dung lượng `pop_{yr}.geojson` |
| `MAX_WATER_GEOJSON_KB` / `MAX_POP_GEOJSON_KB` / Area diff | `gis-pipeline/src/validate_outputs.py` | `500 KB` / `1536 KB` / `0.02 km²` | Cho phép payload nặng (chậm tải WebGIS) hoặc che giấu lệch diện tích | Báo lỗi QA giả dù làm tròn 2 chữ số thập phân bình thường |
| `PA3_LON_BOUNDS` / `PA3_LAT_BOUNDS` | `gis-pipeline/src/validate_outputs.py` | `(105.75, 105.96)` / `(20.98, 21.18)` | Nới lỏng kiểm tra phát hiện lỗi lệch hệ tọa độ | Báo lỗi giả cho các đa giác sát biên AOI |
| `CHUNK_SIZE` / `ST_CollectionExtract` type | `services/api/scripts/seed.py` | `500` dòng / `3` (Polygon) | Chunk lớn ít round-trip hơn nhưng tăng áp lực bộ nhớ parse SQL | Chunk nhỏ làm chậm seed; đổi type `3` sang `1`/`2` sẽ xóa sạch đa giác |
| `GZipMiddleware minimum_size` / DB `pool_size`+`max_overflow` | `api/app/main.py`, `api/app/db.py` | `1024 B` / `5 + 10` (tối đa 15) | Bỏ sót nén GeoJSON cỡ vừa; pool quá lớn dễ cạn `max_connections` DB | Tốn CPU nén response `/health` nhỏ; pool nhỏ gây nghẽn khi FE preload 10 request song song |

---

## 4. Danh sách từ khóa cần tự research thêm

1. **Chỉ số MNDWI (Xu, 2006) & Chuẩn hóa bức xạ Sentinel-2 L2A (PB 04.00 Offset, SCL)**
   - Nền tảng viễn thám cốt lõi nhất của đồ án: cần giải thích rõ vì sao thay băng NIR bằng SWIR (`B11`) triệt được nhiễu bê tông/đô thị tại Hà Nội, và vì sao bắt buộc trừ `-1000` sau mốc `2022-01-25` để chuỗi 2016–2024 không bị gãy thang đo.
2. **Phân ngưỡng động Otsu có cửa sổ & kẹp biên (Windowed & Clamped Otsu Thresholding)**
   - Cần nắm nguyên lý cực đại hóa phương sai liên lớp (inter-class variance) của Otsu và giải thích được vì sao ảnh đô thị không có phân bố hai đỉnh lý tưởng nên phải giới hạn cửa sổ `[-0.30, 0.60]` kết hợp kẹp biên `[0.00, 0.15]`.
3. **Kiến trúc đa hệ quy chiếu (Multi-CRS: `EPSG:4326` vs `EPSG:32648` vs `ESRI:54009`)**
   - Câu hỏi kinh điển của hội đồng GIS: nắm chắc ranh giới giữa hệ tọa độ địa lý (lưu trữ chuẩn RFC 7946/PostGIS/WebGIS), hệ chiếu mét UTM Zone 48N (tính diện tích, chu vi, buffer 500m) và hệ chiếu diện tích bằng World Mollweide của GHSL.
4. **Hậu xử lý hình thái học, Vector hóa & Tính hợp lệ Topo (Morphology, Douglas–Peucker, OGC Validity)**
   - Giúp bảo vệ trọn vẹn chuỗi chuyển đổi raster → vector: vai trò của `opening`/`closing` 3×3, liên thông 4 hướng, đơn giản hóa bảo toàn topo (`simplify(..., preserve_topology=True)`) và sửa đa giác tự cắt trong PostGIS (`ST_MakeValid` + `ST_CollectionExtract(..., 3)`).
5. **Tái chiếu & tổng hợp bảo toàn khối lượng (Mass-Preserving / Pycnophylactic Reprojection & Aggregation)**
   - Rất dễ bị hỏi xoáy ở phần dân số: giải thích vì sao dữ liệu đếm dân số GHSL 100m khi tái chiếu `bilinear` sẽ lệch tổng dân số nên phải nhân chuẩn hóa `total_native / total_reproj`, và cách chia ô phụ 50m để gộp lên lưới 250m mà không thất thoát người.
6. **Đánh giá độ chính xác viễn thám (Confusion Matrix, IoU/Jaccard, F1) & Chênh lệch đa cảm biến (10m vs 30m)**
   - Cần thuộc công thức IoU, F1, Precision, Recall và biết lập luận về sai số hỗn hợp pixel (mixed-pixel) khi đối chứng Sentinel-2 10m với JRC GSW 30m (Landsat), cũng như lý do `jrc_iou_score` bằng `null` cho năm 2022–2024.
7. **Chỉ mục không gian PostGIS (GiST R-tree) & Truyền tải In-DB `ST_AsGeoJSON` so với Vector Tiles (`ST_AsMVT`)**
   - Giúp trả lời thuyết phục về hiệu năng WebGIS: vì sao ghép GeoJSON trong PostgreSQL + GZip + lọc GPU trên MapLibre đạt `< 50 ms` và 60 FPS cho AOI 241,8 km², đồng thời chỉ ra ngưỡng quy mô (cấp quốc gia/toàn cầu) cần chuyển sang `ST_AsMVT` + `ST_TileEnvelope`.
