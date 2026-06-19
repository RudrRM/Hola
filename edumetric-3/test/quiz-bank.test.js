/* Validates the ELA quiz bank: full K-10 coverage, well-formed questions,
   in-range answers, and no duplicate options. Run: node test/quiz-bank.test.js */
const { ELA_QUIZ_BANK, GRADE_ORDER } = require("../js/quiz-bank.js");

let pass = 0, fail = 0;
const ok = (n, c) => { c ? (pass++, console.log("  ✓ " + n)) : (fail++, console.log("  ✗ FAIL: " + n)); };

console.log("=== ELA Quiz Bank (Grades K-10) ===");

ok("All 11 grades K-10 present", GRADE_ORDER.length === 11 && GRADE_ORDER.every(g => ELA_QUIZ_BANK[g]));

let totalQ = 0, totalTopics = 0, problems = [];
GRADE_ORDER.forEach(g => {
    const grade = ELA_QUIZ_BANK[g];
    const topics = Object.keys(grade.topics || {});
    if (topics.length < 3) problems.push(g + " has < 3 topics");
    totalTopics += topics.length;
    topics.forEach(t => {
        const qs = grade.topics[t];
        if (!qs.length) problems.push(g + "/" + t + " empty");
        qs.forEach((item, i) => {
            totalQ++;
            const where = g + "/" + t + "#" + (i + 1);
            if (!item.q || typeof item.q !== "string") problems.push(where + " missing question text");
            if (!Array.isArray(item.options) || item.options.length !== 4) problems.push(where + " must have exactly 4 options");
            if (typeof item.answer !== "number" || item.answer < 0 || item.answer > 3) problems.push(where + " answer index out of range");
            if (item.options && new Set(item.options).size !== item.options.length) problems.push(where + " has duplicate options");
            if (item.options && item.options.some(o => o == null || o === "")) problems.push(where + " has empty option");
        });
    });
});

ok("Every grade has >= 3 topics", !problems.some(p => p.includes("< 3 topics")));
ok("Every question has exactly 4 options", !problems.some(p => p.includes("4 options")));
ok("Every answer index is in range 0-3", !problems.some(p => p.includes("out of range")));
ok("No duplicate options within a question", !problems.some(p => p.includes("duplicate")));
ok("No empty option text", !problems.some(p => p.includes("empty option")));
ok("No missing question text", !problems.some(p => p.includes("missing question")));
ok("Substantial bank (>= 200 questions)", totalQ >= 200);

console.log(`\n  Coverage: ${GRADE_ORDER.length} grades, ${totalTopics} topics, ${totalQ} questions`);
if (problems.length) { console.log("  Problems:"); problems.slice(0, 30).forEach(p => console.log("    - " + p)); }

console.log("\n" + (fail ? "FAILED " + fail : "ALL PASSED (" + pass + ")"));
process.exit(fail ? 1 : 0);
