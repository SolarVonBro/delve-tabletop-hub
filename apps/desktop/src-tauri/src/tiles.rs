//! Native tile pyramid slicer: decodes a map image once, encodes every 512×512 tile of every LOD level as
//! lossy WebP on a bounded rayon pool and stores the tiles as content-addressed assets. The pyramid layout
//! is exactly `buildTilePyramidSpec` / `describeTile` of `@delve/engine` (LOD n = ceil(size / 2^n)).

use crate::error::{AppError, AppResult};
use crate::storage::Store;
use image::RgbaImage;
use rayon::prelude::*;
use serde::Serialize;
use std::collections::BTreeMap;
use std::time::Instant;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LevelSpec {
    pub pixel_width: u32,
    pub pixel_height: u32,
    pub cols: u32,
    pub rows: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SliceResult {
    pub width: u32,
    pub height: u32,
    pub tile_hashes: BTreeMap<String, String>,
    pub tile_count: usize,
    pub threads: usize,
    pub millis: u64,
}

/// Same arithmetic as `buildTilePyramidSpec` in `packages/engine/src/tiles/pyramid.ts`.
pub fn pyramid_levels(width: u32, height: u32, tile_size: u32) -> (u32, Vec<LevelSpec>) {
    let w = width.max(1);
    let h = height.max(1);
    let tile = tile_size.max(64);
    let max_dim = w.max(h);
    let max_lod = if max_dim <= tile {
        0
    } else {
        (max_dim as f64 / tile as f64).log2().ceil() as u32
    };
    let levels = (0..=max_lod)
        .map(|lod| {
            let ds = 1u64 << lod;
            let pw = ((w as u64).div_ceil(ds)).max(1) as u32;
            let ph = ((h as u64).div_ceil(ds)).max(1) as u32;
            LevelSpec {
                pixel_width: pw,
                pixel_height: ph,
                cols: pw.div_ceil(tile),
                rows: ph.div_ceil(tile),
            }
        })
        .collect();
    (tile, levels)
}

/// Threads for a `PerformanceProfile`: `eco` keeps two cores free for the UI and the host engine.
pub fn threads_for_profile(profile: &str) -> usize {
    let n = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2);
    match profile {
        "eco" => 2.min(n).max(1),
        "ultra" => n.saturating_sub(1).max(1),
        _ => (n / 2).max(2).min(n),
    }
}

/// 2×2 box downscale to ceil(w/2) × ceil(h/2) (edge pixels average what exists).
fn halve(src: &RgbaImage) -> RgbaImage {
    let (sw, sh) = src.dimensions();
    let (dw, dh) = (sw.div_ceil(2).max(1), sh.div_ceil(2).max(1));
    let raw = src.as_raw();
    let mut out = vec![0u8; (dw * dh * 4) as usize];
    out.par_chunks_mut((dw * 4) as usize)
        .enumerate()
        .for_each(|(y, row)| {
            let y0 = (y as u32) * 2;
            let y1 = (y0 + 1).min(sh - 1);
            for x in 0..dw {
                let x0 = x * 2;
                let x1 = (x0 + 1).min(sw - 1);
                let mut acc = [0u32; 4];
                let mut n = 0u32;
                for (px, py) in [(x0, y0), (x1, y0), (x0, y1), (x1, y1)] {
                    if (px != x0 && x1 == x0) || (py != y0 && y1 == y0) {
                        continue;
                    }
                    let i = ((py * sw + px) * 4) as usize;
                    for c in 0..4 {
                        acc[c] += raw[i + c] as u32;
                    }
                    n += 1;
                }
                let o = (x * 4) as usize;
                for c in 0..4 {
                    row[o + c] = ((acc[c] + n / 2) / n) as u8;
                }
            }
        });
    RgbaImage::from_raw(dw, dh, out).expect("halved image buffer")
}

fn encode_tile(img: &RgbaImage, x: u32, y: u32, w: u32, h: u32, quality: f32) -> Vec<u8> {
    let (iw, _) = img.dimensions();
    let raw = img.as_raw();
    let mut buf = Vec::with_capacity((w * h * 4) as usize);
    for row in y..y + h {
        let start = ((row * iw + x) * 4) as usize;
        buf.extend_from_slice(&raw[start..start + (w * 4) as usize]);
    }
    let opaque = buf.chunks_exact(4).all(|p| p[3] == 255);
    let encoded = if opaque {
        let rgb: Vec<u8> = buf.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
        webp::Encoder::from_rgb(&rgb, w, h).encode(quality)
    } else {
        webp::Encoder::from_rgba(&buf, w, h).encode(quality)
    };
    encoded.to_vec()
}

