import { StateMessage } from "@/components/data-state";
import { env } from "@/env";
import { Chat } from "./chat";

export default function ChatPage() {
    if (!env.NEXT_PUBLIC_ENABLE_AI_CHAT) {
        return (
            <div className="content">
                <div className="eyebrow">Race assistant</div>
                <h1>Chat</h1>
                <p className="sub">Ask questions about races, drivers, strategy and telemetry.</p>
                <StateMessage tone="unavailable" title="AI chat is disabled in this release">
                    The Ollama-powered assistant is preserved in the repository for local use, but
                    is turned off for the public deployment. Set{" "}
                    <code className="rounded bg-muted px-1 py-0.5 text-xs">
                        NEXT_PUBLIC_ENABLE_AI_CHAT=true
                    </code>{" "}
                    with a running local Ollama backend to re-enable it.
                </StateMessage>
            </div>
        );
    }

    return (
        <div className="content">
            <div className="eyebrow">Race assistant</div>
            <h1>Chat</h1>
            <p className="sub">Ask questions about races, drivers, strategy and telemetry.</p>
            <div className="mt-5">
                <Chat engineUrl={env.NEXT_PUBLIC_DATA_ENGINE_URL} />
            </div>
        </div>
    );
}
