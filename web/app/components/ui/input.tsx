import * as React from "react";

import { cn } from "@/lib/utils";

const inputStyles = "h-11 w-full rounded-2lg border border-input bg-card px-3 py-2 text-base shadow-xs transition-colors duration-150 placeholder:text-muted-foreground hover:border-foreground/40 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        inputStyles,
        "flex file:border-0 file:bg-transparent file:text-sm file:font-medium",
        className,
      )}
      {...props}
    />
  );
}

export { Input, inputStyles };
