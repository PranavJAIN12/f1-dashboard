"use client";

export default function GlobalError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    return (
        <html lang="en">
            <body className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
                <div className="max-w-md space-y-4 rounded-lg border bg-card p-6 text-center">
                    <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                        APEX
                    </p>
                    <h1 className="text-xl font-bold">Application error</h1>
                    <p className="text-sm text-muted-foreground">
                        An unexpected error occurred while rendering this page.
                    </p>
                    {error.digest ? (
                        <p className="font-mono text-xs text-muted-foreground">
                            Reference: {error.digest}
                        </p>
                    ) : null}
                    <button
                        type="button"
                        onClick={reset}
                        className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground"
                    >
                        Reload page
                    </button>
                </div>
            </body>
        </html>
    );
}
