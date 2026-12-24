import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-2lg text-sm font-medium transition duration-150 active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none [&_svg]:pointer-events-none [&_svg]:size-4",
  {
    variants: {
      variant: {
        default: "bg-button-primary text-primary-foreground shadow-xs hover:brightness-105",
        destructive:
          "bg-button-danger text-destructive-foreground shadow-xs hover:brightness-105",
        outline:
          "border bg-card text-foreground shadow-xs hover:border-input hover:bg-secondary",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "text-foreground hover:bg-secondary",
        grouped:
          "rounded-none bg-card hover:bg-secondary focus-visible:relative focus-visible:z-10 focus-visible:ring-inset focus-visible:ring-offset-0",
      },
      size: {
        default: "h-11 px-4 py-2",
        sm: "h-11 px-3",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

function ButtonGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      role="group"
      className={cn("isolate inline-flex items-stretch divide-x overflow-hidden rounded-2lg border bg-card shadow-xs", className)}
      {...props}
    />
  );
}

export { Button, ButtonGroup, buttonVariants };
