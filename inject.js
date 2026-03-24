const origRPC = window.RTCPeerConnection;

if (origRPC) {
    window.RTCPeerConnection = function (...args) {
        const pc = new origRPC(...args);

        const triggerSkip = () => {
            window.dispatchEvent(new CustomEvent("OBS_PROTECTOR_SKIP"));
        };

        // 1. Listen for natural disconnects
        pc.addEventListener("iceconnectionstatechange", () => {
            if (
                ["disconnected", "failed", "closed"].includes(
                    pc.iceConnectionState,
                )
            )
                triggerSkip();
        });

        pc.addEventListener("connectionstatechange", () => {
            if (
                ["disconnected", "failed", "closed"].includes(
                    pc.connectionState,
                )
            )
                triggerSkip();
        });

        // 2. Intercept forced closures (Highly common on Monkey.app)
        const origClose = pc.close;
        pc.close = function () {
            triggerSkip();
            return origClose.apply(this, arguments);
        };

        return pc;
    };

    // Ensure standard properties remain intact so the website doesn't break
    Object.assign(window.RTCPeerConnection, origRPC);
    window.RTCPeerConnection.prototype = origRPC.prototype;
}

// 3. Physical Fallback: If YOU press Escape or Right Arrow to skip, trigger OBS instantly
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "ArrowRight") {
        window.dispatchEvent(new CustomEvent("OBS_PROTECTOR_SKIP"));
    }
});
