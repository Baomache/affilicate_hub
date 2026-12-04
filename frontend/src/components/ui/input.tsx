import { X } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  onClear?: () => void;
  clearLabel?: string;
  containerClassName?: string;
}

const INPUT_BASE_CLASS =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, onClear, clearLabel = "Xóa nhanh", containerClassName, ...props }, ref) => {
    const hasValue = typeof props.value === "string" ? props.value.length > 0 : Boolean(props.value);

    if (!onClear) {
      return (
        <input
          type={type}
          className={cn(INPUT_BASE_CLASS, className)}
          ref={ref}
          {...props}
        />
      );
    }

    return (
      <div className={cn("relative w-full", containerClassName)}>
        <input
          type={type}
          className={cn(INPUT_BASE_CLASS, hasValue && "pr-8", className)}
          ref={ref}
          {...props}
        />
        {hasValue && !props.disabled ? (
          <button
            type="button"
            onClick={onClear}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={clearLabel}
            title={clearLabel}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    );
  }
);
Input.displayName = "Input";
