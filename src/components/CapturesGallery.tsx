import React from 'react';
import { Camera, Download, Trash2 } from 'lucide-react';
import type { SnapshotItem } from '../types/observer';

interface CapturesGalleryProps {
  snapshots: SnapshotItem[];
  onDeleteSnapshot: (id: string) => void;
  onClearAll: () => void;
  onReturnToMonitor: () => void;
}

export const CapturesGallery: React.FC<CapturesGalleryProps> = ({
  snapshots,
  onDeleteSnapshot,
  onClearAll,
  onReturnToMonitor,
}) => {
  const handleDownload = (item: SnapshotItem) => {
    const a = document.createElement('a');
    a.href = item.dataUrl;
    const stamp = new Date(item.timestamp).toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.download = `localsight-${item.isSafetyCapture ? 'safety-' : ''}${stamp}.png`;
    a.click();
  };

  return (
    <section className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1E2534] pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Local Captures & Safety Snapshots
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Manual snapshots and automatic frames saved when a fall check-in triggers. Stored
            strictly inside this browser tab.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {snapshots.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-[#2A3446] text-slate-300 hover:text-white hover:bg-[#171E2E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear All
            </button>
          )}
          <button
            type="button"
            onClick={onReturnToMonitor}
            className="px-3.5 py-2 text-xs font-medium rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Back to Monitor
          </button>
        </div>
      </div>

      {snapshots.length === 0 ? (
        <div className="py-20 text-center bg-[#111520] border border-[#1E2534] rounded-lg px-6">
          <div className="w-11 h-11 mx-auto rounded-lg bg-[#161D2C] border border-[#232C3D] flex items-center justify-center text-slate-400 mb-3">
            <Camera className="w-5 h-5" />
          </div>
          <h2 className="text-base font-medium text-slate-200">No captures saved yet</h2>
          <p className="mt-1 text-sm text-slate-400 max-w-md mx-auto">
            Frames are saved automatically during fall check-ins or whenever you click Snapshot.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {snapshots.map((item) => (
            <article
              key={item.id}
              className={`bg-[#111520] border rounded-lg overflow-hidden flex flex-col ${
                item.isSafetyCapture ? 'border-amber-500/45' : 'border-[#1E2534]'
              }`}
            >
              <div className="aspect-video bg-[#070A0F] overflow-hidden">
                <img
                  src={item.dataUrl}
                  alt={item.summary}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono tabular-nums text-slate-400">
                    {item.isSafetyCapture && (
                      <>
                        <span className="text-amber-300 font-sans font-medium">Safety Capture</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>
                      {new Date(item.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.lighting}</span>
                  </div>
                  <p className="mt-2 text-sm text-slate-200 leading-snug">{item.summary}</p>
                  {item.objects.length > 0 && (
                    <p className="mt-1.5 text-xs text-slate-400">
                      In view: {item.objects.join(', ')}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[#1E2534]">
                  <button
                    type="button"
                    onClick={() => handleDownload(item)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PNG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSnapshot(item.id)}
                    aria-label="Delete capture"
                    className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
