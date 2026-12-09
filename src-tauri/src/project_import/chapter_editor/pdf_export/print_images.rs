use super::{
    exceeds_print_dimensions, pdf_conversion_key, pdf_workspace, typst_image_extension,
    WorkspaceCleanup, PDF_IMAGE_JPEG_QUALITY, PDF_IMAGE_MAX_HEIGHT, PDF_IMAGE_MAX_WIDTH,
};
use crate::project_import::chapter_editor::export_image_cache;
use image::{codecs::jpeg::JpegEncoder, imageops::FilterType, DynamicImage, ImageDecoder};
use std::{ffi::OsString, fs, io::Cursor, path::Path};

mod agcwd;

pub(super) const CACHE_SUFFIX: &str = ":grayscale-agcwd-v2";
const PRINT_PPI: u32 = 300;

pub(super) fn prepare(
    bytes: &[u8],
    disk_dir: Option<&Path>,
    render: impl FnOnce(Vec<OsString>) -> Result<(), String>,
) -> Result<Vec<u8>, String> {
    let key = format!("{}{CACHE_SUFFIX}", pdf_conversion_key(bytes));
    if let Some(ready) = disk_dir.and_then(|dir| export_image_cache::read_prepared_pdf(dir, &key)) {
        return Ok(ready);
    }

    let extension = typst_image_extension(bytes)
        .ok_or("An image uses a format that cannot be converted for black-and-white printing.")?;
    let rendered;
    let raster = match extension {
        "gif" | "svg" | "pdf" => {
            rendered = rasterize(bytes, extension, render)?;
            rendered.as_slice()
        }
        _ => bytes,
    };
    let ready = convert(raster, matches!(extension, "jpg" | "webp")).map_err(|error| {
        format!("Could not optimize an image for black-and-white printing: {error}")
    })?;
    if let Some(dir) = disk_dir {
        export_image_cache::remember_prepared_pdf(dir, &key, &ready);
    }
    Ok(ready)
}

// Let Typst handle formats it already understands but the Rust raster decoder
// does not. Each temporary page fits its image and has a transparent background.
fn rasterize(
    bytes: &[u8],
    extension: &str,
    render: impl FnOnce(Vec<OsString>) -> Result<(), String>,
) -> Result<Vec<u8>, String> {
    let workspace = pdf_workspace()?;
    let _cleanup = WorkspaceCleanup(workspace.clone());
    let image_name = format!("source.{extension}");
    let mut width = PDF_IMAGE_MAX_WIDTH;
    let mut height = PDF_IMAGE_MAX_HEIGHT;
    if extension == "gif" {
        let size = bytes.get(6..10).ok_or("The GIF image is incomplete.")?;
        width = width.min(u16::from_le_bytes([size[0], size[1]]).into());
        height = height.min(u16::from_le_bytes([size[2], size[3]]).into());
    }
    let points_per_pixel = 72.0 / f64::from(PRINT_PPI);
    let width_pt = f64::from(width) * points_per_pixel;
    let height_pt = f64::from(height) * points_per_pixel;
    let source = format!(
        r#"#set page(width: auto, height: auto, margin: 0pt, fill: none)
#context {{
  let size = measure(image("{image_name}"))
  let scale = calc.min({width_pt}pt / size.width, {height_pt}pt / size.height)
  image("{image_name}", width: size.width * scale)
}}"#
    );
    let source_path = workspace.join("image.typ");
    let output_path = workspace.join("image.png");
    let preparation_error = |error| format!("Could not prepare a PDF print image: {error}");
    fs::write(workspace.join(image_name), bytes).map_err(preparation_error)?;
    fs::write(&source_path, source).map_err(preparation_error)?;
    render(vec![
        "compile".into(),
        "--root".into(),
        workspace.as_os_str().to_owned(),
        "--ignore-system-fonts".into(),
        "--jobs".into(),
        "1".into(),
        "--ppi".into(),
        PRINT_PPI.to_string().into(),
        source_path.into_os_string(),
        output_path.as_os_str().to_owned(),
    ])?;
    fs::read(output_path).map_err(preparation_error)
}

