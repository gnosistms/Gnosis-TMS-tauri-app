use std::collections::HashSet;

use serde_json::json;

use super::{batch_response_candidates, retain_known_unique_rows, strip_markdown_code_fence};
use crate::ai::types::{
    AiPromptOutputFormat, AiReviewBatchRequest, AiReviewBatchRowResult, AiReviewResponse,
};

pub(super) fn response_contract() -> &'static str {
    "Return only valid JSON:\n{\"comment\":\"\"}"
}

pub(super) fn batch_response_contract(rows_tag: &str) -> String {
    format!("Return only valid JSON:\n{{\"rows\":[{{\"rowId\":\"\",\"comment\":\"\"}}]}}\nReturn exactly one entry per row in <{rows_tag}>, in the same order, each with its matching rowId.")
}

pub(super) fn output_format() -> AiPromptOutputFormat {
    AiPromptOutputFormat::JsonSchema {
        name: "ai_review_comment_response".to_string(),
        schema: json!({
            "type": "object",
            "additionalProperties": false,
            "required": ["comment"],
            "properties": {
                "comment": { "type": "string" }
            }
        }),
    }
}

pub(super) fn batch_output_format() -> AiPromptOutputFormat {
    AiPromptOutputFormat::JsonSchema {
        name: "ai_review_comment_batch_response".to_string(),
        schema: json!({
            "type": "object",
            "additionalProperties": false,
            "required": ["rows"],
            "properties": {
                "rows": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "additionalProperties": false,
                        "required": ["rowId", "comment"],
                        "properties": {
                            "rowId": { "type": "string" },
                            "comment": { "type": "string" }
                        }
                    }
                }
            }
        }),
    }
}

// `comment` is not defaulted: a response without it is malformed, not a
// verdict that the row reads clearly.
#[derive(serde::Deserialize)]
struct CommentResponse {
    comment: String,
}

