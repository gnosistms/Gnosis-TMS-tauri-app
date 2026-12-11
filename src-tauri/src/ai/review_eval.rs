//! Opt-in paid evaluation. Set OPENAI_API_KEY and GNOSIS_FLUENCY_MODEL, then run
//! cargo test --lib live_review_modes -- --ignored --nocapture
//! Optional GNOSIS_REVIEW_VARIANT selects comma-separated mode or tone names.
//! The historical Direct comparison runs separately with live_direct_fluency.
use super::*;
use serde_json::json;

const PREVIOUS_RULE: &str = "Make a change only where it clearly improves fluency or fits the requested tone better. If no edit would do either, return an empty suggestion.";

// Spanish source, target language, starting translation. The fluent controls
// include legitimate alternatives that a stylistic rewrite could easily change.
const CASES: &[(&str, &str, &str, &str)] = &[
    ("clean-door", "Cierra la puerta cuando salgas.", "English", "Close the door when you leave."),
    ("clean-letter", "Leyó la carta dos veces. Luego la dobló y la guardó en el bolsillo. Quería pensar antes de responder.", "English", "She read the letter twice. Then she folded it and put it in her pocket. She wanted to think before she replied."),
    ("clean-rain", "Cuando dejó de llover, salimos a caminar.", "Vietnamese", "Khi trời tạnh mưa, chúng tôi ra ngoài đi dạo."),
    ("clean-register", "Si alguien te pide ayuda, escucha primero. A veces basta con estar ahí.", "Vietnamese", "Nếu ai đó nhờ bạn giúp, hãy lắng nghe trước. Đôi khi chỉ cần có mặt là đủ."),
    ("awkward-nod", "Asintió.", "English", "She gave a nod of her head."),
    ("awkward-delay", "Como el puente seguía cerrado, esperamos hasta la mañana siguiente para cruzar. Nadie quería arriesgarse a perder las cajas en el río.", "English", "For the reason that the bridge continued in a state of closure, we made a wait until the following morning in order to cross. Nobody wanted to take the risk of losing the boxes in the river."),
    ("awkward-decision", "Tras una breve discusión, decidimos volver a casa.", "Vietnamese", "Sau một cuộc thảo luận ngắn, chúng tôi đã thực hiện việc đưa ra quyết định quay trở về nhà."),
    ("awkward-bell", "Oyó la campana y dejó de leer. Un momento después, abrió la puerta.", "Vietnamese", "Cô ấy nghe thấy tiếng chuông và tiến hành việc ngừng đọc sách. Một lúc sau, cô ấy thực hiện hành động mở cửa."),
    ("clean-memory", "Recuerdo la casa tal como era entonces. Mi hermana dice que la ventana de la cocina daba al río. Puede que tenga razón. Lo que yo recuerdo es la luz en el suelo y el ruido de las cucharas cuando alguien abría el cajón.", "English", "I remember the house as it was then. My sister says the kitchen window looked out on the river. She may be right. What I remember is the light on the floor and the sound of spoons when someone opened the drawer."),
    ("clean-attention", "El maestro nos pidió que guardáramos silencio unos minutos. No teníamos que cerrar los ojos ni dejar de pensar. Solo debíamos prestar atención a lo que ocurría en la sala.", "Vietnamese", "Thầy bảo chúng tôi im lặng vài phút. Chúng tôi không cần nhắm mắt hay ngừng suy nghĩ. Chỉ cần chú ý đến những gì đang diễn ra trong phòng."),
    ("awkward-observation", "Si durante la práctica surge un pensamiento, no intentes apartarlo. Observa cómo aparece y desaparece. Con el tiempo quizá te resulte más fácil reconocer el momento en que tu atención empieza a desviarse, incluso antes de que te olvides de lo que estabas haciendo.", "English", "If a thought makes its appearance during the practice, do not make an attempt to push it away. Observe how it appears and disappears. With the passage of time it may be easier for you to recognize the moment when your attention begins to wander, even before you forget what you were doing."),
    ("awkward-lantern", "Antes de encender la lámpara, esperó a que sus ojos se acostumbraran a la oscuridad. Aún distinguía la puerta, pero no sabía si la sombra a su lado era una persona o un abrigo colgado.", "Vietnamese", "Trước khi thực hiện việc thắp đèn, cô chờ đợi cho mắt mình đạt đến sự quen thuộc với bóng tối. Cô vẫn nhìn ra được cánh cửa, nhưng không biết cái bóng bên cạnh nó là một người hay là một chiếc áo khoác đang được treo ở đó."),
];

