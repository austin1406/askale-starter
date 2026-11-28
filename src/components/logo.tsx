import { cn } from "@/lib/utils";
import { site } from "@/site.config";

/**
 * Text wordmark from site.config.ts. For a real logo, drop the file in public/
 * (e.g. public/logo.svg) and replace the span with <Image src="/logo.svg" … />.
 */
export function Logo({ className }: { className?: string }) {
  return <span className={cn("font-display text-lg font-bold tracking-tight", className)}>{site.name}</span>;
}
