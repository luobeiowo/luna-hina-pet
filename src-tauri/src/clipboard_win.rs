use std::io::Cursor;
use std::path::Path;

use image::{ImageFormat, Rgba, RgbaImage};

/// Composite semi-transparent pixels onto solid white (255, 255, 255)
/// so WeChat PC / QQ never paste transparent stickers with an ugly black background.
fn composite_over_white(src: &RgbaImage) -> RgbaImage {
    let (w, h) = src.dimensions();
    let mut out = RgbaImage::new(w, h);
    for (x, y, px) in src.enumerate_pixels() {
        let [r, g, b, a] = px.0;
        let alpha = a as u32;
        let inv = 255 - alpha;
        let rr = ((r as u32 * alpha + 255 * inv + 127) / 255) as u8;
        let gg = ((g as u32 * alpha + 255 * inv + 127) / 255) as u8;
        let bb = ((b as u32 * alpha + 255 * inv + 127) / 255) as u8;
        out.put_pixel(x, y, Rgba([rr, gg, bb, 255]));
    }
    out
}

/// Build a standard 40-byte BITMAPINFOHEADER + bottom-up 32-bit BGRA payload (CF_DIB = 8).
/// Using 32-bit BI_RGB avoids per-row 4-byte padding quirks and is universally accepted
/// by WeChat PC, QQ, DingTalk, Feishu, Word, Paint, and browsers.
fn encode_cf_dib_opaque(img: &RgbaImage) -> Vec<u8> {
    let (w, h) = img.dimensions();
    let pixel_bytes = (w as usize) * (h as usize) * 4;
    let mut buf = Vec::with_capacity(40 + pixel_bytes);

    buf.extend_from_slice(&40u32.to_le_bytes()); // biSize
    buf.extend_from_slice(&(w as i32).to_le_bytes()); // biWidth
    buf.extend_from_slice(&(h as i32).to_le_bytes()); // biHeight (positive = bottom-up)
    buf.extend_from_slice(&1u16.to_le_bytes()); // biPlanes
    buf.extend_from_slice(&32u16.to_le_bytes()); // biBitCount
    buf.extend_from_slice(&0u32.to_le_bytes()); // biCompression = BI_RGB
    buf.extend_from_slice(&(pixel_bytes as u32).to_le_bytes()); // biSizeImage
    buf.extend_from_slice(&0i32.to_le_bytes()); // biXPelsPerMeter
    buf.extend_from_slice(&0i32.to_le_bytes()); // biYPelsPerMeter
    buf.extend_from_slice(&0u32.to_le_bytes()); // biClrUsed
    buf.extend_from_slice(&0u32.to_le_bytes()); // biClrImportant

    for y in (0..h).rev() {
        for x in 0..w {
            let [r, g, b, _] = img.get_pixel(x, y).0;
            buf.extend_from_slice(&[b, g, r, 0xFF]);
        }
    }
    buf
}

