use std::{
    borrow::Cow,
    collections::{BTreeMap, HashMap, HashSet},
};

use icu_casemap::CaseMapper;
use icu_locale_core::{LanguageIdentifier, Locale};
use rusqlite::{Connection, ToSql};
use unicode_segmentation::UnicodeSegmentation;

use super::{
    progress::{SearchPhase, SearchProgress},
    schema::{lookup_index_exists, LITERAL_EXCEPTIONS, LITERAL_EXCEPTION_INDEX},
    scoring::{collect_unique_bigrams, collect_unique_trigrams},
    SearchProjectsInput,
};
use crate::project_import::search_footnote_texts;

#[derive(Clone, Copy)]
pub(super) struct LiteralSearch<'a> {
    pub query: &'a str,
    pub case_sensitive: bool,
    pub replace_language: Option<&'a str>,
}

impl<'a> LiteralSearch<'a> {
    pub fn case_sensitive(query: &'a str) -> Self {
        Self {
            query,
            case_sensitive: true,
            replace_language: None,
        }
    }

    pub fn from_input(input: &'a SearchProjectsInput) -> Option<Self> {
        let query = input.query.trim();
        match input.replace_language.as_deref() {
            Some(code) => Some(Self {
                query,
                case_sensitive: input.case_sensitive,
                replace_language: Some(code),
            }),
            None if input.case_sensitive => Some(Self::case_sensitive(query)),
            None => None,
        }
    }
}

#[derive(Default)]
pub(super) struct LiteralMatches {
    pub document_ids: Vec<i64>,
    pub visible_excerpts: HashMap<i64, String>,
    pub languages: BTreeMap<String, String>,
}

pub(super) fn matching_documents(
    db: &Connection,
    search: LiteralSearch<'_>,
    normalized: &str,
    progress: &mut SearchProgress<'_>,
) -> Result<LiteralMatches, String> {
    progress.report(
        if search.case_sensitive {
            SearchPhase::CheckingCase
        } else {
            SearchPhase::CheckingMatches
        },
        0,
        0,
    );
    scan_documents(db, search, normalized)
        .map_err(|error| format!("Could not find literal project matches: {error}"))
}

fn scan_documents(
    db: &Connection,
    search: LiteralSearch<'_>,
    normalized: &str,
) -> rusqlite::Result<LiteralMatches> {
    // The stored search_text removes punctuation and lowercases individual characters.
    // It is only a cheap prefilter. Markup can split any word, and contextual casing
    // (Greek sigma, dotted I, Turkish/Azeri/Lithuanian) can differ from that index.
    let folded = search.query.to_lowercase();
    let probe = if !search.case_sensitive && folded.contains(['σ', 'ς', '\u{307}']) {
        ""
    } else {
        normalized
    };
    let mut sql = format!(
        "SELECT doc_id, plain_text, language_code, language_name, snippet_source
         FROM search_documents
         WHERE (?1 IS NULL OR snippet_source IN ('field','footnote'))
         AND ({LITERAL_EXCEPTIONS} OR CASE WHEN ?2 THEN instr(plain_text, ?3) > 0
              ELSE instr(search_text, ?4) > 0 END)"
    );
    let mut bindings: Vec<&dyn ToSql> = vec![
        &search.replace_language,
        &search.case_sensitive,
        &search.query,
        &probe,
    ];
    let (posting, grams) = if probe.chars().count() == 2 {
        ("bigram", collect_unique_bigrams(probe))
    } else {
        ("trigram", collect_unique_trigrams(probe))
    };
    if !grams.is_empty() && lookup_index_exists(db, LITERAL_EXCEPTION_INDEX)? {
        // Any unformatted literal contains both fragments. Intersect the indexed
        // postings, then verify the full term on those passages and the exceptions.
        sql.push_str(&format!(
            " AND doc_id IN (SELECT doc_id FROM search_document_{posting}s WHERE {posting} = ?5"
        ));
        bindings.push(&grams[0]);
        if grams.len() > 1 {
            sql.push_str(&format!(
                " INTERSECT SELECT doc_id FROM search_document_{posting}s WHERE {posting} = ?6"
            ));
            bindings.push(&grams[grams.len() - 1]);
        }
        sql.push_str(&format!(
            " UNION SELECT doc_id FROM search_documents WHERE {LITERAL_EXCEPTIONS})"
        ));
    }
    let mut statement = db.prepare(&sql)?;
    let mut rows = statement.query(bindings.as_slice())?;
    let mut matches = LiteralMatches::default();
    let mut locales = HashMap::<String, (LanguageIdentifier, String)>::new();
    while let Some(row) = rows.next()? {
        let raw = row.get_ref(1)?.as_str()?;
        let code = row.get_ref(2)?.as_str()?;
        if !search.case_sensitive && !locales.contains_key(code) {
            let locale = code
                .parse::<Locale>()
                .map(|locale| locale.id)
                .unwrap_or(LanguageIdentifier::UNKNOWN);
            let needle = CaseMapper::new()
                .lowercase_to_string(search.query, &locale)
                .into_owned();
            locales.insert(code.to_string(), (locale, needle));
        }
        let is_match = |text: &str| match locales.get(code) {
            Some((locale, needle)) => contains_folded(text, needle, locale),
            None => text.contains(search.query),
        };
        // A footnote label is stored metadata. Each footnote is a separate passage.
        let visible = if row.get_ref(4)?.as_str()? == "footnote" {
            search_footnote_texts(raw).find_map(|note| {
                let text = visible_text(&note);
                is_match(&text).then(|| Cow::Owned(text.into_owned()))
            })
        } else {
            let text = visible_text(raw);
            is_match(&text).then_some(text)
        };
        let Some(text) = visible else { continue };
        if let Some(language) = search.replace_language {
            if !matches.languages.contains_key(code) {
                matches.languages.insert(code.to_string(), row.get(3)?);
            }
            if !language.is_empty() && language != code {
                continue;
            }
        }
        let id = row.get(0)?;
        if text != raw {
            matches.visible_excerpts.insert(id, text.into_owned());
        }
        matches.document_ids.push(id);
    }
    Ok(matches)
}