fn run_case(
    model: &str,
    key: &str,
    source: &str,
    language: &str,
    original: &str,
    baseline: bool,
) -> (Option<usize>, Vec<String>) {
    assert!(original.split_whitespace().count() < 60);
    let mut draft = original.to_owned();
    let mut edits = Vec::new();
    for pass in 1..=5 {
        let request: AiReviewRequest = serde_json::from_value(json!({
            "providerId": "openai", "modelId": model, "languageCode": if language == "English" { "en" } else { "vi" },
            "targetLanguage": language, "text": draft, "sourceText": source,
            "reviewMode": "fluency", "fluencyTone": "direct"
        })).unwrap();
        let mut prompt = build_review_prompt(&request);
        if baseline {
            assert!(prompt.contains(DIRECT_FLUENCY_RULE));
            prompt = prompt.replace(DIRECT_FLUENCY_RULE, PREVIOUS_RULE);
        }
        let response = providers::run_prompt(
            &AiPromptRequest {
                provider_id: request.provider_id,
                model_id: model.to_owned(),
                prompt,
                output_format: AiPromptOutputFormat::ReviewJson,
                prompt_blocks: None,
            },
            key,
        )
        .unwrap();
        let result = parse_review_structured_response(&response.text, &draft, &[]).unwrap();
        assert!(result.suggested_footnotes.is_empty() && result.suggested_image_caption.is_empty());
        if result.reviewed == Some(true) && result.suggested_text.is_empty() {
            return (Some(pass), edits);
        }
        assert!(!result.suggested_text.trim().is_empty());
        draft = result.suggested_text;
        edits.push(draft.clone());
    }
    (None, edits)
}

#[test]
#[ignore = "calls the paid OpenAI API"]
fn live_direct_fluency() {
    let key = std::env::var("OPENAI_API_KEY").expect("set OPENAI_API_KEY");
    let model = std::env::var("GNOSIS_FLUENCY_MODEL").expect("set GNOSIS_FLUENCY_MODEL");
    for group in CASES.chunks(4) {
        std::thread::scope(|scope| {
            for &(id, source, language, original) in group {
                let (model, key) = (&model, &key);
                scope.spawn(move || {
                    for repeat in 1..=3 {
                        for baseline in [true, false] {
                            let (clean_pass, edits) = run_case(model, key, source, language, original, baseline);
                            println!("FLUENCY {}", json!({"case":id,"model":model,"baseline":baseline,"repeat":repeat,"cleanPass":clean_pass,"edits":edits}));
                            if !baseline {
                                assert!(clean_pass.is_some(), "{id} still editing on pass five");
                                assert_eq!(edits.is_empty(), id.starts_with("clean-"), "{id}, repeat {repeat}");
                            }
                        }
                    }
                });
            }
        });
    }
}

// A vertical bar marks a subtitle boundary. The single-row run joins the same
// two cues, so both prompt shapes see the same words and source.
struct Sample {
    id: &'static str,
    code: &'static str,
    source: &'static str,
    target: &'static str,
    // Phrases deliberately planted as errors. Empty for acceptable controls.
    errors: &'static [&'static str],
}

impl Sample {
    fn accepts_edits(&self, edits: &[String]) -> bool {
        if self.errors.is_empty() {
            return edits.is_empty();
        }
        let Some(text) = edits.last() else {
            return false;
        };
        let target = text.to_lowercase();
        !target.trim().is_empty() && self.errors.iter().all(|error| !target.contains(error))
    }
}

