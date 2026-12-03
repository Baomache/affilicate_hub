import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function ConversionTable() {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Mã đơn hàng</TableHead>
          <TableHead>SubID</TableHead>
          <TableHead>Trạng thái</TableHead>
          <TableHead>Hoa hồng dự kiến</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell colSpan={4} className="text-center text-muted-foreground">
            Chưa có đơn hàng phát sinh
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}