/// Slices `bytes` (PNG / JPEG / WebP) into a WebP tile pyramid stored in `store`.
pub fn slice_into_store(
    store: &Store,
    bytes: &[u8],
    base_hash: &str,
    tile_size: u32,
    quality: f32,
    threads: usize,
) -> AppResult<SliceResult> {
    let started = Instant::now();
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads.max(1))
        .thread_name(|i| format!("delve-tiles-{i}"))
        .build()
        .map_err(|e| AppError::msg(e.to_string()))?;
    let quality = (quality.clamp(0.05, 1.0) * 100.0).round();
    pool.install(|| {
        let mut level_img = image::load_from_memory(bytes)?.into_rgba8();
        let (width, height) = level_img.dimensions();
        let (tile, levels) = pyramid_levels(width, height, tile_size);
        let mut tile_hashes = BTreeMap::new();
        for (lod, level) in levels.iter().enumerate() {
            if lod > 0 {
                // Each level is produced from the previous one; the larger image is dropped right away.
                level_img = halve(&level_img);
            }
            debug_assert_eq!(level_img.dimensions(), (level.pixel_width, level.pixel_height));
            let img = &level_img;
            let stored: Vec<AppResult<(String, String)>> = (0..level.cols * level.rows)
                .into_par_iter()
                .map(|i| {
                    let (col, row) = (i % level.cols, i / level.cols);
                    let x = col * tile;
                    let y = row * tile;
                    let w = tile.min(level.pixel_width - x).max(1);
                    let h = tile.min(level.pixel_height - y).max(1);
                    let webp = encode_tile(img, x, y, w, h, quality);
                    let key = format!("{lod}/{col}/{row}");
                    let meta = store.put_asset(
                        &webp,
                        "image/webp",
                        Some(format!("{base_hash}_{key}.webp")),
                        None,
                    )?;
                    Ok((key, meta.hash))
                })
                .collect();
            for item in stored {
                let (key, hash) = item?;
                tile_hashes.insert(key, hash);
            }
        }
        Ok(SliceResult {
            width,
            height,
            tile_count: tile_hashes.len(),
            tile_hashes,
            threads: threads.max(1),
            millis: started.elapsed().as_millis() as u64,
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat, Rgba};
    use std::io::Cursor;

    #[test]
    fn levels_match_the_engine_spec() {
        // 8K map, 512 tiles: LOD 0..4 → 16², 8², 4², 2², 1 tiles.
        let (_, l) = pyramid_levels(8192, 8192, 512);
        assert_eq!(l.iter().map(|x| x.cols * x.rows).collect::<Vec<_>>(), [256, 64, 16, 4, 1]);
        let (_, l) = pyramid_levels(1300, 700, 512);
        assert_eq!(
            l,
            [
                LevelSpec { pixel_width: 1300, pixel_height: 700, cols: 3, rows: 2 },
                LevelSpec { pixel_width: 650, pixel_height: 350, cols: 2, rows: 1 },
                LevelSpec { pixel_width: 325, pixel_height: 175, cols: 1, rows: 1 },
            ]
        );
        let (tile, l) = pyramid_levels(300, 200, 16);
        assert_eq!(tile, 64);
        assert_eq!(l.len(), 4);
        assert_eq!(pyramid_levels(512, 512, 512).1.len(), 1);
    }

    #[test]
    fn halving_keeps_ceil_dimensions_and_averages() {
        let img = RgbaImage::from_fn(5, 3, |x, _| Rgba([if x % 2 == 0 { 0 } else { 200 }, 10, 20, 255]));
        let h = halve(&img);
        assert_eq!(h.dimensions(), (3, 2));
        assert_eq!(h.get_pixel(0, 0)[0], 100);
        assert_eq!(h.get_pixel(2, 0)[0], 0); // last column has no right neighbour
    }

    #[test]
    fn slices_a_map_into_stored_webp_tiles() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path()).unwrap();
        let src = RgbaImage::from_fn(1300, 700, |x, y| {
            Rgba([(x % 256) as u8, (y % 256) as u8, ((x + y) % 256) as u8, if x > 1200 { 128 } else { 255 }])
        });
        let mut png = Vec::new();
        image::DynamicImage::ImageRgba8(src)
            .write_to(&mut Cursor::new(&mut png), ImageFormat::Png)
            .unwrap();
        let res = slice_into_store(&store, &png, "base", 512, 0.85, 2).unwrap();
        assert_eq!((res.width, res.height, res.tile_count), (1300, 700, 9));
        let edge = &res.tile_hashes["0/2/1"];
        let (bytes, meta) = store.get_asset(edge).unwrap().unwrap();
        assert_eq!(meta.mime_type, "image/webp");
        assert_eq!(meta.filename.as_deref(), Some("base_0/2/1.webp"));
        let tile = image::load_from_memory(&bytes).unwrap();
        assert_eq!((tile.width(), tile.height()), (276, 188));
        let top = image::load_from_memory(&store.get_asset(&res.tile_hashes["2/0/0"]).unwrap().unwrap().0).unwrap();
        assert_eq!((top.width(), top.height()), (325, 175));
        assert!(image::load_from_memory(b"not an image").is_err());
    }
}
