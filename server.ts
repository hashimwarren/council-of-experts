import { CopilotClient, SessionEvent, defineTool } from "@github/copilot-sdk";
import { createServer } from "http";
import { existsSync } from "fs";
import { readFile } from "fs/promises";
import { dirname, extname, join } from "path";
import { fileURLToPath } from "url";

const getWeather = defineTool("get_weather", {
    description: "Get the current weather for a city",
    parameters: {
        type: "object",
        properties: {
            city: { type: "string", description: "The city name" },
        },
        required: ["city"],
    },
    handler: async (args) => {
        const { city } = args as { city: string };
        const conditions = ["sunny", "cloudy", "rainy", "partly cloudy"];
        const temp = Math.floor(Math.random() * 30) + 50;
        const condition = conditions[Math.floor(Math.random() * conditions.length)];
        return { city, temperature: `${temp}°F`, condition };
    },
});

const client = new CopilotClient();
await client.start();

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = join(__dirname, "public");

const contentTypes: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
};

const sendFile = async (filePath: string, res: import("http").ServerResponse) => {
    if (!existsSync(filePath)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
    }

    const ext = extname(filePath).toLowerCase();
    const contentType = contentTypes[ext] ?? "application/octet-stream";
    const contents = await readFile(filePath);
    res.writeHead(200, { "Content-Type": contentType });
    res.end(contents);
};

const sendSse = (res: import("http").ServerResponse, event: string, data: unknown) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
};

const baseModelConfigs = [
    { id: "gpt-4.1", label: "GPT-4.1", model: "gpt-4.1" },
    { id: "grok", label: "Grok", model: "grok" },
    { id: "gpt-5-mini", label: "GPT-5 Mini", model: "gpt-5-mini" },
] as const;

const combinerModelConfig = {
    id: "gpt-5.2",
    label: "GPT-5.2",
    model: "gpt-5.2",
} as const;

const multiModelConfigs = [...baseModelConfigs, combinerModelConfig] as const;

const baseModelIdSet = new Set(baseModelConfigs.map((config) => config.id));

