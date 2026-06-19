/* Integration test: loads the real index.html + app.js in jsdom and
   exercises the main user flows. Run with: node test/integration.test.js
   Assertions are made through the DOM, localStorage, and by intercepting the
   real download path — mirroring exactly what a user/browser would see. */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const quizBank = fs.readFileSync(path.join(root, "js/quiz-bank.js"), "utf8");
const appJs = fs.readFileSync(path.join(root, "js/app.js"), "utf8");

let pass = 0, fail = 0;
function ok(name, cond) {
    if (cond) { pass++; console.log("  ✓ " + name); }
    else { fail++; console.log("  ✗ FAIL: " + name); }
}

const dom = new JSDOM(html, {
    runScripts: "outside-only",
    url: "https://example.com/index.html",
    pretendToBeVisual: true
});
const { window } = dom;
const { document } = window;

// Stub browser APIs jsdom doesn't fully implement.
let lastAlert = "";
window.alert = (m) => { lastAlert = String(m); };
window.confirm = () => true;
window.scrollTo = () => {};
window.HTMLElement.prototype.scrollIntoView = () => {};
window.open = () => ({ document: { write() {}, close() {} }, focus() {}, print() {} });
if (!window.URL.createObjectURL) window.URL.createObjectURL = () => "blob:mock";
if (!window.URL.revokeObjectURL) window.URL.revokeObjectURL = () => {};

// Execute scripts in the window context, then fire DOMContentLoaded -> init().
window.eval(quizBank);
window.eval(appJs);
window.document.dispatchEvent(new window.Event("DOMContentLoaded"));

const LS = () => JSON.parse(window.localStorage.getItem("edumetric_state_v1") || "{}");

console.log("\n=== 1. Fresh-start / no demo remnants ===");
ok("Login screen has NO teacher name input", !document.getElementById("teacherName"));
ok("Total students starts at 0", document.getElementById("totalStudents").textContent === "0");
ok("Quizzes created starts at 0", document.getElementById("quizzesCreated").textContent === "0");
ok("Avg performance starts at — (no fake data)", document.getElementById("avgPerformance").textContent === "—");
ok("Grade performance empty-state visible", document.getElementById("gradePerformanceEmpty").style.display !== "none");
ok("Students empty-state visible", document.getElementById("studentsEmpty").style.display !== "none");
ok("Saved-quizzes list shows empty message", document.getElementById("savedQuizzesList").textContent.includes("No saved quizzes"));
ok("Finance empty-state present", document.getElementById("financeEmpty").style.display !== "none");
ok("No 'SaiSawabhiman' demo student anywhere", !document.body.innerHTML.includes("SaiSawabhiman"));

console.log("\n=== 2. Login flow (single click) ===");
window.handleLogin({ preventDefault() {} });
ok("Main app visible after login", document.getElementById("mainApp").style.display === "block");
ok("Login screen hidden after login", document.getElementById("loginScreen").style.display === "none");
ok("Default teacher name is 'Teacher'", document.getElementById("teacherDisplayName").textContent === "Teacher");

console.log("\n=== 3. Grade dropdowns populated K-10 ===");
ok("Quiz grade has 11 grades + placeholder", document.getElementById("quizGrade").options.length === 12);
ok("New student grade has 11 grades + placeholder", document.getElementById("newStudentGrade").options.length === 12);
ok("Material grade populated", document.getElementById("materialGrade").options.length === 12);

console.log("\n=== 4. Add a student (real, teacher-entered data) ===");
document.getElementById("newStudentName").value = "Alex Rivera";
document.getElementById("newStudentGrade").value = "4";
document.getElementById("newStudentBatch").value = "A";
document.getElementById("newStudentPhone").value = "+1 555 100 2000";
document.getElementById("newStudentScore").value = "90";
document.getElementById("newStudentGPA").value = "3.9";
window.addStudent();
ok("Student count is now 1", document.getElementById("totalStudents").textContent === "1");
ok("Avg performance now 90%", document.getElementById("avgPerformance").textContent === "90%");
ok("Grade table now shows a row", document.getElementById("gradePerformance").children.length === 1);
ok("Students list rendered student name", document.getElementById("studentsList").innerHTML.includes("Alex Rivera"));
ok("Progress table shows Excellent", document.getElementById("progressTableBody").innerHTML.includes("Excellent"));
ok("Persisted student to localStorage", LS().students["4"].length === 1);

