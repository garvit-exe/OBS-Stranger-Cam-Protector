// Listen for the custom event from our injected script (from the MAIN world)
window.addEventListener("OBS_PROTECTOR_SKIP", () => {
    console.log("[OBS Protector] Skip detected! Signaling OBS...");
    chrome.runtime.sendMessage({ action: "trigger_poster" });
});
