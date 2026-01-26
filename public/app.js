const form = document.getElementById("prompt-form");
const input = document.getElementById("prompt");
const output = document.getElementById("output");
const status = document.getElementById("status");
const indicator = document.getElementById("stream-indicator");
const clearButton = document.getElementById("clear");
const sendButton = document.getElementById("send");
const chips = document.querySelectorAll(".chip");

let stream = null;

const setStatus = (state, text) => {
    status.textContent = text;
    status.className = `status ${state}`;
    indicator.dataset.state = state;
};

const setInputsDisabled = (disabled) => {
    input.disabled = disabled;
    sendButton.disabled = disabled;
    clearButton.disabled = disabled;
};

const closeStream = () => {
    if (stream) {
        stream.close();
        stream = null;
    }
};

const appendOutput = (text) => {
    if (!text) {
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

    output.textContent = "";
    setStatus("loading", "Thinking…");
    setInputsDisabled(true);

    closeStream();
    stream = new EventSource(`/api/chat?prompt=${encodeURIComponent(prompt)}`);

    stream.addEventListener("delta", (message) => {
        try {
            const payload = JSON.parse(message.data);
            appendOutput(payload.content);
        } catch {
            appendOutput(message.data);
        }
    });

    stream.addEventListener("done", () => {
        setStatus("idle", "Done");
        setInputsDisabled(false);
        closeStream();
    });

    stream.addEventListener("error", () => {
        setStatus("error", "Something went wrong");
        setInputsDisabled(false);
        closeStream();
    });
});

clearButton.addEventListener("click", () => {
    output.textContent = "";
    input.focus();
});

input.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        form.requestSubmit();
    }
});

chips.forEach((chip) => {
    chip.addEventListener("click", () => {
        input.value = chip.dataset.prompt ?? "";
        input.focus();
    });
});

setStatus("idle", "Idle");
