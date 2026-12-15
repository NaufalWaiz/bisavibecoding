import Image from "next/image";
import { cn } from "@/lib/utils";

export function Logo({
  className,
  markClassName,
  wordmarkClassName,
}: {
  className?: string;
  markClassName?: string;
  wordmarkClassName?: string;
}) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <Image
        src="/icon.svg"
        width={32}
        height={32}
        alt=""
        loading="eager"
        unoptimized
        className={cn("size-8 shrink-0 drop-shadow-xs", markClassName)}
      />
      <span
        className={cn(
          "font-sans leading-none tracking-tight lowercase text-[#0F172A]",
          wordmarkClassName,
        )}
      >
        bisa<span className="text-[#059669] font-extrabold">vibe</span>coding
      </span>
    </span>
  );
}
