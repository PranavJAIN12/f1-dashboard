import { env } from "@/env";
import { Chat } from "./chat";

export default function ChatPage() {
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
