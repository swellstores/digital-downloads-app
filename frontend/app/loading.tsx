// Shown at once while a page's data is on its way
export default function Loading() {
  return (
    <div className="grid overview" role="img" aria-busy="true" aria-label="Loading">
      <div className="stats">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card stat">
            <span className="sk" style={{ width: 110, height: 13, margin: "3px 0" }} />
            <span className="sk" style={{ width: 48, height: 24, margin: "1px 0" }} />
          </div>
        ))}
      </div>
      <div className="split">
        <div className="card">
          <div className="card-head">
            <span className="sk" style={{ width: 140, height: 15, margin: "3px 0 15px" }} />
          </div>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="sk-row">
              <span className="sk grow" style={{ height: 12 }} />
              <span className="sk" style={{ width: 48, height: 12 }} />
              <span className="sk hide-s" style={{ width: 90, height: 12 }} />
            </div>
          ))}
        </div>
        <div className="card">
          <div className="card-body stack">
            <span className="sk" style={{ width: 130, height: 15, margin: "5px 0" }} />
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="sk" style={{ height: 12, margin: "7px 0" }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
