export default function Loading() {
  return (
    <>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 12 }} aria-hidden="true">
        {[0, 1].map((i) => (
          <div key={i} className="card" style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px" }}>
            <span className="sk" style={{ width: 32, height: 32 }} />
            <span style={{ flex: 1, display: "grid", gap: 6 }}>
              <span className="sk" style={{ width: "60%", height: 12 }} />
              <span className="sk" style={{ width: "40%", height: 10 }} />
              <span className="sk" style={{ width: "50%", height: 10 }} />
            </span>
          </div>
        ))}
      </div>
      <div className="card" aria-busy="true" aria-label="Loading license keys">
        <div className="toolbar">
          <span className="sk" style={{ width: 330, height: 32 }} />
          <span className="sk" style={{ width: 240, height: 32 }} />
          <span className="grow" />
          <span className="sk" style={{ width: 180, height: 32 }} />
        </div>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="sk-row">
            <span className="sk" style={{ width: 190, height: 12 }} />
            <span className="sk" style={{ width: 32, height: 32 }} />
            <span style={{ flex: 1, display: "grid", gap: 6 }}>
              <span className="sk" style={{ width: "30%", height: 12 }} />
              <span className="sk" style={{ width: "16%", height: 10 }} />
            </span>
            <span className="sk" style={{ width: 56, height: 20 }} />
            <span className="sk" style={{ width: 48, height: 12 }} />
            <span className="sk" style={{ width: 80, height: 12 }} />
          </div>
        ))}
      </div>
    </>
  );
}