console.log("\n=== 5. Quiz generation from ELA bank ===");
document.getElementById("quizTitle").value = "Grade 4 Figurative Language";
document.getElementById("quizGrade").value = "4";
window.populateQuizTopics();
ok("Topics populated for grade 4", document.getElementById("quizTopic").options.length > 1);
document.getElementById("quizTopic").value = "Figurative Language";
document.getElementById("numQuestions").value = "5";
window.generateQuestions();
ok("Questions section shown", document.getElementById("questionsSection").style.display === "block");
ok("5 question editors rendered", document.querySelectorAll("#questionsContainer .question-editor").length === 5);
ok("Correct answer pre-filled (A-D)", /^[A-D]$/.test(document.querySelector(".q-correct").value));
window.saveQuiz();
ok("Quiz saved to state", LS().savedQuizzes.length === 1);
ok("Quizzes created counter = 1", document.getElementById("quizzesCreated").textContent === "1");
ok("Saved quiz has 5 questions", LS().savedQuizzes[0].questions.length === 5);
ok("Saved quiz lists in Taking-the-Quiz tab", document.getElementById("savedQuizzesList").innerHTML.includes("Figurative Language"));

const quizId = LS().savedQuizzes[0].id;

console.log("\n=== 5b. High-capacity quiz generation (up to 100 questions) ===");
document.getElementById("quizTitle").value = "Grade 4 Figurative Language Mega Quiz";
document.getElementById("quizGrade").value = "4";
window.populateQuizTopics();
document.getElementById("quizTopic").value = "Figurative Language";
document.getElementById("numQuestions").value = "100";
window.generateQuestions();
ok("100 question editors rendered from a 5-question topic pool", document.querySelectorAll("#questionsContainer .question-editor").length === 100);
window.saveQuiz();
ok("100-question quiz saved", LS().savedQuizzes[1].questions.length === 100);
ok("Quizzes created counter = 2", document.getElementById("quizzesCreated").textContent === "2");
// Over-the-cap request should clamp to 100, not error or hang.
document.getElementById("quizTitle").value = "Grade 4 Over-cap Quiz";
document.getElementById("numQuestions").value = "500";
window.generateQuestions();
ok("Requesting 500 clamps to 100 editors", document.querySelectorAll("#questionsContainer .question-editor").length === 100);
window.saveQuiz();
const megaQuizId = LS().savedQuizzes[2].id;

console.log("\n=== 5c. Difficulty meter, Short Answer type, Textbook upload, Notes ===");
document.getElementById("quizTitle").value = "Grade 4 Mixed-Type Reference Quiz";
document.getElementById("quizGrade").value = "4";
window.populateQuizTopics();
document.getElementById("quizTopic").value = "Figurative Language";
document.getElementById("numQuestions").value = "6";
document.getElementById("mcqCheck").checked = true;
document.getElementById("fillCheck").checked = true;
document.getElementById("shortAnswerCheck").checked = true;
document.getElementById("quizNotes").value = "Focus on Chapter 3, pages 40-55 — simile vs metaphor.";
window.setQuizDifficulty("hard");
ok("Difficulty meter reflects selection in the DOM", document.getElementById("difficultyMeter").dataset.value === "hard");
ok("Hard button marked active", document.querySelector('.diff-btn[data-level="hard"]').classList.contains("active"));
ok("Easy button not active", !document.querySelector('.diff-btn[data-level="easy"]').classList.contains("active"));
// Simulate a completed textbook upload (bypassing real FileReader/pdf.js — applyTextbookText is the shared landing point both paths funnel into).
window.applyTextbookText("chapter3_figurative_language.txt", "Figurative language reference content. ".repeat(30));
ok("Textbook preview shown after upload", document.getElementById("textbookPreview").style.display === "block");
ok("Textbook filename displayed", document.getElementById("textbookFileName").textContent.includes("chapter3_figurative_language.txt"));
window.generateQuestions();
ok("Mixed-type editors rendered (MCQ + Fill + Short)", document.querySelectorAll("#questionsContainer .question-editor").length === 6);
ok("At least one MCQ editor present", document.querySelectorAll('#questionsContainer .question-editor[data-type="mcq"]').length > 0);
ok("At least one Fill editor present", document.querySelectorAll('#questionsContainer .question-editor[data-type="fill"]').length > 0);
ok("At least one Short Answer editor present", document.querySelectorAll('#questionsContainer .question-editor[data-type="short"]').length > 0);
window.saveQuiz();
const referenceQuizId = LS().savedQuizzes[3].id;
const referenceQuiz = LS().savedQuizzes[3];
ok("Saved quiz carries difficulty", referenceQuiz.difficulty === "hard");
ok("Saved quiz carries notes", referenceQuiz.notes.includes("Chapter 3"));
ok("Saved quiz carries textbook reference", referenceQuiz.textbook && referenceQuiz.textbook.fileName === "chapter3_figurative_language.txt");
ok("Saved quiz contains a short-answer question", referenceQuiz.questions.some(q => q.type === "short"));
ok("Difficulty badge shown in saved quizzes list", document.getElementById("savedQuizzesList").innerHTML.includes("Hard"));
ok("Textbook filename shown in saved quizzes list", document.getElementById("savedQuizzesList").innerHTML.includes("chapter3_figurative_language.txt"));
// Removing the textbook before generating a new quiz should clear state cleanly.
window.removeTextbook();
ok("Textbook preview hidden after removal", document.getElementById("textbookPreview").style.display === "none");
// Difficulty resets to medium after a successful save (per saveQuiz's cleanup).
ok("Difficulty resets to medium after save", document.getElementById("difficultyMeter").dataset.value === "medium");

