let ws = null;
let msgId = 1;
let config = {};
let cachedSceneItemId = null;
let keepAliveInterval = null;
let reconnectTimeout = null;
let lastTriggerTime = 0; // Anti-spam timer

chrome.storage.local.get(
    ["obsPort", "obsPass", "obsScene", "obsSource"],
    (data) => {
        config = data;
        if (config.obsPort && config.obsScene) connectOBS();
    },
);

chrome.storage.onChanged.addListener((changes) => {
    for (let [key, { newValue }] of Object.entries(changes)) {
        config[key] = newValue;
    }
    connectOBS();
});

chrome.runtime.onMessage.addListener((request) => {
    if (request.action === "trigger_poster") {
        enablePoster();
    }
});

function connectOBS() {
    // Clean up old connection before making a new one
    if (ws) {
        ws.onclose = null;
        ws.close();
    }
    clearTimeout(reconnectTimeout);
    clearInterval(keepAliveInterval);
    cachedSceneItemId = null;

    ws = new WebSocket(`ws://localhost:${config.obsPort || "4455"}`);

    ws.onopen = () => {
        console.log("[OBS Protector] Connected to OBS WebSocket");

        // KEEP-ALIVE HEARTBEAT: Prevents Chrome from putting the extension to sleep
        keepAliveInterval = setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
                sendOBSRequest("GetVersion", {});
            }
        }, 3000); // Ping OBS every 3 seconds
    };

    ws.onmessage = async (event) => {
        const msg = JSON.parse(event.data);

        // 1. Authenticate
        if (msg.op === 0) {
            const authRequired = msg.d.authentication;
            let authString = undefined;
            if (authRequired && config.obsPass) {
                authString = await hashOBSPassword(
                    config.obsPass,
                    authRequired.salt,
                    authRequired.challenge,
                );
            }
            ws.send(
                JSON.stringify({
                    op: 1,
                    d: {
                        rpcVersion: 1,
                        authentication: authString,
                        eventSubscriptions: 0, // Tells OBS not to spam us with Audio Level events
                    },
                }),
            );
        }

        // 2. Look for the Poster Image
        if (msg.op === 2) {
            console.log(
                "[OBS Protector] Authenticated! Looking for Scene/Source...",
            );
            sendOBSRequest("GetSceneItemId", {
                sceneName: config.obsScene,
                sourceName: config.obsSource,
            });
        }

        // 3. Save the Poster ID
        if (msg.op === 7 && msg.d.requestType === "GetSceneItemId") {
            if (msg.d.requestStatus && msg.d.requestStatus.result === false) {
                console.error(
                    "❌ OBS ERROR: Could not find your Scene or Source!",
                );
                return;
            }
            if (
                msg.d.responseData &&
                msg.d.responseData.sceneItemId !== undefined
            ) {
                cachedSceneItemId = msg.d.responseData.sceneItemId;
                console.log("✅ Found Poster ID:", cachedSceneItemId);
            }
        }
    };

    ws.onclose = (e) => {
        console.log(
            `[OBS Protector] OBS Disconnected. Code: ${e.code}. Reconnecting in 3s...`,
        );
        clearInterval(keepAliveInterval);
        reconnectTimeout = setTimeout(connectOBS, 3000);
    };
}

function enablePoster() {
    // ANTI-SPAM THROTTLE: Ignores duplicate skip events if fired within 1 second
    const now = Date.now();
    if (now - lastTriggerTime < 1000) return;
    lastTriggerTime = now;

    if (!ws || ws.readyState !== WebSocket.OPEN || !cachedSceneItemId) return;

    sendOBSRequest("SetSceneItemEnabled", {
        sceneName: config.obsScene,
        sceneItemId: cachedSceneItemId,
        sceneItemEnabled: true,
    });
}

function sendOBSRequest(requestType, requestData) {
    ws.send(
        JSON.stringify({
            op: 6,
            d: { requestType, requestId: `req_${msgId++}`, requestData },
        }),
    );
}

async function hashOBSPassword(password, salt, challenge) {
    const enc = new TextEncoder();
    const passSaltHash = await crypto.subtle.digest(
        "SHA-256",
        enc.encode(password + salt),
    );
    const passSaltB64 = btoa(
        String.fromCharCode(...new Uint8Array(passSaltHash)),
    );
    const secretHash = await crypto.subtle.digest(
        "SHA-256",
        enc.encode(passSaltB64 + challenge),
    );
    return btoa(String.fromCharCode(...new Uint8Array(secretHash)));
}
