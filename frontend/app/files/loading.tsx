import { ListLoading } from "@/components/admin/list-loading";

export default function Loading() {
  return <ListLoading label="Loading files" bar={[210, 320]} columns={[200, 180, 200, 60, 60]} />;
}
