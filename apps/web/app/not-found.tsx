import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StateMessage } from "@/components/data-state";

export default function NotFound() {
    return (
        <div className="content">
            <div className="eyebrow">404</div>
            <h1>Page not found</h1>
            <StateMessage tone="missing" title="This route does not exist">
                Check the address or return to the season overview.
            </StateMessage>
            <div className="mt-4">
                <Button asChild>
                    <Link href="/">Back to overview</Link>
                </Button>
            </div>
        </div>
    );
}