fn convert(bytes: &[u8], prefer_jpeg: bool) -> image::ImageResult<Vec<u8>> {
    let mut decoder = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()?
        .into_decoder()?;
    let mut limits = image::Limits::default();
    limits.reserve(decoder.total_bytes())?;
    decoder.set_limits(limits)?;
    let orientation = decoder.orientation()?;
    let mut decoded = DynamicImage::from_decoder(decoder)?;
    decoded.apply_orientation(orientation);
    if exceeds_print_dimensions(decoded.width(), decoded.height()) {
        decoded = decoded.resize(
            PDF_IMAGE_MAX_WIDTH,
            PDF_IMAGE_MAX_HEIGHT,
            FilterType::Lanczos3,
        );
    }

    let mut output = Cursor::new(Vec::new());
    if decoded.color().has_alpha() {
        let mut gray = decoded.into_luma_alpha8();
        agcwd::lighten::<2>(gray.as_mut());
        DynamicImage::ImageLumaA8(gray).write_to(&mut output, image::ImageFormat::Png)?;
    } else {
        let mut gray = decoded.into_luma8();
        agcwd::lighten::<1>(gray.as_mut());
        let image = DynamicImage::ImageLuma8(gray);
        if prefer_jpeg {
            image.write_with_encoder(JpegEncoder::new_with_quality(
                &mut output,
                PDF_IMAGE_JPEG_QUALITY,
            ))?;
        } else {
            image.write_to(&mut output, image::ImageFormat::Png)?;
        }
    }
    Ok(output.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine as _};

    #[test]
    fn prepared_png_lifts_a_dark_gradient_and_keeps_a_balanced_one() {
        for maximum in [63, 255] {
            let rgb = image::RgbImage::from_fn(maximum + 1, 1, |x, _| image::Rgb([x as u8; 3]));
            let mut input = Cursor::new(Vec::new());
            DynamicImage::ImageRgb8(rgb)
                .write_to(&mut input, image::ImageFormat::Png)
                .unwrap();
            let bytes = prepare(input.get_ref(), None, |_| {
                panic!("PNG has a native decoder")
            })
            .unwrap();
            let output = image::load_from_memory(&bytes).unwrap().into_luma8();
            if maximum == 63 {
                assert!(output.get_pixel(32, 0)[0] > 32);
            } else {
                assert!(output
                    .pixels()
                    .enumerate()
                    .all(|(i, pixel)| pixel[0] == i as u8));
            }
        }
    }

    #[test]
    fn typst_renders_grayscale_svg_gif_and_pdf_images() {
        let Some(typst) = std::env::var_os("GNOSIS_TYPST_BIN") else {
            return;
        };
        let workspace = pdf_workspace().unwrap();
        let _cleanup = WorkspaceCleanup(workspace.clone());
        let render = |args| {
            let output = std::process::Command::new(&typst)
                .current_dir(&workspace)
                .args(args)
                .output()
                .unwrap();
            assert!(
                output.status.success(),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
            Ok(())
        };
        let svg = br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40">
          <rect width="80" height="30" fill="#3c1e0a"/>
          <path d="M39 0h2v30h-2z" fill="#000"/>
          <circle cx="60" cy="15" r="10" fill="#38547a"/>
        </svg>"##;
        fs::write(workspace.join("source.svg"), svg).unwrap();
        fs::write(
            workspace.join("image.typ"),
            "#set page(width: auto, height: auto, margin: 0pt)\n#image(\"source.svg\", width: 80pt)",
        )
        .unwrap();
        render(
            ["compile", "image.typ", "source.pdf"]
                .map(OsString::from)
                .to_vec(),
        )
        .unwrap();
        let pdf = fs::read(workspace.join("source.pdf")).unwrap();
        // 4 × 2 pixels with a black left half and dark brown right half.
        let gif = STANDARD
            .decode("R0lGODdhBAACAIEAADweCgAAAAAAAAAAACwAAAAABAACAAAICQADBAAAQCDBgAA7")
            .unwrap();

        for (name, input) in [("svg", svg.as_slice()), ("pdf", &pdf), ("gif", &gif)] {
            let ready = prepare(input, None, render).unwrap();
            let gray = image::load_from_memory(&ready).unwrap();
            assert_eq!(gray.color(), image::ColorType::La8);
            let gray = gray.into_luma_alpha8();
            assert_eq!(gray.width(), gray.height() * 2);
            let pixel = if name == "gif" {
                gray.get_pixel(3, 0)
            } else {
                gray.get_pixel(gray.width() / 5, gray.height() / 4)
            };
            // Flat artwork needs only the ordinary grayscale conversion.
            assert!((32..=38).contains(&pixel[0]), "{name}: {pixel:?}");
            assert_eq!(pixel[1], 255);
            if name == "svg" {
                assert_eq!(gray.get_pixel(0, gray.height() - 1)[1], 0);
            }
            fs::write(workspace.join(format!("{name}-gray.png")), ready).unwrap();
        }

        if let Some(destination) = std::env::var_os("GNOSIS_GRAYSCALE_SMOKE_OUTPUT") {
            fs::write(
                workspace.join("proof.typ"),
                r#"#set page(width: auto, height: auto, margin: 12pt)
#grid(columns: 2, gutter: 8pt, [Original], [Print optimization],
  image("source.svg", width: 180pt), image("svg-gray.png", width: 180pt))
"#,
            )
            .unwrap();
            render(vec!["compile".into(), "proof.typ".into(), destination]).unwrap();
        }
    }
}
