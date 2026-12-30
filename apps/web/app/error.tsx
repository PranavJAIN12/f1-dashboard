"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function ErrorBoundary({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    useEffect(() => {
        console.error("APEX route error:", error.digest ?? error.message);
    }, [error]);

    return (
        <div className="content">
            <div className="eyebrow">Unexpected error</div>
            <h1>Something went wrong</h1>
            <Card className="section">
                <CardContent className="pt-5">
                    <div role="alert" className="flex items-start gap-3">
                        <TriangleAlert
                            aria-hidden="true"
                            className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground"
                        />
                        <div className="space-y-3">
                            <p className="text-sm text-muted-foreground">
                                The page could not be rendered. Try again, or return to the season
                                overview.
                            </p>
                            {error.digest ? (
                                <p className="font-mono text-xs text-muted-foreground">
                                    Reference: {error.digest}
                                </p>
                            ) : null}
                            <div className="flex flex-wrap gap-2">
                                <Button onClick={reset}>Try again</Button>
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