// The editor only accepts match boundaries that map back to source characters.
// In particular a search cannot replace just the 'i' in the expansion of 'İ'.
fn contains_folded(source: &str, needle: &str, locale: &LanguageIdentifier) -> bool {
    let mapper = CaseMapper::new();
    let folded = mapper.lowercase_to_string(source, locale);
    if !folded.contains(needle) {
        return false;
    }
    if matches!(folded, Cow::Borrowed(_))
        || folded.encode_utf16().count() == source.encode_utf16().count()
    {
        return true;
    }
    let mut boundaries = HashSet::from([0]);
    let mut offset = 0;
    for grapheme in source.graphemes(true) {
        let part = mapper.lowercase_to_string(grapheme, locale);
        if part.encode_utf16().count() == grapheme.encode_utf16().count() {
            boundaries.extend(part.char_indices().map(|(i, _)| offset + i));
        }
        offset += part.len();
        boundaries.insert(offset);
    }
    offset == folded.len()
        && folded.match_indices(needle).any(|(start, _)| {
            boundaries.contains(&start) && boundaries.contains(&(start + needle.len()))
        })
}

// Same token grammar as the editor's parseInlineMarkup. Unrecognized syntax and
// unmatched closing tags remain visible. Link destinations never become matches.
fn visible_text(source: &str) -> Cow<'_, str> {
    if !source.contains('<') {
        return Cow::Borrowed(source);
    }
    let mut output = String::with_capacity(source.len());
    let mut stack = Vec::new();
    let mut rest = source;
    while let Some(open) = rest.find('<') {
        let Some(end) = rest[open..].find('>').map(|i| open + i) else {
            break;
        };
        output.push_str(&rest[..open]);
        let token = &rest[open + 1..end];
        let consumed = match inline_tag(token) {
            Some(("hr", false)) => true,
            Some((tag, false)) => {
                stack.push(tag);
                true
            }
            Some((tag, true)) => stack
                .iter()
                .rposition(|open| *open == tag)
                .is_some_and(|i| {
                    stack.truncate(i);
                    true
                }),
            None => false,
        };
        if !consumed {
            output.push_str(&rest[open..=end]);
        }
        rest = &rest[end + 1..];
    }
    output.push_str(rest);
    Cow::Owned(output)
}

fn inline_tag(token: &str) -> Option<(&'static str, bool)> {
    let token = token.trim();
    let closing = token.starts_with('/');
    let body = token.strip_prefix('/').unwrap_or(token).trim_start();
    let end = body.find(char::is_whitespace).unwrap_or(body.len());
    let tag = match body[..end].to_ascii_lowercase().as_str() {
        "strong" | "b" => "strong",
        "em" | "i" => "em",
        "u" => "u",
        "ruby" => "ruby",
        "rt" => "rt",
        "a" => "a",
        "hr" if !closing => "hr",
        _ => return None,
    };
    let attrs = body[end..].trim();
    if tag == "a" && !closing {
        let (key, value) = attrs.split_once('=')?;
        if !key.trim_end().eq_ignore_ascii_case("href") {
            return None;
        }
        let value = value.trim();
        let quote = value.chars().next().filter(|c| matches!(c, '\'' | '"'))?;
        let href = value.strip_prefix(quote)?.strip_suffix(quote)?;
        if href.contains(quote) {
            return None;
        }
        let href = href.trim();
        if !href
            .get(..7)
            .is_some_and(|s| s.eq_ignore_ascii_case("http://"))
            && !href
                .get(..8)
                .is_some_and(|s| s.eq_ignore_ascii_case("https://"))
        {
            return None;
        }
        let href = href
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&amp;", "&");
        url::Url::parse(&href).ok()?;
    } else if !attrs.is_empty() {
        return None;
    }
    Some((tag, closing))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn visible_text_preserves_unknown_and_unmatched_tags() {
        assert_eq!(
            visible_text("a</em><B>b<i>c</b><hr>de<x>f</x>"),
            "a</em>bcde<x>f</x>"
        );
        assert_eq!(
            visible_text("<A HREF = 'https://example.com'>term</a>"),
            "term"
        );
        assert_eq!(
            visible_text("<a href='invalid'>x</a>"),
            "<a href='invalid'>x</a>"
        );
    }

    #[test]
    fn folding_uses_the_language_and_respects_expanded_character_boundaries() {
        let tr: LanguageIdentifier = "tr".parse().unwrap();
        assert!(contains_folded("KIR", "kır", &tr));
        assert!(!contains_folded("İs", "is", &LanguageIdentifier::UNKNOWN));
        assert!(!contains_folded("aİ", "ai", &LanguageIdentifier::UNKNOWN));
        assert!(contains_folded(
            "aİ",
            "ai\u{307}",
            &LanguageIdentifier::UNKNOWN
        ));
    }
}
