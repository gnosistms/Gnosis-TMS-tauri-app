# Grayscale images for PDF printing

1. Add an unchecked option below Paper size in the PDF export dialog and pass it to chapter and book export jobs.
2. Prepare grayscale image copies with a tone curve that lifts dark areas. Keep color and grayscale cache entries distinct and preserve the uploaded and downloaded originals.
3. Check the modal, export payload, image preparation, and output from the bundled Typst pipeline.

The exporter preserves image transparency and keeps black and white fixed. Typst
renders GIF, SVG, and embedded PDF images for the grayscale conversion at up to
300 PPI. The chapter and book export checks cover both values of the checkbox.

## Adaptive lightening

1. Measure each grayscale image as it appears on white paper. Preserve its tones
   when it is already well separated or contains only flat artwork.
2. Use the weighted cumulative histogram from Huang et al.'s AGCWD algorithm to
   derive a bounded correction for shadow-heavy images. Version the prepared copies.
3. Test dark gradients, balanced images, line art, transparency, and cache reuse.

The print preset counts visible pixels in gray levels 1–95 on a white page and
discounts the most common eight-level band to avoid treating solid fills as
shadow detail. If the remaining shadows cover 40% or less of the visible image,
the exporter keeps the grayscale tones. Above that threshold it blends in the
AGCWD result, reaching half strength at 80% coverage. These thresholds are
application settings and can be evaluated against representative laser prints.
