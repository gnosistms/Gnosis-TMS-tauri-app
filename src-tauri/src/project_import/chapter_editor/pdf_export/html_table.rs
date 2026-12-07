//! Standalone HTML tables (optionally wrapped in a div) in custom HTML rows.
//! Other fragments retain the existing plain-text print policy.
use super::{export_text_style, render_note_parts, ExportBlock, NoteText};
use scraper::{ElementRef, Html};
use std::fmt::Write;

struct Cell {
    text: String,
    heading: bool,
}

pub(super) struct HtmlTable {
    caption: Option<String>,
    rows: Vec<Vec<Cell>>,
    columns: usize,
}

impl HtmlTable {
    pub(super) fn from_block(block: &ExportBlock) -> Option<Self> {
        let ExportBlock::Text { text_style, text } = block else {
            return None;
        };
        if export_text_style(Some(text_style)) != "custom_html" {
            return None;
        }
        let fragment = Html::parse_fragment(text);
        let mut table = fragment.root_element();
        while table.value().name() != "table" {
            // Never discard prose alongside a table by treating the entire
            // fragment as if it consisted only of its first table.
            if table.children().any(|child| {
                child
                    .value()
                    .as_text()
                    .is_some_and(|t| !t.trim().is_empty())
            }) {
                return None;
            }
            let mut children = table.child_elements();
            table = children.next()?;
            if children.next().is_some() {
                return None;
            }
        }

        let mut caption = None;
        let mut rows = Vec::new();
        for group in table.child_elements() {
            match group.value().name() {
                "thead" | "tbody" | "tfoot" => {
                    for row in group.child_elements() {
                        rows.push(parse_row(row)?);
                    }
                }
                "caption" if caption.is_none() => caption = Some(cell_text(group)?),
                "tr" => rows.push(parse_row(group)?),
                "colgroup" => (),
                _ => return None,
            }
        }
        let columns = rows.first()?.len();
        if columns == 0 || rows.iter().any(|row| row.len() != columns) {
            return None;
        }
        Some(Self {
            caption,
            rows,
            columns,
        })
    }

    pub(super) fn texts(&self) -> Vec<&str> {
        self.caption
            .as_deref()
            .into_iter()
            .chain(self.rows.iter().flatten().map(|cell| cell.text.as_str()))
            .collect()
    }

    pub(super) fn render(&self, callouts: &[(usize, String)]) -> String {
        let parts = render_note_parts(&self.texts(), callouts, NoteText::Table, "#super[,]");
        let mut cells = parts.as_slice();
        let mut source = format!("#gnosis-html-table({}, ", self.columns);
        if self.caption.is_some() {
            let _ = write!(source, "caption: cell-text => [{}], ", cells[0].body);
            cells = &cells[1..];
        }
        let _ = writeln!(source, "(cell-text, inset) => table(columns: (1fr,) * {}, stroke: 0.5pt, inset: inset, align: start + top,", self.columns);
        for (index, (row, contents)) in self
            .rows
            .iter()
            .zip(cells.chunks_exact(self.columns))
            .enumerate()
        {
            let header = index == 0 && !row.is_empty() && row.iter().all(|cell| cell.heading);
            if header {
                source.push_str(if contents.iter().any(|part| part.has_note) {
                    "table.header(repeat: false, "
                } else {
                    "table.header("
                });
            }
            for (cell, part) in row.iter().zip(contents) {
                let body = &part.body;
                if cell.heading {
                    let _ = write!(source, "[#strong[{body}]], ");
                } else {
                    let _ = write!(source, "[{body}], ");
                }
            }
            if header {
                source.push_str("),");
            }
            source.push('\n');
        }
        source.push_str("))\n\n");
        source
    }
}

fn parse_row(row: ElementRef<'_>) -> Option<Vec<Cell>> {
    if row.value().name() != "tr" {
        return None;
    }
    row.child_elements()
        .map(|cell| {
            let heading = match cell.value().name() {
                "td" => false,
                "th" => true,
                _ => return None,
            };
            if ["colspan", "rowspan"]
                .iter()
                .any(|attr| cell.attr(attr).is_some_and(|span| span != "1"))
            {
                return None;
            }
            Some(Cell {
                heading,
                text: cell_text(cell)?,
            })
        })
        .collect()
}