fn samples(mode: &str, tone: &str) -> [Sample; 5] {
    let (clean_en, clean_vi) = match tone {
        "formal" => (
            "When the bell sounds,|kindly close the door.",
            "Khi chuông ngân,|xin quý vị khép cửa.",
        ),
        "poetic" => (
            "When the bell rings,|softly close the door.",
            "Khi tiếng chuông ngân,|hãy khẽ khép cửa.",
        ),
        "conversational" => (
            "When you hear the bell,|could you close the door?",
            "Nghe tiếng chuông thì|đóng cửa giúp mình nhé.",
        ),
        _ => (
            "When the bell rings,|please close the door gently.",
            "Khi chuông reo,|vui lòng đóng cửa nhẹ nhàng.",
        ),
    };
    let (source_en, source_vi) = match tone {
        "formal" => (
            "Cuando suene la campana,|tenga la bondad de cerrar la puerta.",
            "Cuando suene la campana,|tengan la bondad de cerrar la puerta.",
        ),
        "conversational" => (
            "Cuando oigas la campana,|¿me cierras la puerta?",
            "Cuando oigas la campana,|ciérrame la puerta, por favor.",
        ),
        "poetic" => (
            "Cuando suene la campana,|cierra la puerta con suavidad.",
            "Cuando suene la campana,|cierra la puerta con suavidad.",
        ),
        _ => (
            "Cuando suene la campana,|por favor, cierra la puerta con suavidad.",
            "Cuando suene la campana,|por favor, cierra la puerta con suavidad.",
        ),
    };
    let (bad_en, errors_en, bad_vi, errors_vi): (_, &[&str], _, &[&str]) = match mode {
        "grammar" => ("The bridge were still clsoed,|so we waits until morning.", &["were", "clsoed", "we waits"], "Vì cây cầu vẩn còn đóng,|chúng tôi phải chờ đến sáng hôn sau.", &["vẩn", "hôn sau"]),
        "meaning" => ("The bridge was already open,|so we waited until evening.", &["already open", "evening"], "Vì cây cầu đã mở,|chúng tôi chờ đến tối.", &["đã mở","đến tối"]),
        _ => ("Because the bridge continued in a state of closure,|we made a wait until the next morning.", &["in a state of closure", "made a wait"], "Vì cây cầu tiếp tục ở trong tình trạng của sự đóng cửa,|chúng tôi đã thực hiện việc chờ cho đến sáng hôm sau.", &["của sự đóng cửa", "thực hiện việc chờ"]),
    };
    let (lamp, lamp_errors): (_, &[&str]) = match mode {
        "grammar" => ("Trước khi thắp đèn, cô đợi cho mắt quen với bống tối.|Cô vẫn thấy cánh cửaa, nhưng không biết cái bóng bên cạnh là một người hay một chiếc áo khoác treo ở đó.", &["bống tối", "cửaa"]),
        "meaning" => ("Sau khi thắp đèn, cô đợi cho mắt quen với bóng tối.|Cô vẫn thấy cánh cửa và biết chắc cái bóng bên cạnh là một người, chứ không phải một chiếc áo khoác treo ở đó.", &["sau khi thắp đèn", "biết chắc"]),
        _ => ("Trước khi thực hiện việc thắp đèn, cô chờ đợi cho mắt mình đạt đến sự quen thuộc với bóng tối.|Cô vẫn nhìn ra được cánh cửa, nhưng không biết cái bóng bên cạnh nó là một người hay là một chiếc áo khoác đang được treo ở đó.", &["thực hiện việc thắp", "đạt đến sự quen thuộc"]),
    };
    let bridge = "Como el puente seguía cerrado,|esperamos hasta la mañana siguiente.";
    [
        Sample {
            id: "clean-en",
            code: "en",
            source: source_en,
            target: clean_en,
            errors: &[],
        },
        Sample {
            id: "clean-vi",
            code: "vi",
            source: source_vi,
            target: clean_vi,
            errors: &[],
        },
        Sample {
            id: "errors-en",
            code: "en",
            source: bridge,
            target: bad_en,
            errors: errors_en,
        },
        Sample {
            id: "errors-vi",
            code: "vi",
            source: bridge,
            target: bad_vi,
            errors: errors_vi,
        },
        Sample { id: "lamp-vi", code: "vi", source: "Antes de encender la lámpara, esperó a que sus ojos se acostumbraran a la oscuridad.|Aún distinguía la puerta, pero no sabía si la sombra a su lado era una persona o un abrigo colgado.", target: lamp, errors: lamp_errors },
    ]
}

