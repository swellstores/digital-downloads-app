import { ListLoading } from "@/components/admin/list-loading";

export default function Loading() {
  return (
    <>
      <div className="key-products" aria-hidden="true">
        {[0, 1].map((i) => (
          <div key={i} className="card key-product" style={{ height: 62, gap: 10, padding: "0 12px" }}>
            <span className="sk" style={{ width: 32, height: 32 }} />
            <span className="stack grow" style={{ gap: 8 }}>
              <span className="sk" style={{ width: "60%", height: 12 }} />
              <span className="sk" style={{ width: "40%", height: 10 }} />
            </span>
          </div>
        ))}
      </div>
      <ListLoading label="Loading license keys" bar={[350, 320]} columns={[190, 200, 60, 50, 40]} />
    </>
  );
}
