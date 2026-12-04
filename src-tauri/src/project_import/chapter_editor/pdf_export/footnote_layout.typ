#let gnosis-footnote-marker-gap = 3pt
#let gnosis-footnote-marker(number) = text(number-width: "tabular", number + [.])

// Tabular digits give all numbers of the same length one shared width.
#let gnosis-footnote-gutter(max-number) = {
  let sample = "0" * str(max-number).len()
  calc.max(12pt, measure(gnosis-footnote-marker(sample)).width)
}

#let gnosis-footnote-line(gutter, marker, prose, prose-width: 1fr) = grid(
  columns: (gutter, prose-width),
  column-gutter: gnosis-footnote-marker-gap,
  align: (end + top, start + top),
  marker,
  prose,
)
