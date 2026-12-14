import React from 'react';

export default function KlineWorkspace() {
  return (
    <div className="w-screen h-screen overflow-hidden bg-[#0f0f0f]">
      <iframe
        src="/mws-charts/index.html"
        title="MWS Charts Workspace"
        className="w-full h-full border-0 block"
        allow="fullscreen"
      />
    </div>
  );
}