#[derive(serde::Deserialize)]
struct CommentBatchResponse {
    rows: Vec<CommentBatchRow>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct CommentBatchRow {
    #[serde(default)]
    row_id: String,
    // Rows without a comment field are dropped so the caller retries them
    // through the single-row path, as rows without `reviewed` are in review.
    comment: Option<String>,
}

fn comment_response(comment: String) -> AiReviewResponse {
    AiReviewResponse {
        suggested_text: String::new(),
        suggested_footnotes: Vec::new(),
        suggested_image_caption: String::new(),
        reviewed: None,
        comment: comment.trim().to_string(),
        prompt_text: String::new(),
    }
}

pub(super) fn parse_response(text: &str) -> Result<AiReviewResponse, String> {
    let trimmed = text.trim();
    let stripped = strip_markdown_code_fence(trimmed);
    let object_slice = trimmed
        .find('{')
        .and_then(|start| trimmed.rfind('}').and_then(|end| trimmed.get(start..=end)));
    for candidate in [trimmed, stripped].into_iter().chain(object_slice) {
        if let Ok(parsed) = serde_json::from_str::<CommentResponse>(candidate) {
            return Ok(comment_response(parsed.comment));
        }
    }
    Err("The AI review returned a malformed response.".to_string())
}

/// Parses a review comment batch response, keeping only requested row ids (first
/// occurrence wins). Returns the rows and any unknown ids the model returned.
pub(super) fn parse_batch_response(
    text: &str,
    request: &AiReviewBatchRequest,
) -> Result<(Vec<AiReviewBatchRowResult>, Vec<String>), String> {
    for candidate in batch_response_candidates(text) {
        if let Ok(parsed) = serde_json::from_str::<CommentBatchResponse>(&candidate) {
            let rows = parsed
                .rows
                .into_iter()
                .filter_map(|row| {
                    Some(AiReviewBatchRowResult {
                        row_id: row.row_id.trim().to_string(),
                        suggested_text: String::new(),
                        suggested_footnotes: Vec::new(),
                        suggested_image_caption: String::new(),
                        reviewed: false,
                        comment: row.comment?.trim().to_string(),
                    })
                })
                .collect::<Vec<_>>();
            let allowed: HashSet<String> = request
                .rows
                .iter()
                .map(|row| row.row_id.trim().to_string())
                .collect();
            return Ok(retain_known_unique_rows(rows, &allowed, |row| {
                row.row_id.clone()
            }));
        }
    }
    Err("The AI review returned a malformed batch response.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::types::{AiProviderId, AiReviewBatchRowInput};

    #[test]
    fn single_response_requires_a_comment_field() {
        let flagged =
            parse_response("```json\n{\"comment\":\"  \\\"tâm\\\" có thể hiểu hai cách. \"}\n```")
                .expect("parse flagged");
        assert_eq!(flagged.comment, "\"tâm\" có thể hiểu hai cách.");
        assert!(flagged.suggested_text.is_empty());
        assert_eq!(flagged.reviewed, None);

        let clear = parse_response("{\"comment\":\"\"}").expect("parse clear");
        assert_eq!(clear.comment, "");

        assert!(parse_response("{}").is_err());
        assert!(parse_response("{\"suggestedText\":\"x\"}").is_err());
    }

    #[test]
    fn batch_response_keeps_requested_rows_and_drops_rows_without_a_comment() {
        let request = AiReviewBatchRequest {
            provider_id: AiProviderId::OpenAi,
            model_id: "gpt-5.4".to_string(),
            review_mode: Some("clarity".to_string()),
            fluency_tone: Default::default(),
            source_language_code: String::new(),
            target_language_code: "vi".to_string(),
            language_code: "vi".to_string(),
            source_language: String::new(),
            target_language: "Vietnamese".to_string(),
            glossary_hints: vec![],
            glossary_terms: vec![],
            context_before: vec![],
            context_after: vec![],
            rows: ["r1", "r2", "r3"]
                .into_iter()
                .map(|row_id| AiReviewBatchRowInput {
                    row_id: row_id.to_string(),
                    latest_translation: "x".to_string(),
                    footnotes: vec![],
                    image_caption: String::new(),
                    source_text: String::new(),
                    source_footnotes: vec![],
                    source_image_caption: String::new(),
                    alternate_language_texts: vec![],
                    target_language_history: vec![],
                    qa_hints: vec![],
                })
                .collect(),
            subtitle_cues: false,
            sentence_group: false,
            sentence_source_text: String::new(),
            sentence_target_text: String::new(),
            installation_id: None,
        };

        let (rows, unknown) = parse_batch_response(
            "{\"rows\":[{\"rowId\":\"r1\",\"comment\":\"\"},{\"rowId\":\"r2\",\"comment\":\" Không rõ. \"},{\"rowId\":\"r3\"},{\"rowId\":\"r7\",\"comment\":\"x\"},{\"rowId\":\"r1\",\"comment\":\"dup\"}]}",
            &request,
        )
        .expect("parse batch");

        let summary = rows
            .iter()
            .map(|row| (row.row_id.as_str(), row.comment.as_str(), row.reviewed))
            .collect::<Vec<_>>();
        assert_eq!(summary, vec![("r1", "", false), ("r2", "Không rõ.", false)]);
        assert_eq!(unknown, vec!["r7".to_string()]);
        assert!(parse_batch_response("{\"comment\":\"\"}", &request).is_err());
    }

    #[test]
    fn output_schemas_require_every_field() {
        let AiPromptOutputFormat::JsonSchema { schema, .. } = output_format() else {
            panic!("expected a JSON schema");
        };
        assert_eq!(schema["required"], json!(["comment"]));
        let AiPromptOutputFormat::JsonSchema { schema, .. } = batch_output_format() else {
            panic!("expected a JSON schema");
        };
        assert_eq!(
            schema["properties"]["rows"]["items"]["required"],
            json!(["rowId", "comment"])
        );
    }
}
