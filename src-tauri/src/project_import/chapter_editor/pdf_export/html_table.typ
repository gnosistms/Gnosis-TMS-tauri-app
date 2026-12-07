// Measure in the styled cell context, including bold headers and fallback fonts.
#let gnosis-table-text(width, value) = context {
  value.split(" ").map(word => {
    if measure(text(word)).width <= width { return text(word) }
    // A break between grapheme clusters preserves combining marks. A single
    // glyph can itself exceed the track in an unusually narrow table.
    let pieces = ()
    let run = ""
    for cluster in word.clusters() {
      if run != "" and measure(text(run + cluster)).width > width {
        pieces.push(text(run))
        run = ""
      }
      let advance = measure(text(cluster)).width
      if advance > width {
        pieces.push(text(size: (width / advance) * 1em, cluster))
      } else {
        run += cluster
      }
    }
    if run != "" { pieces.push(text(run)) }
    pieces.join(text("\u{200b}"))
  }).join(text(" "))
}

#let gnosis-html-table(columns, make-table, caption: none) = layout(region => {
  set par(first-line-indent: 0pt, justify: false)
  set text(size: 0.88em)
  let track = region.width / columns
  let inset = calc.min(3pt, track / 8)
  if caption != none {
    block(sticky: true, caption(gnosis-table-text.with(region.width)))
  }
  make-table(gnosis-table-text.with(track - 2 * inset), inset)
})
