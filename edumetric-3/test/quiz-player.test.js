/* Tests the student-facing quiz player (quiz.html): decode from URL hash,
   the name/grade/batch intake gate, rendering, and auto-grading.
   Run with: node test/quiz-player.test.js */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const { ELA_QUIZ_BANK } = require("../js/quiz-bank.js");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "quiz.html"), "utf8");

// Build an encoded quiz exactly like app.js hostQuiz() does.
const topicArr = ELA_QUIZ_BANK["8"].topics["Verbals (Gerunds, Participles, Infinitives)"];
const quiz = {
    title: "Grade 8 Verbals Quiz",
    grade: "8",
    topic: "Verbals",
    questions: topicArr.map(x => ({ type: "mcq", q: x.q, options: x.options, answer: x.answer }))
};
const encoded = Buffer.from(unescape(encodeURIComponent(JSON.stringify(quiz)))).toString("base64");

let pass = 0, fail = 0;
const ok = (n, c) => { c ? (pass++, console.log("  ✓ " + n)) : (fail++, console.log("  ✗ FAIL: " + n)); };

function makeDom(hash) {
    return new JSDOM(html, {
        runScripts: "dangerously",
        url: "https://example.com/quiz.html" + (hash ? "#" + hash : ""),
        pretendToBeVisual: true,
        beforeParse(w) { w.HTMLElement.prototype.scrollIntoView = () => {}; }
    });
}

/* Fill out and submit the pre-quiz intake (name/grade/batch) form. */
function completeIntake(document, name, grade, batch) {
    document.getElementById("studentName").value = name;
    document.getElementById("studentGrade").value = grade;
    document.getElementById("studentBatch").value = batch;
    document.getElementById("startBtn").click();
}

const dom = makeDom("data=" + encoded);
const { window } = dom;
const { document } = window;

