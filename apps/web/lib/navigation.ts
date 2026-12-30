import {
    Activity,
    BookOpen,
    ChartColumn,
    MessageSquare,
    Flag,
    GitCompareArrows,
    LayoutDashboard,
    Radio,
    Trophy,
    Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type NavItem = { label: string; href: string; icon: LucideIcon };

export const primaryNav: NavItem[] = [
    { label: "Overview", href: "/", icon: LayoutDashboard },
    { label: "Races", href: "/races", icon: Flag },
    { label: "Race results", href: "/drivers", icon: Users },
    { label: "Standings", href: "/standings", icon: Trophy },
    { label: "Compare", href: "/compare", icon: GitCompareArrows },
    { label: "Telemetry", href: "/telemetry", icon: Activity },
    { label: "Analytics", href: "/analytics", icon: ChartColumn },
    { label: "Live", href: "/live", icon: Radio },
    { label: "Chat", href: "/chat", icon: MessageSquare },
    { label: "Guide", href: "/guide", icon: BookOpen },
];

export function getPrimaryNav(enableAiChat: boolean): NavItem[] {
    return enableAiChat ? primaryNav : primaryNav.filter((item) => item.href !== "/chat");
}

// Same destinations the original sidebar linked to, derived from the configured engine URL.
export function apiLinks(engineUrl: string) {
    return [
        { label: "Swagger", href: new URL("/docs", engineUrl).href },
        { label: "ReDoc", href: new URL("/redoc", engineUrl).href },
    ];
}

export function isActivePath(pathname: string, href: string) {
    return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