const parseTimeoutMs = (value: string | undefined, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const multiModelTimeoutMs = parseTimeoutMs(process.env.MULTI_MODEL_TIMEOUT_MS, 180000);
const combinerMaxChars = parseTimeoutMs(process.env.MULTI_MODEL_COMBINER_MAX_CHARS, 6000);

type CopilotSession = Awaited<ReturnType<CopilotClient["createSession"]>>;

type MultiSessionEntry = {
    sessions: Map<string, CopilotSession>;
    lastUsed: number;
};

const multiSessionStore = new Map<string, MultiSessionEntry>();

const getOrCreateMultiSessions = async (clientId: string) => {
    const existing = multiSessionStore.get(clientId);
    if (existing) {
        existing.lastUsed = Date.now();
        return existing;
    }

    const sessions = new Map<string, CopilotSession>();
    for (const modelConfig of multiModelConfigs) {
        const session = await client.createSession({
            model: modelConfig.model,
            streaming: true,
        });
        sessions.set(modelConfig.id, session);
    }

    const entry: MultiSessionEntry = {
        sessions,
        lastUsed: Date.now(),
    };

    multiSessionStore.set(clientId, entry);
    return entry;
};

const destroyAllMultiSessions = async () => {
    for (const entry of multiSessionStore.values()) {
        for (const session of entry.sessions.values()) {
            await session.destroy();
        }
    }
    multiSessionStore.clear();
};

const server = createServer(async (req, res) => {
    if (!req.url) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Bad request");
        return;
    }

    const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);

    if (url.pathname === "/api/multi-chat") {
        if (req.method !== "GET") {
            res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Method not allowed");
            return;
        }

        const prompt = url.searchParams.get("prompt")?.trim();
        const clientId = url.searchParams.get("clientId")?.trim();

        if (!prompt) {
            res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Missing prompt");
            return;
        }

        if (!clientId) {
            res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Missing clientId");
            return;
        }

        const entry = await getOrCreateMultiSessions(clientId);

        res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
        });
        res.flushHeaders?.();

        let isClosed = false;
        const unsubscribers: Array<() => void> = [];

        const unsubscribeAll = () => {
            while (unsubscribers.length) {
                const unsubscribe = unsubscribers.pop();
                if (unsubscribe) {
                    try {
                        unsubscribe();
                    } catch {
                        // Ignore cleanup errors
                    }
                }
            }
        };

        req.on("close", () => {
            isClosed = true;
            unsubscribeAll();
        });

        sendSse(res, "meta", { models: multiModelConfigs });

        const outputByModel = new Map<string, string>();

        const appendModelOutput = (modelId: string, text: string) => {
            if (!text || !baseModelIdSet.has(modelId)) {
                return;
            }
            const current = outputByModel.get(modelId) ?? "";
            const combined = current + text;
            if (combined.length > combinerMaxChars) {
                outputByModel.set(modelId, combined.slice(combined.length - combinerMaxChars));
                return;
            }
            outputByModel.set(modelId, combined);
        };

        const buildCombinerPrompt = () => {
            const sections = baseModelConfigs.map((config) => {
                const output = (outputByModel.get(config.id) ?? "").trim();
                const content = output || "[No output produced or unavailable.]";
                return `### ${config.label}\n${content}`;
            });

            return [
                "You are GPT-5.2. Combine the best elements from the model outputs into a single optimized response.",
                "Follow the original prompt, preserve strong phrasing, remove contradictions, and keep the answer concise.",
                "First, add a short note for each model output stating what was good and what was weak about it (1-2 sentences each).",
                "Then provide the final combined response.",
                "Finally, add a brief combination rationale that explicitly explains how you kept the strengths and avoided the weaknesses you noted.",
                "You must output all three sections and nothing else.",
                "Use this exact format:",
                "Notes:\n- <Model>: Good: ... Weak: ...\n- <Model>: Good: ... Weak: ...\n- <Model>: Good: ... Weak: ...",
                "Final Response:\n<combined answer>",
                "Combination Rationale:\n<how strengths were kept and weaknesses avoided>",
                "If a model output is missing, still include a note and mention the lack of output as the weakness.",
                `Original prompt:\n${prompt}`,
                "Model outputs:",
                ...sections,
            ].join("\n\n");
        };

        const runForModel = async (modelId: string, session: CopilotSession, modelPrompt: string) => {
            let hasDelta = false;
            const unsubscribe = session.on((event: SessionEvent) => {
                if (isClosed) {
                    return;
                }

                if (event.type === "assistant.message_delta") {
                    hasDelta = true;
                    if (event.data.deltaContent) {
                        appendModelOutput(modelId, event.data.deltaContent);
                        sendSse(res, "delta", {
                            model: modelId,
                            content: event.data.deltaContent,
                        });
                    }
                }

                if (event.type === "assistant.message" && !hasDelta && event.data.content) {
                    appendModelOutput(modelId, event.data.content);
                    sendSse(res, "delta", { model: modelId, content: event.data.content });
                }
            });

            unsubscribers.push(unsubscribe);

            try {
                await session.sendAndWait({ prompt: modelPrompt }, multiModelTimeoutMs);
                if (!isClosed) {
                    sendSse(res, "model_done", { model: modelId });
                }
            } catch (error) {
                const message = error instanceof Error ? error.message : "Unknown error";
                if (message.includes("Timeout after")) {
                    try {
                        await session.abort();
                    } catch {
                        // Ignore abort errors
                    }
                }
                if (!isClosed) {
                    sendSse(res, "model_error", { model: modelId, message });
                }
            } finally {
                try {
                    unsubscribe();
                } catch {
                    // Ignore cleanup errors
                }
            }
        };

        const runAll = async () => {
            const tasks: Promise<void>[] = [];
            for (const [modelId, session] of entry.sessions.entries()) {
                if (!baseModelIdSet.has(modelId)) {
                    continue;
                }
                tasks.push(runForModel(modelId, session, prompt));
            }

            await Promise.all(tasks);
            if (!isClosed) {
                const combinerSession = entry.sessions.get(combinerModelConfig.id);
                if (combinerSession) {
                    const combinerPrompt = buildCombinerPrompt();
                    await runForModel(combinerModelConfig.id, combinerSession, combinerPrompt);
                } else {
                    sendSse(res, "model_error", {
                        model: combinerModelConfig.id,
                        message: "Combiner session unavailable.",
                    });
                }
            }
            if (!isClosed) {
                sendSse(res, "done", {});
                res.end();
            }
        };

        try {
            await runAll();
        } finally {
            if (!isClosed) {
                unsubscribeAll();
            }
        }

        return;
    }

    if (url.pathname === "/api/chat") {
        if (req.method !== "GET") {
            res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Method not allowed");
            return;
        }

        const prompt = url.searchParams.get("prompt")?.trim();
        if (!prompt) {
            res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Missing prompt");
            return;
        }

        res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
        });
        res.flushHeaders?.();

        const session = await client.createSession({
            model: "gpt-4.1",
            streaming: true,
            tools: [getWeather],
        });

        let hasDelta = false;
        let isClosed = false;

        const unsubscribe = session.on((event: SessionEvent) => {
            if (event.type === "assistant.message_delta") {
                hasDelta = true;
                if (event.data.deltaContent) {
                    sendSse(res, "delta", { content: event.data.deltaContent });
                }
            }

            if (event.type === "assistant.message" && !hasDelta && event.data.content) {
                sendSse(res, "delta", { content: event.data.content });
            }
        });

        const cleanup = async () => {
            if (isClosed) {
                return;
            }
            isClosed = true;
            unsubscribe();
            await session.destroy();
            res.end();
        };

        req.on("close", () => {
            void cleanup();
        });

        try {
            await session.sendAndWait({ prompt });
            if (!isClosed) {
                sendSse(res, "done", {});
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : "Unknown error";
            if (!isClosed) {
                sendSse(res, "error", { message });
            }
        } finally {
            await cleanup();
        }

        return;
    }

    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const safePath = pathname.replace(/\.{2,}/g, "");
    const filePath = join(publicDir, safePath);
    await sendFile(filePath, res);
});

const port = Number(process.env.PORT ?? 5173);
server.listen(port, () => {
    console.log(`Weather UI running at http://localhost:${port}`);
});

const shutdown = async () => {
    server.close();
    await destroyAllMultiSessions();
    await client.stop();
    process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