setTimeout(() => {
    console.log("=== quiz.html student player ===");

    console.log("\n--- Intake gate (before starting) ---");
    ok("Intake form shown before quiz", !!document.getElementById("studentName"));
    ok("Quiz questions NOT visible before intake", document.querySelectorAll(".q-card").length === 0);
    ok("Submit button hidden before intake", document.getElementById("submitContainer").style.display !== "flex");

    // Try to start with missing fields -> should show validation errors and not proceed.
    document.getElementById("startBtn").click();
    ok("Validation blocks empty submission", document.querySelectorAll(".q-card").length === 0);
    ok("Name error shown", document.getElementById("errName").classList.contains("show"));

    // Now fill it out properly.
    completeIntake(document, "Jordan Lee", "8", "B");

    console.log("\n--- Quiz rendering ---");
    ok("Title rendered", document.querySelector(".quiz-head h1").textContent.includes("Verbals"));
    ok("5 question cards rendered", document.querySelectorAll(".q-card").length === 5);
    ok("20 radio options present", document.querySelectorAll(".opt-row").length === 20);
    ok("Student identity bar shows name", document.querySelector(".top-id-bar").textContent.includes("Jordan Lee"));
    ok("Student identity bar shows grade", document.querySelector(".top-id-bar").textContent.includes("Grade 8"));
    ok("Student identity bar shows batch", document.querySelector(".top-id-bar").textContent.includes("B"));
    ok("Submit button visible after intake", document.getElementById("submitContainer").style.display === "flex");

    // Answer everything correctly.
    quiz.questions.forEach((q, i) => {
        const r = document.querySelector('[name="q' + i + '"][value="' + q.answer + '"]');
        if (r) r.checked = true;
    });
    window.submitQuiz();
    const score = document.querySelector(".result-banner .score");
    ok("Score banner appears", !!score);
    ok("All-correct scores 100%", score && score.textContent === "100%");
    ok("Correct options highlighted green", document.querySelectorAll(".opt-row.correct").length === 5);
    ok("Result banner includes student name/grade/batch", document.querySelector(".result-banner").textContent.includes("Jordan Lee"));

    console.log("\n--- Cross-device Result Code ---");
    const codeBox = document.getElementById("resultCodeBox");
    ok("Result code box rendered", !!codeBox && codeBox.textContent.length > 10);
    let decodedRecord = null;
    if (codeBox) {
        try {
            decodedRecord = JSON.parse(decodeURIComponent(escape(window.atob(codeBox.textContent.trim()))));
        } catch (e) { /* leave null, asserted below */ }
    }
    ok("Result code decodes to a valid record", !!decodedRecord);
    ok("Result code carries student name", decodedRecord && decodedRecord.studentName === "Jordan Lee");
    ok("Result code carries student grade", decodedRecord && decodedRecord.studentGrade === "8");
    ok("Result code carries student batch", decodedRecord && decodedRecord.studentBatch === "B");
    ok("Result code carries score", decodedRecord && decodedRecord.score === 100);

    console.log("\n--- localStorage sync path ---");
    let stored = null;
    try { stored = JSON.parse(window.localStorage.getItem("edumetric_external_quiz_results")); } catch (e) {}
    ok("Result also saved to localStorage sync key", Array.isArray(stored) && stored.length === 1);
    ok("Stored result carries student identity", stored && stored[0].studentName === "Jordan Lee" && stored[0].studentGrade === "8" && stored[0].studentBatch === "B");

    // Now test a wrong-answer scenario in a fresh DOM.
    const dom2 = makeDom("data=" + encoded);
    setTimeout(() => {
        const d2 = dom2.window.document;
        completeIntake(d2, "Sam Patel", "8", "A");
        // Answer all WRONG (pick an index != answer).
        quiz.questions.forEach((q, i) => {
            const wrongIdx = q.answer === 0 ? 1 : 0;
            const r = d2.querySelector('[name="q' + i + '"][value="' + wrongIdx + '"]');
            if (r) r.checked = true;
        });
        dom2.window.submitQuiz();
        const s2 = d2.querySelector(".result-banner .score");
        ok("All-wrong scores 0%", s2 && s2.textContent === "0%");
        ok("Wrong options flagged red", d2.querySelectorAll(".opt-row.wrong").length === 5);

        // Invalid link handling.
        const dom3 = makeDom(null);
        setTimeout(() => {
            ok("Invalid/missing link shows friendly message", dom3.window.document.body.textContent.includes("invalid"));
            ok("Invalid link does NOT show intake form", !dom3.window.document.getElementById("studentName"));

            // Malformed/corrupted hash data should also fail gracefully, never throw.
            const dom4 = makeDom("data=%%%not-valid-base64%%%");
            setTimeout(() => {
                let crashed = false;
                try {
                    ok("Corrupted link shows friendly message (no crash)", dom4.window.document.body.textContent.length > 0);
                } catch (e) { crashed = true; }
                ok("Corrupted link did not throw", !crashed);

                console.log("\n--- Mixed-type quiz: MCQ + Fill + Short Answer, difficulty, reference panel ---");
                const mixedQuiz = {
                    title: "Mixed Reference Quiz",
                    grade: "4",
                    topic: "Figurative Language",
                    difficulty: "hard",
                    notes: "Focus on Chapter 3, pages 40-55 — simile vs metaphor.",
                    textbook: { fileName: "chapter3.pdf", excerpt: "Figurative language reference excerpt text.", trimmed: false },
                    questions: [
                        { type: "mcq", q: "Which phrase is a simile?", options: ["Quick as a fox", "Time flew by", "She is a star", "He roared"], answer: 0 },
                        { type: "fill", q: "The wind ___ through the trees.", answer: "howled" },
                        { type: "short", q: "Explain the difference between simile and metaphor.", answer: "A simile uses like/as; a metaphor states one thing is another." }
                    ]
                };
                const mixedEncoded = Buffer.from(unescape(encodeURIComponent(JSON.stringify(mixedQuiz)))).toString("base64");
                const dom5 = makeDom("data=" + mixedEncoded);
                setTimeout(() => {
                    const d5 = dom5.window.document;
                    ok("Difficulty pill shown on intake screen", d5.querySelector(".quiz-head").innerHTML.includes("diff-pill"));
                    ok("Reference panel shown on intake screen (notes + textbook)", !!d5.querySelector(".reference-panel"));
                    ok("Reference panel shows textbook filename", d5.querySelector(".reference-panel").textContent.includes("chapter3.pdf"));
                    ok("Reference panel shows notes", d5.querySelector(".reference-panel").textContent.includes("Chapter 3"));

                    completeIntake(d5, "Avery Kim", "4", "C");
                    ok("Mixed quiz renders 3 question cards", d5.querySelectorAll(".q-card").length === 3);
                    ok("MCQ options rendered", d5.querySelectorAll(".opt-row").length === 4);
                    ok("Fill-in input rendered", !!d5.querySelector(".fill-input:not(.short-answer-input)"));
                    ok("Short-answer textarea rendered", !!d5.querySelector(".short-answer-input"));
                    ok("Difficulty pill still visible during quiz", d5.querySelector(".quiz-head").innerHTML.includes("diff-pill"));
                    ok("Reference panel still visible during quiz", !!d5.querySelector(".reference-panel"));

                    // Answer: MCQ correct, fill correct, short answer filled in.
                    const mcqRadio = d5.querySelector('[name="q0"][value="0"]');
                    if (mcqRadio) mcqRadio.checked = true;
                    d5.querySelector('[name="q1"]').value = "howled";
                    d5.querySelector('[name="q2"]').value = "My own explanation of simile vs metaphor.";

                    dom5.window.submitQuiz();
                    const mixedScore = d5.querySelector(".result-banner .score");
                    ok("Score banner appears for mixed quiz", !!mixedScore);
                    ok("Score reflects only the 2 auto-gradable questions (100%)", mixedScore && mixedScore.textContent === "100%");
                    ok("Result banner notes short-answer pending review", d5.querySelector(".result-banner").textContent.includes("review"));
                    ok("Short-answer question shows pending-review feedback", d5.querySelector("#qcard-2").textContent.includes("review"));

                    let mixedStored = null;
                    try { mixedStored = JSON.parse(dom5.window.localStorage.getItem("edumetric_external_quiz_results")); } catch (e) {}
                    ok("Mixed result stored with shortAnswerCount", mixedStored && mixedStored[0].shortAnswerCount === 1);
                    ok("Mixed result stored with gradableCount", mixedStored && mixedStored[0].gradableCount === 2);
                    ok("Mixed result stored with quizDifficulty", mixedStored && mixedStored[0].quizDifficulty === "hard");

                    console.log("\n--- All-short-answer quiz: null auto-graded score, still submits cleanly ---");
                    const essayQuiz = {
                        title: "Essay Quiz",
                        grade: "4",
                        questions: [{ type: "short", q: "Discuss the theme of perseverance.", answer: "sample" }]
                    };
                    const essayEncoded = Buffer.from(unescape(encodeURIComponent(JSON.stringify(essayQuiz)))).toString("base64");
                    const dom6 = makeDom("data=" + essayEncoded);
                    setTimeout(() => {
                        const d6 = dom6.window.document;
                        completeIntake(d6, "Riley Park", "4", "B");
                        d6.querySelector('[name="q0"]').value = "My essay response here.";
                        dom6.window.submitQuiz();
                        const essayScoreEl = d6.querySelector(".result-banner .score");
                        ok("All-short-answer quiz shows placeholder score (no auto-grade)", essayScoreEl && essayScoreEl.textContent === "—");
                        ok("All-short-answer quiz did not throw and rendered a result", !!d6.querySelector(".result-banner"));

                        console.log("\n" + (fail ? "FAILED " + fail : "ALL PASSED (" + pass + ")"));
                        process.exit(fail ? 1 : 0);
                    }, 50);
                }, 50);
            }, 50);
        }, 50);
    }, 50);
}, 50);