/// Build a 124-byte BITMAPV5HEADER + bottom-up 32-bit BGRA payload (CF_DIBV5 = 17)
/// with explicit ARGB bitfield masks so alpha-aware Windows apps preserve transparency.
fn encode_cf_dibv5_alpha(img: &RgbaImage) -> Vec<u8> {
    let (w, h) = img.dimensions();
    let pixel_bytes = (w as usize) * (h as usize) * 4;
    let mut buf = Vec::with_capacity(124 + pixel_bytes);

    buf.extend_from_slice(&124u32.to_le_bytes()); // bV5Size
    buf.extend_from_slice(&(w as i32).to_le_bytes()); // bV5Width
    buf.extend_from_slice(&(h as i32).to_le_bytes()); // bV5Height (bottom-up)
    buf.extend_from_slice(&1u16.to_le_bytes()); // bV5Planes
    buf.extend_from_slice(&32u16.to_le_bytes()); // bV5BitCount
    buf.extend_from_slice(&3u32.to_le_bytes()); // bV5Compression = BI_BITFIELDS
    buf.extend_from_slice(&(pixel_bytes as u32).to_le_bytes()); // bV5SizeImage
    buf.extend_from_slice(&0i32.to_le_bytes()); // bV5XPelsPerMeter
    buf.extend_from_slice(&0i32.to_le_bytes()); // bV5YPelsPerMeter
    buf.extend_from_slice(&0u32.to_le_bytes()); // bV5ClrUsed
    buf.extend_from_slice(&0u32.to_le_bytes()); // bV5ClrImportant
    buf.extend_from_slice(&0x00FF_0000u32.to_le_bytes()); // bV5RedMask
    buf.extend_from_slice(&0x0000_FF00u32.to_le_bytes()); // bV5GreenMask
    buf.extend_from_slice(&0x0000_00FFu32.to_le_bytes()); // bV5BlueMask
    buf.extend_from_slice(&0xFF00_0000u32.to_le_bytes()); // bV5AlphaMask
    buf.extend_from_slice(&0x7352_4742u32.to_le_bytes()); // bV5CSType = LCS_sRGB ("sRGB")
    buf.extend_from_slice(&[0u8; 36]); // bV5Endpoints (CIEXYZTRIPLE)
    buf.extend_from_slice(&0u32.to_le_bytes()); // bV5GammaRed
    buf.extend_from_slice(&0u32.to_le_bytes()); // bV5GammaGreen
    buf.extend_from_slice(&0u32.to_le_bytes()); // bV5GammaBlue
    buf.extend_from_slice(&4u32.to_le_bytes()); // bV5Intent = LCS_GM_IMAGES
    buf.extend_from_slice(&0u32.to_le_bytes()); // bV5ProfileData
    buf.extend_from_slice(&0u32.to_le_bytes()); // bV5ProfileSize
    buf.extend_from_slice(&0u32.to_le_bytes()); // bV5Reserved

    for y in (0..h).rev() {
        for x in 0..w {
            let [r, g, b, a] = img.get_pixel(x, y).0;
            buf.extend_from_slice(&[b, g, r, a]);
        }
    }
    buf
}

fn encode_png_bytes(img: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut cursor = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(img.clone())
        .write_to(&mut cursor, ImageFormat::Png)
        .map_err(|e| format!("PNG 编码失败: {e}"))?;
    Ok(cursor.into_inner())
}

#[cfg(target_os = "windows")]
pub fn copy_png_file_to_clipboard(path: &Path, white_bg: bool) -> Result<(), String> {
    use std::ptr;
    use std::thread;
    use std::time::Duration;
    use windows_sys::Win32::Foundation::{GlobalFree, HANDLE};
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
    };

    const CF_DIB: u32 = 8;
    const CF_DIBV5: u32 = 17;

    let raw_png = std::fs::read(path)
        .map_err(|e| format!("读取贴图文件失败 ({}): {e}", path.display()))?;
    let decoded = image::load_from_memory_with_format(&raw_png, ImageFormat::Png)
        .map_err(|e| format!("解码 PNG 贴图失败: {e}"))?
        .to_rgba8();

    let (png_payload, dib_format, dib_payload) = if white_bg {
        let matted = composite_over_white(&decoded);
        let matted_png = encode_png_bytes(&matted)?;
        let cf_dib = encode_cf_dib_opaque(&matted);
        (matted_png, CF_DIB, cf_dib)
    } else {
        let cf_dibv5 = encode_cf_dibv5_alpha(&decoded);
        (raw_png, CF_DIBV5, cf_dibv5)
    };

    unsafe fn set_clipboard_bytes(format: u32, data: &[u8]) -> Result<(), String> {
        let hmem = GlobalAlloc(GMEM_MOVEABLE, data.len());
        if hmem.is_null() {
            return Err("分配剪贴板全局内存失败".to_string());
        }
        let locked = GlobalLock(hmem);
        if locked.is_null() {
            let _ = GlobalFree(hmem);
            return Err("锁定剪贴板全局内存失败".to_string());
        }
        ptr::copy_nonoverlapping(data.as_ptr(), locked as *mut u8, data.len());
        let _ = GlobalUnlock(hmem);

        let result = SetClipboardData(format, hmem as HANDLE);
        if result.is_null() {
            let _ = GlobalFree(hmem);
            return Err(format!("写入剪贴板格式 {format} 失败"));
        }
        Ok(())
    }

    unsafe {
        let mut opened = false;
        for _ in 0..6 {
            if OpenClipboard(ptr::null_mut()) != 0 {
                opened = true;
                break;
            }
            thread::sleep(Duration::from_millis(15));
        }
        if !opened {
            return Err("无法打开 Windows 剪贴板（可能正被其他程序占用），请重试".to_string());
        }

        let op_result = (|| {
            if EmptyClipboard() == 0 {
                return Err("清空剪贴板失败".to_string());
            }

            let png_name: [u16; 4] = [b'P' as u16, b'N' as u16, b'G' as u16, 0];
            let cf_png = RegisterClipboardFormatW(png_name.as_ptr());

            // Write DIB first for broad WeChat/QQ compatibility, plus registered PNG format.
            set_clipboard_bytes(dib_format, &dib_payload)?;
            if cf_png != 0 {
                let _ = set_clipboard_bytes(cf_png, &png_payload);
            }
            Ok(())
        })();

        let _ = CloseClipboard();
        op_result
    }
}

