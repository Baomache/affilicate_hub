import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function LiveTagBuilder() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tạo Link / Gắn thẻ LiveTag mới</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 sm:flex-row">
        <Input placeholder="Dán link sản phẩm Shopee..." />
        <Input placeholder="SubID (vd: live_20h)" className="sm:w-48" />
        <Button>
          <Plus className="h-4 w-4" />
          Tạo Link
        </Button>
      </CardContent>
    </Card>
  );
}