fn cell_text(cell: ElementRef<'_>) -> Option<String> {
    let mut output = String::new();
    let mut stack = vec![(cell.children(), false)];
    while let Some((children, space_after)) = stack.last_mut() {
        let Some(child) = children.next() else {
            if *space_after {
                output.push(' ');
            }
            stack.pop();
            continue;
        };
        if let Some(text) = child.value().as_text() {
            output.push_str(text);
        } else if let Some(element) = ElementRef::wrap(child) {
            let space = match element.value().name() {
                "table" => return None,
                "script" | "style" => continue,
                "br" | "p" | "div" => true,
                _ => false,
            };
            if space {
                output.push(' ');
            }
            stack.push((element.children(), space));
        }
    }
    Some(output.split_whitespace().collect::<Vec<_>>().join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_import::chapter_editor::pdf_export::{
        apply_pdf_print_policy, footnote_callouts, ExportDocument,
    };

    #[test]
    fn pdf_policy_preserves_thirty_cells_and_their_notes() {
        let header = [
            "Gnosis",
            "Kabbalah",
            "Kitô giáo",
            "Tiếng Ai Cập",
            "Thông thiên học",
            "Luật",
        ]
        .map(|word| format!("<th>{word}</th>"))
        .join("");
        let rows = (0..4)
            .map(|row| {
                let cells = (0..6)
                    .map(|col| match (row, col) {
                        (0, 0) => "<td></td>".to_owned(),
                        (0, 1) => "<td>Cơ <b>thể</b> &amp; tâm linh[1]</td>".to_owned(),
                        _ => format!("<td>Ô {row}-{col}</td>"),
                    })
                    .collect::<String>();
                format!("<tr>{cells}</tr>")
            })
            .collect::<String>();
        let input = ExportDocument {
            title: "Chương 25".into(), language_code: "vi".into(), book_parts: vec![],
            blocks: vec![ExportBlock::Text { text_style: "custom_html".into(),
                text: format!("<div><table><thead><tr>{header}</tr></thead><tbody>{rows}</tbody></table></div>") }],
        };
        assert!(apply_pdf_print_policy(&input, true).blocks.is_empty());
        let doc = apply_pdf_print_policy(&input, false);
        let table = HtmlTable::from_block(&doc.blocks[0]).unwrap();
        let texts = table.texts();
        assert_eq!(texts.len(), 30);
        assert_eq!(texts[6], "");
        assert_eq!(texts[7], "Cơ thể & tâm linh[1]");
        assert_eq!(texts[29], "Ô 3-5");
        let rendered = table.render(&footnote_callouts(&[(1, "note".into())]));
        assert!(rendered.contains("table(columns: (1fr,) * 6, stroke:"));
        assert!(rendered.contains("table.header([#strong[#cell-text(\"Gnosis\")]"));
        assert!(rendered.contains("[], [#cell-text(\"Cơ thể & tâm linh\")#footnote[note]],"));
    }

    #[test]
    fn caption_and_literal_markup_survive_with_a_single_header_note_across_pages() {
        use super::super::{pdf_workspace, run_typst_for_test, WorkspaceCleanup, HTML_TABLE_RULE};
        use std::{ffi::OsStr, fs};

        let body_row = "<tr><td>9781234567890[2]</td><td>[3]Ka</td><td>&lt;em&gt;word&lt;/em&gt;</td><td></td><td>Thông thiên học</td><td>Luật</td></tr>";
        let block = ExportBlock::Text {
            text_style: "custom_html".into(),
            text: format!("<table><caption>Bảng &lt;i&gt;mẫu&lt;/i&gt;</caption><tr><th>Gnosis[1]</th><th>A</th><th>B</th><th>C</th><th>D</th><th>E</th></tr>{}{}</table>", body_row, body_row.replace("[2]", "").replace("[3]", "").repeat(55)),
        };
        let table = HtmlTable::from_block(&block).unwrap();
        assert_eq!(table.texts()[0], "Bảng <i>mẫu</i>");
        assert_eq!(table.texts()[9], "<em>word</em>");
        let mut callouts = footnote_callouts(&[(1, "Header note".into())]);
        // Compare the ISBN's last baseline with the neighboring cell's first.
        for (marker, label) in [(2, "isbn-end"), (3, "neighbor-start")] {
            callouts.push((marker, format!("#metadata(none) <{label}>")));
        }
        let body = table.render(&callouts);
        assert!(body.contains("table.header(repeat: false,"));
        assert!(body.contains("caption: cell-text => [#cell-text(\"Bảng <i>mẫu</i>\")]"));
        assert!(body.contains("#cell-text(\"<em>word</em>\")"));

        let workspace = pdf_workspace().unwrap();
        let _cleanup = WorkspaceCleanup(workspace.clone());
        let path = workspace.join("table.typ");
        fs::write(&path, format!("{HTML_TABLE_RULE}\n#set page(paper: \"a5\", margin: 0.85in)\n#set text(size: 12pt)\n{body}\n#footnote[Next note]")).unwrap();
        let pdf = workspace.join("table.pdf");
        if run_typst_for_test(
            &[OsStr::new("compile"), path.as_os_str(), pdf.as_os_str()],
            &workspace,
        )
        .is_none()
        {
            return;
        }
        let assertions = r#"
            let pos(mark) = query(mark).first().location().position()
            assert(pos(<isbn-end>).y > pos(<neighbor-start>).y)
            assert(pos(<isbn-end>).x < pos(<neighbor-start>).x)
            let notes = query(footnote)
            assert.eq(notes.map(n => n.body.text), ("Header note", "Next note"))
            assert(notes.last().location().page() > 1)
            assert.eq(counter(footnote).at(notes.last().location()).first(), 2)
        "#;
        run_typst_for_test(
            &[
                OsStr::new("eval"),
                OsStr::new(assertions),
                OsStr::new("--in"),
                path.as_os_str(),
            ],
            &workspace,
        )
        .unwrap();
    }
}
