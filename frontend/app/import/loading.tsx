export default function Loading() {
  return (
    <div className="grid narrow" role="img" aria-busy="true" aria-label="Loading">
      {[0, 1].map((i) => (
        <div key={i} className="card">
          <div className="card-body stack">
            <span className="sk" style={{ width: 220, height: 16 }} />
            <span className="sk" style={{ width: "70%", height: 12 }} />
            <span className="sk" style={{ width: 150, height: 32 }} />
          </div>
        </div>
      ))}
    </div>
  );
}
