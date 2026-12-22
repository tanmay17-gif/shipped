import React from 'react';

// Hazard-tape strip shown whenever a response says demo: true.
// With setupNeeded it is a real button: "SAMPLE DATA · SET UP YOUR PROJECTS →".
export default function Ribbon({ setupNeeded = false, onSetup }) {
  if (setupNeeded) {
    return (
      <button type="button" className="ribbon ribbon-btn" onClick={onSetup}>
        <span>SAMPLE DATA · SET UP YOUR PROJECTS →</span>
      </button>
    );
  }
  return (
    <div className="ribbon" role="note" aria-label="Demo data. Sample startup Loopwise. Turn off in Settings.">
      <span aria-hidden="true">DEMO DATA · SAMPLE STARTUP LOOPWISE</span>
    </div>
  );
}
