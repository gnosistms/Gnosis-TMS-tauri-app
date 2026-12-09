// Huang et al., "Efficient Contrast Enhancement Using Adaptive Gamma Correction
// With Weighting Distribution", doi:10.1109/TIP.2012.2226047, equations 5–8.
// The decision to skip an image and the limit on the correction are print presets.
fn print_curve(histogram: &[u64; 256]) -> Option<[u8; 256]> {
    let total: u64 = histogram.iter().sum();
    // Count dark tones outside the most common narrow band. A large solid fill
    // (even with a little antialiasing) is weak evidence of lost shadow detail.
    let shadows = &histogram[1..96];
    let shadow_pixels: u64 = shadows.iter().sum();
    let flat_band = shadows
        .windows(8)
        .map(|band| band.iter().sum::<u64>())
        .max()?;
    let shadow_fraction = (shadow_pixels - flat_band) as f64 / total.max(1) as f64;
    // Start at 40% shadow detail and reach half-strength AGCWD at 80%.
    let strength = ((shadow_fraction - 0.40) / 0.40).clamp(0.0, 1.0) * 0.5;
    if strength == 0.0 {
        return None;
    }

    // For weighting exponent 0.5 the common normalization factors cancel
    // from the weighted CDF, leaving sqrt(count - minimum count).
    let minimum = *histogram.iter().min()?;
    let weights = histogram.map(|count| ((count - minimum) as f64).sqrt());
    let total_weight: f64 = weights.iter().sum();
    if total_weight == 0.0 {
        return None;
    }
    let mut cumulative = 0.0;
    Some(std::array::from_fn(|level| {
        cumulative += weights[level];
        if level == 0 {
            return 0;
        }
        let gamma = (1.0 - cumulative / total_weight).clamp(0.0, 1.0);
        let gray = level as f64;
        let enhanced = 255.0 * (gray / 255.0).powf(gamma);
        (gray + strength * (enhanced - gray)).round() as u8
    }))
}

fn gray_on_paper(gray: u8, alpha: u8) -> u8 {
    (255 - ((255 - u32::from(gray)) * u32::from(alpha) + 127) / 255) as u8
}

/// Process an interleaved L8 or LA8 buffer in place. Transparent padding
/// carries no image information, and partial coverage is measured on white.
pub(super) fn lighten<const CHANNELS: usize>(samples: &mut [u8]) {
    let mut histogram = [0; 256];
    for pixel in samples.as_chunks::<CHANNELS>().0 {
        let alpha = pixel.get(1).copied().unwrap_or(255);
        if alpha > 0 {
            histogram[usize::from(gray_on_paper(pixel[0], alpha))] += 1;
        }
    }
    let Some(curve) = print_curve(&histogram) else {
        return;
    };
    for pixel in samples.as_chunks_mut::<CHANNELS>().0 {
        let alpha = pixel.get(1).copied().unwrap_or(255);
        if alpha == 0 {
            continue;
        }
        let paper = gray_on_paper(pixel[0], alpha);
        let lift = u32::from(curve[usize::from(paper)] - paper);
        // Convert the desired change on paper back to straight (unassociated)
        // grayscale, keeping the original alpha channel intact.
        let alpha = u32::from(alpha);
        pixel[0] = (u32::from(pixel[0]) + (lift * 255 + alpha / 2) / alpha).min(255) as u8;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn well_exposed_images_and_flat_art_keep_exact_tones() {
        for original in [
            (0..=255).collect::<Vec<_>>(),
            (120..=255).collect(),
            vec![24; 100],
            [vec![0; 80], vec![24; 18], vec![110, 255]].concat(),
            vec![],
        ] {
            let mut result = original.clone();
            lighten::<1>(&mut result);
            assert_eq!(result, original);
        }
    }

    #[test]
    fn shadow_distribution_determines_the_curve() {
        let mut darker: Vec<u8> = (0..=63).collect();
        let mut lighter: Vec<u8> = (0..=95).collect();
        lighter.push(255);
        lighten::<1>(&mut darker);
        lighten::<1>(&mut lighter);
        // For the first ramp all 64 occupied bins have equal weight. At
        // level 40 the weighted CDF is 41/64 and the print blend is 1/2.
        let expected = (40.0 + 255.0 * (40.0_f64 / 255.0).powf(1.0 - 41.0 / 64.0)) / 2.0;
        assert_eq!(darker[40], expected.round() as u8);
        assert!(darker[40] > lighter[40] && lighter[40] > 40);
        assert_eq!(darker[0], 0);
        assert_eq!(lighter.last(), Some(&255));
        assert!(darker.windows(2).all(|pair| pair[0] <= pair[1]));
    }

    #[test]
    fn analysis_and_correction_follow_visible_grays_on_white_paper() {
        let mut alpha: Vec<u8> = (0..=63).flat_map(|gray| [gray, 240]).collect();
        let mut opaque: Vec<u8> = (0..=63).map(|gray| gray_on_paper(gray, 240)).collect();
        alpha.extend([7, 0].repeat(200));
        lighten::<1>(&mut opaque);
        lighten::<2>(&mut alpha);
        assert!(opaque[32] > gray_on_paper(32, 240));
        for (pixel, expected) in alpha.as_chunks::<2>().0.iter().zip(opaque) {
            assert_eq!(pixel[1], 240);
            assert!(gray_on_paper(pixel[0], pixel[1]).abs_diff(expected) <= 1);
        }
        assert_eq!(alpha[128..], [7, 0].repeat(200));
        let mut pale: Vec<u8> = (0..=63).flat_map(|gray| [gray, 24]).collect();
        let original = pale.clone();
        lighten::<2>(&mut pale);
        assert_eq!(pale, original);
    }
}
