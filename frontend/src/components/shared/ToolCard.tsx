import { ArrowRight, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ToolItem, ToolStatusBadge } from "@/config/toolsConfig";
import { cn } from "@/lib/utils";

interface ToolCardProps {
  tool: ToolItem;
  userIsVip: boolean;
  onUseTool: (tool: ToolItem) => void;
}

const BADGE_STYLES: Record<ToolStatusBadge, string> = {
  FREE: "border-emerald-200 bg-emerald-500/10 text-emerald-700",
  VIP: "border-amber-300 bg-amber-500/15 text-amber-700",
  NEW: "border-sky-200 bg-sky-500/10 text-sky-700",
  HOT: "border-orange-200 bg-orange-500/15 text-orange-700",
};

export function ToolCard({ tool, userIsVip, onUseTool }: ToolCardProps) {
  const Icon = tool.icon;
  const isLocked = tool.isVip && !userIsVip;

  return (
    <Card className="group flex flex-col justify-between transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md">
      <CardContent className="flex h-full flex-col justify-between p-5">
        <div>
          <div className="mb-3.5 flex items-start justify-between gap-2">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
              <Icon className="h-5 w-5" />
            </div>

            <div className="flex flex-wrap justify-end gap-1">
              {tool.badges.map((tag) => (
                <Badge
                  key={tag}
                  variant="outline"
                  className={cn("px-2 py-0.5 text-[10px] font-bold tracking-wide", BADGE_STYLES[tag])}
                >
                  {tag}
                </Badge>
              ))}
            </div>
          </div>

          <h3 className="truncate text-base font-semibold tracking-tight text-foreground">
            {tool.name}
          </h3>
          <p
            className="mt-1 truncate text-xs text-muted-foreground"
            title={tool.description}
          >
            {tool.description}
          </p>
        </div>

        <div className="mt-4 flex items-center justify-between border-t pt-3.5">
          <span className="text-[11px] font-medium text-muted-foreground">
            {tool.category}
          </span>

          <Button
            type="button"
            size="sm"
            variant={isLocked ? "outline" : "default"}
            className={cn(
              "h-8 px-3 text-xs",
              isLocked && "border-amber-300 bg-amber-50/70 text-amber-800 hover:bg-amber-100"
            )}
            onClick={() => onUseTool(tool)}
          >
            {isLocked ? (
              <>
                <Lock className="h-3.5 w-3.5" />
                Sử dụng
              </>
            ) : (
              <>
                Sử dụng
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
