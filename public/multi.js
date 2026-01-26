const form = document.getElementById("prompt-form");
const input = document.getElementById("prompt");
const status = document.getElementById("status");
const clearButton = document.getElementById("clear");
const resetButton = document.getElementById("reset");
const sendButton = document.getElementById("send");

const models = [
    { id: "gpt-4.1", label: "GPT-4.1", domId: "gpt-4-1" },
    { id: "grok", label: "Grok", domId: "grok" },
    { id: "gpt-5-mini", label: "GPT-5 Mini", domId: "gpt-5-mini" },
    { id: "gpt-5.2", label: "GPT-5.2", domId: "gpt-5-2" },
];

const judgeModelId = "gpt-5.2";

const outputByModel = new Map();
const statusByModel = new Map();

models.forEach((model) => {
    outputByModel.set(model.id, document.getElementById(`output-${model.domId}`));
    statusByModel.set(model.id, document.getElementById(`status-${model.domId}`));
});

let stream = null;
let pending = 0;

const clientIdKey = "copilot-multi-client";
let clientId = localStorage.getItem(clientIdKey);

const ensureClientId = () => {
    if (!clientId) {
        clientId = crypto.randomUUID();
        localStorage.setItem(clientIdKey, clientId);
    }
};

const resetClientId = () => {
    clientId = crypto.randomUUID();
    localStorage.setItem(clientIdKey, clientId);
};

const setGlobalStatus = (state, text) => {
    status.textContent = text;
    status.className = `status ${state}`;
};

const setModelStatus = (modelId, state, text) => {
    const element = statusByModel.get(modelId);
    if (!element) {
        return;
    }
    element.textContent = text;
    element.className = `model-status ${state}`;
};

const getIdleStatusText = (modelId) =>
    modelId === judgeModelId ? "Awaiting acts" : "Warming up";
const getLoadingStatusText = (modelId) =>
    modelId === judgeModelId ? "Judging…" : "Performing…";
const getDoneStatusText = () => "Done";
const getErrorStatusText = () => "Error";

const setInputsDisabled = (disabled) => {
    input.disabled = disabled;
    sendButton.disabled = disabled;
    clearButton.disabled = disabled;
    resetButton.disabled = disabled;
};

const closeStream = () => {
    if (stream) {
        stream.close();
        stream = null;
    }
};

const clearOutputs = () => {
    models.forEach((model) => {
        const output = outputByModel.get(model.id);
        if (output) {
            output.textContent = "";
        }
        setModelStatus(model.id, "idle", getIdleStatusText(model.id));
    });
};

const appendOutput = (modelId, text) => {
    if (!text) {
        return;
    }
    const output = outputByModel.get(modelId);
    if (!output) {
        return;
    }
    output.textContent += text;
    output.scrollTop = output.scrollHeight;
};

form.addEventListener("submit", (event) => {
    event.preventDefault();
    const prompt = input.value.trim();
    if (!prompt) {
        return;
    }

    ensureClientId();
    clearOutputs();
    pending = models.length;

    models.forEach((model) => {
        setModelStatus(model.id, "loading", getLoadingStatusText(model.id));
    });

    setGlobalStatus("loading", "Showtime…");
    setInputsDisabled(true);

    closeStream();
    stream = new EventSource(
        `/api/multi-chat?prompt=${encodeURIComponent(prompt)}&clientId=${encodeURIComponent(clientId)}`
    );

    stream.addEventListener("delta", (message) => {
        try {
            const payload = JSON.parse(message.data);
            appendOutput(payload.model, payload.content);
        } catch {
            // Ignore malformed payloads
        }
    });

    stream.addEventListener("model_done", (message) => {
        try {
            const payload = JSON.parse(message.data);
            setModelStatus(payload.model, "idle", getDoneStatusText(payload.model));
        } catch {
            // Ignore malformed payloads
        }
        pending = Math.max(0, pending - 1);
    });

    stream.addEventListener("model_error", (message) => {
        try {
            const payload = JSON.parse(message.data);
            setModelStatus(payload.model, "error", getErrorStatusText(payload.model));
            appendOutput(payload.model, `\n[Error] ${payload.message}`);
        } catch {
            // Ignore malformed payloads
        }
        pending = Math.max(0, pending - 1);
    });

    stream.addEventListener("done", () => {
        setGlobalStatus("idle", "Curtain call");
        setInputsDisabled(false);
        closeStream();
    });

    stream.addEventListener("error", () => {
        setGlobalStatus("error", "Show stopped");
        setInputsDisabled(false);
        closeStream();
    });
});

clearButton.addEventListener("click", () => {
    clearOutputs();
    input.focus();
});

resetButton.addEventListener("click", () => {
    resetClientId();
    clearOutputs();
    setGlobalStatus("idle", "Fresh matchup ready");
    input.focus();
});

input.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        form.requestSubmit();
    }
});

setGlobalStatus("idle", "Arena idle");
clearOutputs();