console.log("\n=== 6. Host quiz: prompt to pick, then build link ===");
window.launchPlatform();
ok("Quiz picker modal opens (prompt to select)", document.getElementById("quizPickerModal").classList.contains("active"));
ok("Picker lists the saved quiz", document.getElementById("quizPickerList").innerHTML.includes("Figurative Language"));
window.hostQuiz(quizId);
const shareUrl = document.getElementById("shareLinkInput").value;
ok("Share link points to quiz.html", shareUrl.includes("quiz.html#data="));
const encoded = shareUrl.match(/data=(.+)$/)[1];
const decoded = JSON.parse(decodeURIComponent(window.escape(window.atob(encoded))));
ok("Encoded quiz decodes correctly", decoded.questions.length === 5 && decoded.title.includes("Figurative"));

console.log("\n=== 6b. Host the reference-attached quiz: difficulty/notes/textbook excerpt round trip ===");
window.hostQuiz(referenceQuizId);
const refShareUrl = document.getElementById("shareLinkInput").value;
ok("Share modal name includes difficulty", document.getElementById("shareQuizName").textContent.includes("Hard"));
const refEncoded = refShareUrl.match(/data=(.+)$/)[1];
const refDecoded = JSON.parse(decodeURIComponent(window.escape(window.atob(refEncoded))));
ok("Decoded share payload carries difficulty", refDecoded.difficulty === "hard");
ok("Decoded share payload carries notes", refDecoded.notes.includes("Chapter 3"));
ok("Decoded share payload carries textbook excerpt", refDecoded.textbook && refDecoded.textbook.excerpt.length > 0);
ok("Decoded share payload includes the short-answer question", refDecoded.questions.some(q => q.type === "short"));

console.log("\n=== 7. PDF print path (no throw, builds doc) ===");
let printed = false;
let pdfDocContent = "";
window.open = () => { printed = true; return { document: { write(c) { pdfDocContent = c; }, close() {}, readyState: "complete" }, focus() {}, print() {}, addEventListener() {} }; };
window.printSpecificQuiz(quizId);
ok("Print opened a document window", printed === true);

console.log("\n=== 7c. PDF includes difficulty badge and reference panel ===");
window.printSpecificQuiz(referenceQuizId);
ok("PDF document includes a difficulty pill", pdfDocContent.includes("diff-pill"));
ok("PDF document includes the Hard difficulty label", pdfDocContent.includes(">Hard<") || pdfDocContent.includes("Hard"));
ok("PDF document includes the Study Reference panel", pdfDocContent.includes("Study Reference"));
ok("PDF document includes the textbook filename", pdfDocContent.includes("chapter3_figurative_language.txt"));
ok("PDF document includes the notes text", pdfDocContent.includes("Chapter 3"));
ok("PDF document includes short-answer write-in lines", pdfDocContent.includes("short-lines"));
ok("PDF document is a complete HTML document", /<!DOCTYPE html>[\s\S]*<\/html>/.test(pdfDocContent));