#[cfg(not(target_os = "windows"))]
pub fn copy_png_file_to_clipboard(path: &Path, white_bg: bool) -> Result<(), String> {
    let _ = (path, white_bg, composite_over_white, encode_cf_dib_opaque, encode_cf_dibv5_alpha, encode_png_bytes);
    Err("当前构建仅在 Windows 平台启用原生 PNG/DIB 剪贴板写入".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn white_matte_and_dib_encoding_produce_valid_headers() {
        let mut src = RgbaImage::new(2, 2);
        src.put_pixel(0, 0, Rgba([10, 20, 30, 0])); // fully transparent -> white
        src.put_pixel(1, 0, Rgba([200, 100, 50, 255])); // opaque
        src.put_pixel(0, 1, Rgba([0, 0, 0, 128])); // ~50% black on white -> ~127 gray
        src.put_pixel(1, 1, Rgba([255, 255, 255, 255]));

        let matted = composite_over_white(&src);
        assert_eq!(matted.get_pixel(0, 0).0, [255, 255, 255, 255]);
        assert_eq!(matted.get_pixel(1, 0).0, [200, 100, 50, 255]);
        assert_eq!(matted.get_pixel(0, 1).0[3], 255);

        let dib = encode_cf_dib_opaque(&matted);
        assert_eq!(dib.len(), 40 + 2 * 2 * 4);
        assert_eq!(u32::from_le_bytes(dib[0..4].try_into().unwrap()), 40);

        let dibv5 = encode_cf_dibv5_alpha(&src);
        assert_eq!(dibv5.len(), 124 + 2 * 2 * 4);
        assert_eq!(u32::from_le_bytes(dibv5[0..4].try_into().unwrap()), 124);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn real_windows_clipboard_receives_cf_dib_and_png() {
        use windows_sys::Win32::System::DataExchange::{
            IsClipboardFormatAvailable, RegisterClipboardFormatW,
        };

        let sample = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("assets")
            .join("stickers")
            .join("240")
            .join("H01.png");
        assert!(sample.is_file(), "Sample sticker 240/H01.png must exist");

        copy_png_file_to_clipboard(&sample, true).expect("white_bg clipboard write should succeed");

        unsafe {
            let png_name: [u16; 4] = [b'P' as u16, b'N' as u16, b'G' as u16, 0];
            let cf_png = RegisterClipboardFormatW(png_name.as_ptr());
            assert_ne!(IsClipboardFormatAvailable(8), 0, "CF_DIB (8) must be available on Windows clipboard");
            assert_ne!(IsClipboardFormatAvailable(cf_png), 0, "Registered PNG format must be available on Windows clipboard");
        }
    }
}
