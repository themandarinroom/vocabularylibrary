import { getSet, watchSet } from "./vocabulary-store.js?v=cloud-sync-1";
import { canUseAiVoice, speakMandarin, playTeacherVoice } from "./audio.js";
import { cacheSafeAudioUrl, watchTeacherVoice } from "./teacher-voice-cloud.js";
import { createVocabularyListeningBreak, formatBreakTime } from "./vocabulary-listening-break.js?v=listening-break-2";

const params = new URLSearchParams(location.search);
let set = await getSet(params.get("set"));
let currentIndex = Math.max(0, parseInt(params.get("item") || "1", 10) - 1);
let showPinyin = localStorage.getItem("mandarin-room-show-pinyin") !== "false";
let revealed = false;
let teacherVoiceUrl = "";
let unsubscribeTeacherVoice = null;
let unsubscribeSet = null;
let voiceRequest = 0;
let audioStatusVersion = 0;
const $ = (selector) => document.querySelector(selector);

if (!set) {
  $("#student-app").innerHTML = `<section class="student-card empty-state"><p class="eyebrow">Set not found</p><h1>Choose a vocabulary set first.</h1></section>`;
} else {
  currentIndex = Math.min(currentIndex, set.items.length - 1);
  $("#set-label").textContent = `${set.title} · ${set.chineseTitle}`;
  document.title = `${set.title} · Student Vocabulary`;
  // Listening Break (js/vocabulary-listening-break.js): every Teacher Voice and AI Voice request passes
  // through one guard. During a break only audio rests; cards, display modes and navigation keep working.
  const playingTeacherAudio = new Set();
  function stopVocabularyAudio() {
    for (const audio of playingTeacherAudio) { try { audio.pause(); } catch {} audio.onplay = audio.onended = audio.onerror = null; }
    playingTeacherAudio.clear();
    if (canUseAiVoice()) window.speechSynthesis.cancel();
    audioStatusVersion += 1;   // late callbacks of the stopped audio must not write a status
  }
  let breakShown = false;
  function applyBreakUi({ active, remainingMs, fraction }) {
    const panel = $("#listening-break");
    if (active) {
      $("#listening-break-time").textContent = formatBreakTime(remainingMs);
      $("#listening-break-progress").style.transform = `scaleX(${Math.max(0, Math.min(1, fraction)).toFixed(4)})`;
    }
    if (active === breakShown && panel.hidden === !active) { markAudioButtons(); return; }
    breakShown = active;
    panel.hidden = !active;
    $(".student-card-column").classList.toggle("on-listening-break", active);
    // #audio-status (role="status") is visually hidden during a break; it tells screen readers once.
    $("#audio-status").textContent = active ? "Listening Break. Audio will return automatically. You can still explore the vocabulary." : "Audio is available again.";
    markAudioButtons();
  }
  function markAudioButtons() {
    const resting = breakShown;
    $(".student-audio").classList.toggle("audio-resting", resting);
    const ai = $("#ai-voice"), teacher = $("#teacher-voice");
    if (resting) { ai.setAttribute("aria-disabled", "true"); teacher.setAttribute("aria-disabled", "true"); }
    else { ai.removeAttribute("aria-disabled"); teacher.setAttribute("aria-disabled", String(!teacherVoiceUrl)); }
    for (const button of [ai, teacher]) {
      if (resting) { button.setAttribute("aria-describedby", "listening-break-title"); button.title = "Audio is resting during the Listening Break"; }
      else { button.removeAttribute("aria-describedby"); button.removeAttribute("title"); }
    }
  }
  // A blocked tap (including the one that starts a break) brings the panel into view when it is below the
  // fold (iPad landscape, phones): the smallest scroll, no overlay, nothing pinned over the card.
  function revealBreakPanel() {
    const panel = $("#listening-break");
    if (panel.hidden) return;
    const box = panel.getBoundingClientRect();
    if (box.bottom > window.innerHeight || box.top < 0) panel.scrollIntoView({ block: "nearest" });
  }
  const listeningBreak = createVocabularyListeningBreak({ stopAudio: stopVocabularyAudio, onChange: applyBreakUi });
  function setTeacherVoiceAvailability(url) {
    teacherVoiceUrl = typeof url === "string" ? url.trim() : "";
    const button = $("#teacher-voice");
    const available = Boolean(teacherVoiceUrl);
    button.hidden = !available;
    button.disabled = !available;
    button.setAttribute("aria-disabled", String(!available));
    markAudioButtons();
  }
  function renderLanguage(item) {
    const content = $("#student-content");
    content.replaceChildren();
    content.className = "student-content student-simple-line";
    const pinyin = document.createElement("span");
    pinyin.className = "student-pinyin";
    pinyin.textContent = item.pinyin;
    pinyin.hidden = !showPinyin;
    const chinese = document.createElement("span");
    chinese.className = "student-chinese";
    if ([...item.chinese.replace(/\s/g, "")].length >= 7) chinese.classList.add("student-chinese-long");
    chinese.lang = "zh-Hans";
    chinese.textContent = item.chinese;
    content.append(pinyin, chinese);
  }
  function render() {
    const item = set.items[currentIndex];
    renderLanguage(item);
    $("#student-english").textContent = item.english || "Meaning not added yet";
    const image = $("#student-image"); image.hidden = !item.image; if (item.image) { image.src = item.image; image.alt = item.english || "Vocabulary illustration"; }
    $("#position").textContent = `${currentIndex + 1} / ${set.items.length}`;
    $("#previous").disabled = currentIndex === 0; $("#next").disabled = currentIndex === set.items.length - 1;
    $("#ai-voice").hidden = !item.audio.aiEnabled; $("#ai-voice").disabled = !canUseAiVoice();
    setTeacherVoiceAvailability("");
    const request = ++voiceRequest;
    if (unsubscribeTeacherVoice) { unsubscribeTeacherVoice(); unsubscribeTeacherVoice = null; }
    watchTeacherVoice(set.id, item.id, (metadata) => { if (request !== voiceRequest) return; setTeacherVoiceAvailability(cacheSafeAudioUrl(metadata)); }, (error) => { console.error("[Vocabulary Teacher Voice]", error); }).then((unsubscribe) => { if (request === voiceRequest) unsubscribeTeacherVoice = unsubscribe; else unsubscribe(); }).catch((error) => console.error("[Vocabulary Teacher Voice]", error));
    $("#show-pinyin").classList.toggle("active", showPinyin); $("#hide-pinyin").classList.toggle("active", !showPinyin);
    revealed = false; $("#flashcard").classList.remove("revealed"); $("#flashcard").setAttribute("aria-pressed", "false");
    audioStatusVersion += 1;
    $("#audio-status").textContent = "";
    history.replaceState(null, "", `?set=${encodeURIComponent(set.id)}&item=${currentIndex + 1}`);
  }
  function navigate(change) { const next = currentIndex + change; if (next >= 0 && next < set.items.length) { currentIndex = next; render(); } }
  $("#flashcard").onclick = () => { revealed = !revealed; $("#flashcard").classList.toggle("revealed", revealed); $("#flashcard").setAttribute("aria-pressed", String(revealed)); $("#flashcard").setAttribute("aria-label", revealed ? "Return to Chinese" : "Reveal English meaning"); };
  $("#show-pinyin").onclick = () => { showPinyin = true; localStorage.setItem("mandarin-room-show-pinyin", "true"); render(); };
  $("#hide-pinyin").onclick = () => { showPinyin = false; localStorage.setItem("mandarin-room-show-pinyin", "false"); render(); };
  $("#previous").onclick = () => navigate(-1); $("#next").onclick = () => navigate(1);
  $("#ai-voice").onclick = () => {
    if (!listeningBreak.request()) { revealBreakPanel(); return; }
    const version = ++audioStatusVersion;
    $("#audio-status").textContent = "";
    speakMandarin(set.items[currentIndex].chinese, {
      onStart: () => { if (listeningBreak.active()) { stopVocabularyAudio(); return; } if (version === audioStatusVersion) $("#audio-status").textContent = "Playing AI Voice..."; },
      onEnd: () => { if (version === audioStatusVersion) $("#audio-status").textContent = ""; },
      onUnavailable: () => { if (version === audioStatusVersion) $("#audio-status").textContent = "AI Voice is not supported on this device."; },
      onError: () => { if (version === audioStatusVersion) $("#audio-status").textContent = "AI Voice could not play."; }
    });
  };
  $("#teacher-voice").onclick = () => {
    if (!teacherVoiceUrl) return;
    if (!listeningBreak.request()) { revealBreakPanel(); return; }
    const version = ++audioStatusVersion;
    $("#audio-status").textContent = "";
    let audio = null;
    const done = () => { if (audio) playingTeacherAudio.delete(audio); };
    audio = playTeacherVoice(teacherVoiceUrl, {
      onStart: () => { if (listeningBreak.active()) { stopVocabularyAudio(); return; } if (version === audioStatusVersion) $("#audio-status").textContent = "Playing Teacher Voice..."; },
      onEnd: () => { done(); if (version === audioStatusVersion) $("#audio-status").textContent = ""; },
      onError: () => { done(); if (version === audioStatusVersion) $("#audio-status").textContent = "Teacher Voice could not be loaded."; }
    });
    if (audio) playingTeacherAudio.add(audio);
  };
  document.addEventListener("keydown", (event) => { if (event.key === "ArrowLeft") navigate(-1); if (event.key === "ArrowRight") navigate(1); if (event.key === " " || event.key === "Enter") { if (event.target === document.body) { event.preventDefault(); $("#flashcard").click(); } } });
  render();
  listeningBreak.sync();   // a break stored before a refresh, or by another set, continues here
  window.addEventListener("pageshow", () => listeningBreak.sync());
  window.addEventListener("storage", (event) => { if (event.key === listeningBreak.config.STORAGE_KEY) listeningBreak.sync(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) listeningBreak.sync(); });
  watchSet(set.id, (cloudSet) => { if (!cloudSet) { location.href = "./"; return; } set = cloudSet; currentIndex = Math.min(currentIndex, set.items.length - 1); $("#set-label").textContent = `${set.title} · ${set.chineseTitle}`; render(); }, (error) => console.error("[Vocabulary Cloud Sync]", error)).then((unsubscribe) => { unsubscribeSet = unsubscribe; }).catch((error) => console.error("[Vocabulary Cloud Sync]", error));
  window.addEventListener("beforeunload", () => { unsubscribeTeacherVoice?.(); unsubscribeSet?.(); });
}
