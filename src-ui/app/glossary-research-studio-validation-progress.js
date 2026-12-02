// Scores come from the final occurrence grader, after the target wording and span checks.
export const STUDIO_UNCONFIRMED_RENDERING = "The wording used is not a confirmed translation for this meaning";
export const STUDIO_MISSING_TARGET_SPAN = "Confirmed target form is not present at a distinct target span";
export const STUDIO_UNQUOTED_RENDERING = "The quoted rendering does not identify the confirmed target form";
export const STUDIO_SPELLING_NOT_RETAINED = "The human-approved source spelling must be retained verbatim at a distinct span";
export const STUDIO_UNVERIFIED_WORDING = "The reviewer’s wording could not be located at a distinct target span";
export const STUDIO_GRADER_PROBLEMS = [STUDIO_UNCONFIRMED_RENDERING, STUDIO_MISSING_TARGET_SPAN, STUDIO_UNQUOTED_RENDERING, STUDIO_SPELLING_NOT_RETAINED, STUDIO_UNVERIFIED_WORDING];

export function studioEntryFindingKind(choice) {
  if (choice.termCorrect === false) return "meaning";
  if (choice.problem === STUDIO_UNCONFIRMED_RENDERING) return "wording";
  if (STUDIO_GRADER_PROBLEMS.includes(choice.problem)) return "span";
  return choice.termCorrect === true ? "guidance" : "meaning";
}
