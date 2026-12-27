import { ListLoading } from "@/components/admin/list-loading";

export default function Loading() {
  return <ListLoading label="Loading buyers" bar={[350, 320]} columns={[160, 190, 50, 200, 60]} />;
}
