use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum SearchPhase {
    Indexing,
    Upgrading,
    Lookup,
    CheckingCase,
    CheckingMatches,
    Ranking,
    Preview,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchProgressEvent<'a> {
    progress_id: &'a str,
    phase: SearchPhase,
    completed: usize,
    total: usize,
}

/// Search, index refresh, and replacement preview emit `project-search-progress`
/// only for callers that requested updates. Counts measure work within one phase.
#[derive(Default)]
pub(crate) struct SearchProgress<'a> {
    destination: Option<(&'a AppHandle, &'a str)>,
    last_sent: Option<(SearchPhase, Instant)>,
}

impl<'a> SearchProgress<'a> {
    pub(crate) fn new(app: &'a AppHandle, progress_id: Option<&'a str>) -> Self {
        Self {
            destination: progress_id.map(|id| (app, id)),
            last_sent: None,
        }
    }

    pub(crate) fn report(&mut self, phase: SearchPhase, completed: usize, total: usize) {
        let Some((app, progress_id)) = self.destination else {
            return;
        };
        if completed < total
            && self.last_sent.is_some_and(|(last_phase, time)| {
                last_phase == phase && time.elapsed() < Duration::from_millis(150)
            })
        {
            return;
        }
        self.last_sent = Some((phase, Instant::now()));
        let _ = app.emit(
            "project-search-progress",
            SearchProgressEvent {
                progress_id,
                phase,
                completed,
                total,
            },
        );
    }
}
