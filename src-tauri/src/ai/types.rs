use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub enum AiProviderId {
    #[serde(rename = "openai")]
    OpenAi,
    #[serde(rename = "gemini")]
    Gemini,
    #[serde(rename = "claude")]
    Claude,
    #[serde(rename = "deepseek")]
    DeepSeek,
}

impl AiProviderId {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::OpenAi => "openai",
            Self::Gemini => "gemini",
            Self::Claude => "claude",
            Self::DeepSeek => "deepseek",
        }
    }

    pub fn display_name(&self) -> &'static str {
        match self {
            Self::OpenAi => "OpenAI",
            Self::Gemini => "Gemini",
            Self::Claude => "Claude",
            Self::DeepSeek => "DeepSeek",
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewQaMatch {
    #[serde(default)]
    pub section: String,
    #[serde(default)]
    pub text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewQaHint {
    pub term: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub is_case_sensitive: bool,
    #[serde(default)]
    pub is_regular_expression: bool,
    #[serde(default)]
    pub matches: Vec<AiReviewQaMatch>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewFootnote {
    pub marker: usize,
    #[serde(default)]
    pub text: String,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AiFluencyTone {
    #[default]
    Standard,
    Direct,
    Conversational,
    Formal,
    Poetic,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewRequest {
    pub provider_id: AiProviderId,
    pub model_id: String,
    pub text: String,
    pub language_code: String,
    #[serde(default)]
    pub footnotes: Vec<AiReviewFootnote>,
    #[serde(default)]
    pub image_caption: String,
    #[serde(default)]
    pub review_mode: Option<String>,
    #[serde(default)]
    pub fluency_tone: AiFluencyTone,
    #[serde(default)]
    pub latest_translation: Option<String>,
    #[serde(default)]
    pub source_text: Option<String>,
    #[serde(default)]
    pub source_footnotes: Vec<AiReviewFootnote>,
    #[serde(default)]
    pub source_image_caption: String,
    #[serde(default)]
    pub source_language_code: String,
    #[serde(default)]
    pub target_language_code: String,
    #[serde(default)]
    pub source_language: String,
    #[serde(default)]
    pub target_language: String,
    #[serde(default)]
    pub glossary_hints: Vec<AiTranslationGlossaryHint>,
    /// Glossary terms already used in the target text for clarity and fluency reviews.
    #[serde(default)]
    pub glossary_terms: Vec<AiReviewGlossaryTerm>,
    #[serde(default)]
    pub qa_hints: Vec<AiReviewQaHint>,
    #[serde(default)]
    pub alternate_language_texts: Vec<AiAssistantRowLanguageText>,
    #[serde(default)]
    pub target_language_history: Vec<AiAssistantTargetLanguageHistoryEntry>,
    #[serde(default)]
    pub row_window: Vec<AiAssistantRowWindowEntry>,
    /// The reviewed row's id within `row_window`; the clarity review uses it to
    /// split the window into the rows before and after.
    #[serde(default)]
    pub row_id: String,
    #[serde(default)]
    pub installation_id: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewResponse {
    pub suggested_text: String,
    #[serde(default)]
    pub suggested_footnotes: Vec<AiReviewFootnote>,
    #[serde(default)]
    pub suggested_image_caption: String,
    #[serde(default)]
    pub reviewed: Option<bool>,
    /// Clarity review only: why part of the row is hard to understand, in the
    /// target language. Empty when the row reads clearly.
    #[serde(default)]
    pub comment: String,
    #[serde(default)]
    pub prompt_text: String,
}

/// A glossary match linking a source term to the wording used in the target text.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewGlossaryTerm {
    #[serde(default)]
    pub source_term: String,
    #[serde(default)]
    pub target_term: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslationGlossaryHint {
    pub source_term: String,
    #[serde(default)]
    pub target_variants: Vec<AiTranslationGlossaryTargetVariant>,
    #[serde(default)]
    pub no_translation_position: Option<String>,
    #[serde(default)]
    pub no_translation: Option<AiTranslationNoTranslationHint>,
    #[serde(default)]
    pub notes: Vec<String>,
    #[serde(default)]
    pub global_notes: Vec<String>,
    #[serde(default)]
    pub footnotes: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(untagged)]
pub enum AiTranslationGlossaryTargetVariant {
    Text(String),
    Object(AiTranslationGlossaryTargetVariantObject),
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslationGlossaryTargetVariantObject {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslationNoTranslationHint {
    #[serde(default)]
    pub position: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslatedGlossaryTermInput {
    #[serde(default)]
    pub glossary_source_terms: Vec<String>,
    #[serde(default)]
    pub target_variants: Vec<AiTranslationGlossaryTargetVariant>,
    #[serde(default)]
    pub no_translation: Option<AiTranslationNoTranslationHint>,
    #[serde(default)]
    pub notes: Vec<String>,
    #[serde(default)]
    pub global_notes: Vec<String>,
    #[serde(default)]
    pub footnotes: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslatedGlossaryEntry {
    pub source_term: String,
    pub glossary_source_term: String,
    #[serde(default)]
    pub target_variants: Vec<AiTranslationGlossaryTargetVariant>,
    #[serde(default)]
    pub no_translation: Option<AiTranslationNoTranslationHint>,
    #[serde(default)]
    pub notes: Vec<String>,
    #[serde(default)]
    pub global_notes: Vec<String>,
    #[serde(default)]
    pub footnotes: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslatedGlossaryPreparationRequest {
    pub provider_id: AiProviderId,
    pub model_id: String,
    pub translation_source_text: String,
    pub translation_source_language: String,
    pub glossary_source_language: String,
    pub target_language: String,
    #[serde(default)]
    pub glossary_source_text: String,
    #[serde(default)]
    pub glossary_terms: Vec<AiTranslatedGlossaryTermInput>,
    #[serde(default)]
    pub installation_id: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslatedGlossaryPreparationResponse {
    pub glossary_source_text: String,
    #[serde(default)]
    pub entries: Vec<AiTranslatedGlossaryEntry>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslatedGlossaryBatchPreparationRequest {
    pub provider_id: AiProviderId,
    pub model_id: String,
    #[serde(default)]
    pub translation_source_texts: Vec<String>,
    pub translation_source_language: String,
    pub glossary_source_language: String,
    pub target_language: String,
    #[serde(default)]
    pub glossary_source_text: String,
    /// Ordered per-row glossary-source (pivot) texts. When present, glossary
    /// matching runs row by row so a term can never match across a row
    /// boundary; `glossary_source_text` is then only a joined display value.
    #[serde(default)]
    pub glossary_source_texts: Vec<String>,
    #[serde(default)]
    pub glossary_terms: Vec<AiTranslatedGlossaryTermInput>,
    #[serde(default)]
    pub installation_id: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslationRequest {
    pub provider_id: AiProviderId,
    pub model_id: String,
    pub text: String,
    #[serde(default)]
    pub source_language_code: String,
    #[serde(default)]
    pub target_language_code: String,
    #[serde(default)]
    pub source_footnote: String,
    #[serde(default)]
    pub source_image_caption: String,
    #[serde(default)]
    pub target_footnote: String,
    #[serde(default)]
    pub target_image_caption: String,
    pub source_language: String,
    pub target_language: String,
    #[serde(default)]
    pub glossary_hints: Vec<AiTranslationGlossaryHint>,
    #[serde(default)]
    pub row_window: Vec<AiAssistantRowWindowEntry>,
    #[serde(default)]
    pub alternate_language_texts: Vec<AiAssistantRowLanguageText>,
    #[serde(default)]
    pub installation_id: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslationResponse {
    pub translated_text: String,
    #[serde(default)]
    pub translated_footnote: String,
    #[serde(default)]
    pub translated_image_caption: String,
    #[serde(default)]
    pub prompt_text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslationBatchRowInput {
    pub row_id: String,
    #[serde(default)]
    pub source_text: String,
    /// Context belonging to this row, including independently sampled rows.
    /// It is source evidence only, not another row to translate.
    #[serde(default)]
    pub source_context_before: Vec<String>,
    #[serde(default)]
    pub source_context_after: Vec<String>,
    #[serde(default)]
    pub source_footnote: String,
    #[serde(default)]
    pub source_image_caption: String,
    #[serde(default)]
    pub target_footnote: String,
    #[serde(default)]
    pub target_image_caption: String,
    #[serde(default)]
    pub alternate_language_texts: Vec<AiAssistantRowLanguageText>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslationBatchRequest {
    pub provider_id: AiProviderId,
    pub model_id: String,
    pub source_language: String,
    pub target_language: String,
    #[serde(default)]
    pub source_language_code: String,
    #[serde(default)]
    pub target_language_code: String,
    #[serde(default)]
    pub glossary_hints: Vec<AiTranslationGlossaryHint>,
    #[serde(default)]
    pub context_before: Vec<AiAssistantRowWindowEntry>,
    #[serde(default)]
    pub context_after: Vec<AiAssistantRowWindowEntry>,
    #[serde(default)]
    pub rows: Vec<AiTranslationBatchRowInput>,
    /// The rows are adjacent cues of a subtitle chapter, so the model may move
    /// words between neighbouring rows.
    #[serde(default)]
    pub subtitle_cues: bool,
    /// Explicit editor sentence groups may contain intentionally empty cues.
    #[serde(default)]
    pub sentence_group: bool,
    #[serde(default)]
    pub sentence_source_text: String,
    #[serde(default)]
    pub installation_id: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslationBatchRowResult {
    pub row_id: String,
    #[serde(default)]
    pub translated_text: String,
    #[serde(default)]
    pub translated_footnote: String,
    #[serde(default)]
    pub translated_image_caption: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiTranslationBatchResponse {
    pub rows: Vec<AiTranslationBatchRowResult>,
    #[serde(default)]
    pub prompt_text: String,
    /// Kept for IPC compatibility. Translation batches now reject the entire
    /// response on unexpected labels, so successful responses leave this empty.
    #[serde(default)]
    pub unknown_row_ids: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewBatchRowInput {
    pub row_id: String,
    #[serde(default)]
    pub latest_translation: String,
    #[serde(default)]
    pub footnotes: Vec<AiReviewFootnote>,
    #[serde(default)]
    pub image_caption: String,
    #[serde(default)]
    pub source_text: String,
    #[serde(default)]
    pub source_footnotes: Vec<AiReviewFootnote>,
    #[serde(default)]
    pub source_image_caption: String,
    #[serde(default)]
    pub alternate_language_texts: Vec<AiAssistantRowLanguageText>,
    #[serde(default)]
    pub target_language_history: Vec<AiAssistantTargetLanguageHistoryEntry>,
    #[serde(default)]
    pub qa_hints: Vec<AiReviewQaHint>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewBatchRequest {
    pub provider_id: AiProviderId,
    pub model_id: String,
    #[serde(default)]
    pub review_mode: Option<String>,
    #[serde(default)]
    pub fluency_tone: AiFluencyTone,
    #[serde(default)]
    pub source_language_code: String,
    #[serde(default)]
    pub target_language_code: String,
    #[serde(default)]
    pub language_code: String,
    #[serde(default)]
    pub source_language: String,
    #[serde(default)]
    pub target_language: String,
    #[serde(default)]
    pub glossary_hints: Vec<AiTranslationGlossaryHint>,
    /// Glossary terms already used in the target text for clarity and fluency reviews.
    #[serde(default)]
    pub glossary_terms: Vec<AiReviewGlossaryTerm>,
    #[serde(default)]
    pub context_before: Vec<AiAssistantRowWindowEntry>,
    #[serde(default)]
    pub context_after: Vec<AiAssistantRowWindowEntry>,
    #[serde(default)]
    pub rows: Vec<AiReviewBatchRowInput>,
    /// The rows are adjacent cues of a subtitle chapter, whose translations may
    /// have moved words between neighbouring rows.
    #[serde(default)]
    pub subtitle_cues: bool,
    /// Explicit editor sentence groups may contain intentionally empty cues.
    #[serde(default)]
    pub sentence_group: bool,
    #[serde(default)]
    pub sentence_source_text: String,
    #[serde(default)]
    pub sentence_target_text: String,
    #[serde(default)]
    pub installation_id: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewBatchRowResult {
    pub row_id: String,
    #[serde(default)]
    pub suggested_text: String,
    #[serde(default)]
    pub suggested_footnotes: Vec<AiReviewFootnote>,
    #[serde(default)]
    pub suggested_image_caption: String,
    pub reviewed: bool,
    /// Clarity review only; see `AiReviewResponse::comment`.
    #[serde(default)]
    pub comment: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiReviewBatchResponse {
    pub rows: Vec<AiReviewBatchRowResult>,
    #[serde(default)]
    pub prompt_text: String,
    /// Row ids the model returned that were not requested (trimmed, deduped,
    /// response order), for diagnostics when review rows are retried.
    #[serde(default)]
    pub unknown_row_ids: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AiPromptRequest {
    pub provider_id: AiProviderId,
    pub model_id: String,
    pub prompt: String,
    pub output_format: AiPromptOutputFormat,
    /// The prompt split at cache boundaries. Claude sends these as separate
    /// content blocks; every other provider sends `prompt`, which they
    /// concatenate to.
    pub prompt_blocks: Option<Vec<AiPromptBlock>>,
}

/// One segment of a prompt. `cache` marks the end of a prefix that is worth
/// caching because later requests repeat it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AiPromptBlock {
    pub text: String,
    pub cache: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AiPromptResponse {
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AiPromptOutputFormat {
    Text,
    /// A JSON object whose fields are specified in the prompt.
    JsonObject,
    AssistantTurnJson,
    TranslationSectionsJson,
    ReviewJson,
    TranslationBatchJson,
    ReviewBatchJson,
    GlossaryAlignmentJson,
    JsonSchema {
        name: String,
        schema: serde_json::Value,
    },
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiAssistantTurnKind {
    Chat,
    TranslateRefinement,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantTranscriptEntry {
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantRowLanguageText {
    #[serde(default)]
    pub language_code: String,
    #[serde(default)]
    pub language_label: String,
    #[serde(default)]
    pub text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantTargetLanguageHistoryEntry {
    #[serde(default)]
    pub revision_number: usize,
    #[serde(default)]
    pub source_type: String,
    #[serde(default)]
    pub source_label: String,
    #[serde(default)]
    pub author_type: String,
    #[serde(default)]
    pub author_name: String,
    #[serde(default)]
    pub author_login: String,
    #[serde(default)]
    pub author_email: String,
    #[serde(default)]
    pub operation_type: Option<String>,
    #[serde(default)]
    pub ai_model: Option<String>,
    #[serde(default)]
    pub committed_at: String,
    #[serde(default)]
    pub text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantRowContext {
    #[serde(default)]
    pub row_id: String,
    #[serde(default)]
    pub source_language_code: String,
    #[serde(default)]
    pub source_language_label: String,
    #[serde(default)]
    pub source_text: String,
    #[serde(default)]
    pub target_language_code: String,
    #[serde(default)]
    pub target_language_label: String,
    #[serde(default)]
    pub target_text: String,
    #[serde(default)]
    pub target_footnotes: Vec<AiReviewFootnote>,
    #[serde(default)]
    pub target_image_caption: String,
    #[serde(default)]
    pub source_footnote: String,
    #[serde(default)]
    pub source_image_caption: String,
    #[serde(default)]
    pub updated_source_text: Option<String>,
    #[serde(default)]
    pub updated_target_text: Option<String>,
    #[serde(default)]
    pub alternate_language_texts: Vec<AiAssistantRowLanguageText>,
    #[serde(default)]
    pub target_language_history: Vec<AiAssistantTargetLanguageHistoryEntry>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantRowWindowEntry {
    #[serde(default)]
    pub row_id: String,
    #[serde(default)]
    pub source_text: String,
    #[serde(default)]
    pub target_text: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantConcordanceHit {
    #[serde(default)]
    pub row_id: String,
    #[serde(default)]
    pub source_snippet: String,
    #[serde(default)]
    pub target_snippet: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantTurnRequest {
    pub provider_id: AiProviderId,
    pub model_id: String,
    pub kind: AiAssistantTurnKind,
    #[serde(default)]
    pub user_message: String,
    #[serde(default)]
    pub transcript: Vec<AiAssistantTranscriptEntry>,
    pub row: AiAssistantRowContext,
    #[serde(default)]
    pub row_window: Vec<AiAssistantRowWindowEntry>,
    #[serde(default)]
    pub glossary_hints: Vec<AiTranslationGlossaryHint>,
    #[serde(default)]
    pub document_digest: String,
    #[serde(default)]
    pub document_revision_key: String,
    #[serde(default)]
    pub concordance_hits: Vec<AiAssistantConcordanceHit>,
    #[serde(default)]
    pub reply_language_hint: String,
    #[serde(default)]
    pub installation_id: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantTurnResponse {
    pub assistant_text: String,
    #[serde(default)]
    pub draft_translation_text: Option<String>,
    #[serde(default)]
    pub draft_translation_footnotes: Vec<AiReviewFootnote>,
    #[serde(default)]
    pub draft_translation_image_caption: Option<String>,
    #[serde(default)]
    pub prompt_text: String,
    #[serde(default)]
    pub raw_response: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderModel {
    pub id: String,
    pub label: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiModelProbeRequest {
    pub provider_id: AiProviderId,
    pub model_id: String,
    #[serde(default)]
    pub installation_id: Option<i64>,
}