console.log("\n=== 7b. Host the 100-question quiz: link still decodes correctly ===");
window.hostQuiz(megaQuizId);
const megaShareUrl = document.getElementById("shareLinkInput").value;
ok("Mega quiz share link points to quiz.html", megaShareUrl.includes("quiz.html#data="));
const megaEncoded = megaShareUrl.match(/data=(.+)$/)[1];
const megaDecoded = JSON.parse(decodeURIComponent(window.escape(window.atob(megaEncoded))));
ok("Mega quiz link decodes with all 100 questions intact", megaDecoded.questions.length === 100);
ok("Every decoded MCQ has exactly 4 options with a valid answer index", megaDecoded.questions.every(q => Array.isArray(q.options) && q.options.length === 4 && q.answer >= 0 && q.answer < 4));

console.log("\n=== 8. Material generator + REAL download payload ===");
document.getElementById("materialGrade").value = "4";
window.populateMaterialTopics();
document.getElementById("materialTopic").value = "Figurative Language";
document.getElementById("materialType").value = "Study Guide";
window.generateMaterial();
ok("Material output shown", document.getElementById("generatedMaterial").style.display === "block");
ok("Material has Key Concepts", document.getElementById("materialContent").innerHTML.includes("Key Concepts"));
ok("Material content mentions 'simile'", document.getElementById("materialContent").innerHTML.includes("simile"));
// Intercept the real download path.
let captured = null;
window.downloadBlob = (filename, content, mime) => { captured = { filename, content, mime }; };
window.downloadMaterial("txt");
ok("TXT download produced a .txt file", captured && captured.filename.endsWith(".txt"));
ok("TXT download has real content (>50 chars)", captured && captured.content.length > 50);
ok("TXT content includes review material", captured && /KEY CONCEPTS|REVIEW QUESTIONS/.test(captured.content));
window.downloadMaterial("html");
ok("HTML download produced a .html file", captured && captured.filename.endsWith(".html"));
ok("HTML download is a full document", captured && captured.content.includes("<!DOCTYPE html>"));
// Flashcards variant
document.getElementById("materialType").value = "Flashcards";
window.generateMaterial();
ok("Flashcards render front/back", document.getElementById("materialContent").innerHTML.includes("flashcard"));

console.log("\n=== 9. Finance: credentials teacher/air, no leak on failure ===");
window.openPage("finance", document.querySelectorAll(".nav-item")[4]);
ok("Finance login screen shown (locked)", document.getElementById("financeLoginScreen").style.display === "block");
document.getElementById("financeUsername").value = "teacher";
document.getElementById("financePassword").value = "wrongpass";
lastAlert = "";
window.unlockFinance();
ok("Wrong creds: still locked", document.getElementById("financeContent").style.display !== "block");
ok("Wrong creds: error shown", document.getElementById("financeError").classList.contains("show"));
const errText = document.getElementById("financeError").textContent.toLowerCase();
ok("Wrong creds: does NOT reveal username 'teacher'", !errText.includes("teacher"));
ok("Wrong creds: does NOT reveal password 'air'", !/\bair\b/.test(errText));
ok("Wrong creds: no alert at all", lastAlert === "");
// Correct password
document.getElementById("financeUsername").value = "teacher";
document.getElementById("financePassword").value = "air";
window.unlockFinance();
ok("Correct creds unlock finance", document.getElementById("financeContent").style.display === "block");

console.log("\n=== 10. Add finance payment (dynamic stats) ===");
window.openAddFinanceModal();
document.getElementById("financeStudentName").value = "Alex Rivera";
document.getElementById("financeAmount").value = "25000";
document.getElementById("financeDate").value = "2026-06-18";
document.getElementById("financeStatus").value = "Paid";
window.addFinanceEntry();
ok("Finance entry added", LS().financeData.length === 1);
ok("Total collected updated", document.getElementById("totalCollected").textContent === "₹25,000");
ok("Collection rate 100%", document.getElementById("collectionRate").textContent === "100%");