fn review_sample(
    model: &str,
    key: &str,
    mode: &str,
    tone: &str,
    sample: &Sample,
    grouped: bool,
) -> (Option<usize>, Vec<String>) {
    let parts = |s: &str| -> Vec<String> {
        if grouped {
            s.split('|').map(String::from).collect()
        } else {
            vec![s.replace('|', " ")]
        }
    };
    let sources = parts(sample.source);
    let mut targets = parts(sample.target);
    assert!(targets.join(" ").split_whitespace().count() < 60);
    let mut edits = Vec::new();
    for pass in 1..=5 {
        let mut input = json!({
            "providerId": "openai", "modelId": model, "reviewMode": mode, "fluencyTone": tone,
            "targetLanguage": if sample.code == "en" { "English" } else { "Vietnamese" },
            "languageCode":sample.code, "targetLanguageCode":sample.code, "sourceLanguageCode":"es", "sourceLanguage":"Spanish"
        });
        let ask = |prompt, output_format| {
            providers::run_prompt(
                &AiPromptRequest {
                    provider_id: AiProviderId::OpenAi,
                    model_id: model.to_owned(),
                    prompt,
                    output_format,
                    prompt_blocks: None,
                },
                key,
            )
            .unwrap()
            .text
        };
        let clean = if grouped {
            input["rows"] = sources.iter().zip(&targets).enumerate().map(|(i, (source, target))| {
                json!({ "rowId": format!("cue-{i}"), "sourceText": source, "latestTranslation": target })
            }).collect();
            input["sentenceGroup"] = true.into();
            input["subtitleCues"] = true.into();
            input["sentenceSourceText"] = sources.join(" ").into();
            input["sentenceTargetText"] = targets
                .iter()
                .filter(|s| !s.is_empty())
                .cloned()
                .collect::<Vec<_>>()
                .join(" ")
                .into();
            let request: AiReviewBatchRequest = serde_json::from_value(input).unwrap();
            let response = ask(
                build_review_batch_prompt(&request),
                AiPromptOutputFormat::ReviewBatchJson,
            );
            let rows = parse_review_batch_response(&response).unwrap();
            validate_sentence_group_review(&rows, &request.rows).unwrap();
            for (i, item) in request.rows.iter().enumerate() {
                let row = rows.iter().find(|r| r.row_id == item.row_id).unwrap();
                assert!(
                    row.suggested_footnotes.is_empty() && row.suggested_image_caption.is_empty()
                );
                if !row.reviewed && (mode != "fluency" || !row.suggested_text.trim().is_empty()) {
                    targets[i] = row.suggested_text.clone();
                }
            }
            rows.iter().all(|row| row.reviewed)
        } else {
            input["sourceText"] = sources[0].clone().into();
            input["text"] = targets[0].clone().into();
            let request: AiReviewRequest = serde_json::from_value(input).unwrap();
            let response = ask(
                build_review_prompt(&request),
                AiPromptOutputFormat::ReviewJson,
            );
            let row = parse_review_structured_response(&response, &targets[0], &[]).unwrap();
            assert!(row.suggested_footnotes.is_empty() && row.suggested_image_caption.is_empty());
            if !row.suggested_text.trim().is_empty() {
                targets[0] = row.suggested_text;
            }
            row.reviewed == Some(true)
        };
        if clean {
            return (Some(pass), edits);
        }
        edits.push(targets.join(" "));
    }
    (None, edits)
}

#[test]
#[ignore = "calls the paid OpenAI API"]
fn live_review_modes() {
    let key = std::env::var("OPENAI_API_KEY").expect("set OPENAI_API_KEY");
    let model = std::env::var("GNOSIS_FLUENCY_MODEL").expect("set GNOSIS_FLUENCY_MODEL");
    let modes = [
        ("grammar", "standard"),
        ("meaning", "standard"),
        ("fluency", "standard"),
        ("fluency", "direct"),
        ("fluency", "conversational"),
        ("fluency", "formal"),
        ("fluency", "poetic"),
    ];
    let filter = std::env::var("GNOSIS_REVIEW_VARIANT").unwrap_or_default();
    let mut failures = vec![];
    for (mode, tone) in modes {
        let variant = if mode == "fluency" { tone } else { mode };
        if !filter.is_empty() && !filter.split(',').any(|v| v == variant) {
            continue;
        }
        std::thread::scope(|scope| {
            let mut tasks = Vec::new();
            for sample in samples(mode, tone) {
                let (model, key) = (&model, &key);
                tasks.push(scope.spawn(move || {
                    let mut failures = Vec::new();
                    for repeat in 1..=3 {
                        for grouped in [false, true] {
                            let start = std::time::Instant::now();
                            let (clean_pass, edits) = review_sample(model, key, mode, tone, &sample, grouped);
                            let ok = clean_pass.is_some() && sample.accepts_edits(&edits);
                            let trial = json!({
                                "variant": variant, "sample": sample.id, "grouped": grouped, "repeat": repeat,
                                "seconds": start.elapsed().as_secs_f64(), "cleanPass": clean_pass, "ok": ok, "edits": edits
                            });
                            println!("REVIEW {trial}");
                            if !ok {
                                failures.push((variant, sample.id, grouped, repeat));
                            }
                        }
                    }
                    failures
                }));
            }
            for task in tasks {
                failures.extend(task.join().unwrap());
            }
        });
    }
    assert!(
        failures.is_empty(),
        "unexpected review results: {failures:?}"
    );
}
