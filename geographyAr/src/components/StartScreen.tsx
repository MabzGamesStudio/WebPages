export default function StartScreen({ onStart, loading }: { onStart: () => void; loading: boolean }) {
  return (
    <div className="start">
      <h1>geographyAr</h1>
      <p>
        Point your phone anywhere and see where the world’s countries and towns really are, through the curve of the
        Earth.
      </p>
      <ul>
        <li>
          <b>Camera</b> shows the world behind the drawing.
        </li>
        <li>
          <b>Motion and compass</b> tell which way you are facing.
        </li>
        <li>
          <b>Location</b> puts you on the globe.
        </li>
      </ul>
      <div className="start__actions">
        <button className="primary" onClick={onStart}>
          Start
        </button>
        <button className="safe-space-trigger" data-safe-space-open title="Safe screen space">
          Safe space
        </button>
      </div>
      {loading && <p className="hint">Loading map data…</p>}
      <p className="hint">
        Everything is calculated on your device. On iPhone, tip the phone toward the ground for a moment to set the
        compass. Without sensors you can drag to look around. Don’t walk while watching the screen.
      </p>
    </div>
  );
}