console.log("\n=== 12. External quiz results sync into Student Progress ===");
// 12a. Import Result Code path (student took quiz on a different device).
const newStudentRecord = {
    timestamp: new Date().toISOString(),
    studentName: "Priya Nandan",
    studentGrade: "4",
    studentBatch: "C",
    quizTitle: "Grade 4 Figurative Language",
    quizGrade: "4",
    quizTopic: "Figurative Language",
    score: 80,
    correctCount: 4,
    totalQuestions: 5,
    answers: []
};
const resultCode = window.btoa(window.unescape(window.encodeURIComponent(JSON.stringify(newStudentRecord))));
document.getElementById("resultCodeInput").value = resultCode;
lastAlert = "";
window.importResultCode();
ok("Imported result creates a new student automatically", LS().students["4"].some(s => s.name === "Priya Nandan"));
ok("New student carries grade from result", LS().students["4"].find(s => s.name === "Priya Nandan").grade === "4");
ok("New student carries batch from result", LS().students["4"].find(s => s.name === "Priya Nandan").batch === "C");
ok("New student score set from imported result", LS().students["4"].find(s => s.name === "Priya Nandan").score === 80);
ok("Import confirmation alert shown", lastAlert.includes("Priya Nandan"));
window.updateProgressTable();
ok("Student Progress table includes Batch column header", document.querySelector(".performance-table").innerHTML.includes("Batch"));
ok("Student Progress table shows the new student", document.getElementById("progressTableBody").innerHTML.includes("Priya Nandan"));
ok("Student Progress table shows their batch", document.getElementById("progressTableBody").innerHTML.includes(">C<"));
// Re-importing the exact same code should not duplicate the student or history.
lastAlert = "";
window.importResultCode();
ok("Duplicate import is rejected, not silently re-applied", lastAlert.includes("already imported"));
ok("No duplicate student created on re-import", LS().students["4"].filter(s => s.name === "Priya Nandan").length === 1);

// 12b. Existing student matched by name+grade+batch should update, not duplicate.
const followUpRecord = Object.assign({}, newStudentRecord, { timestamp: new Date(Date.now() + 1000).toISOString(), score: 100, correctCount: 5 });
const followUpCode = window.btoa(window.unescape(window.encodeURIComponent(JSON.stringify(followUpRecord))));
document.getElementById("resultCodeInput").value = followUpCode;
window.importResultCode();
ok("Second quiz for same student updates existing record (no duplicate)", LS().students["4"].filter(s => s.name === "Priya Nandan").length === 1);
ok("Score reflects average across both quiz attempts", LS().students["4"].find(s => s.name === "Priya Nandan").score === 90);

// 12c. postMessage path (teacher still has the quiz tab open/controlled).
const liveRecord = {
    timestamp: new Date(Date.now() + 2000).toISOString(),
    studentName: "Jamie Chen",
    studentGrade: "4",
    studentBatch: "A",
    quizTitle: "Grade 4 Figurative Language",
    quizGrade: "4",
    score: 70,
    correctCount: 3.5,
    totalQuestions: 5,
    answers: []
};
window.dispatchEvent(new window.MessageEvent("message", { data: { type: "quizSubmitted", result: liveRecord } }));
ok("postMessage-delivered result creates/syncs a student", LS().students["4"].some(s => s.name === "Jamie Chen"));

console.log("\n=== 13. Student A select + materials available ===");
const sid = LS().students["4"][0].id;
window.selectStudent(sid, "4");
ok("Student A header shows name", document.getElementById("studentAName").textContent === "Alex Rivera");
ok("Student A score shows 90%", document.getElementById("studentScore").textContent === "90%");
ok("Student A content visible", document.getElementById("studentAContent").style.display === "block");

console.log("\n=== 14. Cross-check: every getElementById in app.js exists in DOM ===");
const ids = new Set();
const re = /getElementById\(["'`]([^"'`]+)["'`]\)/g;
let m;
while ((m = re.exec(appJs))) ids.add(m[1]);
const missing = [];
ids.forEach(id => { if (!document.getElementById(id)) missing.push(id); });
ok("No missing element IDs referenced by app.js (" + ids.size + " checked)", missing.length === 0);
if (missing.length) console.log("    Missing IDs:", missing.join(", "));

console.log("\n========================================");
console.log(`RESULT: ${pass} passed, ${fail} failed`);
console.log("========================================");
process.exit(fail ? 1 : 0);
